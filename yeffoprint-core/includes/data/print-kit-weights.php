<?php
/**
 * Grams per color and packed size (mm) of every customizable 3D print, by its
 * size text. Written by tools/print-kit-weights.mjs from sliced files: don't edit.
 */

defined( 'ABSPATH' ) || exit;

return [
	'sign' => [
		'Oval sign, 7 in wide' => [ [ 'ink' => 1.5, 'accent' => 0.5, 'front' => 15, 'frame' => 119.5 ], [ 178, 111, 24 ] ],
		'Oval sign, 9 in wide' => [ [ 'ink' => 2, 'accent' => 1, 'front' => 24.5, 'frame' => 169.5 ], [ 229, 139, 24 ] ],
		'Rectangle sign, 7 in wide' => [ [ 'ink' => 1.5, 'accent' => 0.5, 'front' => 15.5, 'frame' => 147.5 ], [ 178, 101, 24 ] ],
		'Rectangle sign, 9 in wide' => [ [ 'ink' => 2, 'accent' => 1, 'front' => 26, 'frame' => 207.5 ], [ 229, 126, 24 ] ],
		'Arch sign, 7 in wide' => [ [ 'ink' => 1.5, 'accent' => 0.5, 'front' => 16.5, 'frame' => 150 ], [ 178, 118, 24 ] ],
		'Arch sign, 9 in wide' => [ [ 'ink' => 2.5, 'accent' => 1, 'front' => 27.5, 'frame' => 211.5 ], [ 229, 148, 24 ] ],
	],
	'price' => [
		'Set of 3 price stands' => [ [ 'frame' => 90.5, 'front' => 81, 'ink' => 37.5 ], [ 175, 150, 20 ] ],
		'Set of 5 price stands' => [ [ 'frame' => 151, 'front' => 135, 'ink' => 62.5 ], [ 175, 150, 38 ] ],
		'Set of 10 price stands' => [ [ 'frame' => 302.5, 'front' => 270, 'ink' => 124.5 ], [ 175, 150, 75 ] ],
	],
	'card' => [
		'Holds cards lying wide' => [ [ 'frame' => 50, 'front' => 0.5 ], [ 105, 38, 50 ] ],
		'Holds cards standing tall' => [ [ 'frame' => 42, 'front' => 0.5 ], [ 67, 38, 78 ] ],
	],
	'riser' => [
		'2 steps, 8 in wide, 2.5 in deep each' => [ [ 'front' => 1, 'frame' => 254 ], [ 204, 127, 76 ] ],
		'2 steps, 8 in wide, 3 in deep each' => [ [ 'front' => 1, 'frame' => 282 ], [ 204, 153, 76 ] ],
		'2 steps, 9.5 in wide, 2.5 in deep each' => [ [ 'front' => 1.5, 'frame' => 290.5 ], [ 242, 127, 76 ] ],
		'2 steps, 9.5 in wide, 3 in deep each' => [ [ 'front' => 1.5, 'frame' => 322.5 ], [ 242, 153, 76 ] ],
		'3 steps, 8 in wide, 2.5 in deep each' => [ [ 'front' => 1, 'frame' => 423.5 ], [ 204, 127, 114 ] ],
		'3 steps, 8 in wide, 3 in deep each' => [ [ 'front' => 1, 'frame' => 470 ], [ 204, 153, 114 ] ],
		'3 steps, 9.5 in wide, 2.5 in deep each' => [ [ 'front' => 1.5, 'frame' => 478 ], [ 242, 127, 114 ] ],
		'3 steps, 9.5 in wide, 3 in deep each' => [ [ 'front' => 1.5, 'frame' => 530.5 ], [ 242, 153, 114 ] ],
		'4 steps, 8 in wide, 2.5 in deep each' => [ [ 'front' => 1, 'frame' => 621.5 ], [ 204, 191, 152 ] ],
		'4 steps, 8 in wide, 3 in deep each' => [ [ 'front' => 1, 'frame' => 689.5 ], [ 204, 229, 152 ] ],
		'4 steps, 9.5 in wide, 2.5 in deep each' => [ [ 'front' => 1.5, 'frame' => 694 ], [ 242, 191, 152 ] ],
		'4 steps, 9.5 in wide, 3 in deep each' => [ [ 'front' => 1.5, 'frame' => 770 ], [ 242, 229, 152 ] ],
	],
	'earring' => [
		'2 bars, 8 in tall' => [ [ 'frame' => 210.5, 'front' => 1 ], [ 192, 200, 30 ] ],
		'2 bars, 9.5 in tall' => [ [ 'frame' => 215, 'front' => 1 ], [ 192, 238, 30 ] ],
		'3 bars, 8 in tall' => [ [ 'frame' => 217.5, 'front' => 1 ], [ 192, 200, 30 ] ],
		'3 bars, 9.5 in tall' => [ [ 'frame' => 222, 'front' => 1 ], [ 192, 238, 30 ] ],
		'4 bars, 8 in tall' => [ [ 'frame' => 224.5, 'front' => 1 ], [ 192, 200, 30 ] ],
		'4 bars, 9.5 in tall' => [ [ 'frame' => 229, 'front' => 1 ], [ 192, 238, 30 ] ],
	],
	'clip' => [
		'Set of 3 tags, edges up to 1/2 in' => [ [ 'ink' => 1.5, 'front' => 23, 'frame' => 102 ], [ 122, 66, 45 ] ],
		'Set of 3 tags, edges up to 3/4 in' => [ [ 'ink' => 1.5, 'front' => 23, 'frame' => 104 ], [ 122, 66, 45 ] ],
		'Set of 3 tags, edges up to 1 in' => [ [ 'ink' => 1.5, 'front' => 23, 'frame' => 106.5 ], [ 122, 66, 45 ] ],
		'Set of 6 tags, edges up to 1/2 in' => [ [ 'ink' => 3, 'front' => 45.5, 'frame' => 204.5 ], [ 122, 66, 70 ] ],
		'Set of 6 tags, edges up to 3/4 in' => [ [ 'ink' => 3, 'front' => 45.5, 'frame' => 207.5 ], [ 122, 66, 70 ] ],
		'Set of 6 tags, edges up to 1 in' => [ [ 'ink' => 3, 'front' => 45.5, 'frame' => 213 ], [ 122, 66, 70 ] ],
		'Set of 12 tags, edges up to 1/2 in' => [ [ 'ink' => 6, 'front' => 91, 'frame' => 408.5 ], [ 122, 66, 130 ] ],
		'Set of 12 tags, edges up to 3/4 in' => [ [ 'ink' => 6, 'front' => 91, 'frame' => 415.5 ], [ 122, 66, 130 ] ],
		'Set of 12 tags, edges up to 1 in' => [ [ 'ink' => 6, 'front' => 91, 'frame' => 426 ], [ 122, 66, 130 ] ],
	],
	'clicker' => [
		'1 key' => [ [ 'frame' => 4.5, 'ink' => 0.5, 'front' => 1.5 ], [ 41, 24, 23 ] ],
		'2 keys' => [ [ 'frame' => 8, 'ink' => 0.5, 'front' => 1.5, 'accent' => 1.5 ], [ 60, 24, 23 ] ],
		'3 keys' => [ [ 'frame' => 11, 'ink' => 0.5, 'front' => 1.5, 'accent' => 1.5, 'key3' => 1.5 ], [ 79, 24, 23 ] ],
		'4 keys' => [ [ 'frame' => 14, 'ink' => 0.5, 'front' => 1.5, 'accent' => 1.5, 'key3' => 1.5, 'key4' => 1.5 ], [ 98, 24, 23 ] ],
		'5 keys' => [ [ 'frame' => 17.5, 'ink' => 0.5, 'front' => 3, 'accent' => 1.5, 'key3' => 1.5, 'key4' => 1.5 ], [ 117, 24, 23 ] ],
		'6 keys' => [ [ 'frame' => 20.5, 'ink' => 0.5, 'front' => 3, 'accent' => 3, 'key3' => 1.5, 'key4' => 1.5 ], [ 136, 24, 23 ] ],
		'7 keys' => [ [ 'frame' => 23.5, 'ink' => 0.5, 'front' => 3, 'accent' => 3, 'key3' => 3, 'key4' => 1.5 ], [ 155, 24, 23 ] ],
		'8 keys' => [ [ 'frame' => 27, 'ink' => 0.5, 'front' => 3, 'accent' => 3, 'key3' => 3, 'key4' => 3 ], [ 174, 24, 23 ] ],
	],
	'spinner' => [
		'3.3 in across' => [ [ 'frame' => 34.5, 'front' => 6, 'accent' => 8, 'ink' => 5.5 ], [ 84, 84, 19 ] ],
		'3.8 in across' => [ [ 'frame' => 41.5, 'front' => 7, 'accent' => 11.5, 'ink' => 7 ], [ 97, 97, 19 ] ],
	],
	'flexi' => [
		'6 in long' => [ [ 'frame' => 28.5, 'accent' => 1.5, 'ink' => 0.5 ], [ 68, 149, 30 ] ],
		'8 in long' => [ [ 'frame' => 55.5, 'accent' => 2.5, 'ink' => 0.5 ], [ 90, 201, 39 ] ],
	],
	'buddy' => [
		'Happy buddy' => [ [ 'frame' => 49.5, 'ink' => 0.5, 'front' => 7, 'accent' => 0.5 ], [ 92, 72, 76 ] ],
		'Grumpy buddy' => [ [ 'key3' => 46.5, 'ink' => 0.5, 'front' => 7, 'accent' => 0.5 ], [ 92, 72, 76 ] ],
		'Happy and grumpy buddies' => [ [ 'frame' => 49.5, 'ink' => 1, 'front' => 14.5, 'accent' => 1, 'key3' => 46.5 ], [ 184, 72, 76 ] ],
	],
	'cable' => [
		'Cat' => [ [ 'frame' => 22, 'ink' => 0.5, 'front' => 0.5 ], [ 42, 45, 62 ] ],
		'Bear' => [ [ 'key3' => 22.5, 'ink' => 0.5, 'front' => 0.5 ], [ 42, 45, 62 ] ],
		'Cat and bear' => [ [ 'frame' => 22, 'ink' => 0.5, 'front' => 1, 'key3' => 22.5 ], [ 95, 45, 62 ] ],
	],
	'egg' => [
		'Egg with a baby dino' => [ [ 'frame' => 42.5, 'accent' => 9, 'ink' => 0.5, 'front' => 10 ], [ 64, 70, 78 ] ],
	],
];
