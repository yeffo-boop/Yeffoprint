<?php
/**
 * Car decal print files must fit the 17.75" print width: wide ones are
 * turned a quarter turn (class-cut-pdf.php lettering_pdf(), cells_pdf()).
 */
define( 'ABSPATH', __DIR__ );
function apply_filters( $name, $value ) { return $value; }
function __( $text ) { return $text; }
require dirname( __DIR__ ) . '/yeffoprint-core/includes/woocommerce/class-cut-pdf.php';

$fail = static function ( string $why ) { fwrite( STDERR, "decal-print-width: $why\n" ); exit( 1 ); };
$box  = static function ( float $in, float $w, float $h ): array {
	return [ [ 'M', $in, $in ], [ 'L', $w - $in, $in ], [ 'L', $w - $in, $h - $in ], [ 'L', $in, $h - $in ], [ 'Z' ] ];
};
$size = static function ( string $pdf ) use ( $fail ): array {
	if ( ! preg_match( '/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)/', $pdf, $m ) ) { $fail( 'no page size' ); }
	return [ $m[1] / 72, $m[2] / 72 ];
};
$image = [ 'data' => 'x', 'w' => 1, 'h' => 1 ];

// A mark in the top-left corner ends up top-right.
$turned = YeffoPrint_Cut_Pdf::turn_paths( [ [ [ 'M', 1.0, 2.0 ] ] ], 10.0 );
if ( [ 'M', 8.0, 1.0 ] !== $turned[0][0] ) { $fail( 'turn_paths' ); }

foreach ( [ [ 40, 17 ], [ 17, 40 ], [ 17, 17 ], [ 48, 6 ], [ 18, 4 ], [ 10, 5 ] ] as $s ) {
	[ $w, $h ] = $s;
	$let = $size( YeffoPrint_Cut_Pdf::lettering_pdf( $w + 1, $h + 1, [ [ 'hex' => '#C8202C', 'paths' => [ $box( 0.5, $w + 1, $h + 1 ), $box( 0.25, $w + 1, $h + 1 ) ] ] ] ) );
	$die = $size( YeffoPrint_Cut_Pdf::cells_pdf( [ 'page_w' => $w + 0.125, 'page_h' => $h + 0.125, 'paths' => [ $box( 0.0625, $w + 0.125, $h + 0.125 ) ] ], $image, [ 'copies' => 2, 'line' => '#1' ], 'die' ) );
	if ( $let[0] > 17.7501 ) { $fail( "lettering $w x $h is {$let[0]} wide" ); }
	if ( $die[0] > 17.7501 ) { $fail( "decal $w x $h is {$die[0]} wide" ); }
	if ( $let[1] < min( $w, $h ) || ( $w > 17 && $let[1] < $w ) ) { $fail( "lettering $w x $h lost length" ); }
}
echo "Decal print width: OK\n";
