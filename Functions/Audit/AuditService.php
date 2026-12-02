<?php
/**
 * Media Audit Service
 *
 * @package Smart_Media_Replacement
 */

// phpcs:disable WordPress.Files.FileName.NotHyphenatedLowercase
// phpcs:disable WordPress.Files.FileName.InvalidClassFileName

namespace Smart_Media_Replacement\Audit;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Class AuditService
 *
 * Index lifecycle and usage lookups shared by the REST controller and the
 * deprecated admin-ajax handlers. Callers check capability.
 */
class AuditService {

	/**
	 * Clear the index, the summary projection and all scan state.
	 *
	 * @return array Progress snapshot after clearing.
	 */
	public static function clear_index(): array {
		BatchRunner::unschedule();
		IndexTable::truncate();
		IndexTable::truncate_summary();

		delete_transient( BatchRunner::CURSOR_KEY );
		delete_transient( BatchRunner::SUMMARY_CURSOR_KEY );
		delete_transient( BatchRunner::PHASE_KEY );
		delete_transient( BatchRunner::ATTACHMENT_IDS_KEY );
		delete_option( BatchRunner::INDEX_BUILT_KEY );

		$progress = array(
			'status'   => 'idle',
			'progress' => 0,
			'total'    => 0,
		);
		update_option( BatchRunner::PROGRESS_KEY, $progress, false );

		return $progress;
	}

	/**
	 * The posts that reference an attachment, with capability-aware edit links.
	 *
	 * @param int $attachment_id Attachment ID.
	 * @return array{locations:array,has_more:bool,limit:int}
	 */
	public static function get_locations( int $attachment_id ): array {
		$result = IndexTable::get_locations( $attachment_id );
		$rows   = $result['rows'];

		// Prime the post cache for the whole set in one query so the per-row
		// get_edit_post_link() calls below don't each trigger a cold lookup.
		$ids = wp_list_pluck( $rows, 'ID' );
		if ( $ids ) {
			_prime_post_caches( array_map( 'intval', $ids ), false, false );
		}

		$locations = array_map(
			static function ( $loc ) {
				$edit_url = get_edit_post_link( (int) $loc->ID, 'raw' );

				return array(
					'ID'             => (int) $loc->ID,
					'post_title'     => $loc->post_title,
					'post_type'      => $loc->post_type,
					'reference_type' => $loc->reference_type,
					'edit_url'       => $edit_url ? $edit_url : '',
				);
			},
			$rows
		);

		return array(
			'locations' => $locations,
			'has_more'  => (bool) $result['has_more'],
			'limit'     => IndexTable::LOCATIONS_LIMIT,
		);
	}

	/**
	 * Current scan status, including whether an index has ever been built.
	 *
	 * @return array
	 */
	public static function get_status(): array {
		return array_merge(
			BatchRunner::get_progress(),
			array( 'index_built' => (bool) get_option( BatchRunner::INDEX_BUILT_KEY, false ) )
		);
	}
}
