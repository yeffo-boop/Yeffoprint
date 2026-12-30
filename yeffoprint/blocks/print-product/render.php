<?php
/**
 * A 3D print's product page (direct request: a 3D Prints section where
 * the customer picks a color for each part of the print). Fully
 * server-rendered — title, price, photo, dots and every filament option
 * are real HTML a crawler can read, and the filament pickers are plain
 * radio buttons inside <details> that work before any script runs.
 * assets/js/print-product.js only layers on the live bits: the picked
 * filament's row, search and group filters, the bigger photo on hover
 * or press-and-hold, the dot's badge, the running total, and Add to Cart.
 *
 * Filament picker (direct request: "change that to a filament selector",
 * then "the list can get kind of long ... I don't want to keep the user
 * endlessly scrolling"): each part shows its picked filament as one row;
 * Change opens small photo cards in two columns inside a panel that
 * scrolls on its own, grouped Solid / Matte / Silk / Specialty, with a
 * search box and group chips once the list is long enough to need them.
 *
 * Each color choice's number matches the numbered dot on the photo,
 * placed by the admin in the 3D Prints editor (x/y as percentages).
 */

defined( 'ABSPATH' ) || exit;

$print_id = get_the_ID();
$print    = function_exists( 'yeffoprint_core_get_print_data' ) ? yeffoprint_core_get_print_data( (int) $print_id ) : null;

if ( ! $print ) {
	return;
}

$slots        = $print['slots'];
$sizes        = $print['size_options'];
$addons       = $print['addons'];
$description  = get_post_field( 'post_content', $print_id );
$has_extras   = false;
$size_prices  = array_unique( array_column( $sizes, 'price' ) );
$varied_sizes = count( $size_prices ) > 1;
// One size is picked up front only when it's the only size; otherwise
// the total starts at the cheapest size, same as the "From" price.
$start_total  = $sizes ? ( 1 === count( $sizes ) ? $sizes[0]['price'] : $print['from_price'] ) : $print['price'];
$area         = $addons['area'];
// A YeffoVault: slot counts instead of a size list (yeffoprint-core's class-print-vault.php).
$vault       = $print['vault'] ?? null;
// The YeffoCaddy is open and one piece: no lid, no front text, one color.
$is_caddy    = $vault && 'caddy' === $vault['holds'];
// A stacking bin: look, size, pattern and one or a set (class-print-bins.php).
$bins        = $print['bins'] ?? null;
// A YeffoScan stand: shape, words and links (class-print-scan.php).
$scan        = $print['scan'] ?? null;
// A customizable piece: options, words, lettering and picture (class-print-kit.php).
$kit         = $print['kit'] ?? null;
$stands       = $vault && 'station' === $vault['holds']; // The pen station: no lid, so nothing to open or close.
$vault_counts = []; // [ key, label, price each, note, starts at, least, most ]
if ( $vault && 'pens' === $vault['holds'] ) {
	/* translators: %s: price of one more pen, e.g. "$6.00" */
	$vault_counts[] = [ 'pens', __( 'Pens', 'yeffoprint' ), $vault['per_pen'], sprintf( __( '%s for each extra pen', 'yeffoprint' ), '$' . number_format( $vault['per_pen'], 2 ) ), 2, 1, count( $vault['limits'] ) ];
	$vault_counts[] = [ 'needles', __( 'Pen needles', 'yeffoprint' ), 0, __( 'Holes included', 'yeffoprint' ), 18, 0, max( array_map( 'max', $vault['limits'] ) ) ];
	$vault_counts[] = [ 'pads', __( 'Alcohol pad pockets', 'yeffoprint' ), 0, __( 'Included, each holds a stack', 'yeffoprint' ), 1, 0, count( $vault['limits'][0] ) - 1 ];
} elseif ( $vault && 'station' === $vault['holds'] ) {
	/* translators: %s: price of one more, e.g. "$2.00" */
	$each = static fn( float $price ): string => sprintf( __( '%s each', 'yeffoprint' ), '$' . number_format( $price, 2 ) );
	$most = $vault['limits'];

	$vault_counts[] = [ 'pens', __( 'Injection pens', 'yeffoprint' ), $vault['per_pen'], $each( $vault['per_pen'] ), 4, 1, $most['pens'] ];
	$vault_counts[] = [ '3', __( '3 mL vials', 'yeffoprint' ), $vault['per_3ml'], $each( $vault['per_3ml'] ), 8, 0, $most['v3'] ];
	$vault_counts[] = [ '10', __( '10 mL vials', 'yeffoprint' ), $vault['per_10ml'], $each( $vault['per_10ml'] ), 0, 0, $most['v10'] ];
	$vault_counts[] = [ 'needles', __( 'Pen needles', 'yeffoprint' ), 0, __( 'Included', 'yeffoprint' ), 9, 0, $most['needles'] ];
	$vault_counts[] = [ 'carts', __( 'Pen cartridges (3 mL)', 'yeffoprint' ), 0, __( 'Included', 'yeffoprint' ), 3, 0, $most['carts'] ];
	$vault_counts[] = [ 'pads', __( 'Alcohol pad slot', 'yeffoprint' ), 0, __( 'Included, holds a stack', 'yeffoprint' ), 1, 0, 1 ];
} elseif ( $vault && ! $vault['options'] ) {
	// Vial slots, and on the YeffoCaddy its cups too.
	$caddy  = 'caddy' === $vault['holds'];
	$counts = [
		[ '3', __( '3 mL vials', 'yeffoprint' ), $vault['per_3ml'], $caddy ? 0 : 8 ],
		[ '10', __( '10 mL vials', 'yeffoprint' ), $vault['per_10ml'], $caddy ? 2 : 4 ],
		[ '30', __( '30 mL vials', 'yeffoprint' ), $vault['per_30ml'], 0 ],
	];
	if ( $caddy ) {
		$counts[] = [ 'wide', __( 'Wide cups', 'yeffoprint' ), $vault['per_cup'], 1 ];
		$counts[] = [ 'narrow', __( 'Narrow cups', 'yeffoprint' ), $vault['per_cup'], 1 ];
	}
	foreach ( $counts as $i => [ $key, $label, $each, $start ] ) {
		$column = $vault['limits']['columns'][ $i ];
		$most   = (int) floor( $vault['limits']['room'] / $column['wide'] ) * $column['rows'];
		/* translators: %s: price of one slot, e.g. "$0.50" */
		$note = $i < 3 ? __( '%s a slot', 'yeffoprint' ) : ( 'wide' === $key ? __( 'For syringes, %s each', 'yeffoprint' ) : __( 'For pen needles, %s each', 'yeffoprint' ) );
		$vault_counts[] = [ $key, $label, $each, sprintf( $note, '$' . number_format( $each, 2 ) ), $start, 0, $most ];
	}
}
if ( $vault ) {
	$start_total = $print['price'];
	foreach ( $vault_counts as $counter ) {
		$start_total += $counter[2] * $counter[4];
	}
	$start_total = ceil( round( $start_total, 2 ) ); // As YeffoPrint_Print_Vault::price() does.
	if ( $vault['options'] ) {
		// The storage box starts as a medium, with compartments when they're on sale.
		$box_start    = 'm';
		$insert_start = isset( $vault['options']['inserts']['bins'] ) ? 'bins' : '';
		$start_total  = $vault['options']['boxes'][ $box_start ]['price'] + $vault['options']['inserts'][ $insert_start ]['prices'][ $box_start ];
	}
}
if ( $bins ) {
	$start_total = $bins['prices']['one'][1]; // Starts as one medium in one color.
}
// Build plate finish (top & bottom pattern): Standard starts picked when
// offered, so the price shown never jumps on a choice the customer skipped.
$plates        = $print['plates'] ?? [];
$plate_default = '';
foreach ( $plates as $plate ) {
	if ( '' === $plate_default || 'standard' === $plate['key'] ) {
		$plate_default = $plate['key'];
	}
}
foreach ( $plates as $plate ) {
	if ( $plate['key'] === $plate_default ) {
		$start_total += $plate['price'];
	}
}

/**
 * The default pick for a slot: its admin-set default when that color is
 * in stock, else the first in-stock color, else nothing (the customer
 * has to choose, and Add to Cart says so).
 */
$pick_for = static function ( array $slot ): int {
	foreach ( $slot['colors'] as $color ) {
		if ( $color['id'] === $slot['default_id'] && $color['in_stock'] ) {
			return $color['id'];
		}
	}
	foreach ( $slot['colors'] as $color ) {
		if ( $color['in_stock'] ) {
			return $color['id'];
		}
	}
	return 0;
};

