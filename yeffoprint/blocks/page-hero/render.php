<?php
/**
 * Full-bleed photo hero for the dark storefront pages (Shop Labels,
 * Stickers, 3D Prints, Web Design, YeffoHealth, Contact), matching the
 * full-screen homepage: photo, serif headline, glass stat cards, under
 * the see-through header. Rendering it marks the page dark
 * (yeffoprint_mark_dark_page(): body class yp-dark-page + dark-pages.css).
 *
 * It is a dynamic block, not a pattern, on purpose: new pattern slugs
 * rendered blank on the live site (cached pattern list).
 *
 * Prices and counts are live: label "from" price, published templates,
 * sticker designer settings, 3D print prices, web design packages.
 *
 * @var array $attributes Block attributes (page).
 */

defined( 'ABSPATH' ) || exit;

$yp_page = sanitize_key( $attributes['page'] ?? '' );

if ( function_exists( 'yeffoprint_mark_dark_page' ) ) {
	yeffoprint_mark_dark_page();
}

$yp_money = static function ( float $n ): string {
	return '$' . ( floor( $n ) == $n ? number_format_i18n( $n ) : number_format_i18n( $n, 2 ) ); // phpcs:ignore Universal.Operators.StrictComparisons.LooseEqual
};

$hero = [
	'photo' => 'photo-one-brand',
	'pos'   => '50% 50%',
	'eb'    => '',
	'h1'    => '',
	'em'    => '',
	'lede'  => '',
	'btns'  => [],
	'stats' => [],
	'short' => false,
];

