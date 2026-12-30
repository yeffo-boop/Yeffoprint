<?php
/**
 * Customizable 3D prints (class-print-kit.php): the page's wording and price
 * (yeffoprint/assets/js/print-kit.js) must match the cart's, every size needs
 * its sliced weight (tools/print-kit-weights.mjs), and every one must build as
 * solid pieces that lie on a P1S plate (assets/vault/*-kit.js).
 */
define( 'ABSPATH', __DIR__ );
class WP_Error {
	public $message;
	public function __construct( $code = '', $message = '' ) {
		$this->message = $message;
	}
}
class YeffoPrint_Print_Meta {
	public const PRICE = 'price';
}
$meta = [];
function get_post_meta( $id, $key ) {
	return $GLOBALS['meta'][ $key ] ?? '';
}
function sanitize_text_field( $text ) {
	return trim( $text );
}
function __( $text ) {
	return $text;
}
require __DIR__ . '/../yeffoprint-core/includes/woocommerce/class-print-kit.php';

$failed = 0;
$check  = static function ( bool $ok, string $what ) use ( &$failed ): void {
	if ( ! $ok ) {
		echo "FAIL $what\n";
		$failed++;
	}
};
$weights = require __DIR__ . '/../yeffoprint-core/includes/data/print-kit-weights.php';

$all = [];
foreach ( YeffoPrint_Print_Kit::KINDS as $kind => $piece ) {
	$meta  = [ YeffoPrint_Print_Kit::META => YeffoPrint_Print_Kit::sanitize( [ 'kind' => $kind ] ), 'price' => YeffoPrint_Print_Kit::ITEMS[ $kind ][2] ];
	$sizes = [ [] ];
	foreach ( $piece['options'] as $key => [ , $choices ] ) {
		$sizes = array_merge( ...array_map( static fn( array $made ): array => array_map( static fn( array $choice ): array => $made + [ $key => $choice[0] ], $choices ), $sizes ) );
	}
	$cheapest = INF;
	foreach ( $sizes as $made ) {
		$text = YeffoPrint_Print_Kit::size_text( $kind, $made );
		$check( YeffoPrint_Print_Kit::parse( $kind, $text ) == $made, "$kind: reads back \"$text\"" );
		$grams = $weights[ $kind ][ $text ][0] ?? [];
		$check( [] === array_diff_key( $grams, $piece['parts'] ) && array_sum( $grams ) > 5, "$kind: weight of \"$text\"" );
		$price    = YeffoPrint_Print_Kit::price( 1, $text );
		$cheapest = min( $cheapest, $price );
		$all[]    = [ 'line' => $piece['line'], 'kind' => $kind, 'made' => $made, 'options' => $piece['options'], 'icon' => null === $piece['icon'] ? '' : 'sprig', 'base' => $meta['price'], 'adds' => YeffoPrint_Print_Kit::settings( 1 )['adds'], 'text' => $text, 'price' => $price ];
	}
	$check( $cheapest === YeffoPrint_Print_Kit::from_price( 1 ), "$kind: the lowest price" );
	$check( count( $sizes ) === count( $weights[ $kind ] ?? [] ), "$kind: no leftover weights" );
}

// What customers type.
$typed = static fn( array $raw ) => YeffoPrint_Print_Kit::clean( 'price', 'Set of 3 price stands', $raw );
$row   = $typed( [ 'rows' => [ [ 'name' => 'Soap', 'price' => '$22.50' ], [ 'name' => '', 'price' => ' 8 ' ] ] ] );
$check( is_array( $row ) && '22.50' === $row['rows'][0]['price'] && '8' === $row['rows'][1]['price'] && 3 === count( $row['rows'] ), 'prices keep their cents' );
$check( $typed( [ 'rows' => [ [ 'price' => '3/$5' ] ] ] ) instanceof WP_Error, 'a price the tiles can’t show is refused' );
$check( $typed( [ 'rows' => [] ] ) instanceof WP_Error, 'an empty set is refused' );
$check( YeffoPrint_Print_Kit::clean( 'sign', 'Oval sign, 7 in wide', [] ) instanceof WP_Error, 'a sign without a name is refused' );

// A clicker is priced by its letters, and colors a size doesn't have are left out.
$keys = static fn( string $name ) => YeffoPrint_Print_Kit::clean( 'clicker', '4 keys', [ 'words' => [ 'name' => $name ] ] );
$check( is_array( $keys( 'ma ya' ) ) && 'MAYA' === $keys( 'ma ya' )['words']['name'], 'clicker letters are capitals without spaces' );
$check( $keys( 'MAY' ) instanceof WP_Error, 'a clicker with the wrong number of keys is refused' );
$meta = [ YeffoPrint_Print_Kit::META => YeffoPrint_Print_Kit::sanitize( [ 'kind' => 'clicker' ] ), 'price' => 9 ];
$check( [ 'key3', 'key4' ] === YeffoPrint_Print_Kit::unused_parts( 1, '2 keys' ), 'a two-letter clicker has two key colors' );