foreach ( $slots as $slot ) {
	$picked_id = $pick_for( $slot );
	$counts    = ! $bins || 'bin' === $slot['part']; // A bin starts without panels or a name.
	foreach ( $slot['colors'] as $color ) {
		if ( $color['extra_charge'] > 0 ) {
			$has_extras = true;
		}
		if ( $counts && $color['id'] === $picked_id ) {
			$start_total += $color['extra_charge'];
		}
	}
}

$money = static function ( float $amount ): string {
	return '$' . number_format( $amount, 2 );
};

$archive_url = get_post_type_archive_link( 'yp_print' );

$groups = class_exists( 'YeffoPrint_Print_Meta' ) ? YeffoPrint_Print_Meta::FINISHES : [ 'solid' => 'Solid', 'matte' => 'Matte', 'silk' => 'Silk', 'specialty' => 'Specialty' ];

/** A filament's photo zoomed into its focus point, or its hex swatch. */
$filament_tile = static function ( array $color, string $class = 'yp-fil__tile' ): string {
	$html = '<span class="' . esc_attr( $class ) . ( ! $color['image_url'] && 'silk' === $color['finish'] ? ' is-silk' : '' ) . '" style="background-color:' . esc_attr( $color['hex'] ) . '">';
	if ( $color['image_url'] ) {
		$focus  = $color['focus'];
		$origin = $focus['x'] . '% ' . $focus['y'] . '%';
		$html  .= '<img src="' . esc_url( $color['image_url'] ) . '" alt="" loading="lazy" decoding="async" style="' . esc_attr( 'object-position:' . $origin . ';transform-origin:' . $origin . ';transform:scale(' . ( $focus['zoom'] / 100 ) . ')' ) . '" />';
	}
	return $html . '</span>';
};

/** PLA, PETG, ASA… as a small tag. Anything but PLA stands out. */
$filament_type = static function ( array $filament ): string {
	return '<span class="yp-fil__type' . ( 'PLA' === $filament['type'] ? ' is-pla' : '' ) . '">' . esc_html( $filament['type'] ) . '</span>';
};

/** Search / filter / pinned-group chrome only once a list is long enough to need it. */
$picker_tools_from = 8;

/**
 * One filament picker: the picked filament as a row (the <summary>),
 * and every offered filament as a small photo card grouped by type.
 * $picked_id 0 means nothing starts picked (lid text / image color),
 * so the panel starts open with "Pick a filament".
 */
$filament_picker = static function ( string $name, array $colors, int $picked_id ) use ( $groups, $filament_tile, $filament_type, $money, $picker_tools_from ): void {
	$picked  = null;
	$grouped = [];
	foreach ( $colors as $color ) {
		if ( $color['id'] === $picked_id ) {
			$picked = $color;
		}
		$grouped[ isset( $groups[ $color['finish'] ] ) ? $color['finish'] : 'solid' ][] = $color;
	}
	$grouped    = array_filter( array_replace( array_fill_keys( array_keys( $groups ), [] ), $grouped ) );
	$with_tools = count( $colors ) >= $picker_tools_from;
	?>
	<details class="yp-fil-picker<?php echo $with_tools ? ' has-tools' : ''; ?>" data-yp-fil-picker<?php echo $picked ? '' : ' open'; ?>>
		<summary class="yp-fil-picker__chosen" data-yp-fil-chosen>
			<?php if ( $picked ) : ?>
				<?php echo $filament_tile( $picked ); // phpcs:ignore WordPress.Security.EscapeOutput -- escaped inside. ?>
				<span class="yp-fil__text">
					<b><?php echo esc_html( $picked['name'] ); ?></b>
					<span class="yp-fil__sub">
						<?php echo $filament_type( $picked ); // phpcs:ignore WordPress.Security.EscapeOutput -- escaped inside. ?>
						<small><?php echo esc_html( implode( ' · ', array_filter( [ $picked['brand'], $picked['extra_charge'] > 0 ? '+' . $money( $picked['extra_charge'] ) : '' ] ) ) ); ?></small>
					</span>
					<?php if ( ! empty( $picked['wait_days'] ) ) : ?>
						<small class="yp-fil__wait"><?php echo esc_html( YeffoPrint_Filament_Orders::wait_text( $picked['wait_days'] ) ); ?></small>
					<?php endif; ?>
				</span>
			<?php else : ?>
				<span class="yp-fil__tile is-empty" aria-hidden="true"></span>
				<span class="yp-fil__text"><b class="is-missing"><?php esc_html_e( 'Pick a filament', 'yeffoprint' ); ?></b></span>
			<?php endif; ?>
			<span class="yp-fil-picker__toggle" aria-hidden="true">
				<span class="yp-fil-picker__open-label"><?php esc_html_e( 'Change', 'yeffoprint' ); ?></span>
				<span class="yp-fil-picker__close-label"><?php esc_html_e( 'Close', 'yeffoprint' ); ?></span>
			</span>
		</summary>
		<div class="yp-fil-picker__panel">
			<?php if ( $with_tools ) : ?>
				<div class="yp-fil-picker__tools" data-yp-fil-tools hidden>
					<label class="yp-fil-picker__search">
						<span class="screen-reader-text"><?php esc_html_e( 'Search filaments', 'yeffoprint' ); ?></span>
						<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
						<input type="search" placeholder="<?php esc_attr_e( 'Search blue, silk, PETG…', 'yeffoprint' ); ?>" autocomplete="off" data-yp-fil-search />
					</label>
					<?php if ( count( $grouped ) > 1 ) : ?>
						<div class="yp-fil-picker__chips" role="group" aria-label="<?php esc_attr_e( 'Filament type', 'yeffoprint' ); ?>">
							<button type="button" class="is-on" aria-pressed="true" data-yp-fil-chip=""><?php esc_html_e( 'All', 'yeffoprint' ); ?> <em><?php echo (int) count( $colors ); ?></em></button>
							<?php foreach ( $grouped as $key => $group_colors ) : ?>
								<button type="button" aria-pressed="false" data-yp-fil-chip="<?php echo esc_attr( $key ); ?>"><?php echo esc_html( $groups[ $key ] ); ?> <em><?php echo (int) count( $group_colors ); ?></em></button>
							<?php endforeach; ?>
						</div>
					<?php endif; ?>
				</div>
			<?php endif; ?>
			<div class="yp-fil-picker__list" data-yp-fil-list>
				<?php foreach ( $grouped as $key => $group_colors ) : ?>
					<div class="yp-fil-picker__group" data-yp-fil-group="<?php echo esc_attr( $key ); ?>">
						<?php if ( count( $grouped ) > 1 ) : ?>
							<p class="yp-fil-picker__group-title"><?php echo esc_html( $groups[ $key ] ); ?></p>
						<?php endif; ?>
						<div class="yp-fil-picker__grid">
							<?php foreach ( $group_colors as $color ) : ?>
								<?php $out = ! $color['in_stock']; ?>
								<label class="yp-fil<?php echo $out ? ' is-out' : ''; ?>" data-yp-fil data-search="<?php echo esc_attr( strtolower( implode( ' ', [ $color['name'], $color['brand'], $color['line'], $color['type'], $groups[ $key ] ] ) ) ); ?>">
									<input
										type="radio"
										class="screen-reader-text"
										name="<?php echo esc_attr( $name ); ?>"
										value="<?php echo (int) $color['id']; ?>"
										data-name="<?php echo esc_attr( $color['name'] ); ?>"
										data-brand="<?php echo esc_attr( $color['brand'] ); ?>"
										data-line="<?php echo esc_attr( $color['line'] ); ?>"
										data-hex="<?php echo esc_attr( $color['hex'] ); ?>"
										data-finish="<?php echo esc_attr( $color['finish'] ); ?>"
										data-image="<?php echo esc_attr( $color['image_url'] ); ?>"
										data-extra="<?php echo esc_attr( (string) $color['extra_charge'] ); ?>"
										data-wait="<?php echo (int) ( $color['wait_days'] ?? 0 ); ?>"
										data-material="<?php echo esc_attr( $color['material'] ); ?>"
										data-type="<?php echo esc_attr( $color['type'] ); ?>"
										<?php checked( $color['id'], $picked_id ); ?>
										<?php disabled( $out ); ?>
									/>
									<?php echo $filament_tile( $color ); // phpcs:ignore WordPress.Security.EscapeOutput -- escaped inside. ?>
									<span class="yp-fil__text">
										<b><?php echo esc_html( $color['name'] ); ?></b>
										<span class="yp-fil__sub">
											<?php echo $filament_type( $color ); // phpcs:ignore WordPress.Security.EscapeOutput -- escaped inside. ?>
											<small><?php echo esc_html( $out ? __( 'Out of stock', 'yeffoprint' ) : ( '' !== $color['brand'] ? $color['brand'] : $color['line'] ) ); ?></small>
										</span>
										<?php if ( ! $out && ! empty( $color['wait_days'] ) ) : ?>
											<small class="yp-fil__wait"><?php echo esc_html( YeffoPrint_Filament_Orders::wait_text( $color['wait_days'] ) ); ?></small>
										<?php endif; ?>
									</span>
									<?php if ( $color['extra_charge'] > 0 ) : ?>
										<span class="yp-fil__extra">+<?php echo esc_html( $money( $color['extra_charge'] ) ); ?></span>
									<?php endif; ?>
								</label>
							<?php endforeach; ?>
						</div>
					</div>
				<?php endforeach; ?>
				<p class="yp-fil-picker__empty" data-yp-fil-empty hidden><?php esc_html_e( 'No filaments match. Try another word.', 'yeffoprint' ); ?></p>
			</div>
		</div>
	</details>
	<?php
};

