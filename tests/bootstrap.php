<?php
/**
 * Unit test bootstrap.
 *
 * Loads plugin classes without WordPress and stubs the handful of core
 * functions they touch. Stubs mirror core behavior closely enough for the
 * code under test; they are not a general WordPress emulation.
 *
 * @package Smart_Media_Replacement
 */

// phpcs:disable

define( 'ABSPATH', __DIR__ . '/' );

require __DIR__ . '/vendor/autoload.php';

/**
 * Postmeta store for tests: [ post_id => [ meta_key => value ] ].
 * Values are stored as get_post_meta() would return them (post-unserialize).
 */
$GLOBALS['smr_test_postmeta'] = array();

/** Filter callbacks for tests: [ hook => callable ]. */
$GLOBALS['smr_test_filters'] = array();

function get_post_meta( $post_id, $key = '', $single = false ) {
	$value = $GLOBALS['smr_test_postmeta'][ $post_id ][ $key ] ?? '';
	return $single ? $value : array( $value );
}

function apply_filters( $hook, $value, ...$args ) {
	if ( isset( $GLOBALS['smr_test_filters'][ $hook ] ) ) {
		return $GLOBALS['smr_test_filters'][ $hook ]( $value, ...$args );
	}
	return $value;
}

/** Port of core's is_serialized() (wp-includes/functions.php). */
function is_serialized( $data, $strict = true ) {
	if ( ! is_string( $data ) ) {
		return false;
	}
	$data = trim( $data );
	if ( 'N;' === $data ) {
		return true;
	}
	if ( strlen( $data ) < 4 || ':' !== $data[1] ) {
		return false;
	}
	if ( $strict ) {
		$lastc = substr( $data, -1 );
		if ( ';' !== $lastc && '}' !== $lastc ) {
			return false;
		}
	} else {
		$semicolon = strpos( $data, ';' );
		$brace     = strpos( $data, '}' );
		if ( false === $semicolon && false === $brace ) {
			return false;
		}
		if ( false !== $semicolon && $semicolon < 3 ) {
			return false;
		}
		if ( false !== $brace && $brace < 4 ) {
			return false;
		}
	}
	$token = $data[0];
	switch ( $token ) {
		case 's':
			if ( $strict ) {
				if ( '"' !== substr( $data, -2, 1 ) ) {
					return false;
				}
			} elseif ( ! str_contains( $data, '"' ) ) {
				return false;
			}
			// Fall through.
		case 'a':
		case 'O':
		case 'E':
			return (bool) preg_match( "/^{$token}:[0-9]+:/s", $data );
		case 'b':
		case 'i':
		case 'd':
			$end = $strict ? '$' : '';
			return (bool) preg_match( "/^{$token}:[0-9.E+-]+;$end/", $data );
	}
	return false;
}

/** Port of core's maybe_unserialize(). */
function maybe_unserialize( $data ) {
	if ( is_serialized( $data ) ) {
		return @unserialize( trim( $data ) );
	}
	return $data;
}

require dirname( __DIR__ ) . '/Functions/Audit/MetaParser.php';
