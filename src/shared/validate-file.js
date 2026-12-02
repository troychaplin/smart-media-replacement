/**
 * Client-side checks run when a replacement file is chosen, so an obviously
 * wrong file is rejected before it is uploaded. The server repeats every
 * check (ReplacementService), including the ones only it can do (MIME type
 * from the extension, image dimensions).
 */

import { __, sprintf } from '@wordpress/i18n';
import { validateFileSize } from '@wordpress/media-utils';

/**
 * Validate a chosen file against the attachment's revision summary.
 *
 * The MIME type is deliberately not checked here with core's
 * validateMimeType(): browsers report some types differently from
 * WordPress's extension-based check (CSV is a common example), which would
 * reject files the server accepts. The required filename already pins the
 * extension, and the server validates the type.
 *
 * @param {File}        file    The chosen file.
 * @param {Object|null} summary The attachment's `smr_revisions` REST field.
 * @return {string} An error message, or an empty string when the file passes.
 */
export default function validateReplacementFile(file, summary) {
	// Core's size check, with core's wording. Guarded: the function is
	// resolved from core's wp-media-utils at runtime, and the plugin should
	// not break on a core build that lacks it.
	if (typeof validateFileSize === 'function') {
		try {
			validateFileSize(file, summary?.max_upload_size);
		} catch (error) {
			return error.message;
		}
	}

	const required = summary?.required_filename;
	if (required && file.name !== required) {
		return sprintf(
			/* translators: %s: the original filename that must be matched. */
			__(
				'The new file must have the same name as the original file (%s). Please rename your file and try again.',
				'smart-media-replacement'
			),
			required
		);
	}

	return '';
}
