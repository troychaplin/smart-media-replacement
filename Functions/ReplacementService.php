<?php
/**
 * Replacement Service
 *
 * @package Smart_Media_Replacement
 */

// phpcs:disable WordPress.Files.FileName.NotHyphenatedLowercase
// phpcs:disable WordPress.Files.FileName.InvalidClassFileName

namespace Smart_Media_Replacement;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

use WP_Error;

/**
 * Class ReplacementService
 *
 * Transport-agnostic file replacement. Both the REST route and the legacy
 * AJAX handler call into this class, so validation and the replace sequence
 * live in exactly one place. Every failure is a WP_Error carrying an HTTP
 * status, which the REST layer passes straight through.
 */
class ReplacementService {

	/**
	 * Normalize a raw upload entry (one element of $_FILES) into a trusted
	 * file array.
	 *
	 * @param mixed $raw A single $_FILES entry, or anything else.
	 * @return array|WP_Error Sanitized file array, or an error.
	 */
	public static function sanitize_upload( $raw ) {
		if ( ! is_array( $raw ) || empty( $raw ) ) {
			return new WP_Error( 'smr_no_file', __( 'No file was uploaded.', 'smart-media-replacement' ), array( 'status' => 400 ) );
		}

		$error = isset( $raw['error'] ) ? absint( $raw['error'] ) : 0;
		if ( UPLOAD_ERR_OK !== $error ) {
			return new WP_Error( 'smr_upload_error', __( 'File upload error.', 'smart-media-replacement' ), array( 'status' => 400 ) );
		}

		// tmp_name is system-generated, not user input; is_uploaded_file()
		// proves it came from this request's multipart body.
		$tmp_name = isset( $raw['tmp_name'] ) ? (string) $raw['tmp_name'] : '';
		if ( '' === $tmp_name || ! is_uploaded_file( $tmp_name ) ) {
			return new WP_Error( 'smr_invalid_upload', __( 'Invalid file upload.', 'smart-media-replacement' ), array( 'status' => 400 ) );
		}

		return array(
			'name'     => isset( $raw['name'] ) ? sanitize_file_name( (string) $raw['name'] ) : '',
			'tmp_name' => $tmp_name,
			'type'     => isset( $raw['type'] ) ? sanitize_mime_type( (string) $raw['type'] ) : '',
			'size'     => isset( $raw['size'] ) ? absint( $raw['size'] ) : 0,
			'error'    => $error,
		);
	}

	/**
	 * Constrain a version type to the known enum.
	 *
	 * @param mixed $raw Requested version type.
	 * @return string 'major' or 'minor'.
	 */
	public static function normalize_version_type( $raw ): string {
		if ( null === $raw || '' === $raw ) {
			$raw = Settings::get( 'smr_default_version_type', 'minor' );
		}
		return in_array( $raw, array( 'major', 'minor' ), true ) ? $raw : 'minor';
	}

