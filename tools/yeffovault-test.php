<?php
/**
 * YeffoVault: the shop's slot limits (class-print-vault.php fits()) must match
 * the model that draws and prints the case (assets/vault/yeffovault-model.js
 * layout()), or a customer could order a case that can't be built. Also checks
 * the size text that carries the counts through the cart and the order, and
 * that the storage box holds what its page says.
 */
define( 'ABSPATH', __DIR__ );
require __DIR__ . '/../yeffoprint-core/includes/woocommerce/class-print-vault.php';

$js = <<<'JS'
const fs = require( 'fs' );
const src = fs.readFileSync( process.argv[ 1 ], 'utf8' ).replace( 'export function createVault', 'function createVault' );
// layout() is plain arithmetic, so the modeller itself isn't needed.
const vault = new Function( src + ';return createVault;' )()( {}, { w: 1, cap: 1, glyphs: [] } );
const out = [];
for ( let a = 0; a <= 102; a++ ) for ( let b = 0; b <= 42; b++ ) out.push( a + b && a <= 100 && b <= 40 && vault.layout( 'field', a, b ) ? 1 : 0 );
for ( let pens = 0; pens <= 7; pens++ ) for ( let needles = 0; needles <= 30; needles++ ) for ( let pads = 0; pads <= 3; pads++ ) out.push( vault.layout( 'field', { pens, needles, pads } ) ? 1 : 0 );
const box = {};
for ( const size of [ 's', 'm', 'l' ] ) for ( const set of [ '', 'bins', 'batteries', 'cards' ] ) {
	const L = vault.layout( 'field', { box: size, set } );
	const n = ( type ) => L.slots.filter( ( s ) => type === s.type ).length;
	const room = 'Inside ' + [ L.IW, L.ID, L.H - L.S.floor - L.S.top - 2.7 ].map( ( mm ) => ( mm / 25.4 ).toFixed( 1 ) ).join( ' x ' ) + '"';
	box[ size + set ] = { room, fits: { '': 'One open space', bins: L.sections + ' sections', batteries: n( 'aa' ) + ' AA + ' + n( 'aaa' ) + ' AAA', cards: n( 'sd' ) + ' SD + ' + n( 'msd' ) + ' microSD' + ( n( 'pocket' ) ? ' + USB pocket' : '' ) }[ set ] };
}
console.log( out.join( '' ) + '|' + JSON.stringify( box ) );
JS;
[ $model, $box ] = explode( '|', trim( (string) shell_exec( 'node -e ' . escapeshellarg( $js ) . ' ' . escapeshellarg( __DIR__ . '/../yeffoprint-core/assets/vault/yeffovault-model.js' ) ) ) . '|', 2 );
$box = json_decode( rtrim( $box, '|' ), true );

$failed = 0;
$check  = static function ( bool $ok, string $what ) use ( &$failed ): void {
	if ( ! $ok ) {
		echo "FAIL $what\n";
		$failed++;
	}
};

$check( 103 * 43 + 8 * 31 * 4 === strlen( $model ), 'the model answered for every count' );
for ( $a = 0, $i = 0; $a <= 102 && ! $failed; $a++ ) {
	for ( $b = 0; $b <= 42; $b++, $i++ ) {
		$check( ( '1' === $model[ $i ] ) === YeffoPrint_Print_Vault::fits( $a, $b ), "$a x 3 mL + $b x 10 mL fits the same in PHP and JS" );
	}
}

for ( $pens = 0; $pens <= 7 && ! $failed; $pens++ ) {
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

foreach ( [ [ 8, 4 ], [ 25, 0 ], [ 0, 6 ], [ 100, 0 ] ] as $counts ) {
	$check( YeffoPrint_Print_Vault::parse_size( YeffoPrint_Print_Vault::size_text( ...$counts ) ) === $counts, 'size text round trip ' . implode( '+', $counts ) );
}
foreach ( [ '', ' + ', '0 x 3 mL', '08 x 3 mL', ' + 4 x 10 mL', '8 x 3 mL + ', '4 x 10 mL + 8 x 3 mL', '8 x 3 mL + 4 x 10 mL extra' ] as $bad ) {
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

echo $failed ? "YeffoVault: $failed failed\n" : "YeffoVault: PHP and model agree on every slot count, vials, pens and storage boxes\n";
exit( $failed ? 1 : 0 );
