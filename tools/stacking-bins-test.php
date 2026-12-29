<?php
/**
 * Stacking bins: the price, size text and limits a customer sees on the page
 * (yeffoprint/assets/js/print-bins.js) must match what the cart charges and
 * accepts (class-print-bins.php), every size that can be ordered must build as
 * solid pieces that fit the printer (assets/vault/stacking-bin.js), and the
 * weights must match sliced files.
 */
define( 'ABSPATH', __DIR__ );
$meta = [ '_yp_print_price' => 18, '_yp_print_bins' => [ 'm' => 24, 'l' => 36, 'set_s' => 45, 'set_m' => 60, 'set_l' => 90, 'two_color' => 6, 'name' => 3 ] ];
class YeffoPrint_Print_Meta {
	public const PRICE = '_yp_print_price';
}
class WP_Error {}
function get_post_meta( $id, $key ) {
	return $GLOBALS['meta'][ $key ] ?? '';
}
function sanitize_text_field( $text ) {
	return trim( $text );
}
function __( $text ) {
	return $text;
}
require __DIR__ . '/../yeffoprint-core/includes/woocommerce/class-print-bins.php';

$failed = 0;
$check  = static function ( bool $ok, string $what ) use ( &$failed ): void {
	if ( ! $ok ) {
		echo "FAIL $what\n";
		$failed++;
	}
};

// The page's own price and wording for every size, one pattern and one look at a time.
$bins = [];
foreach ( [ 'swell', 'swap' ] as $look ) {
	foreach ( [ 1, 3 ] as $count ) {
		for ( $w = 3; $w <= 9; $w += 0.25 ) {
			for ( $d = 4; $d <= 9.5; $d += 0.25 ) {
				for ( $h = 3; $h <= 6; $h += 0.25 ) {
					$keys   = array_keys( array_filter( YeffoPrint_Print_Bins::PATTERNS, static fn( $p ) => '' === $p[1] || $p[1] === $look ) );
					$bins[] = [ 'look' => $look, 'count' => $count, 'w' => $w, 'd' => $d, 'h' => $h, 'pattern' => $keys[ count( $bins ) % count( $keys ) ] ];
				}
			}
		}
	}
}
$info = YeffoPrint_Print_Bins::page_payload( 1, YeffoPrint_Print_Bins::settings( 1 ) );
$file = tempnam( sys_get_temp_dir(), 'bins' );
file_put_contents( $file, json_encode( [ 'info' => $info, 'bins' => $bins ] ) );
$js = <<<'JS'
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
const [ , file, page, vault ] = process.argv;
const { info, bins } = JSON.parse( fs.readFileSync( file, 'utf8' ) );
const window = {};
new Function( 'window', 'document', fs.readFileSync( page, 'utf8' ) )( window, { getElementById: () => null } );
const seen = bins.map( ( b ) => [ window.YPBins.text( b ), window.YPBins.price( info, b ) ] );
// Copies named .mjs: Node reads a plain .js file as an old-style script.
const dir = fs.mkdtempSync( file + '-' );
for ( const [ from, to ] of [ [ 'stacking-bin.js', 'bin.mjs' ], [ 'manifold/manifold.js', 'manifold.mjs' ], [ 'manifold/manifold.wasm', 'manifold.wasm' ] ] ) fs.copyFileSync( vault + from, dir + '/' + to );
const load = ( name ) => import( pathToFileURL( dir + '/' + name ).href );
const model = await load( 'bin.mjs' );
const wasm = await ( await load( 'manifold.mjs' ) ).default();
fs.rmSync( dir, { recursive: true } );
wasm.setup();
const maker = model.createBins( wasm ), bad = [];
const L = model.LIMITS, sizes = [ [ L.w[ 0 ], L.d[ 0 ], L.h[ 0 ] ], [ L.w[ 1 ], L.d[ 1 ], L.h[ 1 ] ], [ L.w[ 0 ], L.d[ 1 ], L.h[ 0 ] ], [ L.w[ 1 ], L.d[ 0 ], L.h[ 1 ] ] ];
let n = 0;
for ( const look of [ 'swell', 'swap' ] ) for ( const [ pattern, [ , only ] ] of Object.entries( info.patterns ) ) {
	if ( only && only !== look ) continue;
	const [ w, d, h ] = sizes[ n++ % 4 ], what = [ look, pattern, w, d, h ].join( ' ' ), b = { w, d, h, look, pattern };
	for ( const [ part, solid ] of maker.build( b, null ).parts ) if ( solid.isEmpty() || solid.decompose().length !== 1 ) bad.push( what + ': the ' + part + ' is not one solid piece' );
}
console.log( JSON.stringify( { seen, limits: L, bad, nothing: maker.build( { w: 9.25, d: 7, h: 4, look: 'swell', pattern: 'solid' }, null ) } ) );
JS;
$answer = json_decode( (string) shell_exec( 'node --input-type=module -e ' . escapeshellarg( $js ) . ' ' . escapeshellarg( $file ) . ' ' . escapeshellarg( __DIR__ . '/../yeffoprint/assets/js/print-bins.js' ) . ' ' . escapeshellarg( __DIR__ . '/../yeffoprint-core/assets/vault/' ) ), true );
unlink( $file );
$check( is_array( $answer ), 'the page script and the model ran' );
foreach ( $bins as $i => $bin ) {
	if ( $failed > 10 || ! $answer ) {
		break;
	}
	[ $text, $price ] = $answer['seen'][ $i ];
	$check( YeffoPrint_Print_Bins::parse( $text ) == $bin, "the cart reads \"$text\"" );
	$check( YeffoPrint_Print_Bins::price( 1, $text ) === (float) $price, "\"$text\" costs the same on the page and in the cart" );
}
foreach ( $answer['bad'] ?? [] as $line ) {
	$check( false, $line );
}
$check( is_array( $answer ) && null === $answer['nothing'], 'the model refuses a size over the limit' );
foreach ( YeffoPrint_Print_Bins::LIMITS as $side => $limit ) {
	$check( $limit == ( $answer['limits'][ $side ] ?? null ), "the $side limits match the model" );
}
$check( YeffoPrint_Print_Bins::STEP == ( $answer['limits']['step'] ?? 0 ), 'the size steps match the model' );

