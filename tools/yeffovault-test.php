<?php
/**
 * YeffoVault: the shop's slot limits (class-print-vault.php fits()) must match
 * the model that draws and prints the case (assets/vault/yeffovault-model.js
 * layout()), or a customer could order a case that can't be built. Also checks
 * the size text that carries the counts through the cart and the order, and
 * that the storage box holds what its page says, and that shipping's weight and
 * closed size (measure()) match sliced files and the model, and that a photo
 * lid's window (class-vault-photo.php) is the same size in both.
 */
define( 'ABSPATH', __DIR__ );
require __DIR__ . '/../yeffoprint-core/includes/woocommerce/class-print-vault.php';
require __DIR__ . '/../yeffoprint-core/includes/woocommerce/class-vault-photo.php';

$js = <<<'JS'
const fs = require( 'fs' );
const src = fs.readFileSync( process.argv[ 1 ], 'utf8' ).replace( 'export function createVault', 'function createVault' );
// layout() is plain arithmetic, so the modeller itself isn't needed.
const vault = new Function( src + ';return createVault;' )()( {}, { w: 1, cap: 1, glyphs: [] } );
const out = [];
// A step below 13, 10 and 6 slots a column still lands on both sides of every limit.
for ( let a = 0; a <= 208; a += a > 12 ? 13 : 1 ) for ( let b = 0; b <= 121; b += b > 9 ? 10 : 1 ) for ( let c = 0; c <= 43; c++ ) out.push( a + b + c && vault.layout( 'field', a, b, c ) ? 1 : 0 );
for ( let pens = 0; pens <= 11; pens++ ) for ( let needles = 0; needles <= 30; needles++ ) for ( let pads = 0; pads <= 3; pads++ ) out.push( vault.layout( 'field', { pens, needles, pads } ) ? 1 : 0 );
// A case's closed size: its hinges and latches stand out this far.
const outside = {};
const size = ( key, ...pick ) => { const L = vault.layout( 'field', ...pick ); const p = L && vault.photoArea( L ); if ( L ) outside[ key ] = [ L.w + 6.8, L.d + 24.7, L.H, p ? p.w : 0, p ? p.h : 0 ].map( ( mm ) => Math.round( mm * 10 ) / 10 ); };
for ( let a = 0; a <= 100; a += 3 ) for ( let b = 0; b <= 40; b++ ) if ( a + b ) size( 'v' + a + ',' + b, a, b );
for ( let a = 0; a <= 195; a += 7 ) for ( let b = 0; b <= 110; b += 6 ) for ( let c = 0; c <= 42; c += 3 ) if ( a + b + c ) size( 'v' + [ a, b, c ], a, b, c );
const caddy = {};
for ( let a = 0; a <= 45; a += 4 ) for ( let b = 0; b <= 21; b++ ) for ( let c = 0; c <= 8; c++ ) for ( let wide = 0; wide <= 6; wide++ ) for ( let narrow = 0; narrow <= 9; narrow++ ) {
	const L = vault.layout( 'field', { caddy: { n3: a, n10: b, n30: c, wide, narrow } } );
	caddy[ [ a, b, c, wide, narrow ] ] = L ? [ L.w, L.d, L.H ] : 0;
}
for ( let pens = 1; pens <= 10; pens++ ) for ( let needles = 0; needles <= 27; needles++ ) for ( let pads = 0; pads <= 2; pads++ ) size( 'p' + [ pens, needles, pads ], { pens, needles, pads } );
for ( const box of [ 's', 'm', 'l' ] ) for ( const set of [ '', 'bins', 'batteries', 'cards' ] ) size( 'b' + box + ',' + set, { box, set } );
const box = {};
for ( const size of [ 's', 'm', 'l' ] ) for ( const set of [ '', 'bins', 'batteries', 'cards' ] ) {
	const L = vault.layout( 'field', { box: size, set } );
	const n = ( type ) => L.slots.filter( ( s ) => type === s.type ).length;
	const room = 'Inside ' + [ L.IW, L.ID, L.H - L.S.floor - L.S.top - 2.7 ].map( ( mm ) => ( mm / 25.4 ).toFixed( 1 ) ).join( ' x ' ) + '"';
	box[ size + set ] = { room, fits: { '': 'One open space', bins: L.sections + ' sections', batteries: n( 'aa' ) + ' AA + ' + n( 'aaa' ) + ' AAA', cards: n( 'sd' ) + ' SD + ' + n( 'msd' ) + ' microSD' + ( n( 'pocket' ) ? ' + USB pocket' : '' ) }[ set ] };
}
console.log( out.join( '' ) + '|' + JSON.stringify( box ) + '|' + JSON.stringify( outside ) + '|' + JSON.stringify( caddy ) );
JS;
[ $model, $box, $outside, $caddies ] = explode( '|', trim( (string) shell_exec( 'node -e ' . escapeshellarg( $js ) . ' ' . escapeshellarg( __DIR__ . '/../yeffoprint-core/assets/vault/yeffovault-model.js' ) ) ) . '|||', 4 );
$box     = json_decode( $box, true );
$outside = json_decode( $outside, true ) ?: [];
$caddies = json_decode( rtrim( $caddies, '|' ), true ) ?: [];

