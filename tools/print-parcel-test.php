<?php
/**
 * The box 3D prints are quoted and shipped in (YeffoPrint_Print_Parcel::parcel()).
 * Run: php tools/print-parcel-test.php
 */
define( 'ABSPATH', __DIR__ );
require dirname( __DIR__ ) . '/yeffoprint-core/includes/woocommerce/class-print-parcel.php';

$mailer = [ 'weight_oz' => 4.0, 'length_in' => 8.0, 'width_in' => 6.0, 'height_in' => 1.0 ];
$case   = [ 'oz' => 15.2, 'l' => 8.4, 'w' => 7.7, 'h' => 2.0 ];
$small  = [ 'oz' => 2.0, 'l' => 2.8, 'w' => 2.0, 'h' => 2.0 ];
$guide  = [ 'oz' => 0.4, 'l' => 1.8, 'w' => 1.1, 'h' => 0.9 ];
$box    = static fn( array $prints, bool $others = false ): array => array_values( YeffoPrint_Print_Parcel::parcel( $prints, $others, $mailer ) );
$bad    = 0;
$check  = static function ( bool $ok, string $what, array $got ) use ( &$bad ): void {
	if ( ! $ok ) {
		$bad++;
		fwrite( STDERR, "FAIL $what: " . json_encode( $got ) . "\n" );
	}
};

$got = $box( [], true );
$check( array_values( $mailer ) === $got, 'labels alone keep the usual mailer', $got );
$got = $box( [ $guide + [ 'qty' => 1 ] ], true );
$check( [ 4.4, 8.0, 6.0, 1.0 ] === $got, 'the labeler rides in the mailer', $got );
$one = $box( [ $case + [ 'qty' => 1 ] ] );
$check( [ 10.0, 9.0, 3.0 ] === array_slice( $one, 1 ) && $one[0] > 20 && $one[0] < 26, 'a 100 vial case gets a 10 x 9 x 3 carton', $one );
$with = $box( [ $case + [ 'qty' => 1 ] ], true );
$check( abs( $with[0] - $one[0] - 4 ) < 0.01, 'labels in the same box add their weight', $with );
$got = $box( [ $small + [ 'qty' => 1 ] ] );
$check( [ 6.0, 4.0, 3.0 ] === array_slice( $got, 1 ), 'a small case gets the smallest carton', $got );

// However many go in, the carton holds them and isn't mostly air or a long stick.
foreach ( [ [ $case ], [ $small ], [ $case, $small ] ] as $set ) {
	for ( $qty = 1; $qty <= 30; $qty++ ) {
		$prints = array_map( static fn( array $p ): array => $p + [ 'qty' => $qty ], $set );
		$got    = $box( $prints );
		$need   = array_sum( array_map( static fn( array $p ): float => $p['l'] * $p['w'] * $p['h'] * $p['qty'], $prints ) );
		$room   = ( $got[1] ) * ( $got[2] ) * ( $got[3] );
		$weight = array_sum( array_map( static fn( array $p ): float => $p['oz'] * $p['qty'], $prints ) );
		$check( $room >= $need && $got[0] > $weight, "$qty of " . count( $set ) . ' fit', $got );
		$check( $got[1] >= $got[2] && $got[2] >= $got[3], "$qty of " . count( $set ) . ': longest side first', $got );
		if ( $qty >= 4 ) {
			$check( $room <= $need * 4 && $got[1] <= $got[3] * 4, "$qty of " . count( $set ) . ': a sensible carton', $got );
		}
	}
}

echo $bad ? "Print parcel: $bad failed\n" : "Print parcel: boxes hold their prints and labels keep the mailer\n";
exit( $bad ? 1 : 0 );