/**
 * A lid add-on's filament (text or image). Nothing starts picked: text
 * in the lid's own color would vanish, so the customer chooses on purpose.
 */
/** One part's color choice. */
$slot_fieldset = static function ( int $index, array $slot, int $number ) use ( $filament_picker, $pick_for ): void {
	?>
	<fieldset class="yp-print-slot" data-yp-slot="<?php echo (int) $index; ?>" data-yp-piece="<?php echo esc_attr( $slot['piece'] ); ?>"<?php echo '' !== ( $slot['part'] ?? '' ) ? ' data-yp-part="' . esc_attr( $slot['part'] ) . '"' : ''; ?>>
		<legend class="yp-print-slot__head">
			<?php if ( $number ) : ?>
				<span class="yp-print-slot__num" aria-hidden="true"><?php echo (int) $number; ?></span>
			<?php endif; ?>
			<span class="yp-print-slot__label">
				<strong><?php echo esc_html( $slot['name'] ); ?></strong>
				<?php if ( '' !== $slot['hint'] ) : ?>
					<span><?php echo esc_html( $slot['hint'] ); ?></span>
				<?php endif; ?>
			</span>
		</legend>
		<?php $filament_picker( 'color_' . $index, $slot['colors'], $pick_for( $slot ) ); ?>
	</fieldset>
	<?php
};