switch ( $yp_page ) {
	case 'shop':
		$from  = function_exists( 'yeffoprint_core_base_unit_price' ) ? (float) yeffoprint_core_base_unit_price() : 0.0;
		$count = (int) ( wp_count_posts( 'yp_template' )->publish ?? 0 );
		$types = get_terms( [ 'taxonomy' => 'yp_product_type', 'hide_empty' => true, 'fields' => 'ids' ] );
		$types = is_wp_error( $types ) ? 0 : count( $types );
		$hero  = array_merge( $hero, [
			'photo' => 'photo-vials',
			'pos'   => '70% 40%',
			'eb'    => __( 'Label templates', 'yeffoprint' ),
			'h1'    => __( 'Labels that look', 'yeffoprint' ),
			'em'    => __( 'expensive.', 'yeffoprint' ),
			'lede'  => $count
				/* translators: %d: number of label designs */
				? sprintf( __( '%d ready-made designs for vials, pens, skincare and supplements. Pick one, add your details and order in a few minutes.', 'yeffoprint' ), $count )
				: __( 'Ready-made designs for vials, pens, skincare and supplements. Pick one, add your details and order in a few minutes.', 'yeffoprint' ),
			'btns'  => [
				[ __( 'Browse all designs', 'yeffoprint' ), '#yp-all-designs', 'mag', true ],
				[ __( 'Custom label instead', 'yeffoprint' ), home_url( '/custom-design/' ), 'ghost', false ],
			],
			'stats' => array_values( array_filter( [
				$from > 0 ? [ $yp_money( $from ), __( 'from, per label', 'yeffoprint' ) ] : null,
				$count ? [ (string) $count, _n( 'design', 'designs', $count, 'yeffoprint' ) ] : null,
				$types ? [ (string) $types, _n( 'product type', 'product types', $types, 'yeffoprint' ) ] : null,
			] ) ),
		] );
		break;

	case 'stickers':
		$data   = function_exists( 'yeffoprint_sticker_showcase_data' ) ? yeffoprint_sticker_showcase_data() : [ 'finishes' => [], 'min_qty' => 0 ];
		$from   = function_exists( 'yeffoprint_sticker_showcase_from' ) ? yeffoprint_sticker_showcase_from() : 0.0;
		$names  = array_map( static function ( $f ) { return strtolower( str_replace( 'White ', '', $f['name'] ) ); }, array_values( $data['finishes'] ) );
		$last   = array_pop( $names );
		$list   = $names ? implode( ', ', $names ) . ' and ' . $last : (string) $last;
		$nfin   = count( $data['finishes'] );
		$hero   = array_merge( $hero, [
			'photo' => 'photo-laptop-stickers',
			'pos'   => '50% 50%',
			'eb'    => __( 'Custom stickers', 'yeffoprint' ),
			'h1'    => __( 'Upload it.', 'yeffoprint' ),
			'em'    => __( 'Watch it get cut.', 'yeffoprint' ),
			'lede'  => $list
				/* translators: %s: list of finishes */
				? sprintf( __( 'Die-cut, kiss-cut and sticker sheets in %s. Upload your art, watch it get cut live, and order in a few minutes.', 'yeffoprint' ), $list )
				: __( 'Die-cut, kiss-cut and sticker sheets. Upload your art, watch it get cut live, and order in a few minutes.', 'yeffoprint' ),
			'btns'  => [
				[ __( 'Start designing', 'yeffoprint' ), function_exists( 'yeffoprint_sticker_designer_url' ) ? yeffoprint_sticker_designer_url() : home_url( '/custom-stickers/' ), 'mag', true ],
				[ __( 'See examples', 'yeffoprint' ), '#yp-sticker-ideas', 'ghost', false ],
			],
			'stats' => array_values( array_filter( [
				$from > 0 ? [ $yp_money( $from ), __( 'from, each', 'yeffoprint' ) ] : null,
				$nfin ? [ (string) $nfin, _n( 'finish', 'finishes', $nfin, 'yeffoprint' ) ] : null,
				! empty( $data['min_qty'] )
					? [ number_format_i18n( (int) $data['min_qty'] ), __( 'sticker minimum', 'yeffoprint' ) ]
					: [ __( 'Proof', 'yeffoprint' ), __( 'optional', 'yeffoprint' ) ],
			] ) ),
		] );
		break;

	case 'prints':
		$ids   = get_posts( [
			'post_type'      => 'yp_print',
			'post_status'    => 'publish',
			'posts_per_page' => 50,
			'fields'         => 'ids',
			'orderby'        => 'menu_order',
			'order'          => 'ASC',
		] );
		$low   = 0.0;
		foreach ( $ids as $pid ) {
			$item = function_exists( 'yeffoprint_core_get_print_data' ) ? yeffoprint_core_get_print_data( (int) $pid ) : null;
			if ( $item && ! empty( $item['from_price'] ) && ( ! $low || (float) $item['from_price'] < $low ) ) {
				$low = (float) $item['from_price'];
			}
		}
		$count = count( $ids );
		$hero  = array_merge( $hero, [
			'photo' => 'photo-print-labeler',
			'pos'   => '60% 50%',
			'eb'    => __( '3D prints', 'yeffoprint' ),
			'h1'    => __( 'Printed to order,', 'yeffoprint' ),
			'em'    => __( 'in your colors.', 'yeffoprint' ),
			'lede'  => __( 'Storage cases, pen stations and more. Pick a filament color for each part and we print it just like that.', 'yeffoprint' ),
			'btns'  => [
				[ __( 'Shop 3D prints', 'yeffoprint' ), '#yp-all-prints', 'mag', true ],
			],
			'stats' => array_values( array_filter( [
				$low > 0 ? [ $yp_money( $low ), __( 'from', 'yeffoprint' ) ] : null,
				$count ? [ (string) $count, _n( 'design', 'designs', $count, 'yeffoprint' ) ] : null,
				[ __( 'Your colors', 'yeffoprint' ), __( 'picked part by part', 'yeffoprint' ) ],
			] ) ),
		] );
		break;

	case 'web':
		$from  = function_exists( 'yeffoprint_web_design_from_price' ) ? yeffoprint_web_design_from_price() : 0.0;
		$pkgs  = class_exists( 'YeffoPrint_Web_Design_Package_Meta' ) ? count( YeffoPrint_Web_Design_Package_Meta::get_published() ) : 0;
		$hero  = array_merge( $hero, [
			'photo' => 'photo-laptop-store',
			'pos'   => '50% 72%',
			'eb'    => __( 'Web design', 'yeffoprint' ),
			'h1'    => __( 'A store built for', 'yeffoprint' ),
			'em'    => __( 'what you sell.', 'yeffoprint' ),
			'lede'  => __( 'Design, build and launch for peptide resellers and small brands, with domain, email and WooCommerce set up for you.', 'yeffoprint' ),
			'btns'  => [
				[ __( 'Get a quote', 'yeffoprint' ), home_url( '/web-design-quote/' ), 'yel', true ],
				[ __( 'Visit the demo store', 'yeffoprint' ), 'https://demo.yeffodesign.com', 'ghost', false, true ],
			],
			'stats' => array_values( array_filter( [
				$from > 0 ? [ $yp_money( $from ), __( 'packages from', 'yeffoprint' ) ] : null,
				$pkgs ? [ (string) $pkgs, _n( 'package', 'packages', $pkgs, 'yeffoprint' ) ] : null,
				[ __( 'One team', 'yeffoprint' ), __( 'for your labels and your site', 'yeffoprint' ) ],
			] ) ),
		] );
		break;

	case 'health':
		$hero = array_merge( $hero, [
			'photo' => 'photo-vials',
			'pos'   => '75% 40%',
			'eb'    => __( 'YeffoHealth · free tools', 'yeffoprint' ),
			'h1'    => __( 'Track every dose.', 'yeffoprint' ),
			'em'    => __( 'Mix it right.', 'yeffoprint' ),
			'lede'  => __( 'Simple tools for people who mix and track their own peptides and medications. Free to use, on your phone or computer.', 'yeffoprint' ),
			'btns'  => [
				[ __( 'Open the Tracker', 'yeffoprint' ), home_url( '/tracker/' ), 'mag', true ],
				[ __( 'Open the Calculator', 'yeffoprint' ), home_url( '/peptide-calculator/' ), 'ghost', false ],
			],
			'stats' => [
				[ __( 'Free', 'yeffoprint' ), __( 'to use', 'yeffoprint' ) ],
				[ __( 'Encrypted', 'yeffoprint' ), __( 'your dose data', 'yeffoprint' ) ],
				[ __( 'Phone', 'yeffoprint' ), __( 'or computer', 'yeffoprint' ) ],
			],
		] );
		break;

	case 'contact':
		$hero = array_merge( $hero, [
			'photo' => 'photo-mailer',
			'pos'   => '60% 50%',
			'eb'    => __( 'Contact', 'yeffoprint' ),
			'h1'    => __( 'Let\'s make', 'yeffoprint' ),
			'em'    => __( 'something.', 'yeffoprint' ),
			'lede'  => __( 'Question, order issue, or something on the site not working right? Send us a message and we\'ll get back to you.', 'yeffoprint' ),
			'short' => true,
		] );
		break;

	default:
		return;
}

