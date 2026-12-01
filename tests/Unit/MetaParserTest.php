<?php
/**
 * Tests for Audit\MetaParser.
 *
 * @package Smart_Media_Replacement
 */

// phpcs:disable

namespace Smart_Media_Replacement\Tests\Unit;

use PHPUnit\Framework\TestCase;
use Smart_Media_Replacement\Audit\MetaParser;

final class MetaParserTest extends TestCase {

	private const POST_ID = 156;

	protected function setUp(): void {
		$GLOBALS['smr_test_postmeta'] = array();
		$GLOBALS['smr_test_filters']  = array();
	}

	private function set_meta( string $key, $value ): void {
		$GLOBALS['smr_test_postmeta'][ self::POST_ID ][ $key ] = $value;
	}

	private function extract(): array {
		$ids = MetaParser::extract( self::POST_ID );
		sort( $ids );
		return $ids;
	}

	/** Representative Elementor layout as a decoded array. */
	private function elementor_layout(): array {
		return array(
			array(
				'id'       => 'a1b2c3d',
				'elType'   => 'section',
				'settings' => array(
					'background_image' => array(
						'id'  => 12,
						'url' => 'https://example.test/wp-content/uploads/bg.jpg',
					),
				),
				'elements' => array(
					array(
						'id'         => 'e4f5a6b',
						'elType'     => 'widget',
						'widgetType' => 'image',
						'settings'   => array(
							'image' => array(
								'id'  => '42',
								'url' => 'https://example.test/wp-content/uploads/photo.jpg',
							),
						),
					),
					array(
						'elType'   => 'widget',
						'settings' => array(
							'gallery' => array(
								array( 'id' => 7 ),
								array( 'id' => 8 ),
							),
						),
					),
				),
			),
		);
	}

	public function test_valid_json_string_extracts_ids(): void {
		$this->set_meta( '_elementor_data', json_encode( $this->elementor_layout() ) );

		$this->assertSame( array( 7, 8, 12, 42 ), $this->extract() );
	}

	/**
	 * Regression: a migration wrote the layout back via update_post_meta() as
	 * an array, so get_post_meta() returned it already unserialized and
	 * json_decode() threw a TypeError.
	 */
	public function test_already_unserialized_array_for_json_key_does_not_fatal(): void {
		$this->set_meta( '_elementor_data', $this->elementor_layout() );

		$this->assertSame( array( 7, 8, 12, 42 ), $this->extract() );
	}

	public function test_array_and_json_forms_yield_identical_ids(): void {
		$this->set_meta( '_elementor_data', json_encode( $this->elementor_layout() ) );
		$from_json = $this->extract();

		$this->set_meta( '_elementor_data', $this->elementor_layout() );
		$this->assertSame( $from_json, $this->extract() );
	}

	/** Beaver Builder stores _fl_builder_data as serialized stdClass nodes. */
	public function test_unserialized_objects_are_walked(): void {
		$photo                 = new \stdClass();
		$photo->node           = 'abc123';
		$photo->type           = 'module';
		$photo->settings       = new \stdClass();
		$photo->settings->photo = 55;
		$photo->settings->bg_image = '66';

		$this->set_meta( '_fl_builder_data', array( 'abc123' => $photo ) );

		$this->assertSame( array( 55, 66 ), $this->extract() );
	}

	public function test_invalid_json_string_is_ignored(): void {
		$this->set_meta( '_elementor_data', '[{"id":42, "settings": {' );

		$this->assertSame( array(), $this->extract() );
	}

	/**
	 * @dataProvider unexpected_values
	 */
	public function test_unexpected_values_are_ignored( $value ): void {
		$this->set_meta( '_elementor_data', $value );

		$this->assertSame( array(), $this->extract() );
	}

	public function unexpected_values(): array {
		return array(
			'integer'           => array( 42 ),
			'float'             => array( 4.2 ),
			'true'              => array( true ),
			'plain string'      => array( 'not a layout' ),
			'json scalar'       => array( '42' ),
			'json string'       => array( '"hello"' ),
			'json null'         => array( 'null' ),
			'serialized scalar' => array( serialize( 42 ) ),
		);
	}

	public function test_empty_values_are_skipped(): void {
		$this->set_meta( '_elementor_data', array() );
		$this->set_meta( '_fl_builder_data', '' );

		$this->assertSame( array(), $this->extract() );
	}

	public function test_serialized_format_decodes_serialized_string(): void {
		// A doubly-serialized value survives get_post_meta() as a string.
		$GLOBALS['smr_test_filters']['smart_media_replacement_audit_scanned_meta_keys'] = static fn() => array(
			array( 'key' => '_custom_layout', 'format' => 'serialized' ),
		);
		$this->set_meta( '_custom_layout', serialize( array( 'image_id' => 31 ) ) );

		$this->assertSame( array( 31 ), $this->extract() );
	}

	public function test_mislabelled_format_falls_back_to_other_decoder(): void {
		$GLOBALS['smr_test_filters']['smart_media_replacement_audit_scanned_meta_keys'] = static fn() => array(
			array( 'key' => '_json_as_serialized', 'format' => 'serialized' ),
			array( 'key' => '_serialized_as_json', 'format' => 'json' ),
		);
		$this->set_meta( '_json_as_serialized', '{"mediaId":21}' );
		$this->set_meta( '_serialized_as_json', serialize( array( 'attachment_id' => 22 ) ) );

		$this->assertSame( array( 21, 22 ), $this->extract() );
	}

	public function test_missing_format_defaults_to_json(): void {
		$GLOBALS['smr_test_filters']['smart_media_replacement_audit_scanned_meta_keys'] = static fn() => array(
			array( 'key' => '_no_format' ),
		);
		$this->set_meta( '_no_format', '{"id":9}' );

		$this->assertSame( array( 9 ), $this->extract() );
	}

	public function test_ids_are_deduplicated_across_keys(): void {
		$this->set_meta( '_elementor_data', json_encode( array( array( 'image_id' => 5 ) ) ) );
		$this->set_meta( '_fl_builder_data', array( (object) array( 'photo' => 5 ) ) );

		$this->assertSame( array( 5 ), MetaParser::extract( self::POST_ID ) );
	}

	public function test_non_positive_numbers_are_dropped(): void {
		$this->set_meta( '_elementor_data', '{"id":0,"width":-3,"opacity":"0.5","size":10}' );

		$this->assertSame( array( 10 ), $this->extract() );
	}

	/** An image-hinted key holding a structure is walked, not cast to (int) 1. */
	public function test_image_key_with_nested_value_is_walked(): void {
		$this->set_meta(
			'_fl_builder_data',
			array(
				'id' => (object) array( 'label' => 'x' ),
				'background_image' => array( 'id' => 77, 'url' => 'https://example.test/a.jpg' ),
			)
		);

		$this->assertSame( array( 77 ), $this->extract() );
	}
}
