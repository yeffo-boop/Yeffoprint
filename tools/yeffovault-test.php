<?php
/**
 * YeffoVault: the shop's slot limits (class-print-vault.php fits()) must match
 * the model that draws and prints the case (assets/vault/yeffovault-model.js
 * layout()), or a customer could order a case that can't be built. Also checks
 * the size text that carries the counts through the cart and the order.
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
console.log( out.join( '' ) );
JS;
$model = trim( (string) shell_exec( 'node -e ' . escapeshellarg( $js ) . ' ' . escapeshellarg( __DIR__ . '/../yeffoprint-core/assets/vault/yeffovault-model.js' ) ) );

$failed = 0;
$check  = static function ( bool $ok, string $what ) use ( &$failed ): void {
	if ( ! $ok ) {
		echo "FAIL $what\n";
		$failed++;
	}
};

$check( 103 * 43 === strlen( $model ), 'the model answered for every count' );
for ( $a = 0, $i = 0; $a <= 102 && ! $failed; $a++ ) {
	for ( $b = 0; $b <= 42; $b++, $i++ ) {
		$check( ( '1' === $model[ $i ] ) === YeffoPrint_Print_Vault::fits( $a, $b ), "$a x 3 mL + $b x 10 mL fits the same in PHP and JS" );
	}
}

foreach ( [ [ 8, 4 ], [ 25, 0 ], [ 0, 6 ], [ 100, 0 ] ] as $counts ) {
	$check( YeffoPrint_Print_Vault::parse_size( YeffoPrint_Print_Vault::size_text( ...$counts ) ) === $counts, 'size text round trip ' . implode( '+', $counts ) );
}
foreach ( [ '', ' + ', '0 x 3 mL', '08 x 3 mL', ' + 4 x 10 mL', '8 x 3 mL + ', '4 x 10 mL + 8 x 3 mL', '8 x 3 mL + 4 x 10 mL extra' ] as $bad ) {
	$check( null === YeffoPrint_Print_Vault::parse_size( $bad ), "size text refused: '$bad'" );
}

echo $failed ? "YeffoVault: $failed failed\n" : "YeffoVault: PHP and model agree on every slot count\n";
exit( $failed ? 1 : 0 );
