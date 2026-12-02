/**
 * Display formatting for values the REST API returns raw.
 */

import { dateI18n, getSettings } from '@wordpress/date';
import { __, sprintf } from '@wordpress/i18n';

/**
 * Human-readable file size, matching core's size_format() units.
 *
 * @param {number} bytes Size in bytes.
 * @return {string} Formatted size, or an em dash when unknown.
 */
export function formatFileSize(bytes) {
	if (!bytes) {
		return '—';
	}
	if (bytes < 1024) {
		/* translators: %s: number of bytes */
		return sprintf(__('%s B', 'smart-media-replacement'), bytes.toLocaleString());
	}
	if (bytes < 1024 * 1024) {
		/* translators: %s: number of kilobytes */
		return sprintf(__('%s KB', 'smart-media-replacement'), Math.round(bytes / 1024));
	}
	return sprintf(
		/* translators: %s: number of megabytes */
		__('%s MB', 'smart-media-replacement'),
		(bytes / (1024 * 1024)).toFixed(1)
	);
}

/**
 * Format a GMT datetime from the REST API in the site's timezone, with the
 * site's date and time formats.
 *
 * The API's `*_gmt` values carry no offset (as with core's /wp/v2 fields), and
 * `@wordpress/date` parses offset-less strings in the browser's timezone, so the
 * UTC marker is added before formatting.
 *
 * @param {string|null} gmt Datetime in GMT, e.g. "2026-12-01T17:04:14".
 * @return {string} Formatted datetime, or an empty string.
 */
export function formatDateTime(gmt) {
	if (!gmt) {
		return '';
	}
	const utc = /(Z|[+-]\d{2}:?\d{2})$/.test(gmt) ? gmt : `${gmt}Z`;
	return dateI18n(getSettings().formats.datetime, utc);
}
