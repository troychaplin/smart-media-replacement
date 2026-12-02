/**
 * Revision history dialog: the live file, every stored revision, downloads
 * and restore.
 *
 * Built from stable @wordpress/components only (the project lints against
 * __experimental APIs), so layout is plain markup styled in components.scss.
 */

import { __, _n, sprintf } from '@wordpress/i18n';
import { Button, Modal, Notice, Spinner } from '@wordpress/components';
import { useEffect, useState } from '@wordpress/element';
import { getRevisions, restoreRevision } from './api';
import { formatDateTime, formatFileSize } from './format';

/**
 * A replacement note, shown under the version it describes.
 *
 * @param {Object} props      Component props.
 * @param {string} props.note Note text.
 * @return {Element|null} The note.
 */
function ReplacementNote({ note }) {
	if (!note) {
		return null;
	}
	return (
		<p className="smr-revisions__note">
			<strong>{__('Replacement note:', 'smart-media-replacement')}</strong> <em>{note}</em>
		</p>
	);
}

/**
 * Confirmation step for a restore, matching the audit screen's delete
 * confirmation (a Modal with explicit buttons).
 *
 * @param {Object}   props           Component props.
 * @param {Object}   props.revision  Revision to restore.
 * @param {Function} props.onConfirm Proceed.
 * @param {Function} props.onCancel  Back out.
 * @return {Element} The modal.
 */
function ConfirmRestore({ revision, onConfirm, onCancel }) {
	return (
		<Modal
			title={sprintf(
				/* translators: %s: version, e.g. "1.2" */
				__('Restore v%s?', 'smart-media-replacement'),
				revision.version
			)}
			onRequestClose={onCancel}
			size="small"
		>
			<p>
				{__(
					'The current file is saved as a new revision first, so nothing is lost.',
					'smart-media-replacement'
				)}
			</p>
			<div className="smr-row smr-row--end">
				<Button variant="tertiary" onClick={onCancel} __next40pxDefaultSize>
					{__('Cancel', 'smart-media-replacement')}
				</Button>
				<Button variant="primary" onClick={onConfirm} __next40pxDefaultSize>
					{__('Restore', 'smart-media-replacement')}
				</Button>
			</div>
		</Modal>
	);
}

/**
 * Revision history modal.
 *
 * @param {Object}   props              Component props.
 * @param {number}   props.attachmentId Attachment whose history to show.
 * @param {Function} props.onClose      Close the modal.
 * @param {Function} props.onRestored   Called with the REST response after a restore.
 * @return {Element} The modal.
 */
