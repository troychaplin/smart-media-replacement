/**
 * Media Library integration: the Replace and Revisions controls on the
 * attachment edit screen and in the list view's row actions.
 *
 * PHP renders plain buttons/links carrying `data-attachment-id` (and
 * `data-revisions-enabled` on Replace). One React root, mounted once per
 * page, listens for clicks on them and opens the shared modals. Delegating
 * at the document means rows added later need no re-binding.
 */

import { __ } from '@wordpress/i18n';
import { createRoot, useEffect, useState } from '@wordpress/element';
import { SnackbarList } from '@wordpress/components';
import { useDispatch, useSelect } from '@wordpress/data';
import { store as noticesStore } from '@wordpress/notices';
import domReady from '@wordpress/dom-ready';
import ReplaceFileModal from '../shared/ReplaceFileModal';
import RevisionHistoryModal from '../shared/RevisionHistoryModal';
import replaceDirectly from '../shared/replace-directly';
import '../shared/components.scss';

const REPLACE_SELECTOR = '.smart-media-replacement-button';
const REVISIONS_SELECTOR = '.smr-view-revisions-btn';

/**
 * Reload so list-table thumbnails, file sizes and the attachment preview,
 * all server-rendered, show the new file.
 */
function reloadPage() {
	window.location.reload();
}

/**
 * Replace without a dialog (no revision will be created). The picker opens
 * straight from the click; the control is shown as busy while uploading.
 *
 * @param {number}      attachmentId Attachment ID.
 * @param {HTMLElement} trigger      The clicked control.
 * @param {Function}    onError      Reports a failure.
 */
async function replaceFromControl(attachmentId, trigger, onError) {
	const label = trigger.textContent;
	try {
		const response = await replaceDirectly(attachmentId, () => {
			trigger.setAttribute('aria-disabled', 'true');
			trigger.textContent = __('Replacing…', 'smart-media-replacement');
		});
		if (response) {
			reloadPage();
		}
	} catch (e) {
		trigger.removeAttribute('aria-disabled');
		trigger.textContent = label;
		onError(e?.message || __('Error replacing file.', 'smart-media-replacement'));
	}
}

function MediaLibraryIntegration() {
	const [dialog, setDialog] = useState(null);
	const { createErrorNotice, removeNotice } = useDispatch(noticesStore);
	const notices = useSelect(
		select =>
			select(noticesStore)
				.getNotices()
				.filter(notice => notice.type === 'snackbar'),
		[]
	);

	useEffect(() => {
		const onError = message => createErrorNotice(message, { type: 'snackbar' });

		const onClick = event => {
			const replace = event.target.closest(REPLACE_SELECTOR);
			const revisions = !replace && event.target.closest(REVISIONS_SELECTOR);
			const trigger = replace || revisions;
			if (!trigger) {
				return;
			}

			event.preventDefault();
			const attachmentId = parseInt(trigger.dataset.attachmentId, 10);
			if (!attachmentId || trigger.getAttribute('aria-disabled') === 'true') {
				return;
			}

			if (revisions) {
				setDialog({ type: 'revisions', attachmentId });
			} else if (trigger.dataset.revisionsEnabled === '1') {
				setDialog({ type: 'replace', attachmentId });
			} else {
				// Synchronous from the click: the file dialog needs user activation.
				replaceFromControl(attachmentId, trigger, onError);
			}
		};

		document.addEventListener('click', onClick);
		return () => document.removeEventListener('click', onClick);
	}, [createErrorNotice]);

	const close = () => setDialog(null);

	return (
		<>
			{dialog?.type === 'replace' && (
				<ReplaceFileModal
					attachmentId={dialog.attachmentId}
					onClose={close}
					onReplaced={reloadPage}
				/>
			)}
			{dialog?.type === 'revisions' && (
				<RevisionHistoryModal
					attachmentId={dialog.attachmentId}
					onClose={close}
					// Leave the success notice up briefly before the reload.
					onRestored={() => setTimeout(reloadPage, 1200)}
				/>
			)}
			<SnackbarList className="smr-snackbars" notices={notices} onRemove={removeNotice} />
		</>
	);
}

domReady(() => {
	const container = document.createElement('div');
	container.id = 'smr-media-library-root';
	document.body.appendChild(container);
	createRoot(container).render(<MediaLibraryIntegration />);
});
