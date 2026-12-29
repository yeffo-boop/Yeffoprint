<?php
/**
 * "Find photo" when adding a filament: looks in the brand's own store for
 * pictures of that type and color, for staff to pick one. The pick is then
 * copied by admin/filament-image like any pasted link.
 *
 * Only the stores in STORES and the product pages in our own filament list
 * (class-filament-colors.php) are ever asked, and nothing about this shop is
 * sent. How each one is read:
 *  - shopify:  its public search and product JSON (a picture per color).
 *  - bambu:    sitemap for the right product, then the page's JSON-LD.
 *  - creality: sitemap for the right product, then the page's own data.
 * Pages are kept for a day: these stores block anyone who asks too often.
 * A store that changes its site just finds nothing; pasting a link and
 * uploading still work.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Filament_Photos {

	/** Brand (letters and digits only) => [ how, host, where the filament is in that brand's photos ]. */
	private const STORES = [
		'bambulab'       => [ 'bambu', 'us.store.bambulab.com', [ 50, 55, 170 ] ],
		'bambu'          => [ 'bambu', 'us.store.bambulab.com', [ 50, 55, 170 ] ],
		'creality'       => [ 'creality', 'store.creality.com', null ],
		'soleyin'        => [ 'creality', 'store.creality.com', [ 17, 50, 330 ] ],
		'ender'          => [ 'creality', 'store.creality.com', null ],
		'elegoo'         => [ 'shopify', 'us.elegoo.com', null ],
		'esun'           => [ 'shopify', 'esun3dstore-com.myshopify.com', null ],
		'sunlu'          => [ 'shopify', 'store.sunlu.com', null ],
		'jayo'           => [ 'shopify', 'jayo3d.com', null ],
		'polymaker'      => [ 'shopify', 'us.polymaker.com', null ],
		'overture'       => [ 'shopify', 'overture3d.com', null ],
		'hatchbox'       => [ 'shopify', 'www.hatchbox3d.com', null ],
		'eryone'         => [ 'shopify', 'eryone3d.com', null ],
		'geeetech'       => [ 'shopify', 'www.geeetech.com', null ],
		'amolen'         => [ 'shopify', 'amolen.com', null ],
		'atomicfilament' => [ 'shopify', 'atomicfilament.com', null ],
		'anycubic'       => [ 'shopify', 'store.anycubic.com', null ],
		'protopasta'     => [ 'shopify', 'www.protopasta.com', null ],
		'ziro'           => [ 'shopify', 'ziro3d.com', null ],
	];

	private const MAX_PRODUCTS = 3;
	private const MAX_PHOTOS   = 8;

	/**
	 * @return array|\WP_Error { photos: [ { url, thumb, label, exact } ], exact: whether any is this color, focus,
	 *                         match: it on our filament list, or null, note: why there are no photos }
	 */
	public static function find( string $brand, string $line, string $name ) {
		$key   = preg_replace( '/[^a-z0-9]/', '', strtolower( $brand ) );
		$store = self::STORES[ $key ] ?? self::STORES[ (string) preg_replace( '/3d$/', '', $key ) ] ?? null;
		if ( '' === $key ) {
			return self::error( __( 'Type the brand first.', 'yeffoprint-core' ) );
		}
		if ( '' === trim( $name ) ) {
			return self::error( __( 'Type the color’s name first.', 'yeffoprint-core' ) );
		}
		$match = YeffoPrint_Filament_Colors::match( $brand, $line, $name );
		$none  = static fn( string $note ): array => [ 'photos' => [], 'exact' => false, 'focus' => null, 'match' => $match, 'note' => $note ];

		// A brand not in STORES: the page the filament list has for this very color.
		$page = ! $store && $match && preg_match( '#^https://([a-z0-9.-]+)/products/([a-z0-9-]+)$#', $match['page'], $m ) ? $m : null;
		if ( ! $store && ! $page ) {
			/* translators: %s: brand */
			return $none( sprintf( __( 'I can’t search %s’s store. Paste a link to the photo, or upload one.', 'yeffoprint-core' ), $brand ) );
		}
		[ $how, $host, $focus ] = $store ?: [ 'shopify', $page[1], null ];
		$products = $page ? [ [ 'title' => str_replace( '-', ' ', $page[2] ), 'handle' => $page[2] ] ] : ( 'shopify' === $how ? self::shopify_products( $host, $line, $name ) : self::sitemap_products( $how, $host ) );
		if ( null === $products ) {
			/* translators: %s: brand */
			return $none( sprintf( __( '%s’s store didn’t answer. Try again in a minute, or paste a link.', 'yeffoprint-core' ), $brand ) );
		}

		$photos = [];
		$seen   = [];
		// The brand is a word in some titles ("Soleyin Ultra PLA"): Creality sells three brands in one store.
		foreach ( self::best_products( $products, ( 'creality' === $how ? $brand . ' ' : '' ) . $line, $name ) as $rank => $product ) {
			foreach ( self::product_photos( $how, $host, $product ) as $photo ) {
				if ( isset( $seen[ $photo['url'] ] ) ) {
					continue;
				}
				$seen[ $photo['url'] ] = true;
				$hit      = self::share( $name, $photo['label'] );
				$photos[] = [
					'url'   => $photo['url'],
					'thumb' => self::thumb( $photo['url'] ),
					'label' => $photo['label'],
					'exact' => $hit >= 0.99,
					'score' => $hit * 10 - $rank - 0.1 * count( array_diff( self::words( $photo['label'] ), self::words( $name . ' ' . $line ) ) ),
				];
			}
		}
		usort( $photos, static fn( array $a, array $b ): int => $b['score'] <=> $a['score'] );
		$exact = array_values( array_filter( $photos, static fn( array $p ): bool => $p['exact'] ) );
		$list  = array_slice( $exact ?: $photos, 0, self::MAX_PHOTOS );
		return [
			'photos' => array_map( static fn( array $p ): array => array_diff_key( $p, [ 'score' => 1 ] ), $list ),
			'exact'  => (bool) $exact,
			'focus'  => $focus ? [ 'x' => $focus[0], 'y' => $focus[1], 'zoom' => $focus[2] ] : null,
			'match'  => $match,
			'note'   => $list ? '' : __( 'No photos of it in that store. Paste a link or upload one below.', 'yeffoprint-core' ),
		];
	}

	private static function error( string $message ): \WP_Error {
		return new \WP_Error( 'yeffoprint_filament_photos', $message, [ 'status' => 400 ] );
	}

	/* ---------- Which product ---------- */

	/** @return array<int, array{title:string,handle:string}>|null null when the store didn't answer */
	private static function shopify_products( string $host, string $line, string $name ): ?array {
		$found = null;
		foreach ( array_unique( [ trim( $line . ' ' . $name ), $line ?: 'PLA' ] ) as $query ) {
			$body = self::get( 'https://' . $host . '/search/suggest.json?' . http_build_query( [ 'q' => $query, 'resources' => [ 'type' => 'product', 'limit' => 10 ] ] ) );
			$data = $body ? json_decode( $body, true ) : null;
			if ( ! is_array( $data ) ) {
				continue;
			}
			$found = $found ?? [];
			foreach ( (array) ( $data['resources']['results']['products'] ?? [] ) as $p ) {
				if ( is_string( $p['handle'] ?? null ) && is_string( $p['title'] ?? null ) ) {
					$found[ $p['handle'] ] = [ 'title' => $p['title'], 'handle' => $p['handle'] ];
				}
			}
		}
		return null === $found ? null : array_values( $found );
	}

	/** Bambu's and Creality's stores have no open search, but list every product in their sitemap. */
	private static function sitemap_products( string $how, string $host ): ?array {
		$cache = 'yp_filament_shop_' . $how;
		$saved = get_transient( $cache );
		if ( is_array( $saved ) ) {
			return $saved;
		}
		$xml = self::get( 'https://' . $host . ( 'bambu' === $how ? '/sitemap_products_1.xml' : '/sitemap_products.xml' ) );
		if ( ! $xml || ! preg_match_all( '#<loc>https://[^<]*/products/([a-z0-9-]+)</loc>#', $xml, $m ) ) {
			return null;
		}
		$out = [];
		foreach ( array_unique( $m[1] ) as $handle ) {
			if ( preg_match( '/(^|-)(pla|petg|abs|asa|tpu|pc|pa6|paht|pet|ppa|filament)(-|$)/', $handle ) ) {
				$out[] = [ 'title' => str_replace( '-', ' ', $handle ), 'handle' => $handle ];
			}
		}
		set_transient( $cache, $out, WEEK_IN_SECONDS );
		return $out;
	}

	/** The few products most like this type, best first. */
	private static function best_products( array $products, string $line, string $name ): array {
		$material = YeffoPrint_Print_Meta::material( [ 'name' => $name, 'line' => $line ] );
		$wanted   = self::words( $line );
		$scored   = [];
		foreach ( $products as $product ) {
			$text  = self::words( $product['title'] );
			$score = 3 * self::share( $line, $product['title'] ) + self::share( $name, $product['title'] );
			if ( $material !== YeffoPrint_Print_Meta::material( [ 'name' => $product['title'], 'line' => '' ] ) ) {
				$score -= 4;
			}
			// A bundle's photo shows five spools; parts, plates and dryers show none.
			foreach ( [ 'bundle', 'pack', 'sample', 'swatches', 'support', 'plate', 'dryer', 'cutter', 'sensor', 'box', 'spool', 'printer', 'kit', 'resin' ] as $word ) {
				$score -= in_array( $word, $text, true ) ? 1.5 : 0;
			}
			// "PLA Basic" is not "PLA Matte": every word nobody asked for counts a little against it.
			$plain  = [ 'filament', 'pla', '3d', 'printing', '1', '75mm', '1kg', 'mm', 'kg', '75', 'printer', 'for' ];
			$score -= 0.15 * count( array_diff( $text, $wanted, self::words( $name ), $plain ) );
			$scored[] = [ $score, $product ];
		}
		usort( $scored, static fn( array $a, array $b ): int => $b[0] <=> $a[0] );
		return array_column( array_slice( $scored, 0, self::MAX_PRODUCTS ), 1 );
	}

	/* ---------- Its pictures ---------- */

	/** @return array<int, array{url:string,label:string}> */
	private static function product_photos( string $how, string $host, array $product ): array {
		$cache = 'yp_filament_ph_' . md5( $host . '/' . $product['handle'] );
		$saved = get_transient( $cache );
		if ( is_array( $saved ) ) {
			return $saved;
		}
		$url  = 'https://' . $host . '/products/' . rawurlencode( $product['handle'] ) . ( 'shopify' === $how ? '.json' : '' );
		$body = self::get( $url );
		if ( ! $body ) {
			return [];
		}
		$read = [ 'shopify' => 'read_shopify', 'bambu' => 'read_bambu', 'creality' => 'read_creality' ][ $how ];
		$out  = array_values( array_filter( self::$read( $body, $product['title'] ), static fn( array $p ): bool => 0 === strpos( $p['url'], 'https://' ) && (bool) esc_url_raw( $p['url'] ) ) );
		set_transient( $cache, $out, DAY_IN_SECONDS );
		return $out;
	}

	private static function read_shopify( string $body, string $title ): array {
		$product = json_decode( $body, true )['product'] ?? null;
		if ( ! is_array( $product ) ) {
			return [];
		}
		$images = [];
		foreach ( (array) ( $product['images'] ?? [] ) as $image ) {
			$images[ $image['id'] ] = (string) $image['src'];
		}
		$out = [];
		foreach ( (array) ( $product['variants'] ?? [] ) as $variant ) {
			$url = $images[ $variant['image_id'] ?? 0 ] ?? '';
			if ( $url ) {
				$out[] = [ 'url' => $url, 'label' => 'Default Title' === $variant['title'] ? $title : $title . ': ' . $variant['title'] ];
			}
		}
		// One color per product: its pictures aren't tied to a variant.
		if ( ! $out ) {
			foreach ( array_slice( $images, 0, 3 ) as $url ) {
				$out[] = [ 'url' => $url, 'label' => $title ];
			}
		}
		return $out;
	}

	private static function read_bambu( string $body, string $title ): array {
		$out = [];
		$at  = 0;
		while ( false !== ( $at = strpos( $body, 'application/ld+json', $at ) ) ) {
			$from = strpos( $body, '>', $at ) + 1;
			$at   = strpos( $body, '</script>', $from );
			if ( false === $at ) {
				break;
			}
			$data = json_decode( substr( $body, $from, $at - $from ), true );
			foreach ( (array) ( $data['hasVariant'] ?? [] ) as $variant ) {
				$url = is_array( $variant['image'] ?? '' ) ? reset( $variant['image'] ) : ( $variant['image'] ?? '' );
				if ( is_string( $url ) && $url ) {
					// "PLA Basic - Jade White (10100) / Refill / 1kg"
					$out[] = [ 'url' => $url, 'label' => trim( preg_replace( '#\s*(\(\d+\))?\s*/.*$#', '', (string) $variant['name'] ) ) ];
				}
			}
		}
		return $out;
	}

	private static function read_creality( string $body, string $title ): array {
		$body = str_replace( '\\"', '"', $body );
		preg_match_all( '#"url":"(https://cdn\.shopify\.com/[^"\\\\]+)","altText":"([^"\\\\]{2,80})"#', $body, $m, PREG_SET_ORDER );
		$out = [];
		foreach ( $m as [ , $url, $label ] ) {
			// Pictures that aren't one color carry a file name here.
			if ( ! preg_match( '/^[0-9a-f-]{30,}$|\d{6}/i', $label ) ) {
				$out[] = [ 'url' => $url, 'label' => $label ];
			}
		}
		return $out;
	}

	/* ---------- Words ---------- */

	private static function words( string $text ): array {
		$text = str_replace( [ '+', 'grey' ], [ ' plus ', 'gray' ], strtolower( remove_accents( $text ) ) );
		return array_values( array_unique( array_filter( preg_split( '/[^a-z0-9]+/', $text ) ?: [], 'strlen' ) ) );
	}

	/** How much of $want is in $text, 0 to 1. A long word may be off by two letters: Creality's store sells "Fluonte". */
	private static function share( string $want, string $text ): float {
		$want = self::words( $want );
		$text = self::words( $text );
		if ( ! $want ) {
			return 0.0;
		}
		$hits = 0;
		foreach ( $want as $word ) {
			foreach ( $text as $other ) {
				if ( $word === $other || ( strlen( $word ) > 6 && levenshtein( $word, $other ) <= 2 ) ) {
					$hits++;
					break;
				}
			}
		}
		return $hits / count( $want );
	}

	/** Shopify makes small copies by itself. */
	private static function thumb( string $url ): string {
		return false !== strpos( $url, '//cdn.shopify.com/' ) ? add_query_arg( 'width', 300, $url ) : $url;
	}

	private static function get( string $url ): string {
		$response = wp_safe_remote_get( $url, [
			'timeout'             => 15,
			'redirection'         => 3,
			'limit_response_size' => 6 * MB_IN_BYTES,
			// WordPress would put this shop's address in here.
			'user-agent'          => 'Mozilla/5.0 (compatible; ProductPhotoFinder/1.0)',
		] );
		return 200 === wp_remote_retrieve_response_code( $response ) ? (string) wp_remote_retrieve_body( $response ) : '';
	}
}
