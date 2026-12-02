<?php
/**
 * Block Editor Integration
 *
 * @package Smart_Media_Replacement
 */

// phpcs:disable WordPress.Files.FileName.NotHyphenatedLowercase
// phpcs:disable WordPress.Files.FileName.InvalidClassFileName

namespace Smart_Media_Replacement;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Class EditorIntegration
 *
 * Enqueues the block-editor JS that registers an "Update Existing File"
 * MenuItem inside core's MediaReplaceFlow component via the
 * `editor.MediaReplaceFlow` filter.
 */
class EditorIntegration {

	/**
	 * Constructor.
	 */
	public function __construct() {
		add_action( 'enqueue_block_editor_assets', array( $this, 'enqueue_assets' ) );
	}

	/**
	 * Enqueue the editor integration script.
	 */
	public function enqueue_assets(): void {
		$asset_file = SMART_MEDIA_REPLACEMENT_PLUGIN_PATH . 'build/editor.asset.php';

		if ( ! file_exists( $asset_file ) ) {
			return;
		}

		$asset = include $asset_file;

		wp_enqueue_script(
			'smr-editor',
			SMART_MEDIA_REPLACEMENT_PLUGIN_URL . 'build/editor.js',
			$asset['dependencies'],
			$asset['version'],
			true
		);

		// The dialog reads its settings from the attachment's `smr_revisions`
		// REST field and calls the plugin's REST routes through wp-api-fetch,
		// so nothing needs localizing.
		wp_enqueue_style(
			'smr-editor',
			SMART_MEDIA_REPLACEMENT_PLUGIN_URL . 'build/editor.css',
			array( 'wp-components' ),
			$asset['version']
		);

		// Set translations for the script.
		wp_set_script_translations( 'smr-editor', 'smart-media-replacement' );
	}
}