	/**
	 * Replace an attachment's file in place, keeping its ID and URL.
	 *
	 * The caller is responsible for authentication (nonce) and for passing a
	 * file array from sanitize_upload(). Capability is re-checked here so no
	 * caller can skip it.
	 *
	 * @param int    $attachment_id Attachment ID.
	 * @param array  $file          File array from sanitize_upload().
	 * @param string $version_type  'major' or 'minor'.
	 * @param string $comment       Replacement note (already sanitized).
	 * @return array|WP_Error { url, file } on success.
	 */
	public static function replace( int $attachment_id, array $file, string $version_type, string $comment ) {
		$attachment = $attachment_id ? get_post( $attachment_id ) : null;
		if ( ! $attachment || 'attachment' !== $attachment->post_type ) {
			return new WP_Error( 'smr_not_found', __( 'Attachment not found.', 'smart-media-replacement' ), array( 'status' => 404 ) );
		}

		if ( ! current_user_can( 'edit_post', $attachment_id ) ) {
			return new WP_Error( 'smr_forbidden', __( 'You do not have permission to edit this attachment.', 'smart-media-replacement' ), array( 'status' => rest_authorization_required_code() ) );
		}

		$version_type = self::normalize_version_type( $version_type );

		// Comment is only required when a revision will actually be created —
		// is_revision_enabled_for_attachment() already accounts for both the
		// global toggle and the per-file-type filter, so this matches the JS
		// logic that decides whether to show the comment field at all.
		$require_comment = Helpers::is_revision_enabled_for_attachment( $attachment_id )
			&& Settings::get( 'smr_require_comment', false );
		if ( $require_comment && '' === trim( $comment ) ) {
			return new WP_Error( 'smr_comment_required', __( 'A comment is required when replacing files.', 'smart-media-replacement' ), array( 'status' => 400 ) );
		}

		require_once ABSPATH . 'wp-admin/includes/file.php';
		require_once ABSPATH . 'wp-admin/includes/image.php';
		require_once ABSPATH . 'wp-admin/includes/media.php';

		try {
			// Get the current file path and directory.
			$current_file     = get_attached_file( $attachment_id );
			$current_dir      = dirname( $current_file );
			$current_filename = basename( $current_file );

			// Extract original filename (handle scaled images).
			$original_filename = Helpers::get_original_filename( $current_filename );
			$is_scaled_image   = $original_filename !== $current_filename;

			$validation = self::validate_file( $attachment_id, $file, $current_file, $current_dir, $current_filename, $original_filename, $is_scaled_image );
			if ( is_wp_error( $validation ) ) {
				return $validation;
			}

			/**
			 * Fires once a replacement has passed all validation, just before
			 * the new file is moved into place. Listeners (notably the revision
			 * system) use this to snapshot the current file. Fired after
			 * validation so failed uploads do not leave junk revisions behind.
			 *
			 * @param int   $attachment_id    The attachment ID.
			 * @param array $replacement_data Version type and comment data.
			 */
			do_action(
				'smart_media_replacement_before_replace',
				$attachment_id,
				array(
					'version_type' => $version_type,
					'comment'      => $comment,
				)
			);

			// Move the uploaded file into place first. If anything after this fails,
			// the user keeps their new file rather than losing both old and new.
			$target_path = path_join( $current_dir, $original_filename );

			global $wp_filesystem;
			if ( ! WP_Filesystem() ) {
				return new WP_Error( 'smr_filesystem', __( 'Could not access the filesystem to complete the replacement.', 'smart-media-replacement' ), array( 'status' => 500 ) );
			}

			// $overwrite = true: $target_path is the file being replaced, so it
			// already exists on disk — WP_Filesystem::move() refuses to overwrite
			// by default. The upload's authenticity was already confirmed via
			// is_uploaded_file() in sanitize_upload(), so this doesn't weaken that check.
			if ( ! $wp_filesystem->move( $file['tmp_name'], $target_path, true ) ) {
				return new WP_Error( 'smr_move_failed', __( 'Failed to move uploaded file.', 'smart-media-replacement' ), array( 'status' => 500 ) );
			}

			// Clean up old files. The new file at $target_path is preserved.
			Helpers::delete_attachment_files( $attachment_id, $target_path );

			// Update the attachment metadata.
			$attachment_data = wp_generate_attachment_metadata( $attachment_id, $target_path );

			wp_update_attachment_metadata( $attachment_id, $attachment_data );

			// Check if WordPress created a new scaled version and update the attachment file path accordingly.
			$final_file_path = $target_path;

			if ( ! empty( $attachment_data['original_image'] ) ) {
				// When WordPress creates a scaled image, the metadata structure is:
				// - 'file' already points to the scaled version
				// - 'big_image' contains info about the original.
				$scaled_relative_path = $attachment_data['file'];
				$upload_dir           = wp_get_upload_dir();
				$scaled_full_path     = path_join( $upload_dir['basedir'], $scaled_relative_path );

				if ( file_exists( $scaled_full_path ) ) {
					$final_file_path = $scaled_full_path;
				}
			}

			// Update the attachment's file path in the database.
			update_attached_file( $attachment_id, $final_file_path );

			// Allow developers to hook into the replacement process.
			do_action( 'smart_media_replacement_file_replaced', $attachment_id, $final_file_path );

			return array(
				'url'  => (string) wp_get_attachment_url( $attachment_id ),
				'file' => basename( $final_file_path ),
			);
		} catch ( \Exception $e ) {
			return new WP_Error( 'smr_replace_failed', $e->getMessage(), array( 'status' => 500 ) );
		}
	}

