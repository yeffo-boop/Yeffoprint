<?php
/**
 * Colors printed into one piece must be one material: PLA and PETG don't bond.
 * Checks how a filament's material is read, which picks an order refuses, and
 * that a YeffoVault's print file never puts two materials on one plate.
 */
define( 'ABSPATH', __DIR__ );
function __( $text ) { return $text; }
class WP_Error {}
class YeffoPrint_Filament_Orders { public static function days() { return 0; } }
$spoolless = [];
class YeffoPrint_Filament_Stock { public static function for_sale( int $id ): bool { global $spoolless; return ! in_array( $id, $spoolless, true ); } }

$meta = [
	1 => [ 'Black', 'PLA Basic' ], 2 => [ 'White', '' ], 3 => [ 'Navy Blue', 'PETG Basic' ], 4 => [ 'Smoke', 'PETG HF' ],
	5 => [ 'Jeans Blue', 'PLA-CF' ], 6 => [ 'Soft Red', 'TPU 95A' ], 7 => [ 'NASA Red', 'PLA' ],
];
class WP_Post { public int $ID; public string $post_title; public function __construct( $id, $title ) { $this->ID = $id; $this->post_title = $title; } }
$gone = [];
function get_posts() { global $meta, $gone; $out = []; foreach ( $meta as $id => $m ) { if ( ! in_array( $id, $gone, true ) ) { $out[] = new WP_Post( $id, $m[0] ); } } return $out; }
function get_post( $id ) { global $meta; return isset( $meta[ $id ] ) ? new WP_Post( $id, $meta[ $id ][0] ) : null; }
function get_post_meta( $id, $key ) {
	global $meta;
	return [ '_yp_filament_line' => $meta[ $id ][1] ?? '', '_yp_filament_in_stock' => true, '_yp_filament_hex' => '#112233', '_yp_print_addons' => [ 'area' => 'Lid', 'text' => true, 'image' => true ] ][ $key ] ?? '';
}
function absint( $n ) { return abs( (int) $n ); }
function sanitize_text_field( $s ) { return $s; }
function sanitize_hex_color( $s ) { return $s; }

require __DIR__ . '/../yeffoprint-core/includes/woocommerce/class-print-vault.php';
require __DIR__ . '/../yeffoprint-core/includes/post-types/class-print-meta.php';

$failed = 0;
$check  = static function ( bool $ok, string $what ) use ( &$failed ): void {
	if ( ! $ok ) {
		echo "FAIL $what\n";
		$failed++;
	}
};
foreach ( [ 1 => 'PLA', 2 => 'PLA', 3 => 'PETG', 4 => 'PETG', 5 => 'PLA', 6 => 'TPU', 7 => 'PLA' ] as $id => $material ) {
	$check( $material === YeffoPrint_Print_Meta::material( [ 'name' => $meta[ $id ][0], 'line' => $meta[ $id ][1] ] ), "{$meta[ $id ][0]} {$meta[ $id ][1]} is $material" );
}
// The type customers read, and its pros and cons.
foreach ( [ 'PLA Basic' => 'PLA', '' => 'PLA', 'PLA-CF' => 'PLA-CF', 'ASA' => 'ASA', 'ABS' => 'ABS', 'PETG HF' => 'PETG', 'PETG-CF10' => 'PETG-CF', 'PAHT-CF' => 'Nylon-CF', 'ABS-GF' => 'ABS-GF', 'TPU 95A' => 'TPU' ] as $line => $type ) {
	$check( $type === YeffoPrint_Print_Meta::type( [ 'name' => 'Black', 'line' => $line ] ), "'$line' reads as $type" );
}
$guide = YeffoPrint_Print_Meta::type_guide( [ [ 'type' => 'Nylon-CF', 'in_stock' => true ], [ 'type' => 'PETG', 'in_stock' => true ], [ 'type' => 'PLA', 'in_stock' => true ], [ 'type' => 'TPU', 'in_stock' => false ] ] );
$check( [ 'PLA', 'PETG', 'Nylon-CF' ] === array_keys( $guide ) && 2 === count( $guide['Nylon-CF'] ), 'the guide lists only types in stock, in order' );
$check( ! array_diff_key( YeffoPrint_Print_Vault::PARTS, YeffoPrint_Print_Vault::PIECES ), 'every YeffoVault part belongs to a piece' );