$failed = 0;
$check  = static function ( bool $ok, string $what ) use ( &$failed ): void {
	if ( ! $ok ) {
		echo "FAIL $what\n";
		$failed++;
	}
};

$i = 0;
for ( $a = 0; $a <= 208; $a += $a > 12 ? 13 : 1 ) {
	for ( $b = 0; $b <= 121; $b += $b > 9 ? 10 : 1 ) {
		for ( $c = 0; $c <= 43; $c++, $i++ ) {
			$check( ( '1' === ( $model[ $i ] ?? '' ) ) === YeffoPrint_Print_Vault::fits( $a, $b, $c ), "$a x 3 mL + $b x 10 mL + $c x 30 mL fits the same in PHP and JS" );
		}
	}
}
$check( $i + 12 * 31 * 4 === strlen( $model ), 'the model answered for every count' );
$fits = static fn( int ...$n ): bool => YeffoPrint_Print_Vault::fits( ...$n );
$check( $fits( 195, 0 ) && ! $fits( 196, 0 ) && $fits( 0, 110 ) && ! $fits( 0, 111 ) && $fits( 0, 0, 42 ) && ! $fits( 0, 0, 43 ), 'the most of each vial in one case' );

for ( $pens = 0; $pens <= 11 && ! $failed; $pens++ ) {
	for ( $needles = 0; $needles <= 30; $needles++ ) {
		for ( $pads = 0; $pads <= 3; $pads++, $i++ ) {
			$check( ( '1' === $model[ $i ] ) === YeffoPrint_Print_Vault::pens_fit( $pens, $needles, $pads ), "$pens pens + $needles needles + $pads pad pockets fits the same in PHP and JS" );
		}
	}
}
$check( 18 === YeffoPrint_Print_Vault::pen_limits()[1][1], 'two pens and a pad pocket leave room for 18 needles' );

foreach ( [ [ 1, 0, 0 ], [ 2, 18, 1 ], [ 1, 1, 0 ], [ 3, 0, 2 ], [ 6, 27, 0 ] ] as $counts ) {
	$text = YeffoPrint_Print_Vault::pens_text( ...$counts );
	$check( YeffoPrint_Print_Vault::parse_pens( $text ) === $counts && null === YeffoPrint_Print_Vault::parse_size( $text ), "pen case text round trip: $text" );
}
foreach ( [ '', '0 pens', '1 pens', '18 needles', '2 pens + 0 needles', '2 pens + 1 alcohol pad pocket + 18 needles', '8 x 3 mL' ] as $bad ) {
	$check( null === YeffoPrint_Print_Vault::parse_pens( $bad ), "pen case text refused: '$bad'" );
}

