/**
 * Replace without a dialog: used when no revision will be created, so there
 * is no version or note to collect.
 */

import { resolveSelect } from '@wordpress/data';
import { store as coreStore } from '@wordpress/core-data';
import pickFile from './pick-file';
import validateReplacementFile from './validate-file';
import { replaceFile } from './api';

/**
 * Pick a file, validate it and replace the attachment's file with it.
 *
 * Must be called synchronously from a click handler: the file picker opens
 * before anything is awaited.
 *
 * @param {number}   attachmentId Attachment ID.
 * @param {Function} onStart      Called once a valid file is chosen, before uploading.
 * @return {Promise<Object|null>} The REST response, or null if the picker was cancelled.
 * @throws {Error} With a user-facing message when validation or the upload fails.
 */
export default async function replaceDirectly(attachmentId, onStart = () => {}) {
	const file = await pickFile();
	if (!file) {
		return null;
	}

	const record = await resolveSelect(coreStore).getEntityRecord(
		'postType',
		'attachment',
		attachmentId
	);
	const problem = validateReplacementFile(file, record?.smr_revisions);
	if (problem) {
		throw new Error(problem);
	}

	onStart();
	return replaceFile({ attachmentId, file });
}