	/**
	 * Check the upload against the current file: same MIME type, same name,
	 * and (for images) same dimensions.
	 *
	 * @param int    $attachment_id     Attachment ID.
	 * @param array  $file              Sanitized file array.
	 * @param string $current_file      Absolute path of the current file.
	 * @param string $current_dir       Directory of the current file.
	 * @param string $current_filename  Basename of the current file.
	 * @param string $original_filename Basename without the -scaled suffix.
	 * @param bool   $is_scaled_image   Whether the current file is a -scaled copy.
	 * @return true|WP_Error
	 */
	private static function validate_file( int $attachment_id, array $file, string $current_file, string $current_dir, string $current_filename, string $original_filename, bool $is_scaled_image ) {
		$new_filename = basename( $file['name'] );
		$current_mime = get_post_mime_type( $attachment_id );
		$new_mime     = wp_check_filetype( $file['name'] );

		// Check file type first (more critical), then filename.
		if ( $current_mime !== $new_mime['type'] ) {
			return new WP_Error(
				'smr_mime_mismatch',
				sprintf(
					/* translators: 1: required mime type, 2: uploaded mime type */
					__( 'The replacement file must use the exact same file type. Required type: %1$s, Uploaded type: %2$s', 'smart-media-replacement' ),
					$current_mime,
					$new_mime['type']
				),
				array( 'status' => 400 )
			);
		}

		if ( $new_filename !== $original_filename ) {
			$message = $is_scaled_image
				? sprintf(
					/* translators: 1: The original filename without -scaled, 2: The current scaled filename */
					__( 'This image was automatically scaled by WordPress. Please upload your replacement file with the original filename: %1$s (not %2$s)', 'smart-media-replacement' ),
					$original_filename,
					$current_filename
				)
				: sprintf(
					/* translators: %s: The original filename that must be matched. */
					__( 'The new file must have the same name as the original file (%s). Please rename your file and try again.', 'smart-media-replacement' ),
					$original_filename
				);

			return new WP_Error( 'smr_filename_mismatch', $message, array( 'status' => 400 ) );
		}

		// Validate dimensions for images.
		$current_image_info = file_exists( $current_file ) ? getimagesize( $current_file ) : false;
		if ( ! $current_image_info ) {
			return true;
		}

		$new_image_info = getimagesize( $file['tmp_name'] );
		if ( ! $new_image_info ) {
			return new WP_Error( 'smr_invalid_image', __( 'The uploaded file is not a valid image.', 'smart-media-replacement' ), array( 'status' => 400 ) );
		}

		$comparison_width  = $current_image_info[0];
		$comparison_height = $current_image_info[1];

		// A scaled image is compared against its original, when it still exists.
		if ( $is_scaled_image ) {
			$original_file_path = path_join( $current_dir, $original_filename );

			if ( file_exists( $original_file_path ) ) {
				$original_image_info = getimagesize( $original_file_path );
				if ( $original_image_info ) {
					$comparison_width  = $original_image_info[0];
					$comparison_height = $original_image_info[1];
				}
			}
		}

		// Enforce strict dimension matching for all images to prevent layout issues.
		$enforce_dimensions = apply_filters( 'smart_media_replacement_enforce_dimensions', true, $attachment_id );

		if ( $enforce_dimensions && ( $new_image_info[0] !== $comparison_width || $new_image_info[1] !== $comparison_height ) ) {
			return new WP_Error(
				'smr_dimension_mismatch',
				sprintf(
					/* translators: 1: required dimensions, 2: uploaded dimensions */
					__( 'The replacement must have the exact same dimensions as the original image. Required: %1$s, Uploaded: %2$s.', 'smart-media-replacement' ),
					"{$comparison_width}x{$comparison_height}",
					"{$new_image_info[0]}x{$new_image_info[1]}"
				),
				array( 'status' => 400 )
			);
		}

		return true;
	}
}