foreach ( [ [ 8, 4 ], [ 25, 0 ], [ 0, 6 ], [ 100, 0 ], [ 0, 0, 1 ], [ 8, 0, 2 ], [ 8, 4, 2 ], [ 0, 4, 12 ] ] as $counts ) {
	$counts[2] = $counts[2] ?? 0;
	$check( YeffoPrint_Print_Vault::parse_size( YeffoPrint_Print_Vault::size_text( ...$counts ) ) === $counts, 'size text round trip ' . implode( '+', $counts ) );
}
foreach ( [ '', ' + ', '0 x 3 mL', '08 x 3 mL', ' + 4 x 10 mL', '8 x 3 mL + ', '4 x 10 mL + 8 x 3 mL', '8 x 3 mL + 4 x 10 mL extra', '8 x 3 mL4 x 10 mL', '2 x 30 mL + 8 x 3 mL', '8 x 3 mL + 1 wide cup + tray' ] as $bad ) {
	$check( null === YeffoPrint_Print_Vault::parse_size( $bad ), "size text refused: '$bad'" );
}

foreach ( YeffoPrint_Print_Vault::BOXES as $size => [ $name, $room ] ) {
	foreach ( YeffoPrint_Print_Vault::INSERTS as $set => [ $label, $end, $fits ] ) {
		$made = $box[ $size . $set ] ?? [];
		$text = YeffoPrint_Print_Vault::box_text( $size, $set );
		$check( ( $made['room'] ?? '' ) === $room, "$name box: the page says $room, the model " . ( $made['room'] ?? 'nothing' ) );
		$check( ( $made['fits'] ?? '' ) === $fits[ $size ], "$text: the page says {$fits[ $size ]}, the model " . ( $made['fits'] ?? 'nothing' ) );
		$check( [ $size, $set ] === YeffoPrint_Print_Vault::parse_box( $text ) && null === YeffoPrint_Print_Vault::parse_size( $text ) && null === YeffoPrint_Print_Vault::parse_pens( $text ), "storage box text round trip: $text" );
	}
}
$check( null === YeffoPrint_Print_Vault::parse_box( 'Medium box with vials' ), 'storage box text refused' );

// The YeffoCaddy: what fits, how big it is, and its size text.
$check( count( $caddies ) > 10000, 'the model gave its caddies' );
foreach ( $caddies as $key => $mm ) {
	$counts = array_map( 'intval', explode( ',', $key ) );
	$check( (bool) $mm === YeffoPrint_Print_Vault::caddy_fits( ...$counts ), "caddy $key fits the same in PHP and JS" );
	if ( $mm ) {
		$name = YeffoPrint_Print_Vault::caddy_text( ...$counts );
		$made = YeffoPrint_Print_Vault::measure( $name );
		$check( $counts === YeffoPrint_Print_Vault::parse_caddy( $name ) && null === YeffoPrint_Print_Vault::parse_size( $name ), "caddy text round trip: $name" );
		$check( $made && [ (float) $mm[0], (float) $mm[1], (float) $mm[2] ] === [ $made['w'], $made['d'], $made['h'] ], "$name: the size matches the model" );
	}
}
foreach ( [ '', 'tray', ' + tray', '2 x 10 mL', '1 wide cups + tray', '1 narrow cup + 1 wide cup + tray', '2 x 10 mL + tray + tray' ] as $bad ) {
	$check( null === YeffoPrint_Print_Vault::parse_caddy( $bad ), "caddy text refused: '$bad'" );
}