// The prices Jeff can edit are exactly what the three set sizes cost.
foreach ( [ '4 W x 5 D x 3 H' => [ 18, 45 ], '6 W x 7 D x 4 H' => [ 24, 60 ], '8 W x 9 D x 5 H' => [ 36, 90 ] ] as $size => [ $one, $set ] ) {
	$check( (float) $one === YeffoPrint_Print_Bins::price( 1, "Bin, $size in, waves pattern" ), "one $size bin is \$$one" );
	$check( (float) $set === YeffoPrint_Print_Bins::price( 1, "Set of 3 bins, $size in, solid sides" ), "three $size bins are \$$set" );
	$check( $set + 18.0 === YeffoPrint_Print_Bins::price( 1, "Set of 3 two-color bins, $size in, stars pattern" ), "three two-color $size bins are \$" . ( $set + 18 ) );
}
$check( 9.0 === YeffoPrint_Print_Bins::name_price( 1, 'Set of 3 two-color bins, 6 W x 7 D x 4 H in, stars pattern', 'NUTS' ), 'a name on three bins is $9' );
$check( 0.0 === YeffoPrint_Print_Bins::name_price( 1, 'Bin, 6 W x 7 D x 4 H in, waves pattern', 'NUTS' ), 'a one-color bin has no name' );

foreach ( [
	'', 'Bin', 'Bin, 9.25 W x 7 D x 4 H in, waves pattern', 'Bin, 6 W x 7.1 D x 4 H in, waves pattern', 'Bin, 6 W x 7 D x 2.75 H in, waves pattern',
	'Bin, 6 W x 7 D x 4 H in, stars pattern', 'Bin, 6 W x 7 D x 4 H in, hearts pattern', 'Bin, 6.0 W x 7 D x 4 H in, waves pattern',
	'Set of 4 bins, 6 W x 7 D x 4 H in, waves pattern', 'Bin, 6 W x 7 D x 4 H in, solid pattern', "Bin, 6 W x 7 D x 4 H in, waves pattern\n",
] as $text ) {
	$check( null === YeffoPrint_Print_Bins::parse( $text ), 'the cart refuses "' . trim( $text ) . '"' );
}

// Sliced grams, 2026-12-29 (PrusaSlicer, three walls, PLA): the frame or bin, then the panels.
foreach ( [
	'Bin, 3 W x 4 D x 3 H in, honeycomb pattern' => [ 80 ], 'Bin, 6 W x 7 D x 4 H in, honeycomb pattern' => [ 202 ], 'Bin, 6 W x 7 D x 4 H in, waves pattern' => [ 231 ],
	'Bin, 9 W x 9.5 D x 6 H in, honeycomb pattern' => [ 385 ], 'Bin, 8 W x 9 D x 5 H in, shards pattern' => [ 306 ],
	'Bin, 4 W x 5 D x 3 H in, solid sides' => [ 130 ], 'Bin, 9 W x 9.5 D x 6 H in, solid sides' => [ 514 ],
	'Two-color bin, 4 W x 5 D x 3 H in, honeycomb pattern' => [ 102, 28 ], 'Two-color bin, 6 W x 7 D x 4 H in, shards pattern' => [ 183, 50 ],
	'Two-color bin, 8 W x 9 D x 5 H in, honeycomb pattern' => [ 278, 84 ], 'Two-color bin, 9 W x 9.5 D x 6 H in, solid sides' => [ 324, 212 ],
] as $text => $sliced ) {
	$ours = YeffoPrint_Print_Bins::measure( $text )['grams'];
	$real = array_sum( $sliced );
	$check( abs( $ours - $real ) <= 0.12 * $real, "\"$text\" weighs $real g, not $ours g" );
}

if ( $failed ) {
	exit( 1 );
}
echo 'Stacking bins: ' . count( $bins ) . " sizes match in PHP and JS\n";
