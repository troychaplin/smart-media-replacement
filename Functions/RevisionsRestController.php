<?php
/**
 * Replacement & Revisions REST Controller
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
use WP_REST_Controller;
use WP_REST_Request;
use WP_REST_Response;
use WP_REST_Server;

/**
 * Class RevisionsRestController
 *
 * Routes (namespace smart-media-replacement/v1):
 *
 *   POST attachments/{id}/file                 Replace the file in place.
 *   GET  attachments/{id}/revisions            Revision history (raw values).
 *   GET  attachments/{id}/revisions/download   ZIP of every revision.
 *   POST revisions/{revision_id}/restore       Restore a revision.
 *   GET  revisions/{revision_id}/download      Download one revision.
 *
 * Every route is gated on edit_post for the attachment, the same check the
 * legacy admin-ajax handlers use. The download routes stream a file and exit,
 * so they are linked to directly with the REST cookie nonce (`_wpnonce`).
 */
class RevisionsRestController extends WP_REST_Controller {

	/**
	 * REST namespace.
	 *
	 * @var string
	 */
	protected $namespace = 'smart-media-replacement/v1';

	/**
	 * Revision manager, which owns restore.
	 *
	 * @var RevisionManager
	 */
	private $revisions;

	/**
	 * Constructor.
	 *
	 * @param RevisionManager $revisions The plugin's revision manager instance.
	 */
	public function __construct( RevisionManager $revisions ) {
		$this->revisions = $revisions;
	}

	/**
	 * Register routes.
	 */
	public function register_routes(): void {
		$attachment_arg = array(
			'id' => array(
				'description' => __( 'Attachment ID.', 'smart-media-replacement' ),
				'type'        => 'integer',
				'minimum'     => 1,
				'required'    => true,
			),
		);
		$revision_arg   = array(
			'revision_id' => array(
				'description' => __( 'Revision ID.', 'smart-media-replacement' ),
				'type'        => 'integer',
				'minimum'     => 1,
				'required'    => true,
			),
		);

		register_rest_route(
			$this->namespace,
			'/attachments/(?P<id>[\d]+)/file',
			array(
				array(
					'methods'             => WP_REST_Server::CREATABLE,
					'callback'            => array( $this, 'replace_file' ),
					'permission_callback' => array( $this, 'attachment_permissions_check' ),
					'args'                => array_merge(
						$attachment_arg,
						array(
							'version_type' => array(
								'description' => __( 'Whether the new revision bumps the major or minor version.', 'smart-media-replacement' ),
								'type'        => 'string',
								'enum'        => array( 'major', 'minor' ),
							),
							'comment'      => array(
								'description'       => __( 'Replacement note.', 'smart-media-replacement' ),
								'type'              => 'string',
								'default'           => '',
								'sanitize_callback' => 'sanitize_textarea_field',
							),
						)
					),
				),
			)
		);

		register_rest_route(
			$this->namespace,
			'/attachments/(?P<id>[\d]+)/revisions',
			array(
				array(
					'methods'             => WP_REST_Server::READABLE,
					'callback'            => array( $this, 'get_revisions' ),
					'permission_callback' => array( $this, 'attachment_permissions_check' ),
					'args'                => $attachment_arg,
				),
				'schema' => array( $this, 'get_public_item_schema' ),
			)
		);

		register_rest_route(
			$this->namespace,
			'/attachments/(?P<id>[\d]+)/revisions/download',
			array(
				array(
					'methods'             => WP_REST_Server::READABLE,
					'callback'            => array( $this, 'download_all' ),
					'permission_callback' => array( $this, 'attachment_permissions_check' ),
					'args'                => $attachment_arg,
				),
			)
		);

		register_rest_route(
			$this->namespace,
			'/revisions/(?P<revision_id>[\d]+)/restore',
			array(
				array(
					'methods'             => WP_REST_Server::CREATABLE,
					'callback'            => array( $this, 'restore_revision' ),
					'permission_callback' => array( $this, 'revision_permissions_check' ),
					'args'                => array_merge(
						$revision_arg,
						array(
							'comment' => array(
								'description'       => __( 'Note recorded on the snapshot taken before restoring.', 'smart-media-replacement' ),
								'type'              => 'string',
								'default'           => '',
								'sanitize_callback' => 'sanitize_textarea_field',
							),
						)
					),
				),
			)
		);

		register_rest_route(
			$this->namespace,
			'/revisions/(?P<revision_id>[\d]+)/download',
			array(
				array(
					'methods'             => WP_REST_Server::READABLE,
					'callback'            => array( $this, 'download_revision' ),
					'permission_callback' => array( $this, 'revision_permissions_check' ),
					'args'                => $revision_arg,
				),
			)
		);
	}

