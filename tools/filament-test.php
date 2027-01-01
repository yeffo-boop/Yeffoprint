<?php
/**
 * Filament tracker: printer slot names are read right, a YeffoVault's parts
 * add up to its weight, and every case model's split covers its weight.
 */
define( 'ABSPATH', __DIR__ );
function get_option( $key, $default = false ) { return $default; }

require __DIR__ . '/../yeffoprint-core/includes/filament/class-filament-stock.php';
function sanitize_text_field( $v ) { return trim( (string) $v ); }
function rest_sanitize_boolean( $v ) { return is_string( $v ) ? ! in_array( strtolower( $v ), [ 'false', '0', '' ], true ) : (bool) $v; }
require __DIR__ . '/../yeffoprint-core/includes/filament/class-filament-trays.php';
require __DIR__ . '/../yeffoprint-core/includes/woocommerce/class-print-vault.php';
require __DIR__ . '/../yeffoprint-core/includes/filament/class-filament-colors.php';
if ( ! class_exists( 'YeffoPrint_Print_Meta' ) ) {
	require __DIR__ . '/../yeffoprint-core/includes/post-types/class-print-meta.php';
}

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
foreach ( [ '09F00A441300001X' => 'h3c_09f00a441300001x', 'sensor.h3c_0a1b2c3d4e5f_ams_3h_tray_9' => 'h3c_0a1b2c3d4e5f', 'sensor.h3c_0a1b2c3d4e5f_current_stage' => 'h3c_0a1b2c3d4e5f', 'H3C_0A1B2C3D4E5F' => 'h3c_0a1b2c3d4e5f', 'sensor.big_printer_print_status' => 'big_printer', 'h3c' => '', '' => '' ] as $typed => $start ) {
	$check( $start === YeffoPrint_Filament_Stock::sensor_start( 'h3c', (string) $typed ), "\"$typed\" starts the sensors \"$start\"" );
}
$check( 13 === count( YeffoPrint_Filament_Stock::slots() ), '13 slots in all' );

// What the AMS says is in a slot, and which color on the list that is.
$tray = [ 'slot' => 2, 'empty' => false, 'uuid' => str_repeat( 'a1', 16 ), 'type' => 'PLA', 'name' => 'Bambu PLA Silk+', 'color' => '#BA9594FF', 'cols' => [ '#BA9594FF' ], 'color_name' => 'Rose Gold', 'weight' => '1000', 'remain' => 12, 'remain_enabled' => true ];
$read = YeffoPrint_Filament_Trays::read( $tray, 'p1s' );
$check( 'P1S-2' === $read['slot'] && 'PLA Silk+' === $read['line'] && '#ba9594' === $read['hex'] && 120.0 === $read['grams'] && 32 === strlen( $read['uuid'] ), 'A Bambu spool in the AMS is read' );
$check( '' === YeffoPrint_Filament_Trays::read( [ 'uuid' => str_repeat( '0', 32 ) ] + $tray, 'p1s' )['uuid'], 'All zeros is no chip' );
$check( null === YeffoPrint_Filament_Trays::read( [ 'remain_enabled' => false ] + $tray, 'p1s' )['grams'] && null === YeffoPrint_Filament_Trays::read( [ 'remain' => -1 ] + $tray, 'p1s' )['grams'], 'No reading is no grams' );
$check( 914.0 === YeffoPrint_Filament_Trays::read( [ 'slot' => 9, 'left' => 914, 'remain_enabled' => false ] + $tray, 'h3c' )['grams'], 'The H3C says the grams left itself' );
$check( YeffoPrint_Filament_Trays::is_full( 1000.0, 1000 ) && YeffoPrint_Filament_Trays::is_full( 999.0, 1000 ) && YeffoPrint_Filament_Trays::is_full( 250.0, 250 ) && ! YeffoPrint_Filament_Trays::is_full( 910.0, 1000 ) && ! YeffoPrint_Filament_Trays::is_full( null, 1000 ), 'Only a spool read as full is asked about' );
$check( null === YeffoPrint_Filament_Trays::read( [ 'slot' => 5 ] + $tray, 'p1s' ) && null === YeffoPrint_Filament_Trays::read( [ 'empty' => null ] + $tray, 'p1s' ), 'A slot that is not there is skipped' );
$check( YeffoPrint_Filament_Trays::same_color( $read, 'Bambu Lab', 'PLA Silk+', 'Rose Gold Silk', '#000000' ), 'Rose Gold Silk is Rose Gold in PLA Silk+' );
$check( ! YeffoPrint_Filament_Trays::same_color( $read, 'Elegoo', 'PLA Silk+', 'Rose Gold', '#ba9594' ) && ! YeffoPrint_Filament_Trays::same_color( $read, 'Bambu Lab', 'PLA Basic', 'Rose Gold', '#ba9594' ) && ! YeffoPrint_Filament_Trays::same_color( $read, 'Bambu Lab', 'PLA Silk+', 'Gold', '#ba9594' ), 'Another brand, type or color is not' );
$check( 'Light Gray' === YeffoPrint_Filament_Colors::name_for( 'Bambu Lab', 'PLA Basic', '#d1d3d5' ), 'A shade without a name gets the brand’s own' );

foreach ( [ [ 'Elegoo', 'PLA', 'Orange', '#fd7c18' ], [ 'Soylein', 'PLA', 'Matte Fluorite', '#69f793' ], [ 'Ambrosia Filament', 'PLA', 'Quadra Teal', '#009ca6' ], [ 'Overture', 'ASA', 'Black', '#000000' ], [ 'Nobody', 'PLA', 'Orange', '' ] ] as [ $brand, $line, $name, $hex ] ) {
	$check( $hex === ( YeffoPrint_Filament_Colors::match( $brand, $line, $name )['colors'][0] ?? '' ), "$brand $line $name is \"$hex\" on the filament list" );
}
$check( 'Sunflower Yellow' === ( YeffoPrint_Filament_Colors::search( 'elegoo pla basic sunfl' )[0]['name'] ?? '' ), 'Filament search finds a color by the start of its name' );

foreach ( [ '8 x 3 mL', '8 x 3 mL + 4 x 10 mL', '40 x 3 mL', '2 x 30 mL', '8 x 3 mL + 4 x 10 mL + 2 x 30 mL', '195 x 3 mL', '2 x 10 mL + 1 wide cup + 1 narrow cup + tray', '2 pens + 18 needles + 1 alcohol pad pocket', 'Medium box, empty', 'Small box with battery insert' ] as $size ) {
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
