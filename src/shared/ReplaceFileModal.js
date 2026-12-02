/**
 * The one replace dialog, used by the block editor and the Media Library.
 *
 * Reads the attachment's revision summary (`smr_revisions`) from core-data —
 * the same getEntityRecord call the editor already makes — so it knows the
 * next version numbers and which settings apply without any localized data.
 */

import { __, sprintf } from '@wordpress/i18n';
import {
	Button,
	DropZone,
	FormFileUpload,
	Modal,
	Notice,
	RadioControl,
	Spinner,
	TextareaControl,
} from '@wordpress/components';
import { useState } from '@wordpress/element';
import { useSelect } from '@wordpress/data';
import { store as coreStore } from '@wordpress/core-data';
import { replaceFile } from './api';
import validateReplacementFile from './validate-file';

/**
 * Read the revision summary for an attachment.
 *
 * @param {number} attachmentId Attachment ID.
 * @return {{summary: Object|undefined, isResolving: boolean, record: Object|undefined}} Lookup state.
 */
export function useRevisionSummary(attachmentId) {
	return useSelect(
		select => {
			const store = select(coreStore);
			const record = attachmentId
				? store.getEntityRecord('postType', 'attachment', attachmentId)
				: undefined;
			return {
				record,
				summary: record?.smr_revisions ?? undefined,
				isResolving: attachmentId
					? !store.hasFinishedResolution('getEntityRecord', [
							'postType',
							'attachment',
							attachmentId,
						])
					: false,
			};
		},
		[attachmentId]
	);
}

/**
 * Replace-file modal.
 *
 * @param {Object}   props              Component props.
 * @param {number}   props.attachmentId Attachment being replaced.
 * @param {Function} props.onClose      Close without replacing.
 * @param {Function} props.onReplaced   Called with the REST response after a successful replace.
 * @return {Element} The modal.
 */