// The shop sells what has a spool on the filament list; staff screens see the rest as out of stock.
$spoolless = [ 2, 3 ];
$check( [ 1, 4, 5, 6, 7 ] === array_keys( YeffoPrint_Print_Meta::get_filaments() ), 'a color with no spool is not sold' );
$every = YeffoPrint_Print_Meta::get_filaments( true );
$check( 7 === count( $every ) && $every[1]['in_stock'] && ! $every[3]['in_stock'], 'staff see it as out of stock' );
$spoolless = [];

/** picks: name or part => filament; extra: text, image, logo filaments. */
$fine = static function ( bool $vault, array $colors, array $extra = [] ): bool {
	$picks = [];
	foreach ( $colors as $key => $id ) {
		$picks[] = [ 'slot' => $vault ? YeffoPrint_Print_Vault::PARTS[ $key ][0] : $key, 'filament_id' => $id ] + ( $vault ? [ 'part' => $key ] : [] );
	}
	return null === YeffoPrint_Print_Meta::material_error( 9, $picks, [
		'text' => isset( $extra['text'] ) ? 'Hi' : '', 'text_color' => isset( $extra['text'] ) ? [ 'filament_id' => $extra['text'] ] : null,
		'image_id' => isset( $extra['image'] ) || isset( $extra['logo'] ) ? 5 : 0, 'image_color' => isset( $extra['image'] ) ? [ 'filament_id' => $extra['image'] ] : null,
		'image_style' => isset( $extra['logo'] ) ? [ 'matches' => array_map( static fn( $id ) => [ 'filament_id' => $id ], $extra['logo'] ) ] : null,
	] );
};
$case = [ 'lid' => 1, 'lettering' => 2, 'base' => 1, 'name' => 2, 'insert' => 1, 'ring3' => 2, 'ring10' => 5, 'latch' => 1 ];
$check( $fine( true, $case ), 'an all PLA case' );
$check( $fine( true, array_merge( $case, [ 'latch' => 3 ] ) ), 'PETG latches on a PLA case' );
$check( $fine( true, array_merge( $case, [ 'base' => 3, 'name' => 4 ] ) ), 'a PETG base with PETG front text' );
foreach ( [ 'lid', 'lettering', 'base', 'name', 'insert', 'ring3', 'ring10' ] as $part ) {
	$check( ! $fine( true, array_merge( $case, [ $part => 3 ] ) ), "PETG for only the $part is refused" );
}
$check( $fine( true, $case, [ 'text' => 2 ] ), 'PLA text on a PLA lid' );
$check( ! $fine( true, $case, [ 'text' => 3 ] ), 'PETG text on a PLA lid is refused' );
$check( ! $fine( true, $case, [ 'image' => 3 ] ), 'a PETG image on a PLA lid is refused' );
$check( ! $fine( true, $case, [ 'logo' => [ 1, 0, 3 ] ] ), 'one PETG logo color on a PLA lid is refused' );
$check( $fine( false, [ 'Lid' => 1, 'Base' => 3, 'Insert' => 6 ], [ 'text' => 2 ] ), 'separate parts can each be any material' );
$check( ! $fine( false, [ 'LID' => 3, 'Base' => 1 ], [ 'text' => 2 ] ), 'PLA text on a PETG lid is refused' );
$check( $fine( false, [ 'Lid' => 3, 'Base' => 1 ], [ 'text' => 4 ] ), 'PETG text on a PETG lid' );
$gone = [ 4 ];
$check( ! $fine( false, [ 'Lid' => 3 ], [ 'text' => 3 ] ), 'text in the lid’s own color, the only PETG, is refused' );
$check( $fine( false, [ 'Lid' => 3 ] ), 'a PETG lid with nothing on it' );

