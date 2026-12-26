<?php
/**
 * Phone numbers as customers type them -> as carriers read them
 * (YeffoPrint_Phone_Number). Run: php tools/phone-number-test.php
 */
define( 'ABSPATH', __DIR__ );
require dirname( __DIR__ ) . '/yeffoprint-core/includes/woocommerce/class-phone-number.php';

$cases = [
	// typed, address country, saved as (null = refused)
	[ '07911 123456', 'GB', '+447911123456' ],
	[ '+4407911123456', 'GB', '+447911123456' ],
	[ '+44 (0)7911 123456', 'GB', '+447911123456' ],
	[ '447911123456', 'GB', '+447911123456' ],
	[ '+7911123456', 'GB', '+447911123456' ],
	[ '0791112345', 'GB', null ],
	[ '+44791112345', 'GB', null ],
	[ '+1 503 555 0123', 'GB', '+15035550123' ],
	[ '0412 345 678', 'AU', '+61412345678' ],
	[ '416-555-0199', 'CA', '+14165550199' ],
	[ '312 345 6789', 'IT', '+393123456789' ],
	[ '06 12 34 56 78', 'FR', '+33612345678' ],
	[ '4915123456789', 'DE', '+4915123456789' ],
	[ '55 99123 4567', 'BR', '+5555991234567' ],
	[ '(503) 555-0123', 'US', '503-555-0123' ],
	[ '+15035550123 x12', 'US', '503-555-0123' ],
	[ '011 44 7911 123456', 'US', '+447911123456' ],
	[ '555-0123', 'US', null ],
	[ '0000000000', 'US', null ],
	[ 'call me', 'US', null ],
	[ '', 'US', null ],
];

$bad = 0;
foreach ( $cases as [ $typed, $country, $want ] ) {
	$got = YeffoPrint_Phone_Number::format( $typed, $country );
	// Saving a tidy number again must not change it.
	if ( $want !== $got || ( null !== $got && $got !== YeffoPrint_Phone_Number::format( $got, $country ) ) ) {
		$bad++;
		fwrite( STDERR, "$country $typed: wanted " . json_encode( $want ) . ', got ' . json_encode( $got ) . "\n" );
	}
}
echo $bad ? "Phone numbers: $bad failed.\n" : 'Phone numbers: ' . count( $cases ) . " passed.\n";
exit( $bad ? 1 : 0 );
