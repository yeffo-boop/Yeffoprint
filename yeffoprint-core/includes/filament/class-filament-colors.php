<?php
/**
 * About 19,000 filaments other people have written down: brand, type, color
 * name, what the color looks like and what the empty spool weighs. Fills in
 * the Add a spool form, so a swatch isn't a guess.
 *
 * The list is includes/data/filament-colors.tsv.gz, made by
 * tools/build-filament-colors.py from the Open Filament Database and
 * SpoolmanDB (both MIT licensed; the form credits them). Nothing is asked over
 * the network. Run the tool again now and then for new colors.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Filament_Colors {

	private const FILE = __DIR__ . '/../data/filament-colors.tsv.gz';

	/** @return array<int, array{0:string,1:string,2:string,3:string,4:string,5:string}> brand, type, name, hexes, spool grams, product page */
	private static function rows(): array {
		static $rows = null;
		if ( null === $rows ) {
			$text = is_readable( self::FILE ) ? gzdecode( (string) file_get_contents( self::FILE ) ) : '';
			$rows = array_map( static fn( string $line ): array => explode( "\t", $line ), array_filter( explode( "\n", (string) $text ) ) );
		}
		return $rows;
	}

	private static function plain( string $text ): string {
		return str_replace( [ '+', 'grey' ], [ ' plus ', 'gray' ], strtolower( $text ) );
	}

	/** @return string[] */
	private static function words( string $text ): array {
		return preg_split( '/[^a-z0-9]+/', self::plain( $text ), -1, PREG_SPLIT_NO_EMPTY ) ?: [];
	}

	private static function brand( string $brand ): string {
		return (string) preg_replace( '/(?<=...)(3d|filaments?)+$/', '', (string) preg_replace( '/[^a-z0-9]/', '', strtolower( $brand ) ) );
	}

	private static function row( array $r ): array {
		return [ 'brand' => $r[0], 'line' => $r[1], 'name' => $r[2], 'colors' => array_map( static fn( string $h ): string => '#' . $h, explode( '/', $r[3] ) ), 'tare' => (int) $r[4], 'page' => $r[5] ?? '' ];
	}

	/** Best first. Every word has to be there; when nothing has them all, a long word may be off by two letters. */
	public static function search( string $query, int $limit = 12 ): array {
		$wanted = array_unique( self::words( $query ) );
		if ( strlen( implode( '', $wanted ) ) < 2 ) {
			return [];
		}
		foreach ( [ false, true ] as $loose ) {
			$found = [];
			foreach ( self::rows() as $i => $r ) {
				$text  = ' ' . self::plain( $r[0] . ' ' . $r[1] . ' ' . $r[2] );
				$score = 0;
				foreach ( $wanted as $word ) {
					// Starting a word counts, a whole word more.
					if ( preg_match( '/[^a-z0-9]' . $word . '(?![a-z0-9])/', $text ) ) {
						$score += 3;
					} elseif ( preg_match( '/[^a-z0-9]' . $word . '/', $text ) ) {
						$score += 2;
					} elseif ( $loose && strlen( $word ) > 5 && self::near( $word, $text ) ) {
						$score += 1;
					} else {
						continue 2;
					}
				}
				$found[ $i ] = $score - 0.1 * count( array_diff( self::words( $r[1] . ' ' . $r[2] ), $wanted ) );
			}
			if ( $found ) {
				break;
			}
		}
		arsort( $found ); // Keeps the list's order for equal ones.
		return array_map( static fn( int $i ): array => self::row( self::rows()[ $i ] ), array_slice( array_keys( $found ), 0, $limit ) );
	}

	private static function near( string $word, string $text ): bool {
		foreach ( self::words( $text ) as $other ) {
			if ( abs( strlen( $other ) - strlen( $word ) ) < 3 && levenshtein( $word, $other ) < 3 ) {
				return true;
			}
		}
		return false;
	}

	/** What this brand calls a color of this type, '' when none is close enough. */
	public static function name_for( string $brand, string $line, string $hex ): string {
		if ( ! preg_match( '/^#[0-9a-f]{6}$/i', $hex ) ) {
			return '';
		}
		$rgb  = array_map( 'hexdec', str_split( substr( $hex, 1 ), 2 ) );
		$best = [ 12.0, '' ];
		foreach ( self::rows() as $r ) {
			if ( self::brand( $r[0] ) !== self::brand( $brand ) || self::words( $r[1] ) !== self::words( $line ) || 6 !== strlen( $r[3] ) ) {
				continue;
			}
			$far = 0;
			foreach ( str_split( $r[3], 2 ) as $i => $part ) {
				$far += ( hexdec( $part ) - $rgb[ $i ] ) ** 2;
			}
			$best = sqrt( $far ) < $best[0] ? [ sqrt( $far ), $r[2] ] : $best;
		}
		return $best[1];
	}

	/** The one that is this brand, material and color, or null. */
	public static function match( string $brand, string $line, string $name ): ?array {
		$key = self::brand( $brand );
		$color = self::words( $name );
		if ( '' === $key || ! $color ) {
			return null;
		}
		$material = YeffoPrint_Print_Meta::material( [ 'name' => $name, 'line' => $line ] );
		$all      = array_merge( $color, self::words( $line ) );
		$best     = null;
		$top      = 0;
		foreach ( self::rows() as $r ) {
			$other = self::brand( $r[0] );
			if ( $other !== $key && ( strlen( $key ) < 6 || levenshtein( $other, $key ) > 2 ) ) {
				continue;
			}
			$words = self::words( $r[1] . ' ' . $r[2] );
			// Every word of the color, and none it doesn't have: "Orange" isn't "Silk Blue Green Orange".
			if ( array_diff( $color, $words ) || array_diff( self::words( $r[2] ), $all, [ 'ultra', 'basic' ] ) ) {
				continue;
			}
			if ( $material !== YeffoPrint_Print_Meta::material( [ 'name' => $r[2], 'line' => $r[1] ] ) ) {
				continue;
			}
			$score = 100 - count( array_diff( $words, $all ) ) - count( array_diff( $all, $words ) );
			if ( $score > $top ) {
				$top  = $score;
				$best = $r;
			}
		}
		return $best ? self::row( $best ) : null;
	}
}