	/**
	 * Permission check for attachment routes.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return true|WP_Error
	 */
	public function attachment_permissions_check( $request ) {
		$attachment = get_post( (int) $request['id'] );
		if ( ! $attachment || 'attachment' !== $attachment->post_type ) {
			return new WP_Error( 'smr_not_found', __( 'Attachment not found.', 'smart-media-replacement' ), array( 'status' => 404 ) );
		}

		if ( ! current_user_can( 'edit_post', $attachment->ID ) ) {
			return new WP_Error( 'smr_forbidden', __( 'You do not have permission to edit this attachment.', 'smart-media-replacement' ), array( 'status' => rest_authorization_required_code() ) );
		}

		return true;
	}

	/**
	 * Permission check for revision routes.
	 *
	 * RevisionDatabase::get() is scoped to the current blog, so on multisite a
	 * revision ID from another site resolves to "not found".
	 *
	 * @param WP_REST_Request $request Request.
	 * @return true|WP_Error
	 */
	public function revision_permissions_check( $request ) {
		$revision = RevisionDatabase::get( (int) $request['revision_id'] );
		if ( ! $revision ) {
			return new WP_Error( 'smr_revision_not_found', __( 'Revision not found.', 'smart-media-replacement' ), array( 'status' => 404 ) );
		}

		if ( ! current_user_can( 'edit_post', (int) $revision->attachment_id ) ) {
			return new WP_Error( 'smr_forbidden', __( 'You do not have permission to edit this attachment.', 'smart-media-replacement' ), array( 'status' => rest_authorization_required_code() ) );
		}

		return true;
	}

	/**
	 * Replace an attachment's file.
	 *
	 * Responds with the attachment as /wp/v2/media returns it (edit context),
	 * so the block editor can hand it to core-data's receiveEntityRecords()
	 * instead of refetching.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return WP_REST_Response|WP_Error
	 */
	public function replace_file( $request ) {
		$files = $request->get_file_params();
		$file  = ReplacementService::sanitize_upload( $files['file'] ?? null );
		if ( is_wp_error( $file ) ) {
			return $file;
		}

		$attachment_id = (int) $request['id'];
		$result        = ReplacementService::replace(
			$attachment_id,
			$file,
			(string) $request['version_type'],
			(string) $request['comment']
		);
		if ( is_wp_error( $result ) ) {
			return $result;
		}

		return rest_ensure_response(
			array(
				'attachment' => $this->get_media_record( $attachment_id ),
				'revisions'  => $this->summarize( $attachment_id ),
			)
		);
	}

	/**
	 * Return the revision history of an attachment.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return WP_REST_Response
	 */
	public function get_revisions( $request ) {
		$attachment_id = (int) $request['id'];
		$history       = RevisionManager::get_history( $attachment_id );

		$history['revisions']        = array_map(
			fn( $revision ) => $this->add_revision_links( $revision ),
			$history['revisions']
		);
		$history['download_all_url'] = $history['count']
			? $this->download_url( 'attachments/' . $attachment_id . '/revisions/download' )
			: '';

		return rest_ensure_response( $history );
	}

	/**
	 * Restore a revision as the current file.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return WP_REST_Response|WP_Error
	 */
	public function restore_revision( $request ) {
		$revision      = RevisionDatabase::get( (int) $request['revision_id'] );
		$attachment_id = (int) $revision->attachment_id;

		$result = $this->revisions->restore_revision( (int) $revision->id, (string) $request['comment'] );
		if ( is_wp_error( $result ) ) {
			$data = $result->get_error_data();
			if ( ! is_array( $data ) || empty( $data['status'] ) ) {
				$result->add_data( array( 'status' => 'file_not_found' === $result->get_error_code() ? 404 : 500 ) );
			}
			return $result;
		}

		return rest_ensure_response(
			array(
				'restored'   => (string) $revision->version,
				'attachment' => $this->get_media_record( $attachment_id ),
				'revisions'  => $this->summarize( $attachment_id ),
			)
		);
	}

	/**
	 * Stream one revision file. Exits.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return WP_Error Only returned when the file is missing.
	 */
	public function download_revision( $request ) {
		$revision  = RevisionDatabase::get( (int) $request['revision_id'] );
		$file_path = RevisionStorage::get_full_path( $revision->file_path );

		if ( ! file_exists( $file_path ) ) {
			return new WP_Error( 'smr_file_missing', __( 'Revision file not found.', 'smart-media-replacement' ), array( 'status' => 404 ) );
		}

		// The file_path already contains the version prefix, so just use the basename.
		RevisionStorage::serve_download( $file_path, basename( $revision->file_path ) );
	}

