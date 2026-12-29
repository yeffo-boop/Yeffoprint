<?php
/**
 * Filament tracker: printer slot names are read right, a YeffoVault's parts
 * add up to its weight, and every case model's split covers its weight.
 */
define( 'ABSPATH', __DIR__ );
function get_option( $key, $default = false ) { return $default; }

require __DIR__ . '/../yeffoprint-core/includes/filament/class-filament-stock.php';
require __DIR__ . '/../yeffoprint-core/includes/woocommerce/class-print-vault.php';

$failed = 0;
$check  = static function ( bool $ok, string $what ) use ( &$failed ): void {
	if ( ! $ok ) {
		echo "FAIL $what\n";
		$failed++;
	}
};
foreach ( [ 'ams 1 tray 3' => 'P1S-3', 'ams tray 2' => 'P1S-2', 'ams 1 tray 9' => '', 'ams 2 tray 1' => '', 'ams 128 tray 1' => '', 'external spool' => '', 'whole print' => '' ] as $name => $slot ) {
	$check( $slot === YeffoPrint_Filament_Stock::slot_for( 'p1s', $name ), "P1S reads \"$name\" as \"$slot\"" );
}
$check( 'H3C-9' === YeffoPrint_Filament_Stock::slot_for( 'h3c', 'ams 3h tray 9' ), 'H3C reads its ninth slot' );
$check( 13 === count( YeffoPrint_Filament_Stock::slots() ), '13 slots in all' );

foreach ( [ '8 x 3 mL', '8 x 3 mL + 4 x 10 mL', '40 x 3 mL', '2 pens + 18 needles + 1 alcohol pad pocket', 'Medium box, empty', 'Small box with battery insert' ] as $size ) {
	$made  = YeffoPrint_Print_Vault::measure( $size );
	$parts = YeffoPrint_Print_Vault::part_grams( $size );
	$check( $made && abs( array_sum( $parts ) - $made['grams'] ) < 1, "$size: parts add up" );
	$check( $parts && min( $parts ) > 0, "$size: no part under 0 g" );
	$check( ! array_diff_key( $parts, YeffoPrint_Print_Vault::PARTS ), "$size: every part is a real one" );
}
foreach ( require __DIR__ . '/../yeffoprint-core/includes/data/print-part-shares.php' as $model => $shares ) {
	$check( array_sum( $shares ) > 0.97 && array_sum( $shares ) < 1.005, "$model: shares cover the whole print" );
}
echo $failed ? "$failed failed\n" : "Filament tests passed.\n";
exit( $failed ? 1 : 0 );