$js = <<<'JS'
const { pathToFileURL } = require( 'url' ), fs = require( 'fs' );
// A copy named .mjs, so Node reads it as a module.
const copy = require( 'path' ).join( fs.mkdtempSync( require( 'os' ).tmpdir() + '/yp3mf-' ), '3mf.mjs' );
fs.copyFileSync( process.argv[ 1 ], copy );
import( pathToFileURL( copy ).href ).then( ( { plan } ) => {
	fs.rmSync( require( 'path' ).dirname( copy ), { recursive: true } );
	const box = ( w, d, h ) => ( { boundingBox: () => ( { min: [ 0, 0, 0 ], max: [ w, d, h ] } ) } );
	const o = { L: {}, parts: [ [ 'lid', box( 150, 100, 20 ) ], [ 'lettering', box( 90, 50, 1 ) ], [ 'base', box( 150, 120, 40 ) ], [ 'insert', box( 140, 90, 20 ) ], [ 'ring3', box( 130, 80, 1 ) ], [ 'latch', box( 20, 30, 8 ) ], [ 'latch', box( 20, 30, 8 ) ], [ 'nameplate', box( 60, 15, 2 ) ], [ 'name', box( 50, 9, 1 ) ] ] };
	const petg = { n: 'PETG', m: 'PETG' };
	const run = ( c ) => { try { return plan( o, c, 3, petg ).map( ( p ) => p.name + ':' + p.colors.join( '' ) ).join( '|' ); } catch ( e ) { return 'refused'; } };
	const all = { lid: 'a', lettering: 'b', base: 'a', name: 'b', insert: 'a', ring3: 'b', latch: 'a' };
	console.log( [ all, { ...all, latch: 'n' }, { ...all, base: 'n', name: 'm' }, { ...all, insert: 'n', ring3: 'n', latch: 'n' }, { ...all, lettering: 'n' }, { ...all, insert: 'c', ring3: 'd', latch: 'a' } ].map( run ).join( '\n' ) );
	// A photo lid's back is the lid's material and prints on its own plate.
	o.parts.push( [ 'photoback', box( 80, 60, 5 ) ] );
	console.log( run( { ...all, lid: 'n', lettering: 'n' } ) );
} );
JS;
$plates = trim( (string) shell_exec( 'node -e ' . escapeshellarg( $js ) . ' ' . escapeshellarg( __DIR__ . '/../yeffoprint-core/assets/vault/yeffovault-3mf.js' ) . ' 2>/dev/null' ) );
$want   = implode( "\n", [
	'1 Lid:ab|2 Base:a|3 Insert and small parts:ab',
	'1 Lid:ab|2 Base:a|3 Insert and small parts (PLA):ab|4 Small parts (PETG):n',
	'1 Lid:ab|2 Base:n|3 Insert and small parts (PLA):ab|4 Small parts (PETG):nm',
	'1 Lid:ab|2 Base:a|3 Insert and small parts (PETG):n|4 Small parts (PLA):ab',
	'refused',
	'1 Lid:ab|2 Base:a|3 Insert:cd|4 Small parts:ab',
	'1 Lid:n|2 Base:a|3 Insert and small parts:ab|4 Photo back:n',
] );
$check( $want === $plates, "plates keep materials apart:\n$plates" );

// The starting color: solid PLA, then any PLA, then anything in stock.
$color = static fn( int $id, string $material, string $finish, bool $stock = true ): array => [ 'id' => $id, 'material' => $material, 'finish' => $finish, 'in_stock' => $stock ];
$asa   = $color( 1, 'ABS', 'solid' );
$check( 3 === YeffoPrint_Print_Meta::first_available( [ $asa, $color( 2, 'PLA', 'matte' ), $color( 3, 'PLA', 'solid' ), $color( 4, 'PLA', 'solid' ) ] ), 'starts in the first solid PLA' );
$check( 2 === YeffoPrint_Print_Meta::first_available( [ $asa, $color( 2, 'PLA', 'silk' ), $color( 3, 'PLA', 'solid', false ) ] ), 'an out of stock PLA is passed over' );
$check( 1 === YeffoPrint_Print_Meta::first_available( [ $color( 5, 'PLA', 'solid', false ), $asa ] ), 'no PLA in stock: what there is' );
$check( 5 === YeffoPrint_Print_Meta::first_available( [ $color( 5, 'PLA', 'solid', false ) ] ) && 0 === YeffoPrint_Print_Meta::first_available( [] ), 'nothing in stock' );

echo $failed ? "$failed failed\n" : "Print materials: ok\n";
exit( $failed ? 1 : 0 );
