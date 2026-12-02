/**
 * Block editor integration for Smart Media Replacement.
 *
 * Hooks into Gutenberg's MediaReplaceFlow component (the dropdown behind every
 * block's "Replace" toolbar button) and adds an "Update existing file" menu
 * item. Unlike core's options — which all swap to a different attachment —
 * ours updates the file content of the SAME attachment, preserving its URL.
 *
 * Integration mechanics:
 *
 *   - `editor.MediaReplaceFlow` is wrapped via the @wordpress/hooks filter.
 *   - The wrapped component injects an extra `<MenuItem>` via MediaReplaceFlow's
 *     official `children` slot (see media-replace-flow/index.tsx in Gutenberg,
 *     where children are rendered between native options and "Reset").
 *   - We deliberately do NOT call `onSelect()` on success — that callback is
 *     meant for "this is a different attachment" semantics. Our attachment's
 *     identity (id, url) is unchanged; only the bytes and metadata change.
 *   - The replace dialog and REST calls are shared with the Media Library
 *     (src/shared). After a replace, the updated record from the response is
 *     handed to core-data so subscribed blocks re-render.
 */

import { addFilter } from '@wordpress/hooks';
import { __ } from '@wordpress/i18n';
import { MenuItem } from '@wordpress/components';
import { useState, Fragment } from '@wordpress/element';
import { dispatch } from '@wordpress/data';
import { store as noticesStore } from '@wordpress/notices';
import { speak } from '@wordpress/a11y';
import ReplaceFileModal, { useRevisionSummary } from './shared/ReplaceFileModal';
import replaceDirectly from './shared/replace-directly';
import refreshAttachment from './shared/refresh';
import './shared/components.scss';

const FILTER_NAMESPACE = 'smart-media-replacement/update-existing-file';

/**
 * Report a successful replace and refresh every view of the attachment.
 *
 * @param {number} attachmentId Attachment ID.
 * @param {Object} response     REST response from the replace route.
 */
function handleReplaced(attachmentId, response) {
	refreshAttachment(attachmentId, response?.attachment);
	const message = __('File updated.', 'smart-media-replacement');
	speak(message);
	dispatch(noticesStore).createSuccessNotice(message, { type: 'snackbar' });
}

/**
 * Replace without a dialog, when no revision metadata is collected.
 *
 * @param {number} attachmentId Attachment ID.
 */
async function replaceFromMenu(attachmentId) {
	try {
		const response = await replaceDirectly(attachmentId);
		if (response) {
			handleReplaced(attachmentId, response);
		}
	} catch (e) {
		dispatch(noticesStore).createErrorNotice(
			e?.message || __('Error replacing file.', 'smart-media-replacement'),
			{ type: 'snackbar' }
		);
	}
}

/**
 * The MenuItem rendered inside MediaReplaceFlow's dropdown.
 *
 * @param {Object}   props         Component props from MediaReplaceFlow.
 * @param {number}   props.mediaId The attachment ID being replaced.
 * @param {Function} props.onClose Closes the MediaReplaceFlow dropdown.
 * @return {Element|null} The MenuItem and (conditionally) the modal.
 */
function UpdateExistingFileMenuItem({ mediaId, onClose }) {
	const [isModalOpen, setModalOpen] = useState(false);
	const { summary } = useRevisionSummary(mediaId);

	// No attachment to operate on (e.g. the block has a URL but no media record).
	if (!mediaId) {
		return null;
	}

	const handleClick = () => {
		// While the summary is still loading, open the dialog: it shows a
		// spinner and then the right controls.
		if (summary && !summary.enabled) {
			onClose();
			replaceFromMenu(mediaId);
			return;
		}
		// onClose() is not called here: the modal is rendered inside the
		// dropdown's tree, so closing it now would unmount the modal too.
		setModalOpen(true);
	};

	return (
		<Fragment>
			<MenuItem onClick={handleClick}>
				{__('Update existing file', 'smart-media-replacement')}
			</MenuItem>
			{isModalOpen && (
				<ReplaceFileModal
					attachmentId={mediaId}
					onClose={() => {
						setModalOpen(false);
						onClose();
					}}
					onReplaced={response => {
						handleReplaced(mediaId, response);
						setModalOpen(false);
						onClose();
					}}
				/>
			)}
		</Fragment>
	);
}

/**
 * Filter wrapper that injects our MenuItem into MediaReplaceFlow via the
 * official `children` slot. Preserves any block-supplied children — some
 * blocks pass their own (e.g. URL input forms) so we render those first
 * and append ours.
 *
 * @param {Function} OriginalMediaReplaceFlow The component being filtered.
 * @return {Function} Wrapped component.
 */
function withUpdateExistingFile(OriginalMediaReplaceFlow) {
	return function MediaReplaceFlowWithUpdate(props) {
		const blockChildren = props.children;
		return (
			<OriginalMediaReplaceFlow {...props}>
				{slotProps => (
					<Fragment>
						{typeof blockChildren === 'function'
							? blockChildren(slotProps)
							: blockChildren}
						<UpdateExistingFileMenuItem
							mediaId={props.mediaId}
							onClose={slotProps.onClose}
						/>
					</Fragment>
				)}
			</OriginalMediaReplaceFlow>
		);
	};
}

addFilter('editor.MediaReplaceFlow', FILTER_NAMESPACE, withUpdateExistingFile);
