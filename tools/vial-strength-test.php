<?php
/**
 * Strength per mL -> the whole vial. The page (vial-strength.js) and the
 * server (YeffoPrint_Label_Svg::fill_own()) must write the same label.
 * Run from the checkout root: php tools/vial-strength-test.php (needs node).
 */
define( 'ABSPATH', __DIR__ );
require dirname( __DIR__ ) . '/yeffoprint-core/includes/post-types/class-label-svg.php';

$own    = [ 'own' => true, 'type' => 'text', 'default' => '' ];
$words  = '250 mg. Also contains benzyl alcohol 9.45 mg.';
$schema = [
	[ 'id' => 'strength', 'label' => 'Strength (mg or iu)', 'type' => 'text', 'default' => '' ],
	[ 'id' => 'per', 'label' => 'Strength per mL', 'times' => 10 ] + $own,
	[ 'id' => 'contains', 'label' => 'Contains', 'amount' => true, 'default' => $words ] + $own,
	[ 'id' => 'storage', 'label' => 'Storage', 'default' => 'Keep cool.' ] + $own,
];
$rest = '. Also contains benzyl alcohol 9.45 mg.';
$cases = [
	// typed => total, per mL, amount the ingredients open with
	'250mg'          => [ '2,500 mg', '250 mg/mL', '250 mg' ],
	'250 mg/mL'      => [ '2,500 mg', '250 mg/mL', '250 mg' ],
	'2,500mg/10mL'   => [ '2,500 mg', '250 mg/mL', '250 mg' ],
	'0.5 mg'         => [ '5 mg', '0.5 mg/mL', '0.5 mg' ],
	'62.5mg per ml'  => [ '625 mg', '62.5 mg/mL', '62.5 mg' ],
	'1000 iu'        => [ '10,000 IU', '1,000 IU/mL', '1,000 IU' ],
	'0.1mg'          => [ '1 mg', '0.1 mg/mL', '0.1 mg' ],
	'100mg + 50mg'   => [ '100mg + 50mg', '', '100mg + 50mg' ],
	'250'            => [ '250', '', '250' ],
];

$js = 'global.window={};require(' . json_encode( dirname( __DIR__ ) . '/yeffoprint-core/assets/frontend/vial-strength.js' ) . ');'
	. 'const s=' . json_encode( $schema ) . ',w=' . json_encode( $words ) . ',a=window.YPVialStrength;const out={};'
	. 'for(const t of ' . json_encode( array_map( 'strval', array_keys( $cases ) ) ) . '){const v={per:"",strength:"",contains:w,storage:"Keep cool."};a.apply(s,v,t);out[t]=v;}'
	// Typed one letter at a time, corrected, then the customer's own wording.
	. 'const v={contains:w};for(const t of ["2","20","200","200m","200mg","200m","200","100mg + 50mg","","300mg"])a.apply(s,v,t);out.typing=v;'
	. 'const o={contains:"250 mg in MCT oil. Nothing else."};a.apply(s,o,"100mg");out.own=o;'
	. 'out.back=a.typed(s,{per:"250 mg/mL",strength:"2,500 mg"});console.log(JSON.stringify(out))';
$page = json_decode( (string) shell_exec( 'node -e ' . escapeshellarg( $js ) ), true );

$bad = [];
foreach ( $cases as $typed => $want ) {
	$typed = (string) $typed;
	$want  = [ 'strength' => $want[0], 'per' => $want[1], 'contains' => $want[2] . $rest, 'storage' => 'Keep cool.' ];
	foreach ( [ 'page' => $page[ $typed ] ?? [], 'server' => YeffoPrint_Label_Svg::fill_own( [ 'strength' => $typed ], $schema ) ] as $who => $got ) {
		ksort( $want );
		ksort( $got );
		if ( $want !== $got ) {
			$bad[] = "$who, $typed: " . json_encode( $got );
		}
	}
}
$sent = [ 'strength' => '2,500mg', 'per' => '250mg/mL', 'contains' => '', 'storage' => '' ];
$also = [
	'typing keeps one amount'         => ( $page['typing']['contains'] ?? '' ) === '300 mg' . $rest && '3,000 mg' === $page['typing']['strength'],
	"customer's own wording is kept"  => ( $page['own']['contains'] ?? '' ) === '250 mg in MCT oil. Nothing else.',
	'editing shows the strength per mL' => '250 mg' === ( $page['back'] ?? '' ),
	'answers that were sent are kept' => $sent === YeffoPrint_Label_Svg::fill_own( $sent, $schema ),
	'standard wording is recognized'  => YeffoPrint_Label_Svg::is_standard_wording( $schema[2], '100 mg' . $rest ) && ! YeffoPrint_Label_Svg::is_standard_wording( $schema[2], '100 mg. In oil.' ),
];
foreach ( $also as $name => $ok ) {
	if ( ! $ok ) {
		$bad[] = $name;
	}
}
if ( $bad ) {
	fwrite( STDERR, "Vial strength test failed:\n" . implode( "\n", $bad ) . "\n" );
	exit( 1 );
}
echo 'Vial strength test passed (', count( $cases ) * 2 + count( $also ), " checks)\n";
