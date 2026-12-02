<?php // phpcs:ignore Squiz.Commenting.FileComment.Missing

namespace Smart_Media_Replacement;

if ( ! defined( 'ABSPATH' ) ) {
	exit; // Exit if accessed directly.
}

/**
 * Class ManageMedia
 *
 * This class handles the media replacement functionality.
 *
 * @package Smart_Media_Replacement
 */
class ManageMedia {

	/**
	 * Constructor for the class.
	 */
	public function __construct() {
		add_action( 'admin_enqueue_scripts', array( $this, 'enqueue_scripts' ) );
		add_action( 'wp_ajax_smart_media_replacement_file', array( $this, 'smart_media_replacement_handler' ) );
		add_action( 'attachment_submitbox_misc_actions', array( $this, 'smart_media_replacement_submit_button' ), 20 );
		add_filter( 'media_row_actions', array( $this, 'smart_media_replacement_row_actions' ), 10, 2 );
	}

	/**
	 * Enqueue the Media Library integration on media screens.
	 *
	 * One React root opens the shared replace and revision dialogs for the
	 * buttons rendered below. It talks to the plugin's REST routes through
	 * wp-api-fetch, so nothing needs localizing.
	 */
	public function enqueue_scripts() {
		$screen          = get_current_screen();
		$allowed_screens = array( 'upload', 'media', 'attachment' );
		if ( ! $screen || ( ! in_array( $screen->id, $allowed_screens, true ) && ! in_array( $screen->base, $allowed_screens, true ) ) ) {
			return;
		}

		$asset_file = SMART_MEDIA_REPLACEMENT_PLUGIN_PATH . 'build/media-library.asset.php';
		if ( ! file_exists( $asset_file ) ) {
			return;
		}
		$asset = include $asset_file;

		wp_enqueue_script(
			'smart-media-replacement-media-library',
			SMART_MEDIA_REPLACEMENT_PLUGIN_URL . 'build/media-library.js',
			$asset['dependencies'],
			$asset['version'],
			true
		);
		wp_set_script_translations( 'smart-media-replacement-media-library', 'smart-media-replacement' );

		wp_enqueue_style(
			'smart-media-replacement-media-library',
			SMART_MEDIA_REPLACEMENT_PLUGIN_URL . 'build/media-library.css',
			array( 'wp-components' ),
			$asset['version']
		);
	}

	/**
	 * Add replace media button to attachment submit box.
	 *
	 * @param \WP_Post $post The attachment post object.
	 */
	public function smart_media_replacement_submit_button( $post ) {
		$revisions_enabled = Helpers::is_revision_enabled_for_attachment( $post->ID );
		$revision_count    = $revisions_enabled ? RevisionDatabase::get_count( $post->ID ) : 0;
		?>
		<div class="misc-pub-section smr-submitbox-actions">
			<button type="button"
				class="button button-large smart-media-replacement-button"
				data-attachment-id="<?php echo esc_attr( $post->ID ); ?>"
				data-revisions-enabled="<?php echo $revisions_enabled ? '1' : '0'; ?>">
				<?php esc_html_e( 'Replace File', 'smart-media-replacement' ); ?>
			</button>
			<?php if ( $revisions_enabled ) : ?>
				<button type="button" class="button button-large smr-view-revisions-btn" data-attachment-id="<?php echo esc_attr( $post->ID ); ?>">
					<?php esc_html_e( 'View Revisions', 'smart-media-replacement' ); ?>
					<?php if ( $revision_count > 0 ) : ?>
						<span class="smr-revision-count-badge">(<?php echo esc_html( $revision_count ); ?>)</span>
					<?php endif; ?>
				</button>
			<?php endif; ?>
		</div>
		<?php
	}

	/**
	 * Add replace media link to row actions in Media Library list view.
	 *
	 * @param array    $actions An array of action links for each attachment.
	 * @param \WP_Post $post    The attachment post object.
	 * @return array Modified actions array.
	 */
	public function smart_media_replacement_row_actions( $actions, $post ) {
		if ( ! current_user_can( 'edit_post', $post->ID ) ) {
			return $actions;
		}

		$revisions_enabled = Helpers::is_revision_enabled_for_attachment( $post->ID );
		$revision_count    = $revisions_enabled ? RevisionDatabase::get_count( $post->ID ) : 0;

		$actions['smart_media_replacement'] = sprintf(
			'<a href="#" class="smart-media-replacement-link smart-media-replacement-button" role="button" data-attachment-id="%1$d" data-revisions-enabled="%2$d">%3$s</a>',
			$post->ID,
			$revisions_enabled ? 1 : 0,
			esc_html__( 'Replace', 'smart-media-replacement' )
		);

		if ( $revisions_enabled ) {
			$label = __( 'Revisions', 'smart-media-replacement' );
			if ( $revision_count > 0 ) {
				$label .= ' (' . $revision_count . ')';
			}
			$actions['smr_view_revisions'] = sprintf(
				'<a href="#" class="smr-view-revisions-link smr-view-revisions-btn" role="button" data-attachment-id="%d">%s</a>',
				$post->ID,
				esc_html( $label )
			);
		}

		return $actions;
	}

	/**
	 * Handle the media replacement AJAX request.
	 *
	 * @deprecated 1.4.0 Use POST smart-media-replacement/v1/attachments/{id}/file.
	 *             Kept as a thin wrapper for one release so cached admin
	 *             bundles keep working; both paths run ReplacementService.
	 */
	public function smart_media_replacement_handler() {
		if ( ! check_ajax_referer( 'smart_media_replacement_nonce', 'nonce', false ) ) {
			wp_send_json_error( __( 'Security check failed.', 'smart-media-replacement' ) );
		}

		$attachment_id = isset( $_POST['attachment_id'] ) ? intval( $_POST['attachment_id'] ) : 0;
		if ( ! $attachment_id ) {
			wp_send_json_error( __( 'Invalid attachment ID.', 'smart-media-replacement' ) );
		}

		// phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- sanitized field by field in ReplacementService::sanitize_upload().
		$file = ReplacementService::sanitize_upload( $_FILES['replacement_file'] ?? null );
		if ( is_wp_error( $file ) ) {
			wp_send_json_error( $file->get_error_message() );
		}

		$version_type = isset( $_POST['version_type'] ) ? sanitize_text_field( wp_unslash( $_POST['version_type'] ) ) : '';
		$comment      = isset( $_POST['comment'] ) ? sanitize_textarea_field( wp_unslash( $_POST['comment'] ) ) : '';

		$result = ReplacementService::replace( $attachment_id, $file, $version_type, $comment );
		if ( is_wp_error( $result ) ) {
			wp_send_json_error( $result->get_error_message() );
		}

		wp_send_json_success(
			array(
				'message' => __( 'File replaced successfully.', 'smart-media-replacement' ),
				'url'     => $result['url'],
			)
		);
	}
}