$file = tempnam( sys_get_temp_dir(), 'kit' );
file_put_contents( $file, json_encode( $all ) );
$js = <<<'JS'
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
const [ , file, page, vault ] = process.argv;
const all = JSON.parse( fs.readFileSync( file, 'utf8' ) );
const window = {}, bad = [];
new Function( 'window', 'document', fs.readFileSync( page, 'utf8' ) )( window, { getElementById: () => null } );
// Copies named .mjs: Node reads a plain .js file as an old-style script.
const dir = fs.mkdtempSync( file + '-' );
for ( const [ from, to ] of [ [ 'kit-tools.js', 'tools.mjs' ], [ 'market-kit.js', 'market.mjs' ], [ 'play-kit.js', 'play.mjs' ], [ 'manifold/manifold.js', 'manifold.mjs' ], [ 'manifold/manifold.wasm', 'manifold.wasm' ] ] ) fs.copyFileSync( vault + from, dir + '/' + to );
const load = ( name ) => import( pathToFileURL( dir + '/' + name ).href );
const wasm = await ( await load( 'manifold.mjs' ) ).default();
wasm.setup();
const tools = ( await load( 'tools.mjs' ) ).createTools( wasm );
const lines = { market: ( await load( 'market.mjs' ) ).createMarket( wasm, tools ), play: ( await load( 'play.mjs' ) ).createPlay( wasm, tools ) };
fs.rmSync( dir, { recursive: true } );
for ( const k of all ) {
	const what = k.kind + ' ' + k.text;
	if ( window.YPKit.text( k.options, k.made ) !== k.text ) bad.push( what + ': the page words it differently' );
	if ( window.YPKit.price( k.base, k.adds, k.made ) !== k.price ) bad.push( what + ': the page has another price' );
	const s = { kind: k.kind, made: k.made, words: { name: k.made.keys ? 'ABCDEFGH'.slice( 0, +k.made.keys ) : 'Cafe', line: 'BREAD', happy: 'HI', grumpy: 'NO' }, rows: Array.from( { length: +k.made.count || 0 }, () => ( { name: 'SOAP', price: '11' } ) ), font: 'bold', icon: k.icon };
	// A plain bar for every word: this checks the solids, not the lettering.
	const words = Object.fromEntries( lines[ k.line ].texts( s ).map( ( t ) => [ t.key, [ [ [ -t.w / 3, -t.h / 3 ], [ t.w / 3, -t.h / 3 ], [ t.w / 3, t.h / 3 ], [ -t.w / 3, t.h / 3 ] ] ] ] ) );
	for ( const o of lines[ k.line ].build( s, words ).objects.filter( ( q ) => q.flat ) ) {
		const whole = tools.U( Object.values( o.flat ) ), b = whole.boundingBox();
		if ( whole.isEmpty() || whole.decompose().length !== ( o.moving || 1 ) ) bad.push( what + ': ' + o.name + ( o.moving ? ' has joints that are stuck or loose' : ' is not one solid piece' ) );
		if ( Math.abs( b.min[ 2 ] ) > 0.001 ) bad.push( what + ': ' + o.name + ' does not lie on the plate' );
		if ( b.max[ 0 ] - b.min[ 0 ] > 246 || b.max[ 1 ] - b.min[ 1 ] > 246 || b.max[ 2 ] > 250 ) bad.push( what + ': ' + o.name + ' is too big for the plate' );
	}
}
// The gear spinner's small gears must never run into the ring or the middle while it turns.
for ( const size of [ 'small', 'large' ] ) for ( const turned of [ 0, 7, 16 ] ) {
	const o = lines.play.spinner( { kind: 'spinner', made: { size }, words: {}, rows: [] }, {}, false, turned ).objects;
	const at = ( name ) => o.filter( ( q ) => name === q.name ).flatMap( ( q ) => q.seen.map( ( w ) => w[ 1 ] ) );
	for ( const other of [ ...at( 'Ring' ), ...at( 'Middle gear' ) ] ) for ( const gear of at( 'Small gear' ) ) if ( gear.intersect( other ).volume() > 0.3 ) bad.push( 'spinner ' + size + ': the gears jam at ' + turned + ' degrees' );
}
console.log( JSON.stringify( { bad } ) );
JS;
$answer = json_decode( (string) shell_exec( 'node --input-type=module -e ' . escapeshellarg( $js ) . ' ' . escapeshellarg( $file ) . ' ' . escapeshellarg( __DIR__ . '/../yeffoprint/assets/js/print-kit.js' ) . ' ' . escapeshellarg( __DIR__ . '/../yeffoprint-core/assets/vault/' ) ), true );
unlink( $file );
$check( is_array( $answer ), 'the page script and the model ran' );
foreach ( $answer['bad'] ?? [] as $what ) {
	$check( false, $what );
}
echo $failed ? "$failed failed\n" : 'Customizable print checks passed (' . count( $all ) . " sizes)\n";
exit( $failed ? 1 : 0 );