	/**
	 * Stream a ZIP of every revision of an attachment. Exits.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return WP_Error Only returned on failure.
	 */
	public function download_all( $request ) {
		$attachment_id = (int) $request['id'];
		$revisions     = RevisionDatabase::get_by_attachment( $attachment_id );

		if ( empty( $revisions ) ) {
			return new WP_Error( 'smr_no_revisions', __( 'No revisions found.', 'smart-media-replacement' ), array( 'status' => 404 ) );
		}

		$zip_path = RevisionStorage::create_zip( $attachment_id, $revisions );
		if ( ! $zip_path ) {
			return new WP_Error( 'smr_zip_failed', __( 'Failed to create ZIP archive.', 'smart-media-replacement' ), array( 'status' => 500 ) );
		}

		// serve_download() exits, so clean the temp ZIP up on shutdown.
		register_shutdown_function(
			static function () use ( $zip_path ) {
				if ( file_exists( $zip_path ) ) {
					wp_delete_file( $zip_path );
				}
			}
		);

		RevisionStorage::serve_download( $zip_path, 'revisions-' . sanitize_file_name( get_the_title( $attachment_id ) ) . '.zip' );
	}

	/**
	 * Expose the revision summary on core's attachment endpoint as
	 * `smr_revisions`, so the block editor reads it from the same
	 * getEntityRecord( 'postType', 'attachment', id ) call it already makes.
	 *
	 * Edit context only: list requests in the view context (the front end,
	 * most media queries) never pay for the two lookups per item.
	 */
	public static function register_fields(): void {
		register_rest_field(
			'attachment',
			'smr_revisions',
			array(
				'get_callback' => static function ( $item ) {
					$id = (int) ( $item['id'] ?? 0 );
					return $id && current_user_can( 'edit_post', $id ) ? self::summarize( $id ) : null;
				},
				'schema'       => array(
					'description' => __( 'Smart Media Replacement revision summary.', 'smart-media-replacement' ),
					'type'        => array( 'object', 'null' ),
					'context'     => array( 'edit' ),
					'readonly'    => true,
					'properties'  => array(
						'enabled'           => array( 'type' => 'boolean' ),
						'count'             => array( 'type' => 'integer' ),
						'latest'            => array( 'type' => 'string' ),
						'next_minor'        => array( 'type' => 'string' ),
						'next_major'        => array( 'type' => 'string' ),
						'max_revisions'     => array( 'type' => 'integer' ),
						'require_comment'   => array( 'type' => 'boolean' ),
						'default_version'   => array(
							'type' => 'string',
							'enum' => array( 'major', 'minor' ),
						),
						'required_filename' => array( 'type' => 'string' ),
						'max_upload_size'   => array( 'type' => 'integer' ),
						'file_version'      => array( 'type' => 'integer' ),
					),
				),
			)
		);
	}

	/**
	 * Revision count and latest version — what the replace UI needs to label
	 * the "vX.Y → vX.Z" choice without loading the whole history.
	 *
	 * Also exposed on /wp/v2/media as the `smr_revisions` field. Carries the
	 * replace settings that apply to this attachment, so the UI needs no
	 * localized configuration.
	 *
	 * @param int $attachment_id Attachment ID.
	 * @return array<string,mixed>
	 */
	public static function summarize( int $attachment_id ): array {
		$latest = RevisionDatabase::get_latest( $attachment_id );
		$major  = $latest ? (int) $latest->version_major : 0;
		$minor  = $latest ? (int) $latest->version_minor : 0;

		$enabled = Helpers::is_revision_enabled_for_attachment( $attachment_id );
		$file    = get_attached_file( $attachment_id );
		if ( $file ) {
			// The replace response reads this right after the file moved, in
			// the same request — don't let a cached stat() report the old file.
			clearstatcache( true, $file );
		}

		return array(
			'enabled'           => $enabled,
			'count'             => RevisionDatabase::get_count( $attachment_id ),
			'latest'            => $latest ? (string) $latest->version : '',
			'next_minor'        => $latest ? $major . '.' . ( $minor + 1 ) : '1.0',
			'next_major'        => $latest ? ( $major + 1 ) . '.0' : '1.0',
			/** This filter is documented in Functions/RevisionManager.php */
			'max_revisions'     => (int) apply_filters( 'smart_media_replacement_max_revisions', (int) Settings::get( 'smr_max_revisions', 10 ), $attachment_id ),
			// Matches ReplacementService::replace(): a note is only demanded
			// when the replacement will actually create a revision.
			'require_comment'   => $enabled && (bool) Settings::get( 'smr_require_comment', false ),
			'default_version'   => ReplacementService::normalize_version_type( Settings::get( 'smr_default_version_type', 'minor' ) ),
			// What ReplacementService validates against, so the client can
			// reject a wrong file before uploading it.
			'required_filename' => $file ? Helpers::get_original_filename( basename( $file ) ) : '',
			'max_upload_size'   => (int) wp_max_upload_size(),
			// Changes whenever the file on disk changes; used as a cache-busting
			// token, since the attachment URL itself never changes.
			'file_version'      => ( $file && file_exists( $file ) ) ? (int) filemtime( $file ) : 0,
		);
	}