// Closed size, for shipping, against the model for every kind of case.
$text = static function ( string $key ): string {
	$pick = explode( ',', substr( $key, 1 ) );
	if ( 'c' === $key[0] ) {
		return YeffoPrint_Print_Vault::caddy_text( ...array_map( 'intval', $pick ) );
	}
	return 'b' === $key[0] ? YeffoPrint_Print_Vault::box_text( ...$pick ) : ( 'p' === $key[0] ? YeffoPrint_Print_Vault::pens_text( ...array_map( 'intval', $pick ) ) : YeffoPrint_Print_Vault::size_text( ...array_map( 'intval', $pick ) ) );
};
$check( count( $outside ) > 1000, 'the model gave its closed sizes' );
foreach ( $outside as $key => $mm ) {
	$made = YeffoPrint_Print_Vault::measure( $text( $key ) );
	$check( $made && abs( $made['w'] - $mm[0] ) < 0.2 && abs( $made['d'] - $mm[1] ) < 0.2 && abs( $made['h'] - $mm[2] ) < 0.2, $text( $key ) . ': the closed size matches the model' );
	$photo = YeffoPrint_Vault_Photo::area( $text( $key ) ) ?? [ 'w' => 0, 'h' => 0 ];
	$check( abs( $photo['w'] - $mm[3] ) < 0.06 && abs( $photo['h'] - $mm[4] ) < 0.06, $text( $key ) . ': the photo window matches the model' );
}

// Grams from slicing the model (PrusaSlicer, 3 walls, 8 top and bottom layers, 15% infill, PLA 1.32 g/cc).
$sliced = [
	'bl,' => 453, 'bl,bins' => 611, 'bm,bins' => 367, 'bl,cards' => 784, 'bm,cards' => 450, 'bm,' => 275,
	'bs,bins' => 205, 'bs,cards' => 236, 'bs,' => 161, 'bs,batteries' => 233, 'bm,batteries' => 439, 'bl,batteries' => 782, 'p1,0,0' => 258,
	'p2,0,0' => 269, 'p1,9,0' => 295, 'p3,0,2' => 515, 'v1,0' => 173, 'v10,0' => 189, 'v0,4' => 193,
	'v25,0' => 306, 'v0,12' => 264, 'v8,4' => 262, 'v60,0' => 604, 'v0,40' => 664, 'v20,10' => 464,
	'p2,18,1' => 482, 'p4,18,1' => 610, 'p6,0,0' => 527, 'v100,0' => 892, 'v50,14' => 762,
	'v0,0,1' => 218, 'v0,0,4' => 291, 'v0,0,12' => 517, 'v0,0,42' => 1337, 'v8,4,2' => 396, 'v10,0,2' => 327, 'v0,10,2' => 413, 'v20,5,4' => 670,
	'v50,10,6' => 1182, 'v195,0' => 1612, 'v0,110' => 1514, 'v120,20' => 1444, 'p10,0,0' => 798, 'p7,18,1' => 821,
	'c0,2,0,1,1' => 175, 'c6,4,0,1,1' => 239, 'c12,4,0,0,0' => 142, 'c3,0,0,0,1' => 102, 'c6,2,1,1,1' => 247, 'c0,0,3,0,0' => 112, 'c0,0,0,3,1' => 281, 'c0,0,0,0,1' => 99, 'c30,0,0,1,1' => 344,
];
foreach ( $sliced as $key => $grams ) {
	$made = YeffoPrint_Print_Vault::measure( $text( $key ) );
	$check( $made && abs( $made['grams'] - $grams ) < max( 8, $grams * 0.045 ), $text( $key ) . ": weighs $grams g sliced, " . round( $made['grams'] ?? 0 ) . ' g worked out' );
}
$check( null === YeffoPrint_Print_Vault::measure( '' ) && null === YeffoPrint_Print_Vault::measure( '150 x 3 mL + 80 x 10 mL' ), 'no weight for a case that can\'t be made' );

echo $failed ? "YeffoVault: $failed failed\n" : "YeffoVault: PHP and model agree on every slot count, vials, pens, storage boxes and caddies\n";
exit( $failed ? 1 : 0 );
