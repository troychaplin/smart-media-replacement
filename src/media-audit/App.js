import { useState, useMemo, useCallback } from '@wordpress/element';
import { DataViews } from '@wordpress/dataviews';
import { useView } from '@wordpress/views';
import { Page } from '@wordpress/admin-ui';
import { dateAddedField, filesizeField, mediaThumbnailField } from '@wordpress/media-fields';
import { __, _n, sprintf } from '@wordpress/i18n';
import { useDispatch } from '@wordpress/data';
import apiFetch from '@wordpress/api-fetch';
import { speak } from '@wordpress/a11y';
import { store as noticesStore } from '@wordpress/notices';
import { trash, check, closeSmall, pencil, seen, download } from '@wordpress/icons';
import { ScanActions, ScanStatus } from './components/ScanToolbar';
import UsedInCell from './components/UsedInCell';
import MarkedBar from './components/MarkedBar';
import DeleteConfirmModal from './components/DeleteConfirmModal';
import AuditNotices from './components/AuditNotices';
import useMediaAudit from './hooks/useMediaAudit';
import useScanProgress, { INDEX_ROUTE } from './hooks/useScanProgress';
import useMarkActions from './hooks/useMarkActions';
import { REFERENCE_TYPES } from './constants';
import { getTitle } from './utils';
import './styles.scss';

const DEFAULT_VIEW = {
	type: 'table',
	filters: [],
	perPage: 20,
	sort: { field: 'date', direction: 'desc' },
	// The title and media fields are deliberately absent: the layouts render
	// the designated title/media fields as their own primary column, so listing
	// them here as well renders each of them twice.
	fields: ['media_type', 'usage', 'filesize', 'alt_text', 'marked_for_deletion', 'date'],
	titleField: 'title',
	mediaField: 'media_thumbnail',
};

const DEFAULT_LAYOUTS = { table: {}, grid: {} };

const FIRST_PAGE = { page: 1, search: '' };

