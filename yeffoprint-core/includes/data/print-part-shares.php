<?php
/**
 * How each 3D case model's filament splits between its color choices, worked
 * out from the models themselves (assets/models/cases/*.ypb in the theme):
 * three walls and 15% infill of every part's own shape. Multiplied by the
 * size's sliced weight (class-print-parcel.php) it gives grams per part
 * (class-filament-orders.php). The grey seal is left out.
 */

defined( 'ABSPATH' ) || exit;

return [
	'pen-2' => [ 'base' => 0.305, 'insert' => 0.348, 'lid' => 0.316, 'latch' => 0.025 ],
	'pen-4' => [ 'base' => 0.282, 'insert' => 0.411, 'lid' => 0.290, 'latch' => 0.012 ],
	'pep10-10' => [ 'base' => 0.504, 'insert' => 0.128, 'lid' => 0.337, 'latch' => 0.023 ],
	'pep10-20' => [ 'base' => 0.474, 'insert' => 0.152, 'lid' => 0.338, 'latch' => 0.030 ],
	'pep10-4' => [ 'base' => 0.506, 'insert' => 0.121, 'lid' => 0.325, 'latch' => 0.040 ],
	'pep10-40' => [ 'base' => 0.463, 'insert' => 0.167, 'lid' => 0.345, 'latch' => 0.019 ],
	'pep10-80' => [ 'base' => 0.443, 'insert' => 0.188, 'lid' => 0.354, 'latch' => 0.011 ],
	'pep3-10' => [ 'base' => 0.365, 'insert' => 0.207, 'lid' => 0.382, 'latch' => 0.037 ],
	'pep3-100' => [ 'base' => 0.387, 'insert' => 0.194, 'lid' => 0.397, 'latch' => 0.017 ],
	'pep3-120' => [ 'base' => 0.387, 'insert' => 0.196, 'lid' => 0.397, 'latch' => 0.015 ],
	'pep3-2' => [ 'base' => 0.374, 'insert' => 0.138, 'lid' => 0.392, 'latch' => 0.085 ],
	'pep3-25' => [ 'base' => 0.398, 'insert' => 0.156, 'lid' => 0.413, 'latch' => 0.024 ],
	'pep3-4' => [ 'base' => 0.367, 'insert' => 0.172, 'lid' => 0.386, 'latch' => 0.064 ],
	'pep3-50' => [ 'base' => 0.394, 'insert' => 0.163, 'lid' => 0.407, 'latch' => 0.028 ],
	'pep30-12' => [ 'base' => 0.358, 'insert' => 0.298, 'lid' => 0.330, 'latch' => 0.009 ],
	'pep30-25' => [ 'base' => 0.342, 'insert' => 0.324, 'lid' => 0.319, 'latch' => 0.011 ],
	'travel-pen' => [ 'base' => 0.308, 'insert' => 0.349, 'lid' => 0.318, 'latch' => 0.020 ],
	// Speaker covers (class-print-covers.php), by color; each piece sliced on its own at Jeff's settings.
	'cover-crystal-ball-dot' => [ 'cover1' => 0.777, 'cover2' => 0.223 ],
	'cover-crystal-ball-max' => [ 'cover1' => 0.782, 'cover2' => 0.218 ],
	'cover-butler-dot' => [ 'cover1' => 0.780, 'cover2' => 0.197, 'cover3' => 0.022 ],
	'cover-butler-max' => [ 'cover1' => 0.782, 'cover2' => 0.198, 'cover3' => 0.020 ],
	'cover-polly-dot' => [ 'cover1' => 0.645, 'cover2' => 0.316, 'cover3' => 0.038 ],
	'cover-polly-max' => [ 'cover1' => 0.655, 'cover2' => 0.312, 'cover3' => 0.034 ],
];
