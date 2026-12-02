import { decodeEntities } from '@wordpress/html-entities';

/**
 * An audit row's display title, falling back to its file name.
 *
 * @param {Object} item Audit row (shaped like /wp/v2/media).
 * @return {string} Display title.
 */
export function getTitle(item) {
	return decodeEntities(item.title?.raw || '') || item.source_url?.split('/').pop() || '';
}
