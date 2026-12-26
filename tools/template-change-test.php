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
// A custom line read as a template: its count and strength find their own fields, blank picks take the design's default.
class WC_Order_Item_Product {
	public $meta;
	public function __construct( $meta ) { $this->meta = $meta; }
	public function get_meta( $key ) { return $this->meta[ $key ] ?? ''; }
}
require dirname( __DIR__ ) . '/yeffoprint-core/includes/woocommerce/class-order-label-changes.php';
$form = [ field( 'corners', 'Corner Finish', 'corner_style' ), field( 'name', 'Compound Name' ), field( 'mg', 'Strength' ), field( 'brand', 'Brand Name' ) ];
$bag  = array_merge( $form, [ field( 'count', 'Count', 'text', [ 'default' => '25 Tablets' ] ) ] );
foreach ( [
	[ [ 'name' => 'Sample', 'mg' => '10mg x 50 Tablets' ], [ 'Sample', '10mg', '50 Tablets' ] ],
	[ [ 'name' => 'Sample 10mg x 50 Tablets' ], [ 'Sample', '10mg', '50 Tablets' ] ],
	[ [ 'name' => 'Sample 10mg/30 caps' ], [ 'Sample', '10mg', '30 caps' ] ],
	[ [ 'name' => 'Sample 10mg' ], [ 'Sample', '10mg', null ] ],
	[ [ 'name' => 'BPC-157', 'mg' => '5mg' ], [ 'BPC-157', '5mg', null ] ],
	[ [ 'name' => 'Sample' ], [ 'Sample', null, null ] ],
] as [ $typed, $want ] ) {
	$read   = YeffoPrint_Order_Label_Changes::custom_as_template( new WC_Order_Item_Product( [
		'_yp_row_fields'     => json_encode( $form ),
		'_yp_row_values'     => json_encode( $typed ),
		'_yp_batch_quantity' => 5,
		'_yp_brand_name'     => 'House',
	] ), $bag );
	$values = $read['variants'][0]['values'];
	if ( [ $values['name'] ?? null, $values['mg'] ?? null, $values['count'] ?? null ] !== $want || 'House' !== $values['brand'] || in_array( 'corners', array_column( $read['schema'], 'id' ), true ) ) {
		fwrite( STDERR, "FAIL custom line as template\n" . var_export( $read, true ) . "\n" );
		exit( 1 );
	}
}
echo "template change test passed\n";