export default function App() {
	// Page and search are per-visit; everything else about the view (layout,
	// columns, sort, filters, page size) is saved per user in the
	// `core/views` preferences scope, as core's DataViews screens do.
	const [queryParams, setQueryParams] = useState(FIRST_PAGE);
	const { view, updateView, isModified, resetToDefault } = useView({
		kind: 'root',
		name: 'smr-audit-media',
		slug: 'all',
		defaultView: DEFAULT_VIEW,
		defaultLayouts: DEFAULT_LAYOUTS,
		queryParams,
		onChangeQueryParams: setQueryParams,
	});

	const [selection, setSelection] = useState([]);
	const [scanVersion, setScanVersion] = useState(0);
	const [isBusy, setIsBusy] = useState(false);
	const [indexBuilt, setIndexBuilt] = useState(() => window.smrAuditData?.indexBuilt ?? false);

	const { items, totalItems, markedTotal, isLoading } = useMediaAudit(view, scanVersion);
	const { status, progress, total, startScan, resetToIdle } = useScanProgress({
		onComplete: () => {
			setIndexBuilt(true);
			setScanVersion(v => v + 1);
			speak(__('Scan complete. The media index is up to date.', 'smart-media-replacement'));
		},
	});

	const refresh = useCallback(() => setScanVersion(v => v + 1), []);
	const { setMarked, markAllMatching, deleteItems, deleteMarked } = useMarkActions(refresh);

	const { createSuccessNotice, createErrorNotice } = useDispatch(noticesStore);

	const notice = useCallback(
		message => createSuccessNotice(message, { type: 'snackbar' }),
		[createSuccessNotice]
	);

	/**
	 * Run a queue operation with the busy flag and a single error notice.
	 *
	 * @param {Function} operation Async operation returning a message to show.
	 */
	const run = useCallback(
		async operation => {
			setIsBusy(true);
			try {
				const message = await operation();
				if (message) {
					notice(message);
				}
			} catch (error) {
				createErrorNotice(
					error?.message ||
						__('The operation could not be completed.', 'smart-media-replacement'),
					{ type: 'snackbar' }
				);
			} finally {
				setIsBusy(false);
			}
		},
		[notice, createErrorNotice]
	);

	const handleClear = useCallback(
		() =>
			run(async () => {
				await apiFetch({ path: INDEX_ROUTE, method: 'DELETE' });
				setIndexBuilt(false);
				resetToIdle();
				setScanVersion(v => v + 1);
				return __('Index cleared.', 'smart-media-replacement');
			}),
		[run, resetToIdle]
	);

	/**
	 * Report the outcome of a delete, including what the server refused.
	 *
	 * @param {Object} result Response with deleted and skipped arrays.
	 * @return {string} Message for the snackbar.
	 */
	const describeDelete = useCallback(result => {
		const deleted = result.deleted?.length || 0;
		const inUse = (result.skipped || []).filter(entry => entry.reason === 'in_use').length;
		const otherwiseSkipped = (result.skipped?.length || 0) - inUse;

		const parts = [
			sprintf(
				/* translators: %d: number of files */
				_n('%d file deleted.', '%d files deleted.', deleted, 'smart-media-replacement'),
				deleted
			),
		];

		if (inUse) {
			parts.push(
				sprintf(
					/* translators: %d: number of files */
					_n(
						'%d file was skipped because it is still in use.',
						'%d files were skipped because they are still in use.',
						inUse,
						'smart-media-replacement'
					),
					inUse
				)
			);
		}

		if (otherwiseSkipped > 0) {
			parts.push(
				sprintf(
					/* translators: %d: number of files */
					_n(
						'%d file could not be deleted.',
						'%d files could not be deleted.',
						otherwiseSkipped,
						'smart-media-replacement'
					),
					otherwiseSkipped
				)
			);
		}

		return parts.join(' ');
	}, []);

	const handleDelete = useCallback(
		items_ =>
			run(async () => {
				const result = await deleteItems(items_);
				setSelection([]);
				return describeDelete(result);
			}),
		[run, deleteItems, describeDelete]
	);

	const handleMark = useCallback(
		(items_, marked) =>
			run(async () => {
				const result = await setMarked(items_, marked);
				setSelection([]);
				return marked
					? sprintf(
							/* translators: %d: number of files */
							_n(
								'%d file marked for deletion.',
								'%d files marked for deletion.',
								result.count,
								'smart-media-replacement'
							),
							result.count
						)
					: sprintf(
							/* translators: %d: number of files */
							_n(
								'%d file unmarked.',
								'%d files unmarked.',
								result.count,
								'smart-media-replacement'
							),
							result.count
						);
			}),
		[run, setMarked]
	);

	const handleMarkMatching = useCallback(
		() =>
			run(async () => {
				const result = await markAllMatching(view, true);
				if (result.capped) {
					return sprintf(
						/* translators: 1: number marked, 2: total matching */
						__(
							'%1$d of %2$d matching files marked. Narrow the filters and repeat to mark the rest.',
							'smart-media-replacement'
						),
						result.count,
						result.total
					);
				}
				return sprintf(
					/* translators: %d: number of files */
					_n(
						'%d file marked for deletion.',
						'%d files marked for deletion.',
						result.count,
						'smart-media-replacement'
					),
					result.count
				);
			}),
		[run, markAllMatching, view]
	);

	const handleClearMarks = useCallback(
		() =>
			run(async () => {
				// Scope to the marked rows rather than the whole library: an
				// unfiltered unmark would walk every attachment to clear a flag
				// that only a handful of them have.
				const result = await markAllMatching(
					{
						...view,
						search: '',
						filters: [{ field: 'marked', operator: 'is', value: 'marked' }],
					},
					false
				);
				return sprintf(
					/* translators: %d: number of files */
					_n(
						'%d mark cleared.',
						'%d marks cleared.',
						result.count,
						'smart-media-replacement'
					),
					result.count
				);
			}),
		[run, markAllMatching, view]
	);

	const handleDeleteMarked = useCallback(
		() =>
			run(async () => {
				const result = await deleteMarked();
				setSelection([]);
				return describeDelete(result);
			}),
		[run, deleteMarked, describeDelete]
	);

	/** Toggle the list between the review queue and everything. */
	const handleReview = useCallback(() => {
		const isReviewing = view.filters?.some(f => f.field === 'marked');
		updateView({
			...view,
			page: 1,
			filters: isReviewing
				? view.filters.filter(f => f.field !== 'marked')
				: [...(view.filters || []), { field: 'marked', operator: 'is', value: 'marked' }],
		});
	}, [view, updateView]);

	const fields = useMemo(
		() => [
			// Core's thumbnail field (@wordpress/media-fields): picks the
			// smallest generated size that fits the layout, with a file-type
			// icon for non-images.
			{ ...mediaThumbnailField, enableHiding: false },
			{
				id: 'title',
				label: __('File Name', 'smart-media-replacement'),
				type: 'text',
				enableSorting: true,
				enableHiding: false,
				enableGlobalSearch: true,
				// Filtering is server-side and the endpoint accepts no title
				// filter, so keep this out of the "Add filter" menu that the
				// text field type would otherwise put it in.
				filterBy: false,
				getValue: ({ item }) => getTitle(item),
			},
			{
				id: 'reference_type',
				label: __('Location', 'smart-media-replacement'),
				enableSorting: false,
				// Filter-only: no render and no matching property on the item,
				// so it must never be toggled on as a column.
				enableHiding: false,
				enableGlobalSearch: false,
				elements: REFERENCE_TYPES,
				filterBy: { isPrimary: true, operators: ['is'] },
			},
			{
				id: 'media_type',
				label: __('Type', 'smart-media-replacement'),
				enableSorting: false,
				elements: [
					{ value: 'Image', label: __('Image', 'smart-media-replacement') },
					{ value: 'Video', label: __('Video', 'smart-media-replacement') },
					{ value: 'Audio', label: __('Audio', 'smart-media-replacement') },
					{ value: 'Document', label: __('Document', 'smart-media-replacement') },
				],
				filterBy: { isPrimary: true, operators: ['is'] },
			},
			{
				id: 'usage',
				label: __('Used In', 'smart-media-replacement'),
				type: 'integer',
				enableSorting: true,
				enableGlobalSearch: false,
				// The used/unused choice is a separate filter-only field: this
				// column's value is a count, and mixing the two on one field
				// makes getValue disagree with the filter's elements.
				filterBy: false,
				getValue: ({ item }) => item.usage_count,
				render: ({ item }) => <UsedInCell item={item} indexBuilt={indexBuilt} />,
			},
			{
				// Filter-only companion to the "Used In" column.
				id: 'usage_filter',
				label: __('Usage', 'smart-media-replacement'),
				enableSorting: false,
				enableHiding: false,
				enableGlobalSearch: false,
				elements: [
					{ value: 'used', label: __('Used', 'smart-media-replacement') },
					{ value: 'unused', label: __('Unused', 'smart-media-replacement') },
				],
				filterBy: { isPrimary: true, operators: ['is'] },
			},
			// Core's file size field, sortable here because the endpoint can
			// order by size (useMediaAudit maps `filesize` to its order key).
			{ ...filesizeField, enableSorting: true },
			{
				id: 'alt_text',
				label: __('Alt Text', 'smart-media-replacement'),
				enableSorting: false,
				enableHiding: false,
				enableGlobalSearch: false,
				filterBy: false,
				render: ({ item }) => {
					if (item.media_type !== 'Image') {
						return null;
					}
					// Every image gets a label. A used image is judged by its
					// embeds (what visitors see): the scan flags any embed without
					// alt text. An unused image has no embeds, so it is judged by
					// the alt text stored on the attachment.
					const hasAlt =
						item.usage_count > 0 ? !item.content_alt_missing : !!item.alt_text;
					return hasAlt ? (
						<span className="smr-audit-has-alt">
							{__('Has alt', 'smart-media-replacement')}
						</span>
					) : (
						<span className="smr-audit-no-alt">
							{__('No alt', 'smart-media-replacement')}
						</span>
					);
				},
			},
			{
				// The column and the filter below share the "For Review" name;
				// the badge is the column's value for files in the review queue.
				id: 'marked_for_deletion',
				label: __('For Review', 'smart-media-replacement'),
				enableSorting: false,
				enableGlobalSearch: false,
				filterBy: false,
				render: ({ item }) =>
					item.marked_for_deletion ? (
						<span className="smr-audit-marked-badge">
							{__('Marked', 'smart-media-replacement')}
						</span>
					) : null,
			},
			{
				// Filter-only field: no column, no render. Labels drive the chip
				// order (DataViews sorts primary filters alphabetically), so the
				// chips read: For Review → Location → Type → Usage → Without Alt.
				id: 'marked',
				label: __('For Review', 'smart-media-replacement'),
				enableSorting: false,
				enableHiding: false,
				enableGlobalSearch: false,
				elements: [
					{ value: 'marked', label: __('Marked', 'smart-media-replacement') },
					{ value: 'unmarked', label: __('Not marked', 'smart-media-replacement') },
				],
				filterBy: { isPrimary: true, operators: ['is'] },
			},
			{
				id: 'missing_alt',
				label: __('Without Alt', 'smart-media-replacement'),
				enableSorting: false,
				enableHiding: false,
				enableGlobalSearch: false,
				elements: [{ value: 'missing', label: __('Missing', 'smart-media-replacement') }],
				filterBy: { isPrimary: true, operators: ['is'] },
			},
			// Core's date-added field. Its before/after filters are turned off:
			// filtering is server-side and the endpoint has no date filter.
			{ ...dateAddedField, enableSorting: true, filterBy: false },
		],
		[indexBuilt]
	);

	const actions = useMemo(
		() => [
			{
				id: 'edit',
				label: __('Edit', 'smart-media-replacement'),
				icon: pencil,
				isPrimary: true,
				callback: ([item]) => window.location.assign(item.edit_url),
			},
			{
				id: 'view',
				label: __('View file', 'smart-media-replacement'),
				icon: seen,
				callback: ([item]) => window.open(item.source_url, '_blank', 'noopener'),
			},
			{
				id: 'download',
				label: __('Download file', 'smart-media-replacement'),
				icon: download,
				callback: ([item]) => {
					const link = document.createElement('a');
					link.href = item.source_url;
					link.download = '';
					link.click();
				},
			},
			{
				id: 'mark',
				label: __('Mark for deletion', 'smart-media-replacement'),
				icon: check,
				supportsBulk: true,
				isEligible: item => !item.marked_for_deletion,
				// DataViews (still in 17.2) hands a bulk callback every selected
				// item, not just the ones eligible for this action, so re-apply
				// the rule here.
				callback: items_ =>
					handleMark(
						items_.filter(item => !item.marked_for_deletion),
						true
					),
			},
			{
				id: 'unmark',
				label: __('Remove mark', 'smart-media-replacement'),
				icon: closeSmall,
				supportsBulk: true,
				isEligible: item => !!item.marked_for_deletion,
				callback: items_ =>
					handleMark(
						items_.filter(item => item.marked_for_deletion),
						false
					),
			},
			{
				id: 'delete',
				label: __('Delete permanently', 'smart-media-replacement'),
				icon: trash,
				supportsBulk: true,
				isEligible: item => item.usage_count === 0,
				modalHeader: __('Delete permanently', 'smart-media-replacement'),
				modalFocusOnMount: 'firstContentElement',
				RenderModal: ({ items: modalItems, closeModal, onActionPerformed }) => (
					<DeleteConfirmModal
						items={modalItems.filter(item => item.usage_count === 0)}
						closeModal={closeModal}
						onActionPerformed={onActionPerformed}
						onDelete={handleDelete}
					/>
				),
			},
		],
		[handleMark, handleDelete]
	);

	const paginationInfo = useMemo(
		() => ({
			totalItems,
			totalPages: Math.ceil(totalItems / view.perPage),
		}),
		[totalItems, view.perPage]
	);

	const isFiltered = !!(view.search || view.filters?.length);
	const isReviewing = !!view.filters?.some(f => f.field === 'marked');

	const empty = useMemo(() => {
		if (!indexBuilt) {
			return (
				<p>
					{__(
						'The media index has not been built yet. Run a scan to see which files are in use.',
						'smart-media-replacement'
					)}
				</p>
			);
		}
		return (
			<p>
				{isFiltered
					? __('No files match these filters.', 'smart-media-replacement')
					: __('No media found.', 'smart-media-replacement')}
			</p>
		);
	}, [indexBuilt, isFiltered]);

	const handleReset = () => {
		resetToDefault();
		setQueryParams(FIRST_PAGE);
	};

	return (
		<Page
			title={__('Media Audit', 'smart-media-replacement')}
			subTitle={<ScanStatus status={status} progress={progress} total={total} />}
			actions={<ScanActions status={status} onScan={startScan} onClear={handleClear} />}
			showSidebarToggle={false}
			className="smr-audit-app"
		>
			<MarkedBar
				markedTotal={markedTotal}
				matchCount={totalItems}
				isFiltered={isFiltered}
				isReviewing={isReviewing}
				isBusy={isBusy}
				onReview={handleReview}
				onMarkMatching={handleMarkMatching}
				onClearMarks={handleClearMarks}
				onDeleteMarked={handleDeleteMarked}
			/>
			<DataViews
				data={items}
				fields={fields}
				view={view}
				onChangeView={updateView}
				getItemId={item => String(item.id)}
				selection={selection}
				onChangeSelection={setSelection}
				paginationInfo={paginationInfo}
				actions={actions}
				defaultLayouts={DEFAULT_LAYOUTS}
				isLoading={isLoading}
				searchLabel={__('Search media by file name', 'smart-media-replacement')}
				empty={empty}
				onReset={isModified || isFiltered ? handleReset : false}
			/>
			<AuditNotices />
		</Page>
	);
}
