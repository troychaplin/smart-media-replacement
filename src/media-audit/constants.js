import { __ } from '@wordpress/i18n';

/**
 * Where a reference to an attachment was found. Shared by the Location filter
 * and the "Used in" popover so both show the same translated labels.
 */
export const REFERENCE_TYPES = [
	{ value: 'block', label: __('Block', 'smart-media-replacement') },
	{ value: 'featured_image', label: __('Featured Image', 'smart-media-replacement') },
	{ value: 'classic', label: __('Content', 'smart-media-replacement') },
	{ value: 'postmeta', label: __('Post Meta', 'smart-media-replacement') },
];

/**
 * Translated label for a reference type, falling back to the raw value for a
 * type added on the server but not yet known here.
 *
 * @param {string} value Reference type.
 * @return {string} Label.
 */
export function getReferenceTypeLabel(value) {
	return REFERENCE_TYPES.find(type => type.value === value)?.label || value;
}