export default function ReplaceFileModal({ attachmentId, onClose, onReplaced }) {
	const { record, summary, isResolving } = useRevisionSummary(attachmentId);

	const [file, setFile] = useState(null);
	const [versionType, setVersionType] = useState(null);
	const [comment, setComment] = useState('');
	const [isSubmitting, setIsSubmitting] = useState(false);
	const [error, setError] = useState('');

	const revisionsEnabled = !!summary?.enabled;
	const requireComment = !!summary?.require_comment;
	const selectedVersion = versionType ?? summary?.default_version ?? 'minor';
	const isAtLimit =
		revisionsEnabled && summary.max_revisions > 0 && summary.count >= summary.max_revisions;
	// The server's required name: for a scaled image this is the original,
	// not the -scaled copy that media_details.file points to.
	const requiredFilename =
		summary?.required_filename || record?.media_details?.file?.split('/').pop() || '';

	// A new file makes the previous attempt's error irrelevant.
	const chooseFile = nextFile => {
		if (!nextFile) {
			return;
		}
		const problem = validateReplacementFile(nextFile, summary);
		// A rejected file is not kept, so the submit button stays disabled
		// until an acceptable one is chosen.
		setFile(problem ? null : nextFile);
		setError(problem);
	};

	const handleSubmit = async event => {
		event.preventDefault();
		if (!file || isSubmitting) {
			return;
		}
		if (requireComment && !comment.trim()) {
			setError(__('A replacement note is required.', 'smart-media-replacement'));
			return;
		}

		setIsSubmitting(true);
		setError('');
		try {
			const response = await replaceFile({
				attachmentId,
				file,
				versionType: revisionsEnabled ? selectedVersion : undefined,
				comment: comment.trim(),
			});
			onReplaced(response);
		} catch (e) {
			setError(e?.message || __('Error replacing file.', 'smart-media-replacement'));
			setIsSubmitting(false);
		}
	};

	let versionControl = null;
	if (revisionsEnabled && !summary.latest) {
		versionControl = (
			<p className="smr-muted">
				{sprintf(
					/* translators: %s: the version string that will be assigned, e.g. "1.0" */
					__('First revision will be saved as v%s.', 'smart-media-replacement'),
					summary.next_minor
				)}
			</p>
		);
	} else if (revisionsEnabled) {
		versionControl = (
			<RadioControl
				label={__('Version type', 'smart-media-replacement')}
				selected={selectedVersion}
				onChange={setVersionType}
				options={[
					{
						label: sprintf(
							/* translators: 1: current version, 2: next minor version */
							__('Minor (v%1$s → v%2$s)', 'smart-media-replacement'),
							summary.latest,
							summary.next_minor
						),
						value: 'minor',
					},
					{
						label: sprintf(
							/* translators: 1: current version, 2: next major version */
							__('Major (v%1$s → v%2$s)', 'smart-media-replacement'),
							summary.latest,
							summary.next_major
						),
						value: 'major',
					},
				]}
			/>
		);
	}

	return (
		<Modal
			title={__('Replace file', 'smart-media-replacement')}
			onRequestClose={onClose}
			isDismissible={!isSubmitting}
			shouldCloseOnClickOutside={!isSubmitting}
			shouldCloseOnEsc={!isSubmitting}
			size="medium"
			className="smr-replace-modal"
		>
			{isResolving && !record ? (
				<Spinner />
			) : (
				<form onSubmit={handleSubmit} className="smr-stack">
					{error && (
						<Notice status="error" isDismissible={false}>
							{error}
						</Notice>
					)}

					{isAtLimit && (
						<Notice status="warning" isDismissible={false}>
							{__(
								'This file has reached the maximum number of revisions. Replacing it will delete the oldest revision.',
								'smart-media-replacement'
							)}
						</Notice>
					)}

					<div className="smr-replace-modal__file">
						<DropZone
							onFilesDrop={files => chooseFile(files[0])}
							label={__('Drop the replacement file', 'smart-media-replacement')}
						/>
						<div className="smr-row smr-row--start">
							<FormFileUpload
								variant="secondary"
								__next40pxDefaultSize
								onChange={event => chooseFile(event.target.files?.[0])}
								disabled={isSubmitting}
							>
								{file
									? __('Choose a different file…', 'smart-media-replacement')
									: __('Choose file…', 'smart-media-replacement')}
							</FormFileUpload>
							{file && <strong>{file.name}</strong>}
						</div>
						{requiredFilename && (
							<p className="smr-muted smr-replace-modal__help">
								{sprintf(
									/* translators: %s: current file name */
									__(
										'The replacement must be named %s and keep the same file type and, for images, the same dimensions.',
										'smart-media-replacement'
									),
									requiredFilename
								)}
							</p>
						)}
					</div>

					{versionControl}

					{revisionsEnabled && (
						<TextareaControl
							__nextHasNoMarginBottom
							label={
								requireComment
									? __('Replacement note (required)', 'smart-media-replacement')
									: __('Replacement note', 'smart-media-replacement')
							}
							help={
								requireComment
									? undefined
									: __(
											'Optional. Describe what changed.',
											'smart-media-replacement'
										)
							}
							value={comment}
							onChange={setComment}
							rows={3}
							disabled={isSubmitting}
						/>
					)}

					<div className="smr-row smr-row--end">
						<Button
							variant="tertiary"
							onClick={onClose}
							disabled={isSubmitting}
							accessibleWhenDisabled
							__next40pxDefaultSize
						>
							{__('Cancel', 'smart-media-replacement')}
						</Button>
						<Button
							variant="primary"
							type="submit"
							isBusy={isSubmitting}
							disabled={!file || isSubmitting || (requireComment && !comment.trim())}
							accessibleWhenDisabled
							__next40pxDefaultSize
						>
							{isSubmitting
								? __('Replacing…', 'smart-media-replacement')
								: __('Replace file', 'smart-media-replacement')}
						</Button>
					</div>
				</form>
			)}
		</Modal>
	);
}
