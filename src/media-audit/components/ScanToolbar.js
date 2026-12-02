import { useState } from '@wordpress/element';
import { Button, Modal, ProgressBar } from '@wordpress/components';
import { __, sprintf } from '@wordpress/i18n';

/**
 * Scan and clear controls, rendered in the page header's actions area.
 *
 * @param {Object}   props         Component props.
 * @param {string}   props.status  Scan status: idle, scanning or complete.
 * @param {Function} props.onScan  Start a fresh scan.
 * @param {Function} props.onClear Clear the index.
 * @return {Element} The actions.
 */
export function ScanActions({ status, onScan, onClear }) {
	const [isConfirming, setIsConfirming] = useState(false);
	const isScanning = status === 'scanning';

	return (
		<>
			<Button
				variant="secondary"
				isDestructive
				onClick={() => setIsConfirming(true)}
				disabled={isScanning}
				accessibleWhenDisabled
				__next40pxDefaultSize
			>
				{__('Clear Index', 'smart-media-replacement')}
			</Button>
			<Button
				variant="primary"
				onClick={onScan}
				disabled={isScanning}
				accessibleWhenDisabled
				__next40pxDefaultSize
			>
				{__('Scan Now', 'smart-media-replacement')}
			</Button>

			{isConfirming && (
				<Modal
					title={__('Clear the media index', 'smart-media-replacement')}
					onRequestClose={() => setIsConfirming(false)}
					size="small"
				>
					<p>
						{__(
							'All scan data will be removed. Run a new scan to rebuild it. Your media files are not touched.',
							'smart-media-replacement'
						)}
					</p>
					<div className="smr-audit-modal-actions">
						<Button
							variant="tertiary"
							onClick={() => setIsConfirming(false)}
							__next40pxDefaultSize
						>
							{__('Cancel', 'smart-media-replacement')}
						</Button>
						<Button
							variant="primary"
							isDestructive
							__next40pxDefaultSize
							onClick={() => {
								setIsConfirming(false);
								onClear();
							}}
						>
							{__('Clear index', 'smart-media-replacement')}
						</Button>
					</div>
				</Modal>
			)}
		</>
	);
}

/**
 * Index status line, with core's ProgressBar while a scan runs.
 *
 * @param {Object} props          Component props.
 * @param {string} props.status   Scan status: idle, scanning or complete.
 * @param {number} props.progress Posts processed so far.
 * @param {number} props.total    Posts to process.
 * @return {Element} The status line.
 */
export function ScanStatus({ status, progress, total }) {
	if (status === 'scanning') {
		const pct = total > 0 ? Math.round((progress / total) * 100) : 0;
		const label = sprintf(
			/* translators: 1: processed count, 2: total count */
			__('Scanning… %1$d / %2$d posts', 'smart-media-replacement'),
			progress,
			total
		);
		return (
			<div className="smr-audit-scan-status smr-audit-progress">
				{/* Indeterminate until the first batch reports a total. */}
				<ProgressBar value={total > 0 ? pct : undefined} aria-label={label} />
				<span className="smr-audit-progress-label">{label}</span>
			</div>
		);
	}

	return (
		<p className="smr-audit-scan-status">
			{status === 'complete'
				? __('Index is up to date.', 'smart-media-replacement')
				: __('Index has not been built yet.', 'smart-media-replacement')}
		</p>
	);
}
