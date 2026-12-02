/**
 * REST client for replace and revisions.
 *
 * Every call goes through apiFetch, so the nonce and root-URL middleware that
 * core registers for `wp-api-fetch` apply on every admin screen — no
 * localized nonces or admin-ajax URLs are needed.
 */

import apiFetch from '@wordpress/api-fetch';

const NAMESPACE = '/smart-media-replacement/v1';

/**
 * Replace an attachment's file in place.
 *
 * @param {Object} args              Arguments.
 * @param {number} args.attachmentId Attachment ID.
 * @param {File}   args.file         Replacement file.
 * @param {string} args.versionType  'major' or 'minor'.
 * @param {string} args.comment      Replacement note.
 * @return {Promise<{attachment: Object|null, revisions: Object}>} Updated attachment and summary.
 */
export function replaceFile({ attachmentId, file, versionType, comment }) {
	const body = new FormData();
	body.append('file', file);
	if (versionType) {
		body.append('version_type', versionType);
	}
	body.append('comment', comment || '');

	return apiFetch({
		path: `${NAMESPACE}/attachments/${attachmentId}/file`,
		method: 'POST',
		body,
	});
}

/**
 * Fetch the revision history of an attachment.
 *
 * @param {number} attachmentId Attachment ID.
 * @return {Promise<Object>} History payload.
 */
export function getRevisions(attachmentId) {
	return apiFetch({ path: `${NAMESPACE}/attachments/${attachmentId}/revisions` });
}

/**
 * Restore a revision as the current file.
 *
 * @param {number} revisionId Revision ID.
 * @param {string} comment    Optional note for the snapshot taken before restoring.
 * @return {Promise<Object>} Restored version, updated attachment and summary.
 */
export function restoreRevision(revisionId, comment = '') {
	return apiFetch({
		path: `${NAMESPACE}/revisions/${revisionId}/restore`,
		method: 'POST',
		data: { comment },
	});
}
