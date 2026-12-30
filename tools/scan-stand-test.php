<?php
/**
 * YeffoScan stands: the page (yeffoprint/assets/js/print-scan.js) and the cart
 * (class-print-scan.php) must agree on wording and on which colors a phone can
 * read, the cart must know how wide each printed code is, and every stand must
 * build as solid pieces that lie on a P1S plate (assets/vault/scan-stand.js).
 */
define( 'ABSPATH', __DIR__ );
class WP_Error {}
function is_wp_error( $x ) {
	return $x instanceof WP_Error;
}
function sanitize_text_field( $text ) {
	return trim( $text );
}
function __( $text ) {
	return $text;
}
require __DIR__ . '/../yeffoprint-core/includes/woocommerce/class-print-scan.php';
require __DIR__ . '/../yeffoprint-core/includes/lib/class-qr-code-gen.php';
require __DIR__ . '/../yeffoprint-core/includes/qr/class-qr-renderer.php';

$failed = 0;
$check  = static function ( bool $ok, string $what ) use ( &$failed ): void {
	if ( ! $ok ) {
		echo "FAIL $what\n";
		$failed++;
	}
};

$stands = [];
foreach ( YeffoPrint_Print_Scan::KINDS as $kind => $start ) {
	foreach ( '' === $start[0] ? [ $kind ] : array_keys( YeffoPrint_Print_Scan::SHAPES ) as $shape ) {
		foreach ( 'wifi' === $kind ? [ false ] : [ false, true ] as $on ) {
			$stands[] = [ 'kind' => $kind, 'shape' => $shape, 'tap' => 'tap' === $kind || $on, 'code' => 'tap' !== $kind || $on ];
		}
	}
}
$colors = [ [ '#f7f7f5', '#141414' ], [ '#141414', '#f7f7f5' ], [ '#fbec14', '#ea1414' ], [ '#0086d6', '#141414' ], [ '#b8cad1', '#2842ad' ] ];
$codes  = array_map( [ 'YeffoPrint_Qr_Renderer', 'rows' ], [ 'HTTPS://YEFFODESIGN.COM/V/THANKS', 'https://cornercafe.example.com/drinks-and-more' ] );
$file   = tempnam( sys_get_temp_dir(), 'scan' );
file_put_contents( $file, json_encode( [ 'stands' => $stands, 'colors' => $colors, 'codes' => $codes ] ) );
$js = <<<'JS'
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
const [ , file, page, vault ] = process.argv;
const { stands, colors, codes } = JSON.parse( fs.readFileSync( file, 'utf8' ) );
const window = {};
new Function( 'window', 'document', fs.readFileSync( page, 'utf8' ) )( window, { getElementById: () => null } );
const seen = stands.map( ( s ) => window.YPScan.text( s.kind, s.shape, s.tap, s.code ) );
const contrast = colors.map( ( c ) => window.YPScan.contrast( ...c ) );
// Copies named .mjs: Node reads a plain .js file as an old-style script.
const dir = fs.mkdtempSync( file + '-' );
for ( const [ from, to ] of [ [ 'scan-stand.js', 'scan.mjs' ], [ 'manifold/manifold.js', 'manifold.mjs' ], [ 'manifold/manifold.wasm', 'manifold.wasm' ] ] ) fs.copyFileSync( vault + from, dir + '/' + to );
const load = ( name ) => import( pathToFileURL( dir + '/' + name ).href );
const model = await load( 'scan.mjs' );
const wasm = await ( await load( 'manifold.mjs' ) ).default();
fs.rmSync( dir, { recursive: true } );
wasm.setup();
const maker = model.createScan( wasm ), bad = [], wide = [], grams = [];
const bounds = ( list ) => {
	const all = list.map( ( m ) => m.boundingBox() ), low = [ 0, 1, 2 ].map( ( i ) => Math.min( ...all.map( ( b ) => b.min[ i ] ) ) ), top = [ 0, 1, 2 ].map( ( i ) => Math.max( ...all.map( ( b ) => b.max[ i ] ) ) );
	return { min: low, max: top, w: top[ 0 ] - low[ 0 ], d: top[ 1 ] - low[ 1 ], h: top[ 2 ] - low[ 2 ] };
};
for ( const s of stands ) {
	const what = Object.values( s ).join( ' ' );
	const full = { ...s, count: 1, head: 'Hello there', sub: 'PAY', foot: 'Scan me', name: 'Cafe', icon: 'star', net: [ 'Cafe', 'password' ], sides: [ { head: 'MENU', sub: 'scan', code: 0 }, { head: 'DRINKS', sub: '', code: 1 } ], top: 'TABLE', number: '7', codes };
	// A plain bar for every word: this checks the solids, not the lettering.
	const words = Object.fromEntries( model.texts( full ).map( ( t ) => [ t.key, [ [ [ -t.w / 3, -t.h / 3 ], [ t.w / 3, -t.h / 3 ], [ t.w / 3, t.h / 3 ], [ -t.w / 3, t.h / 3 ] ] ] ] ) );
	const made = maker.build( full, words );
	let code = 0, weight = 0;
	for ( const o of made.objects ) {
		const body = o.flat.frame || o.flat.accent;
		if ( body.isEmpty() || body.decompose().length !== 1 ) bad.push( what + ': ' + o.name + ' is not one solid piece' );
		const box = bounds( Object.values( o.flat ) );
		if ( Math.abs( box.min[ 2 ] ) > 0.001 ) bad.push( what + ': ' + o.name + ' does not lie on the plate' );
		if ( box.w > 240 || box.d > 240 ) bad.push( what + ': ' + o.name + ' is too big for the plate' );
		for ( const m of Object.values( o.flat ) ) weight += m.volume() / 1000 * 1.32;
	}
	// The code alone, without the words around it.
	const bare = maker.build( { ...full, head: '', sub: '', foot: '', name: '', icon: '', net: [ '', '' ], sides: [ { head: '', sub: '', code: 0 } ] }, {} );
	for ( const o of bare.objects ) if ( o.flat.ink && ! o.flat.ink.isEmpty() ) code = Math.max( code, bounds( [ o.flat.ink ] ).w );
	wide.push( code );
	grams.push( weight );
}
console.log( JSON.stringify( { seen, contrast, bad, wide, grams, shapes: model.SHAPES, kinds: model.KINDS } ) );
JS;
$answer = json_decode( (string) shell_exec( 'node --input-type=module -e ' . escapeshellarg( $js ) . ' ' . escapeshellarg( $file ) . ' ' . escapeshellarg( __DIR__ . '/../yeffoprint/assets/js/print-scan.js' ) . ' ' . escapeshellarg( __DIR__ . '/../yeffoprint-core/assets/vault/' ) ), true );
unlink( $file );
$check( is_array( $answer ), 'the page script and the model ran' );
if ( $answer ) {
	$check( array_keys( YeffoPrint_Print_Scan::KINDS ) === $answer['kinds'] && array_keys( YeffoPrint_Print_Scan::SHAPES ) === $answer['shapes'], 'the same stands and shapes' );
	foreach ( $stands as $i => $stand ) {
		$text = YeffoPrint_Print_Scan::size_text( $stand['kind'], $stand['shape'], $stand['tap'], $stand['code'] );
		$made = YeffoPrint_Print_Scan::parse( $stand['kind'], $text );
		$check( $text === $answer['seen'][ $i ], "the page says \"{$answer['seen'][ $i ]}\" and the cart \"$text\"" );
		$check( $made && $made === array_intersect_key( $stand, $made ), "the cart reads \"$text\" ({$stand['kind']})" );
		if ( $stand['code'] ) {
			$check( abs( YeffoPrint_Print_Scan::code_mm( $stand['kind'], $made ) - $answer['wide'][ $i ] ) < 0.05, "$text ({$stand['kind']}): the code is {$answer['wide'][ $i ]} mm wide, not " . YeffoPrint_Print_Scan::code_mm( $stand['kind'], $made ) );
		}
		// Printed with 15% infill, a stand weighs most of its solid weight and never more.
		$grams = YeffoPrint_Print_Scan::weight( $stand['kind'], $made );
		$check( $grams < $answer['grams'][ $i ] * 1.02 && $grams > $answer['grams'][ $i ] * 0.5, "$text ({$stand['kind']}): $grams g against " . round( $answer['grams'][ $i ] ) . ' g solid' );
	}
	foreach ( $colors as $i => $pair ) {
		$check( abs( YeffoPrint_Print_Scan::contrast( ...$pair ) - $answer['contrast'][ $i ] ) < 0.001, 'the same contrast for ' . implode( ' and ', $pair ) );
	}
	foreach ( $answer['bad'] as $line ) {
		$check( false, $line );
	}
}
$check( null === YeffoPrint_Print_Scan::parse( 'wifi', 'Card stand, tap chip inside' ), 'no tap chip on a Wi-Fi stand' );
$check( null === YeffoPrint_Print_Scan::parse( 'review', 'Table tower' ), 'a review stand is not a tower' );
$check( 'WIFI:T:WPA;S:Cafe\\;1;P:a\\\\b\\"c\\:d;;' === YeffoPrint_Print_Scan::wifi_text( 'Cafe;1', 'a\\b"c:d' ), 'Wi-Fi codes escape special characters' );
$check( 'WIFI:T:nopass;S:Open;;' === YeffoPrint_Print_Scan::wifi_text( 'Open', '' ), 'an open network' );
echo $failed ? "Scan stand test: $failed failed\n" : 'Scan stand test: ' . count( $stands ) . " stands passed\n";
exit( $failed ? 1 : 0 );