$addon_swatches = static function ( string $name, string $label ) use ( $print, $filament_picker ): void {
	?>
	<div class="yp-print-addon__colors" data-yp-addon-colors data-yp-piece="lid">
		<p class="yp-print-addon__colors-head">
			<strong><?php echo esc_html( $label ); ?></strong>
		</p>
		<?php $filament_picker( $name, $print['addon_colors'], 0 ); ?>
	</div>
	<?php
};
?>
<div class="yp-print" id="yp-print" data-yp-print-id="<?php echo (int) $print_id; ?>" data-yp-base-price="<?php echo esc_attr( (string) $print['price'] ); ?>" data-yp-from-price="<?php echo esc_attr( (string) $print['from_price'] ); ?>">

	<nav class="yp-print__crumbs" aria-label="<?php esc_attr_e( 'Breadcrumb', 'yeffoprint' ); ?>">
		<a href="<?php echo esc_url( home_url( '/' ) ); ?>"><?php esc_html_e( 'Home', 'yeffoprint' ); ?></a>
		<span aria-hidden="true">/</span>
		<a href="<?php echo esc_url( $archive_url ); ?>"><?php esc_html_e( '3D Prints', 'yeffoprint' ); ?></a>
		<span aria-hidden="true">/</span>
		<span><?php echo esc_html( $print['title'] ); ?></span>
	</nav>

	<div class="yp-print__layout">

		<div class="yp-print__media">
			<?php
			// Live 3D case (assets/js/print-3d.js): shown when a size has
			// one of Jeff's case models; the photo stays one tap away.
			// An item without sizes can have one model of its own.
			$item_model = ! $sizes && class_exists( 'YeffoPrint_Print_Meta' ) ? YeffoPrint_Print_Meta::item_model( (int) $print_id ) : '';
			$has_models = $vault || $bins || $scan || $kit || $item_model || array_filter( array_column( $sizes, 'model' ) );
			if ( $has_models ) :
				?>
				<div class="yp-print-3d" data-yp-3d<?php echo $item_model ? ' data-yp-3d-model="' . esc_attr( $item_model ) . '"' : ''; ?> hidden>
					<div class="yp-print-3d__canvas-wrap" data-yp-3d-canvas></div>
					<span class="yp-print-3d__badge" data-yp-3d-badge data-default="<?php esc_attr_e( 'Live 3D preview', 'yeffoprint' ); ?>"><?php esc_html_e( 'Live 3D preview', 'yeffoprint' ); ?></span>
					<span class="yp-print-3d__hint" aria-hidden="true"><?php esc_html_e( 'Drag to turn', 'yeffoprint' ); ?></span>
				</div>
			<?php endif; ?>
			<?php
			// A size's own photo replaces the main one while that size is
			// picked (print-product.js). The color dots are placed on the
			// main photo, so they hide while a size photo shows.
			$has_size_images = (bool) array_filter( array_column( $sizes, 'image_url' ) );
			$first_image     = $print['image_url'];
			if ( ! $first_image && 1 === count( $sizes ) ) {
				$first_image = $sizes[0]['image_url'];
			}
			?>
			<div class="yp-print__photo<?php echo $first_image !== $print['image_url'] ? ' is-size-photo' : ''; ?>" data-yp-photo data-yp-main-image="<?php echo esc_attr( $print['image_url'] ); ?>">
				<?php if ( $first_image || $has_size_images ) : ?>
					<img src="<?php echo esc_url( $first_image ); ?>" alt="<?php echo esc_attr( $print['title'] ); ?>"<?php echo $first_image ? '' : ' hidden'; ?> data-yp-photo-img />
				<?php endif; ?>
				<?php if ( ! $first_image ) : ?>
					<div class="yp-print__photo-empty" aria-hidden="true" data-yp-photo-empty></div>
				<?php endif; ?>

				<?php foreach ( $slots as $index => $slot ) : ?>
					<?php
					// The live 3D preview already shows each part in its color, so dots are only for items without one.
					if ( $has_models || null === $slot['x'] || null === $slot['y'] || ! $print['image_url'] ) {
						continue;
					}
					$picked = null;
					foreach ( $slot['colors'] as $color ) {
						if ( $color['id'] === $pick_for( $slot ) ) {
							$picked = $color;
						}
					}
					?>
					<span class="yp-print__dot" style="left:<?php echo esc_attr( (string) $slot['x'] ); ?>%;top:<?php echo esc_attr( (string) $slot['y'] ); ?>%" title="<?php echo esc_attr( $slot['name'] ); ?>" data-yp-dot="<?php echo (int) $index; ?>">
						<?php echo (int) $index + 1; ?>
						<i class="yp-print__dot-color<?php echo $picked && ! $picked['image_url'] && 'silk' === $picked['finish'] ? ' is-silk' : ''; ?>" style="background-color:<?php echo esc_attr( $picked ? $picked['hex'] : 'transparent' ); ?><?php echo $picked && $picked['image_url'] ? esc_attr( ';background-image:url(' . esc_url( $picked['image_url'] ) . ');background-size:' . $picked['focus']['zoom'] . '%;background-position:' . $picked['focus']['x'] . '% ' . $picked['focus']['y'] . '%' ) : ''; ?>"></i>
					</span>
				<?php endforeach; ?>
			</div>
			<?php if ( $has_models ) : ?>
				<?php // After the photo, so the buttons stay under the picture in 3D and photo views. ?>
				<div class="yp-print-3d__views" role="group" aria-label="<?php esc_attr_e( 'Preview', 'yeffoprint' ); ?>" data-yp-3d-views hidden>
					<?php if ( $bins ) : ?>
						<button type="button" data-yp-3d-view="front" aria-pressed="false"><?php esc_html_e( 'Front', 'yeffoprint' ); ?></button>
						<button type="button" data-yp-3d-view="side" aria-pressed="false"><?php esc_html_e( 'Side', 'yeffoprint' ); ?></button>
						<button type="button" data-yp-3d-view="back" aria-pressed="false"><?php esc_html_e( 'Back', 'yeffoprint' ); ?></button>
					<?php elseif ( $kit && in_array( $kit['kind'], [ 'clicker', 'spinner', 'flexi' ], true ) ) : // Lies flat, so it's looked at from above. ?>
						<button type="button" data-yp-3d-view="<?php echo 'flexi' === $kit['kind'] ? 'front' : 'over'; ?>" aria-pressed="false"><?php esc_html_e( 'Top', 'yeffoprint' ); ?></button>
						<button type="button" data-yp-3d-view="sign" aria-pressed="false"><?php esc_html_e( 'Front', 'yeffoprint' ); ?></button>
						<button type="button" data-yp-3d-view="turned" aria-pressed="false"><?php esc_html_e( 'Side', 'yeffoprint' ); ?></button>
					<?php elseif ( $kit ) : ?>
						<button type="button" data-yp-3d-view="sign" aria-pressed="false"><?php esc_html_e( 'Front', 'yeffoprint' ); ?></button>
						<button type="button" data-yp-3d-view="turned" aria-pressed="false"><?php esc_html_e( 'Side', 'yeffoprint' ); ?></button>
						<button type="button" data-yp-3d-view="behind" aria-pressed="false"><?php esc_html_e( 'Back', 'yeffoprint' ); ?></button>
					<?php elseif ( $scan ) : ?>
						<button type="button" data-yp-3d-view="<?php echo 'tap' === $scan['kind'] ? 'over' : 'sign'; ?>" aria-pressed="false"><?php echo esc_html( 'tap' === $scan['kind'] ? __( 'Top', 'yeffoprint' ) : __( 'Front', 'yeffoprint' ) ); ?></button>
						<button type="button" data-yp-3d-view="<?php echo 'tap' === $scan['kind'] ? 'sign' : 'turned'; ?>" aria-pressed="false"><?php esc_html_e( 'Side', 'yeffoprint' ); ?></button>
						<?php if ( 'tap' !== $scan['kind'] ) : ?>
							<button type="button" data-yp-3d-view="behind" aria-pressed="false"><?php esc_html_e( 'Back', 'yeffoprint' ); ?></button>
						<?php endif; ?>
					<?php else : ?>
						<button type="button" data-yp-3d-view="open" aria-pressed="false"><?php echo esc_html( $is_caddy ? __( '3D preview', 'yeffoprint' ) : ( $stands ? __( 'Full', 'yeffoprint' ) : __( 'Open', 'yeffoprint' ) ) ); ?></button>
						<?php if ( $vault && ! $is_caddy && ! $stands ) : ?>
							<button type="button" data-yp-3d-view="top" aria-pressed="false"><?php esc_html_e( 'Lid', 'yeffoprint' ); ?></button>
						<?php endif; ?>
						<?php if ( ! $is_caddy ) : ?>
							<button type="button" data-yp-3d-view="closed" aria-pressed="false"><?php echo esc_html( $stands ? __( 'Empty', 'yeffoprint' ) : __( 'Closed', 'yeffoprint' ) ); ?></button>
						<?php endif; ?>
					<?php endif; ?>
					<?php if ( $plates ) : ?>
						<button type="button" data-yp-3d-view="bottom" aria-pressed="false"><?php esc_html_e( 'Bottom', 'yeffoprint' ); ?></button>
					<?php endif; ?>
					<button type="button" data-yp-3d-view="photo" aria-pressed="true" class="is-on"><?php esc_html_e( 'Photos', 'yeffoprint' ); ?></button>
				</div>
				<p class="yp-print__caption yp-print__caption--3d"><?php esc_html_e( 'Colors come from our filament list. Real filament can look slightly different.', 'yeffoprint' ); ?></p>
			<?php endif; ?>
			<?php if ( $slots && $print['image_url'] && ! $has_models ) : ?>
				<p class="yp-print__caption yp-print__caption--dots"><?php esc_html_e( 'Numbered dots show which part each filament is for.', 'yeffoprint' ); ?></p>
			<?php endif; ?>
		</div>

		<div class="yp-print__details">
			<p class="yp-eyebrow"><?php esc_html_e( '3D Prints', 'yeffoprint' ); ?></p>
			<h1 class="yp-print__title"><?php echo esc_html( $print['title'] ); ?></h1>
			<?php echo function_exists( 'yeffoprint_render_rating_jump' ) ? yeffoprint_render_rating_jump( 'print:' . (int) get_the_ID() ) : ''; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- escaped inside the helper. ?>
			<p class="yp-print__price">
				<?php if ( $varied_sizes || $vault || $bins ) : ?>
					<?php /* translators: %s: lowest price, e.g. "$18.00" */ ?>
					<?php echo esc_html( sprintf( __( 'From %s', 'yeffoprint' ), $money( $print['from_price'] ) ) ); ?>
				<?php else : ?>
					<?php echo esc_html( $money( $sizes ? $sizes[0]['price'] : $print['price'] ) ); ?>
				<?php endif; ?>
				<?php if ( $has_extras ) : ?>
					<small><?php esc_html_e( '+ filament upgrades', 'yeffoprint' ); ?></small>
				<?php endif; ?>
			</p>

			<ul class="yp-print__bubbles">
				<li>
					<?php
					echo esc_html( ! empty( $print['sold_out'] ) ? __( 'Out of stock', 'yeffoprint' ) : ( $slots
						/* translators: %d: number of filament choices */
						? sprintf( _n( '%d filament choice', '%d filament choices', count( $slots ), 'yeffoprint' ), count( $slots ) )
						: __( 'One color', 'yeffoprint' ) ) );
					?>
				</li>
				<?php if ( '' !== $print['ships_in'] ) : ?>
					<?php /* translators: %s: e.g. "3 to 5 days" */ ?>
					<li><?php echo esc_html( sprintf( __( 'Ships in %s', 'yeffoprint' ), $print['ships_in'] ) ); ?></li>
				<?php endif; ?>
				<li><?php esc_html_e( 'Printed to order', 'yeffoprint' ); ?></li>
			</ul>

			<?php if ( '' !== trim( wp_strip_all_tags( $description ) ) ) : ?>
				<div class="yp-print__description"><?php echo wp_kses_post( wpautop( $description ) ); ?></div>
			<?php endif; ?>
			<?php if ( $vault && $vault['others'] ) : ?>
				<p class="yp-vault__others">
					<?php foreach ( $vault['others'] as $other ) : ?>
						<span><?php echo esc_html( $other['question'] ); ?> <a href="<?php echo esc_url( $other['url'] ); ?>"><?php /* translators: %s: item name, e.g. "YeffoVault Field" */ echo esc_html( sprintf( __( 'See %s', 'yeffoprint' ), $other['title'] ) ); ?></a></span>
					<?php endforeach; ?>
				</p>
			<?php endif; ?>

			<form class="yp-print__form" data-yp-print-form>

					<?php if ( $sizes ) : ?>
						<?php // No size starts picked: the wrong one won't fit, so the customer chooses on purpose. ?>
						<fieldset class="yp-print-sizes" data-yp-sizes>
							<legend class="yp-print__section-title"><?php esc_html_e( 'Choose your size', 'yeffoprint' ); ?></legend>
							<p class="yp-print-sizes__error" data-yp-size-error role="alert" hidden><?php esc_html_e( 'Pick your size to add this to your cart.', 'yeffoprint' ); ?></p>
							<div class="yp-print-sizes__options">
								<?php foreach ( $sizes as $size ) : ?>
									<label class="yp-print-size">
										<input type="radio" name="size" value="<?php echo esc_attr( $size['name'] ); ?>" data-price="<?php echo esc_attr( (string) $size['price'] ); ?>" data-image="<?php echo esc_attr( $size['image_url'] ); ?>" data-model="<?php echo esc_attr( $size['model'] ?? '' ); ?>"<?php checked( 1 === count( $sizes ) ); ?> />
										<span>
											<?php echo esc_html( $size['name'] ); ?>
											<?php if ( $varied_sizes ) : ?>
												<small><?php echo esc_html( $money( $size['price'] ) ); ?></small>
											<?php endif; ?>
										</span>
									</label>
								<?php endforeach; ?>
							</div>
						</fieldset>
					<?php endif; ?>

				<?php if ( $bins ) : ?>
					<?php
					$bin_sides = [ // side => [ label, starts at ]
						'w' => [ __( 'Width', 'yeffoprint' ), $bins['presets']['m'][1] ],
						'd' => [ __( 'Depth', 'yeffoprint' ), $bins['presets']['m'][2] ],
						'h' => [ __( 'Height', 'yeffoprint' ), $bins['presets']['m'][3] ],
					];
					$bin_art   = add_query_arg( 'ver', yeffoprint_asset_version( 'assets/images/bin-patterns.svg' ), get_theme_file_uri( 'assets/images/bin-patterns.svg' ) );
					?>
					<div class="yp-vault yp-bins" data-yp-bins="<?php echo esc_attr( wp_json_encode( $bins ) ); ?>">
						<fieldset class="yp-print-sizes">
							<legend class="yp-print__section-title"><?php esc_html_e( 'Pick a look', 'yeffoprint' ); ?></legend>
							<div class="yp-vault__cards">
								<label class="yp-print-size">
									<input type="radio" name="bin_look" value="swell" checked />
									<span><?php esc_html_e( 'One color', 'yeffoprint' ); ?> <small><?php esc_html_e( 'One piece, soft rounded shape', 'yeffoprint' ); ?></small></span>
								</label>
								<label class="yp-print-size">
									<input type="radio" name="bin_look" value="swap" />
									<span><?php esc_html_e( 'Two colors', 'yeffoprint' ); ?> <small><?php /* translators: %s: price, e.g. "$6.00" */ echo esc_html( sprintf( __( '+%s a bin. Side panels drop in, and can carry a name', 'yeffoprint' ), $money( $bins['two_color'] ) ) ); ?></small></span>
								</label>
							</div>
						</fieldset>

						<fieldset class="yp-print-sizes">
							<legend class="yp-print__section-title"><?php esc_html_e( 'Set your size', 'yeffoprint' ); ?></legend>
							<div class="yp-vault__counters yp-bins__sides">
								<?php foreach ( $bin_sides as $side => [ $label, $start ] ) : ?>
									<div class="yp-vault__counter">
										<label for="yp-bin-<?php echo esc_attr( $side ); ?>"><?php echo esc_html( $label ); ?></label>
										<small><?php /* translators: 1: smallest, 2: largest, in inches */ echo esc_html( sprintf( __( '%1$s to %2$s in', 'yeffoprint' ), $bins['limits'][ $side ][0], $bins['limits'][ $side ][1] ) ); ?></small>
										<div class="yp-vault__stepper">
											<?php /* translators: %s: width, depth or height */ ?>
											<button type="button" data-yp-bin-step="-1" aria-label="<?php echo esc_attr( sprintf( __( 'Less %s', 'yeffoprint' ), strtolower( $label ) ) ); ?>">&minus;</button>
											<input type="number" id="yp-bin-<?php echo esc_attr( $side ); ?>" value="<?php echo esc_attr( (string) $start ); ?>" min="<?php echo esc_attr( (string) $bins['limits'][ $side ][0] ); ?>" max="<?php echo esc_attr( (string) $bins['limits'][ $side ][1] ); ?>" step="any" inputmode="decimal" data-yp-bin-side="<?php echo esc_attr( $side ); ?>" data-label="<?php echo esc_attr( $label ); ?>" />
											<?php /* translators: %s: width, depth or height */ ?>
											<button type="button" data-yp-bin-step="1" aria-label="<?php echo esc_attr( sprintf( __( 'More %s', 'yeffoprint' ), strtolower( $label ) ) ); ?>">+</button>
										</div>
									</div>
								<?php endforeach; ?>
							</div>
							<div class="yp-vault__quick" role="group" aria-label="<?php esc_attr_e( 'Popular sizes', 'yeffoprint' ); ?>">
								<?php foreach ( $bins['presets'] as [ $name, $w, $d, $h ] ) : ?>
									<button type="button" aria-pressed="false" data-yp-bin-preset="<?php echo esc_attr( "$w,$d,$h" ); ?>"><?php echo esc_html( "$name $w x $d x $h" ); ?></button>
								<?php endforeach; ?>
							</div>
							<p class="yp-vault__note" data-yp-bins-note role="status" aria-live="polite"></p>
							<p class="yp-print__note"><?php esc_html_e( 'Outside sizes in inches. Bins with the same look, width and depth stack, and their heights can differ. The front lip is flat for a label: 2.25 x 0.875 in fits on bins 3.5 in wide or more.', 'yeffoprint' ); ?></p>
						</fieldset>

						<fieldset class="yp-print-sizes">
							<legend class="yp-print__section-title"><?php esc_html_e( 'Pick the side pattern', 'yeffoprint' ); ?></legend>
							<div class="yp-bins__patterns">
								<?php foreach ( $bins['patterns'] as $key => [ $name, $needs ] ) : ?>
									<label class="yp-print-size<?php echo '' !== $needs ? ' is-off' : ''; ?>">
										<input type="radio" name="bin_pattern" value="<?php echo esc_attr( $key ); ?>" data-needs="<?php echo esc_attr( $needs ); ?>"<?php checked( 'honeycomb', $key ); ?><?php disabled( '' !== $needs ); ?> />
										<span>
											<svg viewBox="0 0 70 44" aria-hidden="true" focusable="false"><use href="<?php echo esc_url( $bin_art . '#' . $key ); ?>"></use></svg>
											<?php echo esc_html( $name ); ?>
											<?php if ( '' !== $needs ) : ?>
												<small><?php esc_html_e( 'Two-color only', 'yeffoprint' ); ?></small>
											<?php endif; ?>
										</span>
									</label>
								<?php endforeach; ?>
							</div>
						</fieldset>

						<fieldset class="yp-print-sizes">
							<legend class="yp-print__section-title"><?php esc_html_e( 'How many?', 'yeffoprint' ); ?></legend>
							<div class="yp-vault__cards">
								<label class="yp-print-size">
									<input type="radio" name="bin_count" value="1" checked />
									<span><?php esc_html_e( 'One bin', 'yeffoprint' ); ?> <small data-yp-bin-one><?php echo esc_html( $money( $bins['prices']['one'][1] ) ); ?></small></span>
								</label>
								<label class="yp-print-size">
									<input type="radio" name="bin_count" value="<?php echo (int) $bins['set']; ?>" />
									<span><?php /* translators: %d: how many bins */ echo esc_html( sprintf( __( 'Set of %d, all alike', 'yeffoprint' ), $bins['set'] ) ); ?> <small data-yp-bin-set><?php echo esc_html( $money( $bins['prices']['set'][1] ) ); ?></small></span>
								</label>
							</div>
						</fieldset>
					</div>
				<?php elseif ( $scan ) : ?>
					<?php require __DIR__ . '/scan.php'; ?>
				<?php elseif ( $kit ) : ?>
					<?php require __DIR__ . '/kit.php'; ?>
				<?php elseif ( $vault && $vault['options'] ) : ?>
					<div class="yp-vault" data-yp-vault data-holds="gear" data-max-colors="<?php echo (int) $vault['max_colors']; ?>" data-limits="[]">
						<fieldset class="yp-print-sizes">
							<legend class="yp-print__section-title"><?php esc_html_e( 'Choose your size', 'yeffoprint' ); ?></legend>
							<div class="yp-vault__cards yp-vault__cards--three">
								<?php foreach ( $vault['options']['boxes'] as $key => $box ) : ?>
									<label class="yp-print-size">
										<input type="radio" name="vault_box" value="<?php echo esc_attr( $key ); ?>" data-name="<?php echo esc_attr( $box['name'] ); ?>" data-price="<?php echo esc_attr( (string) $box['price'] ); ?>"<?php checked( $box_start, $key ); ?> />
										<span><?php echo esc_html( $box['name'] ); ?> <small><?php echo esc_html( $money( $box['price'] ) ); ?></small> <small><?php echo esc_html( $box['room'] ); ?></small></span>
									</label>
								<?php endforeach; ?>
							</div>
						</fieldset>
						<fieldset class="yp-print-sizes">
							<legend class="yp-print__section-title"><?php esc_html_e( 'Choose your insert', 'yeffoprint' ); ?></legend>
							<div class="yp-vault__cards">
								<?php foreach ( $vault['options']['inserts'] as $key => $insert ) : ?>
									<label class="yp-print-size">
										<input type="radio" name="vault_insert" value="<?php echo esc_attr( $key ); ?>" data-text="<?php echo esc_attr( $insert['text'] ); ?>" data-prices="<?php echo esc_attr( wp_json_encode( $insert['prices'] ) ); ?>" data-fits="<?php echo esc_attr( wp_json_encode( $insert['fits'] ) ); ?>"<?php checked( $insert_start, (string) $key ); ?> />
										<span><?php echo esc_html( $insert['name'] ); ?> <small data-yp-insert-price><?php echo esc_html( $insert['prices'][ $box_start ] > 0 ? '+' . $money( $insert['prices'][ $box_start ] ) : __( 'Just the box', 'yeffoprint' ) ); ?></small> <small data-yp-insert-fits><?php echo esc_html( $insert['fits'][ $box_start ] ); ?></small></span>
									</label>
								<?php endforeach; ?>
							</div>
						</fieldset>
						<p class="yp-vault__note" data-yp-vault-note role="status" aria-live="polite"></p>
					</div>
				<?php elseif ( $vault ) : ?>
					<fieldset class="yp-vault" data-yp-vault data-holds="<?php echo esc_attr( $vault['holds'] ); ?>" data-max-colors="<?php echo (int) $vault['max_colors']; ?>" data-limits="<?php echo esc_attr( wp_json_encode( $vault['limits'] ) ); ?>">
						<legend class="yp-print__section-title"><?php echo esc_html( in_array( $vault['holds'], [ 'pens', 'caddy', 'station' ], true ) ? __( 'What should it hold?', 'yeffoprint' ) : __( 'How many slots do you need?', 'yeffoprint' ) ); ?></legend>
						<div class="yp-vault__counters<?php echo [ 'pens' => ' yp-vault__counters--three', 'station' => '' ][ $vault['holds'] ] ?? ' yp-vault__counters--vials'; ?>">
							<?php foreach ( $vault_counts as [ $key, $label, $each, $note, $start, $least, $most ] ) : ?>
								<div class="yp-vault__counter">
									<label for="yp-vault-<?php echo esc_attr( $key ); ?>"><?php echo esc_html( $label ); ?></label>
									<small><?php echo esc_html( $note ); ?></small>
									<div class="yp-vault__stepper">
										<?php /* translators: %s: what the slots are for, e.g. "3 mL vials" */ ?>
										<button type="button" data-yp-vault-step="-1" aria-label="<?php echo esc_attr( sprintf( __( 'Fewer slots for %s', 'yeffoprint' ), $label ) ); ?>">&minus;</button>
										<input type="number" id="yp-vault-<?php echo esc_attr( $key ); ?>" value="<?php echo (int) $start; ?>" min="<?php echo (int) $least; ?>" max="<?php echo (int) $most; ?>" step="1" inputmode="numeric" data-yp-vault-count="<?php echo esc_attr( $key ); ?>" data-each="<?php echo esc_attr( (string) $each ); ?>" />
										<?php /* translators: %s: what the slots are for, e.g. "3 mL vials" */ ?>
										<button type="button" data-yp-vault-step="1" aria-label="<?php echo esc_attr( sprintf( __( 'More slots for %s', 'yeffoprint' ), $label ) ); ?>">+</button>
									</div>
								</div>
							<?php endforeach; ?>
						</div>
						<?php if ( 'vials' === $vault['holds'] ) : ?>
							<div class="yp-vault__quick" role="group" aria-label="<?php esc_attr_e( 'Popular sizes', 'yeffoprint' ); ?>">
								<?php foreach ( [ [ 10, 0, 0 ], [ 25, 0, 0 ], [ 50, 0, 0 ], [ 0, 10, 0 ], [ 20, 5, 0 ], [ 10, 0, 2 ], [ 0, 0, 4 ] ] as $quick ) : ?>
									<button type="button" data-yp-vault-quick="<?php echo esc_attr( implode( ',', $quick ) ); ?>"><?php echo esc_html( implode( ' + ', array_filter( [ $quick[0] ? $quick[0] . ' × 3 mL' : '', $quick[1] ? $quick[1] . ' × 10 mL' : '', $quick[2] ? $quick[2] . ' × 30 mL' : '' ] ) ) ); ?></button>
								<?php endforeach; ?>
							</div>
						<?php endif; ?>
						<p class="yp-vault__note" data-yp-vault-note role="status" aria-live="polite"></p>
					</fieldset>
				<?php endif; ?>

				<?php
				// Ready-made looks for a YeffoVault (yeffoprint-core's class-vault-designs.php). Picking one hides the color choices below.
				$designs = $vault && class_exists( 'YeffoPrint_Vault_Designs' ) ? YeffoPrint_Vault_Designs::for_item( (int) $print_id ) : [];
				if ( $designs ) :
					?>
					<fieldset class="yp-vault-designs" data-yp-vault-designs data-designs="<?php echo esc_attr( wp_json_encode( $designs ) ); ?>">
						<legend class="yp-print__section-title"><?php esc_html_e( 'Pick a look', 'yeffoprint' ); ?></legend>
						<div class="yp-vault-designs__grid">
							<label class="yp-vault-design">
								<input type="radio" name="vault_design" value="" checked />
								<span class="yp-vault-design__card">
									<span class="yp-vault-design__own" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
									<strong><?php esc_html_e( 'Your own colors', 'yeffoprint' ); ?></strong>
									<small><?php esc_html_e( 'Color every part yourself', 'yeffoprint' ); ?></small>
								</span>
							</label>
							<?php foreach ( $designs as $design ) : ?>
								<label class="yp-vault-design">
									<input type="radio" name="vault_design" value="<?php echo esc_attr( $design['id'] ); ?>" data-name="<?php echo esc_attr( $design['name'] ); ?>" />
									<span class="yp-vault-design__card">
										<?php if ( '' !== $design['thumb_url'] ) : ?>
											<img src="<?php echo esc_url( $design['thumb_url'] ); ?>" alt="" loading="lazy" decoding="async" />
										<?php else : ?>
											<span class="yp-vault-design__own" aria-hidden="true">
												<?php foreach ( array_slice( array_values( (array) $design['filaments'] ), 0, 4 ) as $filament ) : ?>
													<i style="background:<?php echo esc_attr( $filament['hex'] ); ?>"></i>
												<?php endforeach; ?>
											</span>
										<?php endif; ?>
										<strong>
											<?php echo esc_html( $design['name'] ); ?>
											<?php if ( $design['price'] > 0 ) : ?>
												<em>+<?php echo esc_html( $money( $design['price'] ) ); ?></em>
											<?php endif; ?>
										</strong>
										<?php if ( '' !== $design['note'] ) : ?>
											<small><?php echo esc_html( $design['note'] ); ?></small>
										<?php endif; ?>
									</span>
								</label>
							<?php endforeach; ?>
						</div>
					</fieldset>
				<?php endif; ?>

				<?php if ( $slots ) : ?>
					<div data-yp-vault-own>
					<p class="yp-print__section-title">
						<?php echo esc_html( $is_caddy ? __( 'Choose your color', 'yeffoprint' ) : ( $vault || $bins || $scan || $kit ? __( 'Color every part', 'yeffoprint' ) : __( 'Choose your filament', 'yeffoprint' ) ) ); ?>
					</p>

					<?php $type_guide = YeffoPrint_Print_Meta::type_guide( $slots[0]['colors'] ); ?>
					<?php if ( $type_guide ) : ?>
						<details class="yp-fil-guide">
							<summary><?php echo esc_html( count( $type_guide ) > 1 ? __( 'Which filament type should I pick?', 'yeffoprint' ) : __( 'About this filament type', 'yeffoprint' ) ); ?></summary>
							<dl>
								<?php foreach ( $type_guide as $type => [ $good, $watch ] ) : ?>
									<div>
										<dt><?php echo $filament_type( [ 'type' => $type ] ); // phpcs:ignore WordPress.Security.EscapeOutput -- escaped inside. ?></dt>
										<dd><b><?php esc_html_e( 'Good:', 'yeffoprint' ); ?></b> <?php echo esc_html( $good ); ?></dd>
										<dd><b><?php esc_html_e( 'Keep in mind:', 'yeffoprint' ); ?></b> <?php echo esc_html( $watch ); ?></dd>
									</div>
								<?php endforeach; ?>
							</dl>
							<?php if ( isset( $type_guide['PLA'] ) && count( $type_guide ) > 1 ) : ?>
								<p><?php esc_html_e( 'Not sure? PLA is the right pick for most people.', 'yeffoprint' ); ?></p>
							<?php endif; ?>
						</details>
					<?php endif; ?>

					<?php $slot_number = 0; ?>
					<?php foreach ( $slots as $index => $slot ) : ?>
						<?php
						if ( 'panelname' === ( $slot['part'] ?? '' ) || ( $vault && in_array( $slot['part'] ?? '', YeffoPrint_Print_Vault::FRONT_PARTS, true ) ) ) {
							continue; // The front text's or the name's color sits with its text below.
						}
						$slot_fieldset( $index, $slot, ++$slot_number );
						?>
					<?php endforeach; ?>

					<p class="yp-print__note"><?php esc_html_e( 'Photos come from each filament brand. Colors can look slightly different in person.', 'yeffoprint' ); ?></p>
					</div>
				<?php endif; ?>

				<?php if ( count( $plates ) > 1 ) : ?>
					<fieldset class="yp-print-plates" data-yp-plates>
						<legend class="yp-print__section-title"><?php esc_html_e( 'Top & bottom finish', 'yeffoprint' ); ?></legend>
						<p class="yp-print-plates__hint"><?php esc_html_e( 'The pattern printed into the bottom of the case and the top of the lid.', 'yeffoprint' ); ?></p>
						<div class="yp-print-plates__options">
							<?php foreach ( $plates as $plate ) : ?>
								<label class="yp-print-plate">
									<input type="radio" name="plate" value="<?php echo esc_attr( $plate['key'] ); ?>" data-price="<?php echo esc_attr( (string) $plate['price'] ); ?>" data-name="<?php echo esc_attr( $plate['name'] ); ?>"<?php checked( $plate['key'], $plate_default ); ?> />
									<span class="yp-print-plate__card">
										<span class="yp-print-plate__swatch yp-print-plate__swatch--<?php echo esc_attr( $plate['key'] ); ?>" aria-hidden="true"></span>
										<span class="yp-print-plate__text">
											<strong>
												<?php echo esc_html( $plate['name'] ); ?>
												<?php if ( $plate['price'] > 0 ) : ?>
													<em>+<?php echo esc_html( $money( $plate['price'] ) ); ?></em>
												<?php endif; ?>
											</strong>
											<small><?php echo esc_html( $plate['blurb'] ); ?></small>
										</span>
									</span>
								</label>
							<?php endforeach; ?>
						</div>
					</fieldset>
				<?php elseif ( 1 === count( $plates ) ) : ?>
					<input type="hidden" name="plate" value="<?php echo esc_attr( $plates[0]['key'] ); ?>" data-price="<?php echo esc_attr( (string) $plates[0]['price'] ); ?>" data-name="<?php echo esc_attr( $plates[0]['name'] ); ?>" />
				<?php endif; ?>

				<?php
				// A photo printed into the lid (yeffoprint-core's class-vault-photo.php). Only staff see it until it's switched on.
				$photo_lid = $vault && class_exists( 'YeffoPrint_Vault_Photo' ) && YeffoPrint_Vault_Photo::offered( (int) $print_id ) ? YeffoPrint_Vault_Photo::settings() : null;
				?>
				<?php if ( $bins ) : ?>
					<?php // Two-color bins only: print-bins.js shows it for those and keeps its price to one or three bins. ?>
					<div class="yp-print-addons" data-yp-addons hidden>
						<p class="yp-print__section-title">
							<?php esc_html_e( 'Personalize it', 'yeffoprint' ); ?>
							<span class="yp-print-addons__optional"><?php esc_html_e( 'Optional', 'yeffoprint' ); ?></span>
						</p>
						<div class="yp-print-addon" data-yp-addon="front">
							<label class="yp-print-addon__toggle">
								<input type="checkbox" data-yp-addon-toggle data-price="<?php echo esc_attr( (string) $bins['name'] ); ?>" />
								<span>
									<strong><?php esc_html_e( 'Add a name to the sides', 'yeffoprint' ); ?></strong>
									<em>+<?php echo esc_html( $money( $bins['name'] ) ); ?></em>
								</span>
							</label>
							<div class="yp-print-addon__body" data-yp-addon-body hidden>
								<label class="screen-reader-text" for="yp-print-front"><?php esc_html_e( 'The name', 'yeffoprint' ); ?></label>
								<input type="text" id="yp-print-front" name="front_text" maxlength="<?php echo (int) $bins['name_max']; ?>" placeholder="<?php esc_attr_e( 'e.g. SCREWS', 'yeffoprint' ); ?>" autocomplete="off" data-yp-front />
								<p class="yp-print-addon__hint">
									<span data-yp-front-count>0</span>/<?php echo (int) $bins['name_max']; ?> <?php esc_html_e( 'characters. It goes on both sides of every bin, with the pattern around it. Shorter names print bigger.', 'yeffoprint' ); ?>
								</p>
								<?php
								foreach ( $slots as $index => $slot ) {
									if ( 'panelname' === ( $slot['part'] ?? '' ) ) {
										$slot_fieldset( $index, $slot, 0 );
									}
								}
								?>
							</div>
						</div>
					</div>
				<?php endif; ?>
				<?php if ( $addons['text'] || $addons['image'] || $photo_lid || $stands ) : ?>
					<?php // Both off until ticked, so the upcharge is always the customer's own choice. ?>
					<div class="yp-print-addons" data-yp-addons>
						<p class="yp-print__section-title">
							<?php /* translators: %s: where on the print, e.g. "lid" */ ?>
							<?php echo esc_html( $vault ? __( 'Personalize it', 'yeffoprint' ) : sprintf( __( 'Personalize the %s', 'yeffoprint' ), $area ) ); ?>
							<span class="yp-print-addons__optional"><?php esc_html_e( 'Optional', 'yeffoprint' ); ?></span>
						</p>

						<?php if ( $photo_lid ) : ?>
							<div class="yp-print-addon yp-print-photo" data-yp-addon="photo">
								<?php if ( ! $photo_lid['on'] ) : ?>
									<p class="yp-print-photo__staff"><?php esc_html_e( 'Only you can see this. Customers will once you switch photo lids on under Catalog › Special designs.', 'yeffoprint' ); ?></p>
								<?php endif; ?>
								<label class="yp-print-addon__toggle">
									<input type="checkbox" data-yp-addon-toggle data-price="<?php echo esc_attr( (string) $photo_lid['price'] ); ?>" />
									<span>
										<strong><?php esc_html_e( 'Put your photo on the lid', 'yeffoprint' ); ?></strong>
										<small><?php esc_html_e( 'A real photo, 3D printed in raised layers of color', 'yeffoprint' ); ?></small>
										<?php if ( $photo_lid['price'] > 0 ) : ?>
											<em>+<?php echo esc_html( $money( $photo_lid['price'] ) ); ?></em>
										<?php endif; ?>
									</span>
								</label>
								<div class="yp-print-addon__body" data-yp-addon-body hidden>
									<label class="yp-print-addon__file">
										<input type="file" accept="image/jpeg,image/png" data-yp-photo-file />
										<span data-yp-photo-label><?php esc_html_e( 'Choose a photo', 'yeffoprint' ); ?></span>
									</label>
									<div class="yp-print-photo__place" data-yp-photo-place hidden>
										<canvas class="yp-print-photo__crop" data-yp-photo-crop tabindex="0" role="img" aria-label="<?php esc_attr_e( 'Your photo as it will be cropped. Drag it, or use the arrow keys, to move it.', 'yeffoprint' ); ?>"></canvas>
										<p class="yp-print-addon__hint"><?php esc_html_e( 'Drag the photo to move it.', 'yeffoprint' ); ?></p>
										<label class="yp-print-image-place__row">
											<span><?php esc_html_e( 'Zoom', 'yeffoprint' ); ?> <output data-yp-photo-zoom-out>100%</output></span>
											<input type="range" min="100" max="300" step="5" value="100" data-yp-photo-zoom />
										</label>
									</div>
									<p class="yp-print-photo__hint" data-yp-photo-hint role="status" aria-live="polite"></p>
									<p class="yp-print-addon__hint"><?php esc_html_e( 'Bright photos with one clear subject work best. It prints in a few filament colors, so shades are close to your photo, not exact. We’ll email you a proof before we print. Use a photo you took or have permission to use. JPG or PNG.', 'yeffoprint' ); ?></p>
								</div>
							</div>
						<?php endif; ?>

						<?php if ( $addons['text'] ) : ?>
							<div class="yp-print-addon" data-yp-addon="text">
								<label class="yp-print-addon__toggle">
									<input type="checkbox" data-yp-addon-toggle data-price="<?php echo esc_attr( (string) $addons['text_price'] ); ?>" />
									<span>
										<?php /* translators: %s: where on the print, e.g. "lid" */ ?>
										<strong><?php echo esc_html( sprintf( __( 'Add text to the %s', 'yeffoprint' ), $area ) ); ?></strong>
										<?php if ( $addons['text_price'] > 0 ) : ?>
											<em>+<?php echo esc_html( $money( $addons['text_price'] ) ); ?></em>
										<?php endif; ?>
									</span>
								</label>
								<div class="yp-print-addon__body" data-yp-addon-body hidden>
									<label class="screen-reader-text" for="yp-print-text"><?php esc_html_e( 'Your text', 'yeffoprint' ); ?></label>
									<input type="text" id="yp-print-text" name="text" maxlength="<?php echo (int) $addons['text_max']; ?>" placeholder="<?php esc_attr_e( 'e.g. Jess’s Peptides', 'yeffoprint' ); ?>" autocomplete="off" data-yp-text />
									<p class="yp-print-addon__hint">
										<span data-yp-text-count>0</span>/<?php echo (int) $addons['text_max']; ?> <?php esc_html_e( 'characters. We print it exactly as typed.', 'yeffoprint' ); ?>
									</p>
									<?php $addon_swatches( 'text_color', __( 'Text color', 'yeffoprint' ) ); ?>
								</div>
							</div>
						<?php endif; ?>

						<?php if ( $vault && ! $is_caddy ) : ?>
							<div class="yp-print-addon" data-yp-addon="front">
								<label class="yp-print-addon__toggle">
									<input type="checkbox" data-yp-addon-toggle data-price="<?php echo esc_attr( (string) $vault['front_price'] ); ?>" />
									<span>
										<strong><?php echo esc_html( $stands ? __( 'Add a name to the front', 'yeffoprint' ) : __( 'Add text to the front', 'yeffoprint' ) ); ?></strong>
										<?php if ( $vault['front_price'] > 0 ) : ?>
											<em>+<?php echo esc_html( $money( $vault['front_price'] ) ); ?></em>
										<?php endif; ?>
									</span>
								</label>
								<div class="yp-print-addon__body" data-yp-addon-body hidden>
									<label class="screen-reader-text" for="yp-print-front"><?php esc_html_e( 'Your front text', 'yeffoprint' ); ?></label>
									<input type="text" id="yp-print-front" name="front_text" maxlength="<?php echo (int) $vault['front_max']; ?>" placeholder="<?php esc_attr_e( 'e.g. Jess’s Lab', 'yeffoprint' ); ?>" autocomplete="off" data-yp-front />
									<p class="yp-print-addon__hint">
										<span data-yp-front-count>0</span>/<?php echo (int) $vault['front_max']; ?> <?php echo esc_html( $stands ? __( 'characters. It goes on a small plate on the front, so shorter names print bigger.', 'yeffoprint' ) : __( 'characters. It sits between the latches, so shorter text prints bigger.', 'yeffoprint' ) ); ?>
									</p>
									<?php
									foreach ( $slots as $index => $slot ) {
										if ( in_array( $slot['part'] ?? '', YeffoPrint_Print_Vault::FRONT_PARTS, true ) ) {
											$slot_fieldset( $index, $slot, 0 );
										}
									}
									?>
								</div>
							</div>
						<?php endif; ?>

						<?php if ( $addons['image'] ) : ?>
							<div class="yp-print-addon" data-yp-addon="image">
								<label class="yp-print-addon__toggle">
									<input type="checkbox" data-yp-addon-toggle data-price="<?php echo esc_attr( (string) $addons['image_price'] ); ?>" />
									<span>
										<?php /* translators: %s: where on the print, e.g. "lid" */ ?>
										<strong><?php echo esc_html( sprintf( __( 'Add an image to the %s', 'yeffoprint' ), $area ) ); ?></strong>
										<small><?php echo esc_html( $addons['image_multi'] ? __( 'One color, or matched to your logo', 'yeffoprint' ) : __( 'Single-color design', 'yeffoprint' ) ); ?></small>
										<?php if ( $addons['image_price'] > 0 ) : ?>
											<em>+<?php echo esc_html( $money( $addons['image_price'] ) ); ?></em>
										<?php endif; ?>
									</span>
								</label>
								<div class="yp-print-addon__body" data-yp-addon-body hidden>
									<label class="yp-print-addon__file">
										<input type="file" accept=".png,.jpg,.jpeg,.svg,.pdf,image/png,image/jpeg,image/svg+xml,application/pdf" data-yp-image-file />
										<span data-yp-image-label><?php esc_html_e( 'Choose a logo or image', 'yeffoprint' ); ?></span>
									</label>
									<p class="yp-print-addon__hint"><?php esc_html_e( 'Use a simple design like a logo, icon or silhouette. Photos, gradients and shading won’t come through. PNG, JPG, SVG or PDF, up to 10MB.', 'yeffoprint' ); ?></p>
									<div class="yp-print-image-place" data-yp-image-place>
										<label class="yp-print-image-place__row">
											<span><?php esc_html_e( 'Size', 'yeffoprint' ); ?> <output data-yp-image-scale-out>100%</output></span>
											<input type="range" min="25" max="200" step="5" value="100" data-yp-image-scale />
										</label>
										<label class="yp-print-image-place__row">
											<span><?php esc_html_e( 'Rotate', 'yeffoprint' ); ?> <output data-yp-image-rotate-out>0°</output></span>
											<input type="range" min="-180" max="180" step="5" value="0" data-yp-image-rotate />
										</label>
										<button type="button" class="yp-print-image-place__reset" data-yp-image-reset><?php esc_html_e( 'Reset size and rotation', 'yeffoprint' ); ?></button>
									</div>
									<?php if ( $addons['image_multi'] ) : ?>
										<fieldset class="yp-print-image-mode" data-yp-image-mode>
											<legend class="yp-print-addon__colors-head"><?php esc_html_e( 'Image colors', 'yeffoprint' ); ?></legend>
											<label><input type="radio" name="image_mode" value="single" checked /> <span><?php esc_html_e( 'One filament color', 'yeffoprint' ); ?></span></label>
											<label>
												<input type="radio" name="image_mode" value="match" data-price="<?php echo esc_attr( (string) $addons['image_multi_price'] ); ?>" />
												<span>
													<?php esc_html_e( 'Match my logo’s colors', 'yeffoprint' ); ?>
													<?php if ( $addons['image_multi_price'] > 0 ) : ?>
														<em>+<?php echo esc_html( $money( $addons['image_multi_price'] ) ); ?></em>
													<?php endif; ?>
												</span>
											</label>
											<div class="yp-print-image-mode__match" data-yp-image-match hidden>
												<p class="yp-print-addon__hint" data-yp-logo-note><?php esc_html_e( 'We’ll match each color in your logo with the closest filament we have.', 'yeffoprint' ); ?></p>
												<div class="yp-print-image-mode__chips" data-yp-image-palette></div>
											</div>
										</fieldset>
									<?php endif; ?>
									<div data-yp-image-single>
										<?php $addon_swatches( 'image_color', __( 'Image color', 'yeffoprint' ) ); ?>
									</div>
								</div>
							</div>
						<?php endif; ?>
					</div>
				<?php endif; ?>

				<?php if ( ! empty( $print['sold_out'] ) ) : ?>
					<p class="yp-print__status is-error"><?php esc_html_e( 'We’re restocking our filament, so this can’t be ordered right now. Please check back soon.', 'yeffoprint' ); ?></p>
				<?php endif; ?>
				<div class="yp-print__buy">
					<div class="yp-print__qty">
						<button type="button" data-yp-qty="-1" aria-label="<?php esc_attr_e( 'Decrease quantity', 'yeffoprint' ); ?>">&minus;</button>
						<input type="number" name="quantity" value="1" min="1" max="100" inputmode="numeric" aria-label="<?php esc_attr_e( 'Quantity', 'yeffoprint' ); ?>" data-yp-qty-input />
						<button type="button" data-yp-qty="1" aria-label="<?php esc_attr_e( 'Increase quantity', 'yeffoprint' ); ?>">+</button>
					</div>
					<button type="submit" class="wp-block-button__link yp-print__add" data-yp-add<?php disabled( ! empty( $print['sold_out'] ) ); ?>>
						<?php esc_html_e( 'Add to Cart', 'yeffoprint' ); ?> &middot; <span data-yp-total><?php echo esc_html( $money( $start_total ) ); ?></span>
					</button>
				</div>

				<p class="yp-print__status" role="status" aria-live="polite" data-yp-status></p>

				<?php if ( $slots || $sizes || $bins || $plates || $addons['text'] || $addons['image'] ) : ?>
					<p class="yp-print__summary" data-yp-summary></p>
				<?php endif; ?>
			</form>
		</div>
	</div>
</div>
