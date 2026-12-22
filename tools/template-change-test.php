<?php
/**
 * Change template on an order: which answers carry over to the new design.
 * Runs YeffoPrint_Order_Template_Change::carry() with stand-in helpers.
 */
define( 'ABSPATH', __DIR__ );
function __( $text ) { return $text; }

class YeffoPrint_Label_Color_Meta {
	public static function sanitize_pick( $field, $raw ) { return '' !== $raw ? $raw : $field['default']; }
}
class YeffoPrint_Field_Schema {
	public static function display_value( $field, $value ) { return $value; }
}
class YeffoPrint_Logo_Files {
	public static function parse( $value ) {
		$p = explode( '|', $value );
		return [ 'code' => $p[0], 'spot' => $p[1], 'size' => $p[2], 'color' => $p[3], 'anyway' => isset( $p[4] ) ];
	}
	public static function display( $field, $value ) { return $value; }
}
require dirname( __DIR__ ) . '/yeffoprint-core/includes/woocommerce/class-order-template-change.php';

function field( $id, $label, $type = 'text', $extra = [] ) {
	return $extra + [ 'id' => $id, 'label' => $label, 'type' => $type, 'default' => '', 'max_chars' => 40 ];
}
$old = [
	field( 'c1', 'Compound Name' ),
	field( 'batch', 'Batch' ),
	field( 'flavor', 'Flavor' ),
	field( 'bg', 'Background', 'color_choice', [ 'default' => '#FFFFFF' ] ),
	field( 'accent', 'Accent', 'color_choice', [ 'default' => '#FF0000' ] ),
	field( 'logo', 'Your logo', 'logo', [ 'options' => [ [ 'key' => 'left' ] ] ] ),
];
$new = [
	field( 'compound-name', 'compound name ' ),
	field( 'batch', 'Batch Number' ),
	field( 'route', 'Route', 'choice', [ 'default' => 'IM', 'options' => [ 'IM', 'SQ' ] ] ),
	field( 'bg', 'Background', 'color_choice', [ 'default' => '#000000' ] ),
	field( 'accent', 'Accent', 'color_choice', [ 'default' => '#00FF00' ] ),
	field( 'logo', 'Your logo', 'logo', [ 'options' => [ [ 'key' => 'right' ] ] ] ),
];
$got = YeffoPrint_Order_Template_Change::carry( $old, $new, [
	'c1'     => 'NAD+',
	'batch'  => 'A1',
	'flavor' => 'Mint',
	'bg'     => '#ffffff',
	'accent' => '#123456',
	'logo'   => 'ABCDEFGHJKLM|left|m|orig',
] );

$expected = [
	'compound-name' => 'NAD+',
	'batch'         => 'A1',
	'route'         => 'IM',
	'bg'            => '#000000',
	'accent'        => '#123456',
	'logo'          => 'ABCDEFGHJKLM|right|m|orig',
];
$notes = implode( "\n", $got['notes'] );
if ( $got['values'] !== $expected || 3 !== count( $got['notes'] ) || ! str_contains( $notes, 'Flavor: Mint' ) || ! str_contains( $notes, 'right: Route' ) ) {
	fwrite( STDERR, "FAIL template change\n" . var_export( $got, true ) . "\n" );
	exit( 1 );
}
echo "template change test passed\n";
