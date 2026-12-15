<?php
// Standalone CLI fixture. Never load the WordPress database or a real cart.
if ( PHP_SAPI !== 'cli' || defined( 'ABSPATH' ) ) {
	exit( 1 );
}
define( 'ABSPATH', __DIR__ . '/' );

function get_posts( $args ) {
	if ( 'yp_pricing_rule' !== $args['post_type'] ) {
		throw new RuntimeException( 'Unexpected query' );
	}
	return [ 7 ];
}
function get_post_meta( $id, $key, $single ) {
	if ( 7 !== $id || '_yp_rule_version' !== $key || ! $single ) {
		throw new RuntimeException( 'Unexpected metadata read' );
	}
	return '3';
}
class WC_Cart {
	public function __construct( private array $items ) {}
	public function get_cart(): array {
		return $this->items;
	}
}
$includes = __DIR__ . '/../yeffoprint-core/includes/';
require $includes . 'pricing/class-pricing-rule.php';
require $includes . 'woocommerce/class-cart-item-keys.php';
require $includes . 'woocommerce/class-sticker-design.php';
require $includes . 'woocommerce/class-cart-pricing.php';

function check_value( $name, $expected, $actual ) {
	if ( $expected !== $actual ) {
		fprintf( STDERR, "FAIL %s expected %s, got %s\n", $name, var_export( $expected, true ), var_export( $actual, true ) );
		return 1;
	}
	echo "PASS $name\n";
	return 0;
}
$tiers = [
	[ 'threshold' => 100, 'type' => 'percent', 'value' => 20 ],
	[ 'threshold' => 200, 'type' => 'fixed_unit_price', 'value' => 0.60 ],
];
$errors = 0;
foreach ( [ 99 => 12.50, 100 => 10.50, 200 => 8.50 ] as $qty => $expected ) {
	$price = YeffoPrint_Pricing_Rule::calculate( 0.15, 0.10, 10, $qty, 1.00, $tiers );
	$errors += check_value( "10 units with adjustments at tier quantity $qty", $expected, $price['total'] );
}
$lines = [
	'template' => [ 'yp_template_id' => 1, 'yp_total_quantity' => 60 ],
	'custom'   => [ 'yp_custom_order_id' => 2, 'yp_total_quantity' => 30 ],
	'fee'      => [ 'yp_custom_order_id' => 2 ],
];
$cart = new WC_Cart( $lines );
$errors += check_value( 'mix labels without fee', 90, YeffoPrint_Cart_Pricing::combined_label_quantity( $cart ) );
$errors += check_value( 'exclude edited line', 30, YeffoPrint_Cart_Pricing::combined_label_quantity( $cart, 'template' ) );
$lines['sticker'] = [ 'yp_sticker_type' => 'die_cut', 'yp_total_quantity' => 20, 'yp_custom_order_id' => 3 ];
$mixed = new WC_Cart( $lines );
$errors += check_value( 'sticker tier excludes labels', 20, YeffoPrint_Cart_Pricing::combined_sticker_quantity( $mixed ) );
$errors += check_value( 'label tier excludes stickers', 90, YeffoPrint_Cart_Pricing::combined_label_quantity( $mixed ) );
$lines['template']['yp_total_quantity'] = 20;
$lines['sticker']['yp_total_quantity'] = 50;
$half = new WC_Cart( $lines );
$errors += check_value( '50 labels and 50 stickers stay below 100 labels', 50, YeffoPrint_Cart_Pricing::combined_label_quantity( $half ) );
$errors += check_value( '50 labels and 50 stickers stay below 100 stickers', 50, YeffoPrint_Cart_Pricing::combined_sticker_quantity( $half ) );
$lines['template']['yp_total_quantity'] = 70;
$full = new WC_Cart( $lines );
$errors += check_value( '100 labels earn their own tier', 100, YeffoPrint_Cart_Pricing::combined_label_quantity( $full ) );
$errors += check_value( '100 labels leave sticker tier alone', 50, YeffoPrint_Cart_Pricing::combined_sticker_quantity( $full ) );
exit( $errors ? 1 : 0 );