	/**
	 * Fetch the attachment as /wp/v2/media serves it in the edit context.
	 *
	 * @param int $attachment_id Attachment ID.
	 * @return array|null
	 */
	private function get_media_record( int $attachment_id ): ?array {
		$request = new WP_REST_Request( 'GET', '/wp/v2/media/' . $attachment_id );
		$request->set_param( 'context', 'edit' );

		$response = rest_do_request( $request );
		if ( $response->is_error() ) {
			return null;
		}

		return rest_get_server()->response_to_data( $response, false );
	}

	/**
	 * Add the download URL to a revision entry.
	 *
	 * @param array $revision Raw revision entry.
	 * @return array
	 */
	private function add_revision_links( array $revision ): array {
		$revision['download_url'] = $this->download_url( 'revisions/' . $revision['id'] . '/download' );
		return $revision;
	}

	/**
	 * Build a nonce-carrying REST URL that a plain <a href> can follow.
	 *
	 * @param string $route Route relative to the namespace.
	 * @return string
	 */
	private function download_url( string $route ): string {
		return add_query_arg(
			'_wpnonce',
			wp_create_nonce( 'wp_rest' ),
			rest_url( $this->namespace . '/' . $route )
		);
	}

	/**
	 * Schema for the revision history response.
	 *
	 * @return array
	 */
	public function get_item_schema(): array {
		if ( $this->schema ) {
			return $this->add_additional_fields_schema( $this->schema );
		}

		$this->schema = array(
			'$schema'    => 'http://json-schema.org/draft-04/schema#',
			'title'      => 'smr-attachment-revisions',
			'type'       => 'object',
			'properties' => array(
				'current_file'     => array(
					'type'       => 'object',
					'readonly'   => true,
					'properties' => array(
						'filename'         => array( 'type' => 'string' ),
						'file_size'        => array( 'type' => 'integer' ),
						'mime_type'        => array( 'type' => 'string' ),
						'url'              => array(
							'type'   => 'string',
							'format' => 'uri',
						),
						'active_since'     => array(
							'type'   => array( 'string', 'null' ),
							'format' => 'date-time',
						),
						'active_since_gmt' => array(
							'type'   => array( 'string', 'null' ),
							'format' => 'date-time',
						),
					),
				),
				'revisions'        => array(
					'type'     => 'array',
					'readonly' => true,
					'items'    => array(
						'type'       => 'object',
						'properties' => array(
							'id'           => array( 'type' => 'integer' ),
							'version'      => array( 'type' => 'string' ),
							'file_size'    => array( 'type' => 'integer' ),
							'mime_type'    => array( 'type' => 'string' ),
							'comment'      => array( 'type' => 'string' ),
							'author'       => array( 'type' => 'integer' ),
							'author_name'  => array( 'type' => 'string' ),
							'date'         => array(
								'type'   => array( 'string', 'null' ),
								'format' => 'date-time',
							),
							'date_gmt'     => array(
								'type'   => array( 'string', 'null' ),
								'format' => 'date-time',
							),
							'download_url' => array(
								'type'   => 'string',
								'format' => 'uri',
							),
						),
					),
				),
				'total_storage'    => array(
					'description' => __( 'Bytes used by all revisions of the attachment.', 'smart-media-replacement' ),
					'type'        => 'integer',
					'readonly'    => true,
				),
				'count'            => array(
					'type'     => 'integer',
					'readonly' => true,
				),
				'download_all_url' => array(
					'type'     => 'string',
					'readonly' => true,
				),
			),
		);

		return $this->add_additional_fields_schema( $this->schema );
	}
}