export default function RevisionHistoryModal({ attachmentId, onClose, onRestored }) {
	const [history, setHistory] = useState(null);
	const [loadError, setLoadError] = useState('');
	const [confirming, setConfirming] = useState(null);
	const [restoringId, setRestoringId] = useState(null);
	const [notice, setNotice] = useState(null);

	useEffect(() => {
		let cancelled = false;
		getRevisions(attachmentId)
			.then(data => !cancelled && setHistory(data))
			.catch(
				e =>
					!cancelled &&
					setLoadError(
						e?.message || __('Error loading revisions.', 'smart-media-replacement')
					)
			);
		return () => {
			cancelled = true;
		};
	}, [attachmentId]);

	const handleRestore = async revision => {
		setConfirming(null);
		setRestoringId(revision.id);
		setNotice(null);
		try {
			const response = await restoreRevision(
				revision.id,
				sprintf(
					/* translators: %s: version being restored, e.g. "1.2" */
					__('Restored from v%s', 'smart-media-replacement'),
					revision.version
				)
			);
			setNotice({
				status: 'success',
				message: sprintf(
					/* translators: %s: the version that was restored, e.g. "1.2" */
					__('Revision v%s restored.', 'smart-media-replacement'),
					revision.version
				),
			});
			onRestored(response);
		} catch (e) {
			setNotice({
				status: 'error',
				message: e?.message || __('Error restoring revision.', 'smart-media-replacement'),
			});
			setRestoringId(null);
		}
	};

	const isRestoring = restoringId !== null;
	const revisions = history?.revisions || [];
	const current = history?.current_file;

	// Notes are stored on the retired snapshot, but they describe the file
	// that took over in that event. So each note is shown one row up: the
	// newest note on the current file, and each older revision's note on the
	// revision above it. The oldest revision is the original upload, which no
	// replacement introduced, so it has no note.
	const noteFor = index => (index + 1 < revisions.length ? revisions[index + 1].comment : '');

	let content;
	if (loadError) {
		content = (
			<Notice status="error" isDismissible={false}>
				{loadError}
			</Notice>
		);
	} else if (!history) {
		content = (
			<div className="smr-row smr-row--center">
				<Spinner />
			</div>
		);
	} else {
		content = (
			<div className="smr-stack smr-stack--loose">
				{notice && (
					<Notice status={notice.status} isDismissible={false}>
						{notice.message}
					</Notice>
				)}

				{current && (
					<div className="smr-revisions__current smr-revisions__entry">
						<div className="smr-revisions__details">
							<div className="smr-row smr-row--start">
								<strong>{__('Current file', 'smart-media-replacement')}</strong>
								<span className="smr-revisions__badge">
									{__('Live', 'smart-media-replacement')}
								</span>
							</div>
							<p className="smr-muted">
								{current.filename} · {formatFileSize(current.file_size)}
							</p>
							{current.active_since_gmt && (
								<p className="smr-muted">
									{sprintf(
										/* translators: %s: date and time the current file took its place */
										__('Active since %s', 'smart-media-replacement'),
										formatDateTime(current.active_since_gmt)
									)}
								</p>
							)}
							<ReplacementNote note={revisions[0]?.comment} />
						</div>
						<div className="smr-revisions__actions">
							<Button
								variant="secondary"
								size="compact"
								href={current.url}
								download={current.filename}
								target="_blank"
								rel="noopener noreferrer"
							>
								{__('Download', 'smart-media-replacement')}
							</Button>
						</div>
					</div>
				)}

				{revisions.length === 0 ? (
					<p className="smr-muted smr-revisions__empty">
						{__(
							'No replacement history yet. Each time you replace this file, the previous version is preserved here.',
							'smart-media-replacement'
						)}
					</p>
				) : (
					<section className="smr-stack" aria-labelledby="smr-revisions-heading">
						<div className="smr-revisions__header">
							<h3 id="smr-revisions-heading">
								{__('Replacement history', 'smart-media-replacement')}
							</h3>
							<div className="smr-row smr-row--end">
								<span className="smr-muted">
									{sprintf(
										/* translators: 1: number of revisions, 2: total storage, e.g. "1.2 MB" */
										_n(
											'%1$d revision · %2$s',
											'%1$d revisions · %2$s',
											history.count,
											'smart-media-replacement'
										),
										history.count,
										formatFileSize(history.total_storage)
									)}
								</span>
								{history.download_all_url && (
									<Button
										variant="secondary"
										size="compact"
										href={history.download_all_url}
									>
										{__('Download all', 'smart-media-replacement')}
									</Button>
								)}
							</div>
						</div>

						<ul className="smr-revisions__list">
							{revisions.map((revision, index) => (
								<li key={revision.id} className="smr-revisions__entry">
									<div className="smr-revisions__details">
										<strong>
											{sprintf(
												/* translators: %s: version, e.g. "1.2" */
												__('v%s', 'smart-media-replacement'),
												revision.version
											)}
										</strong>
										<p className="smr-muted">
											{[
												formatDateTime(revision.date_gmt),
												revision.author_name ||
													__('Unknown', 'smart-media-replacement'),
												formatFileSize(revision.file_size),
											].join(' · ')}
										</p>
										<ReplacementNote note={noteFor(index)} />
									</div>
									<div className="smr-revisions__actions">
										<Button
											variant="secondary"
											size="compact"
											href={revision.download_url}
										>
											{__('Download', 'smart-media-replacement')}
										</Button>
										<Button
											variant="secondary"
											size="compact"
											onClick={() => setConfirming(revision)}
											isBusy={restoringId === revision.id}
											disabled={isRestoring}
											accessibleWhenDisabled
										>
											{__('Restore', 'smart-media-replacement')}
										</Button>
									</div>
								</li>
							))}
						</ul>
					</section>
				)}
			</div>
		);
	}

	return (
		<Modal
			title={__('Revision history', 'smart-media-replacement')}
			onRequestClose={onClose}
			isDismissible={!isRestoring}
			shouldCloseOnClickOutside={!isRestoring}
			shouldCloseOnEsc={!isRestoring}
			size="large"
			className="smr-revisions"
		>
			{content}
			{/*
			 * Rendered inside the history modal, not beside it: Modal tracks
			 * nesting, so the outer one stays open while this one has focus.
			 * As a sibling, the outer modal saw focus leave and closed both.
			 */}
			{confirming && (
				<ConfirmRestore
					revision={confirming}
					onConfirm={() => handleRestore(confirming)}
					onCancel={() => setConfirming(null)}
				/>
			)}
		</Modal>
	);
}