$classes = 'yp-ph yp-ph--' . $yp_page . ( $hero['short'] ? ' yp-ph--short' : '' );
?>
<section <?php echo get_block_wrapper_attributes( [ 'class' => $classes ] ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>>
	<?php if ( function_exists( 'yeffoprint_showcase_img' ) ) : ?>
		<?php echo str_replace( '<img ', '<img fetchpriority="high" style="object-position: ' . esc_attr( $hero['pos'] ) . '" ', yeffoprint_showcase_img( $hero['photo'], '', 'yp-ph__bg', true ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
	<?php endif; ?>
	<span class="yp-ph__shade" aria-hidden="true"></span>
	<div class="yp-ph__inner">
		<div class="yp-ph__copy">
			<p class="yp-ph__eyebrow"><?php echo esc_html( $hero['eb'] ); ?></p>
			<h1 class="yp-ph__title"><?php echo esc_html( $hero['h1'] ); ?> <em><?php echo esc_html( $hero['em'] ); ?></em></h1>
			<p class="yp-ph__lede"><?php echo esc_html( $hero['lede'] ); ?></p>
			<?php if ( $hero['btns'] ) : ?>
				<div class="yp-ph__ctas">
					<?php foreach ( $hero['btns'] as $btn ) : ?>
						<a class="yp-ph__btn yp-ph__btn--<?php echo esc_attr( $btn[2] ); ?>" href="<?php echo esc_url( $btn[1] ); ?>"<?php echo ! empty( $btn[4] ) ? ' target="_blank" rel="noopener"' : ''; ?>><?php echo esc_html( $btn[0] ); ?><?php echo $btn[3] ? ' <span aria-hidden="true">→</span>' : ''; ?></a>
					<?php endforeach; ?>
				</div>
			<?php endif; ?>
		</div>
		<?php if ( $hero['stats'] ) : ?>
			<ul class="yp-ph__stats">
				<?php foreach ( $hero['stats'] as $stat ) : ?>
					<li class="yp-ph__stat"><b><?php echo esc_html( $stat[0] ); ?></b><small><?php echo esc_html( $stat[1] ); ?></small></li>
				<?php endforeach; ?>
			</ul>
		<?php endif; ?>
	</div>
</section>
