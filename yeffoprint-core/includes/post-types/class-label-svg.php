<?php
/**
 * SVG label templates: one vector file per Template whose layer names
 * say which parts customers can recolor and where their text goes.
 *
 * Direct request (2026-11-23): the old preview stacked live HTML text
 * on a flat PNG that already had sample text baked in, painted the
 * Background pick *behind* an opaque image, and put every shared field
 * at the same spot on every design — so templates never previewed
 * right. An SVG fixes all three: every recolorable part is its own
 * shape, every text spot belongs to the design itself.
 *
 * File rules (the admin Template drawer repeats them):
 *  - Color parts: a layer/group/shape named `bg` (or `background`),
 *    `text`, `accent`, `accent-2`…, `stripe-1`…, or `color-<anything>`.
 *    Everything painted inside it takes the customer's pick.
 *  - Text slots: a text box whose words include `{compound}`,
 *    `{strength}`, `{batch}`/`{lot}`, `{exp}`, `{notes}` or any Label
 *    Fields id in braces. Mixed text works: `LOT {batch} · EXP {exp}`.
 *  - Optional fit box: a rectangle named `box-compound` (etc). The
 *    slot's text shrinks to stay inside it. The box itself never shows.
 *    Name it `box-compound-wrap` and a long value breaks onto a second
 *    line (centered in the box) instead of shrinking to a sliver.
 *  - Optional QR spot: a rectangle named `qr`.
 *  - Optional spot for the customer's extra text (a "note" in this
 *    code): a rectangle named `box-note`. What they type in Extra Text
 *    on Label (dosing directions) wraps and shrinks to fit it, live on
 *    the template page and in print files; Design Notes only join it
 *    when "Print design notes on labels" is ticked in Production view. A size whose drawing has no
 *    spot tells the customer it won't print there. Parts in a
 *    group named `note-off` only show when no note prints; parts in
 *    `note-on` only show when one does (e.g. a smaller one-line copy
 *    of text the note pushes aside).
 *    Add a second rectangle, `box-note-room`, around all the space a
 *    note may ever use (the QR, logo and `show-` spots can sit inside
 *    it): the note then prints as big as it can in whatever those
 *    leave empty on that label. Its font-size is the biggest size used.
 *    `box-note` is still needed.
 *  - Optional layout swap around a QR code: a group named `qr-off`
 *    only shows when the label has no QR code, `qr-on` only when it
 *    does. Use them to nudge LOT / EXP / a line aside to make room for
 *    the QR spot (a QR needs about 10 mm to scan, so it usually can't
 *    squeeze into a gap). Both are plain art otherwise; customers
 *    never see the names.
 *  - Optional Yes / No layer: a group named `show-<name>` (for
 *    example `show-research-use-only`) follows the Label Field whose
 *    id is that name (dashes as underscores). It is hidden only when
 *    the answer is No; a blank answer (orders placed before the field
 *    existed) still shows it, so old orders print as they always did.
 *    Name it `show-<name>-new` for text the template didn't have
 *    before (e.g. `show-research-use-only-new`): that copy only shows
 *    on an explicit Yes, so blank older orders stay unchanged too.
 *  - Optional customer logo spots (direct request 2026-12-10): a
 *    rectangle named `logo-<spot>` (e.g. `logo-top-right`,
 *    `logo-bottom`) is a place the customer can put their own logo;
 *    the template page lists each as "Top right", "Bottom"… The logo
 *    fits inside the rectangle (S/M/L = 70/85/100% of it), centered.
 *    A group named `logo-<spot>-on` only shows when the logo sits in
 *    that spot (e.g. a dark plate behind it on busy art), and a group
 *    named `logo-<spot>-off` hides then (the art or wording the logo
 *    replaces; use it where a plate can't match see-through art). A spot that
 *    overlaps the `qr` rectangle can't be used while the label has a
 *    QR code. Templates with no logo spot don't offer a logo.
 *  - Optional fields of its own (direct request 2026-12-21, the 10mL
 *    injectable label): a `<desc id="label-fields">` holding a JSON list
 *    of extra fields only this template asks for, on top of the shared
 *    Label Fields: { id, label, type: "text"|"choice", max, default,
 *    example, help, options }. Each id is also a {slot}. `example` shows
 *    faded on the preview and in the empty box, and never prints.
 *    `more: true` tucks the field into the closed "Edit the label
 *    wording" section. `times: 10` makes the field the strength of each
 *    mL: customers type that one, and the shared Strength is filled with
 *    10 times it. `amount: true` is for wording that opens with that
 *    same amount ("250 mg. Also contains…") and follows it.
 *    `for_size: "bag"` asks for the field only on sizes with that word
 *    in their name (a supplement bag's tablet count).
 *  - Optional text flow: a rectangle with a `data-flow` JSON list of
 *    lines, drawn as one block that wraps and shrinks together to fit:
 *    { text, lead (bold words before it), needs (skip the line when that
 *    field is blank), when (print only when that Yes / No field is Yes),
 *    note: true (the design note goes here), mark (id-free name of the
 *    `data-flow-mark` rectangle drawn behind the line), size, weight }.
 *    font-size is the biggest the text gets; text-anchor="middle"
 *    centers it; data-flow-align="middle" centers the block up and down.
 *    The words take the color part of the group the rectangle sits in.
 *  - Anything else prints exactly as drawn (gradients, shading, logos).
 *
 * The upload is sanitized here (allow-listed elements/attributes, no
 * scripts, no outside URLs) and rewritten once, so the browser only
 * has to set CSS variables: each painted shape in a part gets
 * `fill: var(--yp-<part>, <original color>)`.
 *
 * Customer side: each part becomes a `color_choice` field
 * (virtual_fields()), replacing the Template's old dot-based color
 * choices, so picks ride through cart, checkout, orders and reorders
 * exactly like before. Field ids for `bg` and `text` match the old
 * Background/Text choices, so existing saved designs keep their picks.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Label_Svg {

	/** Normalized file + what was found in it (see analyze()). */
	public const META = '_yp_label_svg';

	/** Saved color sets: [ { name, colors: { part: '#HEX' } } ]. */
	public const COLORWAYS = '_yp_label_svg_colorways';

	/**
	 * Second, tall copy of the same design for single-vial boxes
	 * (0.875" x 2.25"). Drawn instead of the main file when the
	 * customer picks a Size whose layout is 'box'
	 * (YeffoPrint_Commerce_Record_Meta::LAYOUT). Same part names, so
	 * the colors and colorways carry over.
	 */
	public const META_BOX = '_yp_label_svg_box';

	/**
	 * Square/tall copy of the same design for sizes that aren't wide
	 * (jar, dropper, bag: see is_tall_size()). Wide label art printed
	 * on those is cropped to their shape, losing its sides. Same part
	 * names, so colors and colorways carry over.
	 */
	public const META_TALL = '_yp_label_svg_tall';

	/** Variant => meta key. '' is the normal label file. */
	public const VARIANTS = [
		''     => self::META,
		'box'  => self::META_BOX,
		'tall' => self::META_TALL,
	];

	/**
	 * Copy of the design for one label Size (direct request 2026-12-10:
	 * a customer whose design comes in 3mL and 10mL picks the size on one
	 * page, and the 10mL draws its own 60x30 layout). Variant 'size-<id>',
	 * stored under this prefix + the size ID. Wins over 'box'/'tall'.
	 */
	public const META_SIZE_PREFIX = '_yp_label_svg_size_';

	/** The variant name for one Size's own file. */
	public static function size_variant( int $size_id ): string {
		return 'size-' . $size_id;
	}

	/**
	 * Size IDs (of the given ones) that have a file of their own.
	 *
	 * @param int[] $size_ids
	 * @return int[]
	 */
	public static function size_file_ids( int $template_id, array $size_ids ): array {
		return array_values( array_filter( array_map( 'absint', $size_ids ), static function ( $size_id ) use ( $template_id ) {
			return $size_id && self::has( $template_id, self::size_variant( $size_id ) );
		} ) );
	}

	/** A size at most this many times as wide as tall draws the 'tall' copy. */
	public const TALL_MAX_RATIO = 1.3;

	/** True for a label size (any unit) that should draw the 'tall' copy when there is one. */
	public static function is_tall_size( float $width, float $height ): bool {
		return $width > 0 && $height > 0 && $width / $height <= self::TALL_MAX_RATIO;
	}

	public const MAX_BYTES = 1572864; // 1.5 MB.

	public const MAX_COLORWAYS = 8;

	private const ELEMENTS = [
		'svg', 'g', 'defs', 'symbol', 'use', 'title', 'desc', 'style',
		'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon',
		'text', 'tspan',
		'lineargradient', 'radialgradient', 'stop', 'clippath', 'mask', 'pattern', 'image',
		'filter', 'feblend', 'fecolormatrix', 'fecomposite', 'fedropshadow', 'feflood',
		'fegaussianblur', 'femerge', 'femergenode', 'feoffset', 'femorphology', 'feturbulence',
		'fedisplacementmap', 'fecomponenttransfer', 'fefunca', 'fefuncr', 'fefuncg', 'fefuncb', 'fetile',
	];

	/** Painted shapes that can take a part's color. */
	private const PAINTED = [ 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan', 'use' ];

	/** Slot names people naturally type, mapped to the shared Label Fields ids. */
	private const SLOT_ALIASES = [
		'compound'   => 'compound-name',
		'name'       => 'compound-name',
		'strength'   => 'strength-mg-or-iu',
		'dose'       => 'strength-mg-or-iu',
		'batch'      => 'batch-number',
		'lot'        => 'batch-number',
		'exp'        => 'expiration-date',
		'expiration' => 'expiration-date',
		'expiry'     => 'expiration-date',
		'notes'      => 'design-notes',
		'qr'         => 'qr-code',
	];

	/** Bumped when stored part colors need repairing again (see maybe_repair_part_colors()). */
	private const REPAIR_OPTION = 'yeffoprint_label_svg_part_colors_repaired';

	/** Set once repair_fixed_words() has run. */
	private const FIXED_WORDS_OPTION = 'yeffoprint_label_svg_fixed_words_repaired';

	/**
	 * Words in these templates' files that had a color of their own, so
	 * they stayed white or black on any background a brand picked (owner
	 * report 2026-12-26). Template ID => [ variant => [ [ from, to ] ] ];
	 * '*' = the main file and every size's own file. A '#HEX' from means
	 * every <text> with that fill, and to is the color part it follows.
	 * Every swap keeps the template's original look.
	 */
	private const FIXED_WORDS = [
		83   => [ '*' => [ [ '#FFFFFF', 'text' ] ], 'box' => [ [ '#FFFFFF', 'text' ], [ '#17A398', 'accent-2' ] ] ], // Rainbow.
		95   => [ 'box' => [ [ '#3E8EDE', 'accent' ] ] ], // Deep Blue.
		97   => [ '*' => [ [ '#333333', 'text' ] ], 'box' => [ // Modern: its box also drew the name and strength in the dark text color on the dark panel.
			[ '<g id="text" style="fill:var(--yp-text,#FFFFFF)">', '<g data-name="color-panel-text" style="fill:var(--yp-color-panel-text,#FFFFFF)">' ],
			[ 'style="fill:var(--yp-text,#FFFFFF)"', 'style="fill:var(--yp-color-panel-text,#FFFFFF)"' ],
			[ '<g fill="#222"><text', '<g data-name="text" style="fill:var(--yp-text,#171A37)"><text' ],
		] ],
		109  => [ 'box' => [ [ '#00ADEF', 'accent' ] ] ], // Dark.
		267  => [ 'box' => [ [ '<g fill="#6B1F26"><text', '<g data-name="accent" style="fill:var(--yp-accent,#681D27)"><text' ] ] ], // Apothecary.
		390  => [ 'box' => [ // Evergreen: a nearly solid green over the background, now the same shading in white and black.
			[ '<stop offset="0" stop-color="#2d3e31"/><stop offset="1" stop-color="#121a14"/>', '<stop offset="0" stop-color="#ffffff" stop-opacity=".07"/><stop offset=".25" stop-color="#ffffff" stop-opacity="0"/><stop offset=".25" stop-color="#000000" stop-opacity="0"/><stop offset="1" stop-color="#000000" stop-opacity=".3"/>' ],
			[ 'fill="url(#eg)" opacity=".8"', 'fill="url(#eg)"' ],
		] ],
		684  => [ 'box' => [ [ '#C4C4C8', 'accent' ] ] ], // Core.
		686  => [ // Clarity: its white sheen washed out every background but white.
			'*'   => [ [ '<stop offset="0" stop-color="#FFFFFF" stop-opacity="0.6"/><stop offset="1" stop-color="#DCE6F7" stop-opacity="0.5"/>', '<stop offset="0" stop-color="#2E66C2" stop-opacity="0"/><stop offset="1" stop-color="#2E66C2" stop-opacity="0.085"/>' ] ],
			'box' => [ [ '#2E66C2', 'accent' ] ],
		],
		688  => [ 'box' => [ [ '#00AEEF', 'accent' ] ] ], // Spectra.
		993  => [ 'box' => [ [ '#FFFFFF', 'text' ] ] ], // Apex.
		996  => [ '*' => [ [ '#0B0B0B', 'text' ] ], 'box' => [ [ '#0B0B0B', 'text' ] ] ], // Paddock.
		999  => [ 'box' => [ // Summit: LOT and EXP were navy on the navy band, now white like the band's other words.
			[ '<g id="color-band-text" style="fill:var(--yp-color-band-text,#FFFFFF)">', '<g fill="#FFFFFF">' ],
			[ 'style="fill:var(--yp-color-band-text,#FFFFFF)"', 'fill="#FFFFFF"' ],
		] ],
		1002 => [ '*' => [ [ '#FFFFFF', 'text' ] ], 'box' => [ [ '#FFFFFF', 'text' ] ] ], // Ember.
		1213 => [ 'box' => [ // Tide Mark: the strength ran off its light wave onto the dark background.
			[ '<rect id="box-strength" x="40" y="629.4"', '<rect id="box-strength" x="40" y="687.4"' ],
			[ '<text x="175" y="690"', '<text x="175" y="748"' ],
		] ],
	];

	/** Set once maybe_repair_note_spots() has run. */
	private const NOTE_SPOTS_OPTION = 'yeffoprint_label_svg_note_spots_repaired';

	/**
	 * Extra-text spots that printed unreadable words, found once customers
	 * could type into them live (2026-12-28). Same shape as FIXED_WORDS.
	 */
	private const NOTE_SPOTS = [
		999 => [ '' => [ [ 'data-note-part="color-band-text"', 'data-note-part="#FFFFFF"' ] ] ], // Summit: dark words on the dark band.
		373 => [ '' => [ [ '<rect id="box-note" x="150"', '<rect id="box-note" data-note-part="#1D4E63" x="150"' ] ] ], // Prism Glass: white on the pale shape. Now LOT's color.
		267 => [ '' => [ [ '<rect id="box-note" x="15" y="45" width="35"', '<rect id="box-note" x="12.5" y="45" width="29.5"' ] ] ], // Apothecary: ran onto the strength bar.
	];

	public function __construct() {
		add_action( 'init', [ $this, 'maybe_repair_note_spots' ], 32 );
		add_action( 'init', [ $this, 'register_script' ] );
		add_action( 'init', [ $this, 'maybe_repair_fixed_words' ], 31 );
		add_action( 'init', [ $this, 'maybe_repair_part_colors' ], 30 );
	}

	/**
	 * One-time repair (2026-12-08): re-saving a template's stored SVG
	 * (e.g. to add LOT/EXP spots) used to reset every part's starting
	 * color to black, because the stored markup already paints parts
	 * with var(--yp-part,#HEX), which analyze() didn't read. The markup
	 * kept the real colors as those fallbacks, so each part's starting
	 * color is put back from them.
	 */
	public function maybe_repair_part_colors(): void {
		if ( get_option( self::REPAIR_OPTION ) ) {
			return;
		}
		update_option( self::REPAIR_OPTION, 1, true );

		$template_ids = get_posts( [
			'post_type'      => 'yp_template',
			'post_status'    => 'any',
			'posts_per_page' => -1,
			'fields'         => 'ids',
		] );
		foreach ( $template_ids as $template_id ) {
			foreach ( array_keys( self::VARIANTS ) as $variant ) {
				self::repair_part_colors( (int) $template_id, $variant );
			}
		}
	}

	/** Sets each part's starting color to the fallback its markup carries. Returns true when something changed. */
	public static function repair_part_colors( int $template_id, string $variant = '' ): bool {
		$data = self::get( $template_id, $variant );
		if ( ! $data || empty( $data['parts'] ) ) {
			return false;
		}
		$changed = false;
		foreach ( $data['parts'] as &$part ) {
			$colors = self::markup_fallbacks( (string) $data['markup'], (string) $part['key'] );
			$hex    = self::most_common( $colors );
			if ( $hex && strtoupper( (string) ( $part['default'] ?? '' ) ) !== $hex ) {
				$part['default'] = $hex;
				$changed         = true;
			}
		}
		unset( $part );
		if ( $changed ) {
			update_post_meta( $template_id, self::meta_key( $variant ), wp_slash( $data ) );
		}
		return $changed;
	}

	/** The drawing has a spot for the customer's extra text. Same test as hasNoteSpot() in label-svg.js. */
	public static function has_note_spot( int $template_id, string $variant = '' ): bool {
		$data = self::get( $template_id, $variant );
		return $data && preg_match( '/data-yp-box="note"|data-flow-note=/', (string) $data['markup'] );
	}

	/** One-time repair of the templates in FIXED_WORDS. */
	public function maybe_repair_fixed_words(): void {
		if ( get_option( self::FIXED_WORDS_OPTION ) ) {
			return;
		}
		update_option( self::FIXED_WORDS_OPTION, 1, true );
		foreach ( self::FIXED_WORDS as $template_id => $files ) {
			if ( 'yp_template' === get_post_type( $template_id ) ) {
				self::repair_fixed_words( $template_id, $files );
			}
		}
	}

	/** One-time repair of the templates in NOTE_SPOTS. */
	public function maybe_repair_note_spots(): void {
		if ( get_option( self::NOTE_SPOTS_OPTION ) ) {
			return;
		}
		update_option( self::NOTE_SPOTS_OPTION, 1, true );
		foreach ( self::NOTE_SPOTS as $template_id => $files ) {
			if ( 'yp_template' === get_post_type( $template_id ) ) {
				self::repair_fixed_words( $template_id, $files );
			}
		}
	}

	/** @param array<string, array> $files One FIXED_WORDS or NOTE_SPOTS entry. Returns the variants that changed. */
	private static function repair_fixed_words( int $template_id, array $files ): array {
		if ( isset( $files['*'] ) ) {
			$sizes = self::size_file_ids( $template_id, (array) get_post_meta( $template_id, YeffoPrint_Template_Meta::COMPATIBLE_SIZES, true ) );
			foreach ( array_merge( [ '' ], array_map( [ self::class, 'size_variant' ], $sizes ) ) as $variant ) {
				$files[ $variant ] = $files['*'];
			}
			unset( $files['*'] );
		}
		$main     = self::get( $template_id );
		$defaults = array_column( $main['parts'] ?? [], 'default', 'key' );
		$changed  = [];
		foreach ( $files as $variant => $swaps ) {
			$data = self::get( $template_id, $variant );
			if ( ! $data ) {
				continue;
			}
			$markup = (string) $data['markup'];
			foreach ( $swaps as [ $from, $to ] ) {
				if ( '#' !== $from[0] ) {
					$markup = str_replace( $from, $to, $markup );
				} elseif ( ! empty( $defaults[ $to ] ) ) {
					$markup = (string) preg_replace( '/(<text\b(?![^>]*\sstyle=)[^>]*?)\sfill="' . $from . '"/i', '$1 data-name="' . $to . '" style="fill:var(--yp-' . $to . ',' . $defaults[ $to ] . ')"', $markup );
				}
			}
			if ( '' === $markup || $markup === $data['markup'] ) {
				continue;
			}
			// Read again, so a color part the file didn't have before is listed.
			if ( true === self::save( $template_id, $markup, $variant ) ) {
				$changed[] = $variant;
			}
		}
		return $changed;
	}

	/** Every var(--yp-<key>,#HEX) fallback in the markup, as #RRGGBB. */
	private static function markup_fallbacks( string $markup, string $key ): array {
		if ( ! preg_match_all( '/var\(\s*--yp-' . preg_quote( $key, '/' ) . '\s*,\s*(#[0-9a-f]{3,6})\s*\)/i', $markup, $m ) ) {
			return [];
		}
		return array_values( array_filter( array_map( [ __CLASS__, 'to_hex' ], $m[1] ) ) );
	}

	/** Shared label scripts, used by the product page (theme) and the admin app. */
	public function register_script(): void {
		wp_register_script(
			'yeffoprint-label-svg',
			YEFFOPRINT_CORE_URL . 'assets/frontend/label-svg.js',
			[],
			yeffoprint_core_asset_version( 'assets/frontend/label-svg.js' ),
			[ 'strategy' => 'defer' ]
		);

		// Keeps a label readable in a brand's colors (template page + brand bundles).
		wp_register_script(
			'yeffoprint-label-colors',
			YEFFOPRINT_CORE_URL . 'assets/frontend/label-colors.js',
			[ 'yeffoprint-label-svg' ],
			yeffoprint_core_asset_version( 'assets/frontend/label-colors.js' ),
			[ 'strategy' => 'defer' ]
		);

		// Customer print-ready files: drawn, checked against their label
		// and trimmed in the browser (Custom Labels form + production view).
		wp_register_script(
			'yeffoprint-print-file',
			YEFFOPRINT_CORE_URL . 'assets/frontend/print-file.js',
			[],
			yeffoprint_core_asset_version( 'assets/frontend/print-file.js' ),
			[ 'strategy' => 'defer' ]
		);

		// Customer logo box on the template page (logo-<spot> spots).
		wp_register_script(
			'yeffoprint-logo-upload',
			YEFFOPRINT_CORE_URL . 'assets/frontend/logo-upload.js',
			[],
			yeffoprint_core_asset_version( 'assets/frontend/logo-upload.js' ),
			[ 'strategy' => 'defer' ]
		);

		// Strength per mL -> the whole vial, on both of the screens below.
		wp_register_script(
			'yeffoprint-vial-strength',
			YEFFOPRINT_CORE_URL . 'assets/frontend/vial-strength.js',
			[],
			yeffoprint_core_asset_version( 'assets/frontend/vial-strength.js' ),
			[ 'strategy' => 'defer' ]
		);

		// Brand bundles: draws every piece of a set (Brand Bundles page + Brand Studio).
		wp_register_script(
			'yeffoprint-brand-set-art',
			YEFFOPRINT_CORE_URL . 'assets/frontend/brand-set-art.js',
			[ 'yeffoprint-label-svg', 'yeffoprint-label-colors', 'yeffoprint-logo-upload' ],
			yeffoprint_core_asset_version( 'assets/frontend/brand-set-art.js' ),
			[ 'strategy' => 'defer' ]
		);

		// "Paste a list" of labels from a spreadsheet: the Template page's
		// configurator (theme) and the admin app's Create Order screen.
		wp_register_script(
			'yeffoprint-label-paste-list',
			YEFFOPRINT_CORE_URL . 'assets/frontend/label-paste-list.js',
			[ 'yeffoprint-vial-strength' ],
			yeffoprint_core_asset_version( 'assets/frontend/label-paste-list.js' ),
			[ 'strategy' => 'defer' ]
		);
	}

	/* ---------- Stored data ---------- */

	/** @return array{markup:string,parts:array,slots:array,qr:bool,width:float,height:float}|null */
	public static function get( int $template_id, string $variant = '' ): ?array {
		$data = get_post_meta( $template_id, self::meta_key( $variant ), true );
		return is_array( $data ) && ! empty( $data['markup'] ) ? $data : null;
	}

	public static function has( int $template_id, string $variant = '' ): bool {
		return null !== self::get( $template_id, $variant );
	}

	public static function remove( int $template_id, string $variant = '' ): void {
		delete_post_meta( $template_id, self::meta_key( $variant ) );
	}

	/** @return true|\WP_Error */
	public static function save( int $template_id, string $raw, string $variant = '' ) {
		$result = self::analyze( $raw );
		if ( is_wp_error( $result ) ) {
			return $result;
		}
		unset( $result['warnings'] );
		update_post_meta( $template_id, self::meta_key( $variant ), wp_slash( $result ) );
		return true;
	}

	private static function meta_key( string $variant ): string {
		if ( preg_match( '/^size-(\d+)$/', $variant, $m ) ) {
			return self::META_SIZE_PREFIX . (int) $m[1];
		}
		return self::VARIANTS[ $variant ] ?? self::META;
	}

	public static function get_colorways( int $template_id ): array {
		return self::sanitize_colorways( get_post_meta( $template_id, self::COLORWAYS, true ) );
	}

	public static function update_colorways( int $template_id, $colorways ): void {
		update_post_meta( $template_id, self::COLORWAYS, self::sanitize_colorways( $colorways ) );
	}

	public static function sanitize_colorways( $value ): array {
		if ( ! is_array( $value ) ) {
			return [];
		}
		$out = [];
		foreach ( $value as $way ) {
			if ( ! is_array( $way ) || count( $out ) >= self::MAX_COLORWAYS ) {
				continue;
			}
			$colors = [];
			foreach ( (array) ( $way['colors'] ?? [] ) as $part => $hex ) {
				$key = self::part_key( (string) $part );
				$hex = sanitize_hex_color( is_string( $hex ) ? $hex : '' );
				if ( $key && $hex ) {
					$colors[ $key ] = strtoupper( $hex );
				}
			}
			$name = sanitize_text_field( (string) ( $way['name'] ?? '' ) );
			if ( $colors ) {
				$out[] = [ 'name' => '' !== $name ? $name : sprintf( 'Colorway %d', count( $out ) + 1 ), 'colors' => $colors ];
			}
		}
		return $out;
	}

	/* ---------- Customer side ---------- */

	/**
	 * Everything configurator.js needs to draw the label: the file,
	 * which Label Field each {slot} fills, and the saved colorways.
	 */
	public static function customer_payload( int $template_id, array $field_schema, string $variant = '' ): ?array {
		$svg = self::get( $template_id, $variant );
		if ( ! $svg ) {
			return null;
		}

		$slot_fields = [];
		$slots       = $svg['slots'];
		if ( ! empty( $svg['qr'] ) ) {
			$slots[] = 'qr';
		}
		foreach ( $slots as $slot ) {
			$field_id = self::resolve_slot( $slot, $field_schema );
			if ( $field_id ) {
				$slot_fields[ $slot ] = $field_id;
			}
		}
		// show-<name> layers follow a Yes / No field ("show-research-use-only").
		foreach ( (array) ( $svg['shows'] ?? [] ) as $show ) {
			$field_id = self::resolve_slot( str_replace( '-', '_', $show ), $field_schema );
			if ( $field_id ) {
				$slot_fields[ 'show:' . $show ] = $field_id;
			}
		}

		// Logo spots follow the template's `logo` field (virtual_fields()).
		$logos = array_values( (array) ( $svg['logos'] ?? [] ) );
		if ( $logos ) {
			$field_id = self::resolve_slot( 'logo', $field_schema );
			if ( $field_id ) {
				$slot_fields['logo'] = $field_id;
			}
		}

		$colorways = array_values( array_filter( self::get_colorways( $template_id ), static function ( $way ) {
			return ! empty( $way['colors'] );
		} ) );

		return [
			'markup'      => $svg['markup'],
			'width'       => $svg['width'],
			'height'      => $svg['height'],
			'parts'       => array_map( static function ( $part ) {
				return [ 'key' => $part['key'], 'field_id' => self::field_id( $part['key'] ), 'group' => $part['group'] ];
			}, $svg['parts'] ),
			'slot_fields' => (object) $slot_fields,
			'colorways'   => $colorways,
			'logos'       => $logos,
		];
	}

	/**
	 * A stand-alone copy of the file with one label's text and colors
	 * filled in, for small server-side previews (the cart drawer's Vial
	 * Box offer). No fit-to-box shrinking; fine at thumbnail size.
	 */
	public static function filled_markup( int $template_id, array $values, string $variant = '' ): ?string {
		$field_schema = YeffoPrint_Field_Schema::get_with_colors( $template_id );
		$payload      = self::customer_payload( $template_id, $field_schema, $variant );
		if ( ! $payload ) {
			return null;
		}

		$slot_fields = (array) $payload['slot_fields'];
		$markup      = preg_replace_callback( '/data-yp-slot="([^"]*)">[^<]*</', static function ( $m ) use ( $slot_fields, $values ) {
			$template = html_entity_decode( $m[1], ENT_QUOTES | ENT_XML1, 'UTF-8' );
			$text     = self::fill_slot_text( $template, $slot_fields, $values );
			return 'data-yp-slot="' . $m[1] . '">' . htmlspecialchars( trim( $text ), ENT_QUOTES | ENT_XML1, 'UTF-8' ) . '<';
		}, $payload['markup'] );

		$vars = '';
		foreach ( $payload['parts'] as $part ) {
			$hex = sanitize_hex_color( (string) ( $values[ $part['field_id'] ] ?? '' ) );
			if ( $hex ) {
				$vars .= '--yp-' . $part['key'] . ':' . $hex . ';';
			}
		}
		if ( '' !== $vars ) {
			$markup = preg_replace( '/^<svg\b/', '<svg style="' . esc_attr( $vars ) . '"', (string) $markup, 1 );
		}

		return (string) $markup;
	}

	/**
	 * One slot's text with the customer's answers. Pieces split at their
	 * separators ("LOT {batch} · EXP {exp}", or a plain space between two
	 * fields: "LOT: {batch} EXP: {exp}"); a piece whose fields are all
	 * blank drops off with its fixed words, so no lone "LOT" prints.
	 * Mirrors fillSlot() in assets/frontend/label-svg.js.
	 */
	public static function fill_slot_text( string $template, array $slot_fields, array $values ): string {
		$bits = preg_split( '/(\s+[\x{00B7}\x{2022}|\/]\s+|\s{2,}|(?<=\})\s+(?=[^{}]*\{))/u', $template, -1, PREG_SPLIT_DELIM_CAPTURE );
		$out  = '';
		$kept = 0;
		for ( $i = 0, $n = count( $bits ); $i < $n; $i += 2 ) {
			$has_slot  = false;
			$any_value = false;
			$text      = preg_replace_callback( '/\{([a-z0-9_-]+)\}/i', static function ( $slot ) use ( $slot_fields, $values, &$has_slot, &$any_value ) {
				$has_slot = true;
				$field    = $slot_fields[ $slot[1] ] ?? '';
				$value    = $field ? ( $values[ $field ] ?? '' ) : '';
				$value    = is_scalar( $value ) ? trim( (string) $value ) : '';
				if ( '' !== $value ) {
					$any_value = true;
				}
				return $value;
			}, $bits[ $i ] );
			if ( $has_slot && ! $any_value ) {
				continue;
			}
			$out .= ( $kept > 0 && $i > 0 ? $bits[ $i - 1 ] : '' ) . $text;
			$kept++;
		}
		return trim( (string) preg_replace( '/\s{2,}/u', ' ', $out ) );
	}

	/** Which Label Fields id a {slot} fills: exact id, then the alias list, then an id starting with it. */
	public static function resolve_slot( string $slot, array $field_schema ): ?string {
		$ids = array_map( static function ( $field ) {
			return (string) ( $field['id'] ?? '' );
		}, array_filter( $field_schema, static function ( $field ) {
			return 'color_choice' !== ( $field['type'] ?? '' );
		} ) );

		if ( in_array( $slot, $ids, true ) ) {
			return $slot;
		}
		if ( isset( self::SLOT_ALIASES[ $slot ] ) && in_array( self::SLOT_ALIASES[ $slot ], $ids, true ) ) {
			return self::SLOT_ALIASES[ $slot ];
		}
		foreach ( $ids as $id ) {
			if ( 0 === strpos( $id, $slot ) ) {
				return $id;
			}
		}
		return null;
	}

	public static function field_id( string $part_key ): string {
		$map = [ 'bg' => 'background' ];
		return YeffoPrint_Label_Color_Meta::FIELD_PREFIX . ( $map[ $part_key ] ?? $part_key );
	}

	/**
	 * The file's color parts as `color_choice` fields — used instead of
	 * the old dot-based choices whenever a Template has an SVG.
	 */
	public static function virtual_fields( int $template_id ): array {
		$svg = self::get( $template_id );
		if ( ! $svg ) {
			return [];
		}

		$options = array_values( array_map( static function ( array $color ): array {
			return [ 'name' => $color['name'], 'hex' => $color['hex'] ];
		}, YeffoPrint_Label_Color_Meta::get_colors() ) );

		$fields = self::own_fields( $svg );
		foreach ( $svg['parts'] as $part ) {
			$target = 'bg' === $part['key'] ? 'background' : ( 'text' === $part['key'] ? 'text' : 'part' );
			$fields[] = array_merge( YeffoPrint_Field_Schema::default_field(), [
				'id'              => self::field_id( $part['key'] ),
				'label'           => $part['label'],
				'type'            => 'color_choice',
				'default'         => $part['default'],
				'required'        => true,
				'max_chars'       => 7,
				'show_in_preview' => false,
				'position'        => [ 'x' => null, 'y' => null ],
				'hint'            => $part['hint'],
				'target'          => $target,
				'part'            => $part['key'],
				'group'           => $part['group'],
				'layer_url'       => '',
				'any_color'       => true,
				'options'         => $options,
			] );
		}

		// Customer logo (direct request 2026-12-10): offered only when the
		// label file has at least one logo-<spot> rectangle. One value per
		// label, CODE|spot|size|color (YeffoPrint_Logo_Files::parse()).
		if ( ! empty( $svg['logos'] ) && class_exists( 'YeffoPrint_Logo_Files' ) ) {
			$fields[] = array_merge( YeffoPrint_Field_Schema::default_field(), [
				'id'              => 'logo',
				'label'           => __( 'Your logo', 'yeffoprint-core' ),
				'type'            => 'logo',
				'default'         => '',
				'required'        => false,
				'max_chars'       => 80,
				'show_in_preview' => false,
				'position'        => [ 'x' => null, 'y' => null ],
				'options'         => array_values( $svg['logos'] ),
			] );
		}

		return $fields;
	}

	/** The file's own extra fields (`label-fields`), shaped like the shared Label Fields. */
	public static function own_fields( array $svg ): array {
		$out = [];
		foreach ( (array) ( $svg['fields'] ?? [] ) as $field ) {
			// Long ones stay type `text` with `multiline`: a `textarea` field
			// means design notes to the production view.
			$out[] = array_merge( YeffoPrint_Field_Schema::default_field(), [
				'id'                => $field['id'],
				'label'             => $field['label'],
				'type'              => $field['type'],
				'default'           => $field['default'],
				'max_chars'         => $field['max'],
				'position'          => [ 'x' => null, 'y' => null ],
				'admin_description' => $field['help'],
				'example'           => $field['example'],
				'multiline'         => 'text' === $field['type'] && $field['max'] > 60,
				'own'               => true,
				'options'           => $field['options'],
				'more'              => ! empty( $field['more'] ),
				'times'             => (float) ( $field['times'] ?? 0 ),
				'amount'            => ! empty( $field['amount'] ),
				'for_size'          => (string) ( $field['for_size'] ?? '' ),
			] );
		}
		return $out;
	}

	/**
	 * A label written by something that only knows the shared fields (an
	 * emailed or Telegram order): the template's own fields it never sent
	 * get their standard wording, and its strength is read as the strength
	 * of each mL. Mirrors assets/frontend/vial-strength.js.
	 */
	public static function fill_own( array $values, array $schema ): array {
		$per   = null;
		$total = null;
		foreach ( $schema as $field ) {
			if ( ! empty( $field['own'] ) ) {
				if ( ( $field['times'] ?? 0 ) > 0 && ! isset( $values[ $field['id'] ] ) ) {
					$per = $field;
				}
				$values[ $field['id'] ] = $values[ $field['id'] ] ?? (string) $field['default'];
			} elseif ( ! $total && 'text' === $field['type'] && false !== stripos( $field['label'], 'strength' ) ) {
				$total = $field;
			}
		}
		$typed = $total ? trim( (string) ( $values[ $total['id'] ] ?? '' ) ) : '';
		if ( ! $per || '' === $typed ) {
			return $values;
		}

		$amount = $typed;
		if ( preg_match( '~^([\d,]*\.?\d+)\s*(mg|mcg|µg|ug|iu|g|units?)\s*(?:(?:/|per)\s*(\d*\.?\d*)\s*ml)?$~iu', $typed, $m ) ) {
			$units  = [ 'µg' => 'mcg', 'ug' => 'mcg', 'iu' => 'IU', 'unit' => 'units' ];
			$unit   = strtolower( $m[2] );
			$unit   = $units[ $unit ] ?? $unit;
			$number = (float) str_replace( ',', '', $m[1] ) / ( (float) ( $m[3] ?? 0 ) ?: 1 );
			$show   = static function ( float $n ) use ( $unit ): string {
				$text = number_format( $n, 4, '.', ',' );
				return rtrim( rtrim( $text, '0' ), '.' ) . ' ' . $unit;
			};
			if ( $number > 0 ) {
				$amount                 = $show( $number );
				$values[ $per['id'] ]   = $amount . '/mL';
				$values[ $total['id'] ] = $show( $number * $per['times'] );
			}
		}
		foreach ( $schema as $field ) {
			if ( ! empty( $field['amount'] ) && $values[ $field['id'] ] === (string) $field['default'] ) {
				$values[ $field['id'] ] = $amount . self::after_amount( $field['default'] );
			}
		}
		return $values;
	}

	/** Wording that opens with an amount, from its first full stop on. */
	private static function after_amount( string $text ): string {
		$end = strpos( $text, '. ' );
		return false === $end ? $text : substr( $text, $end );
	}

	/** The template's own standard wording, whatever amount it opens with. */
	public static function is_standard_wording( array $field, string $value ): bool {
		$default = (string) ( $field['default'] ?? '' );
		// How many are in the bag is a fact about the product: always shown, even at its default.
		if ( empty( $field['own'] ) || '' === $default || 'count' === ( $field['id'] ?? '' ) ) {
			return false;
		}
		return $value === $default || ( ! empty( $field['amount'] ) && self::after_amount( $value ) === self::after_amount( $default ) );
	}

	/** Cleans the `label-fields` JSON. Anything without an id and a label is dropped. */
	private static function clean_own_fields( string $json ): array {
		$raw = json_decode( $json, true );
		$out = [];
		foreach ( is_array( $raw ) ? $raw : [] as $field ) {
			$id    = is_array( $field ) ? sanitize_title( (string) ( $field['id'] ?? '' ) ) : '';
			$label = is_array( $field ) ? sanitize_text_field( (string) ( $field['label'] ?? '' ) ) : '';
			if ( '' === $id || '' === $label || isset( $out[ $id ] ) ) {
				continue;
			}
			$type    = 'choice' === ( $field['type'] ?? '' ) ? 'choice' : 'text';
			$options = 'choice' === $type ? array_values( array_filter( array_map( static function ( $option ) {
				return is_scalar( $option ) ? sanitize_text_field( (string) $option ) : '';
			}, (array) ( $field['options'] ?? [] ) ) ) ) : [];
			$max       = min( 600, max( 1, absint( $field['max'] ?? 40 ) ) );
			$default   = mb_substr( sanitize_text_field( (string) ( $field['default'] ?? '' ) ), 0, $max );
			$out[ $id ] = [
				'id'      => $id,
				'label'   => $label,
				'type'    => $type,
				'max'     => $max,
				'default' => 'choice' === $type && ! in_array( $default, $options, true ) ? '' : $default,
				'example' => sanitize_text_field( (string) ( $field['example'] ?? '' ) ),
				'help'    => sanitize_text_field( (string) ( $field['help'] ?? '' ) ),
				'options' => $options,
				'more'    => ! empty( $field['more'] ),
				'times'   => is_numeric( $field['times'] ?? null ) ? max( 0, (float) $field['times'] ) : 0,
				'amount'  => ! empty( $field['amount'] ),
				'for_size' => strtolower( sanitize_text_field( (string) ( $field['for_size'] ?? '' ) ) ),
			];
		}
		return array_values( $out );
	}

	/** Cleans one `data-flow` list; see the file rules at the top. */
	private static function clean_flow( string $json ): array {
		$raw = json_decode( $json, true );
		$out = [];
		foreach ( is_array( $raw ) ? $raw : [] as $line ) {
			if ( ! is_array( $line ) ) {
				continue;
			}
			$clean = [];
			foreach ( [ 'text', 'lead' ] as $key ) {
				if ( isset( $line[ $key ] ) && is_scalar( $line[ $key ] ) ) {
					$clean[ $key ] = sanitize_text_field( (string) $line[ $key ] );
				}
			}
			foreach ( [ 'needs', 'when', 'mark' ] as $key ) {
				if ( ! empty( $line[ $key ] ) && preg_match( '/^[a-z0-9_-]+$/', (string) $line[ $key ] ) ) {
					$clean[ $key ] = (string) $line[ $key ];
				}
			}
			foreach ( [ 'size', 'weight' ] as $key ) {
				if ( isset( $line[ $key ] ) && (float) $line[ $key ] > 0 ) {
					$clean[ $key ] = (float) $line[ $key ];
				}
			}
			if ( ! empty( $line['note'] ) ) {
				$clean['note'] = true;
			}
			if ( isset( $clean['text'] ) || isset( $clean['note'] ) ) {
				$out[] = $clean;
			}
		}
		return $out;
	}

	/* ---------- Reading an upload ---------- */

	/**
	 * Sanitizes and rewrites an uploaded SVG.
	 *
	 * @return array{markup:string,parts:array,slots:array,qr:bool,width:float,height:float,warnings:array}|\WP_Error
	 */
	public static function analyze( string $raw ) {
		$raw = trim( $raw );
		if ( '' === $raw ) {
			return new \WP_Error( 'yeffoprint_svg_empty', __( 'That file is empty.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		if ( strlen( $raw ) > self::MAX_BYTES ) {
			return new \WP_Error( 'yeffoprint_svg_too_big', __( 'That SVG is over 1.5 MB. Convert big photos inside it to smaller images, or outline fewer fonts.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		if ( preg_match( '/<!ENTITY/i', $raw ) ) {
			return new \WP_Error( 'yeffoprint_svg_entity', __( 'That SVG uses XML entities, which aren’t allowed. Re-export it from your design app.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		// Doctype and processing instructions carry nothing we need.
		$raw = preg_replace( '/<!DOCTYPE[^>]*>/i', '', $raw );
		$raw = preg_replace( '/<\?(?!xml\s)[\s\S]*?\?>/i', '', $raw );

		$previous = libxml_use_internal_errors( true );
		$doc      = new \DOMDocument();
		$loaded   = $doc->loadXML( $raw, LIBXML_NONET | LIBXML_COMPACT );
		libxml_clear_errors();
		libxml_use_internal_errors( $previous );

		$root = $loaded ? $doc->documentElement : null;
		if ( ! $root || 'svg' !== strtolower( $root->localName ) ) {
			return new \WP_Error( 'yeffoprint_svg_invalid', __( 'That doesn’t look like an SVG file.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$warnings = [];

		// Size: keep the viewBox, drop fixed width/height so it scales.
		$view_box = trim( (string) $root->getAttribute( 'viewBox' ) );
		$box      = array_map( 'floatval', preg_split( '/[\s,]+/', $view_box ) ?: [] );
		if ( 4 !== count( $box ) || $box[2] <= 0 || $box[3] <= 0 ) {
			$w = (float) $root->getAttribute( 'width' );
			$h = (float) $root->getAttribute( 'height' );
			if ( $w <= 0 || $h <= 0 ) {
				return new \WP_Error( 'yeffoprint_svg_size', __( 'That SVG has no size. Export it with a viewBox (Illustrator: “Responsive” off is fine, artboard size is used).', 'yeffoprint-core' ), [ 'status' => 400 ] );
			}
			$box = [ 0.0, 0.0, $w, $h ];
		}

		// Class → fill/stroke from <style> blocks, so parts painted via
		// Illustrator's .st0 classes still get their starting colors.
		$class_paint = self::class_paint( $doc );

		// Read layer names before namespaced editor attributes are stripped.
		$names = [];
		foreach ( self::all_elements( $root ) as $el ) {
			$name = '';
			foreach ( [ 'id', 'data-name' ] as $attr ) {
				if ( $el->hasAttribute( $attr ) && self::part_key( $el->getAttribute( $attr ) ) . self::special_name( $el->getAttribute( $attr ) ) ) {
					$name = $el->getAttribute( $attr );
					break;
				}
			}
			if ( '' === $name ) {
				foreach ( $el->attributes as $attr ) {
					if ( 'label' === $attr->localName && $attr->namespaceURI && false !== strpos( $attr->namespaceURI, 'inkscape' ) ) {
						$name = $attr->value;
					}
				}
			}
			if ( '' !== $name ) {
				$names[] = [ $el, $name ];
			}
		}

		self::clean( $root, $warnings );

		// Scope the file's own CSS so it never leaks onto the page.
		$scope = 'yp-svg-' . substr( md5( $raw ), 0, 8 );
		foreach ( iterator_to_array( $doc->getElementsByTagName( 'style' ) ) as $style ) {
			$style->textContent = self::scope_css( $style->textContent, $scope );
		}

		// Color parts.
		$parts = [];
		foreach ( $names as [ $el, $name ] ) {
			if ( ! $el->parentNode ) {
				continue; // Removed by clean().
			}
			$key = self::part_key( $name );
			if ( ! $key ) {
				continue;
			}
			if ( isset( $parts[ $key ] ) ) {
				// Same name twice (e.g. two "accent" shapes): both follow one pick.
				$parts[ $key ]['elements'][] = $el;
				continue;
			}
			$parts[ $key ] = [ 'key' => $key, 'elements' => [ $el ] ];
		}

		foreach ( $parts as $key => &$part ) {
			$colors = [];
			foreach ( $part['elements'] as $el ) {
				$colors = array_merge( $colors, self::recolor( $el, $key, $class_paint ) );
			}
			$part['default'] = self::most_common( $colors ) ?: '#000000';
			// Fill in the fallback now that the starting color is known.
			foreach ( $part['elements'] as $el ) {
				self::set_fallback( $el, $key, $part['default'] );
			}
			if ( ! $colors ) {
				$warnings[] = sprintf( __( '“%s” has no solid color to change (gradients and images can’t be recolored).', 'yeffoprint-core' ), $key );
			}
			unset( $part['elements'] );
			$part = array_merge( $part, self::part_label( $key ) );
		}
		unset( $part );
		$parts = array_values( $parts );
		usort( $parts, static function ( $a, $b ) {
			return self::part_order( $a['key'] ) <=> self::part_order( $b['key'] ) ?: strnatcmp( $a['key'], $b['key'] );
		} );

		// Fit boxes and the QR spot.
		$qr    = false;
		$shows = [];
		$logos = [];
		foreach ( $names as [ $el, $name ] ) {
			if ( ! $el->parentNode ) {
				continue;
			}
			$special = self::special_name( $name );
			if ( 'qr' === $special ) {
				$el->setAttribute( 'data-yp-qr', '1' );
				$el->setAttribute( 'style', 'fill:none;stroke:none' );
				$qr = true;
			} elseif ( 'qr-on' === $special || 'qr-off' === $special ) {
				$el->setAttribute( 'data-yp-qrstate', 'qr-on' === $special ? 'on' : 'off' );
				if ( 'qr-on' === $special ) {
					$el->setAttribute( 'style', trim( $el->getAttribute( 'style' ) . ';display:none', ';' ) );
				}
			} elseif ( 0 === strpos( $special, 'show-' ) ) {
				// Hidden by the renderer when the matching Yes / No field is No.
				// A `-new` suffix marks text the template never had before the
				// field existed: it also stays hidden on a blank answer, so
				// older orders don't start printing it.
				$show_name = substr( $special, 5 );
				if ( preg_match( '/^(.+)-new$/', $show_name, $m ) ) {
					$show_name = $m[1];
					$el->setAttribute( 'data-yp-show-blank', 'hide' );
				}
				$el->setAttribute( 'data-yp-show', $show_name );
				$shows[] = $show_name;
			} elseif ( 'note-on' === $special || 'note-off' === $special ) {
				// Swapped by label-svg.js when an order note prints; the
				// note-on copy stays hidden everywhere else.
				$el->setAttribute( 'data-yp-note', 'note-on' === $special ? 'on' : 'off' );
				if ( 'note-on' === $special ) {
					$el->setAttribute( 'style', trim( $el->getAttribute( 'style' ) . ';display:none', ';' ) );
				}
			} elseif ( 0 === strpos( $special, 'logo-' ) ) {
				$spot = substr( $special, 5 );
				if ( preg_match( '/^(.+)-on$/', $spot, $m ) ) {
					// Shown only while the customer's logo sits in that spot.
					$el->setAttribute( 'data-yp-logostate', $m[1] );
					$el->setAttribute( 'style', trim( $el->getAttribute( 'style' ) . ';display:none', ';' ) );
				} elseif ( preg_match( '/^(.+)-off$/', $spot, $m ) ) {
					// Hidden while the customer's logo sits in that spot (the
					// art or wording the logo takes the place of).
					$el->setAttribute( 'data-yp-logostate', $m[1] );
					$el->setAttribute( 'data-yp-logooff', '1' );
				} elseif ( ! isset( $logos[ $spot ] ) ) {
					$el->setAttribute( 'data-yp-logo', $spot );
					$el->setAttribute( 'style', 'fill:none;stroke:none' );
					$logos[ $spot ] = [ 'key' => $spot, 'label' => YeffoPrint_Logo_Files::spot_label( $spot ) ];
				}
			} elseif ( 0 === strpos( $special, 'box-' ) ) {
				$el->setAttribute( 'data-yp-box', substr( $special, 4 ) );
				$el->setAttribute( 'style', 'fill:none;stroke:none' );
			}
		}

		// Text slots: flatten each slot's text runs to one, keep the first run's spot and style.
		$slots = [];
		foreach ( iterator_to_array( $doc->getElementsByTagName( 'text' ) ) as $text ) {
			$content = preg_replace( '/\s+/u', ' ', (string) $text->textContent );
			if ( ! preg_match_all( '/\{\s*([a-z0-9_-]+)\s*\}/i', $content, $m ) ) {
				continue;
			}
			$template = trim( preg_replace( '/\{\s*([a-z0-9_-]+)\s*\}/i', '{$1}', $content ) );
			$template = preg_replace_callback( '/\{([a-z0-9_-]+)\}/i', static function ( $match ) {
				return '{' . strtolower( $match[1] ) . '}';
			}, $template );

			$first = null;
			foreach ( $text->childNodes as $child ) {
				if ( XML_ELEMENT_NODE === $child->nodeType && 'tspan' === strtolower( $child->localName ) ) {
					$first = $child;
					break;
				}
			}
			if ( $first ) {
				foreach ( [ 'x', 'y', 'dx', 'dy', 'font-family', 'font-size', 'font-weight', 'font-style', 'letter-spacing', 'fill' ] as $attr ) {
					if ( $first->hasAttribute( $attr ) && ! $text->hasAttribute( $attr ) ) {
						$text->setAttribute( $attr, $first->getAttribute( $attr ) );
					}
				}
				$class = trim( $text->getAttribute( 'class' ) . ' ' . $first->getAttribute( 'class' ) );
				if ( '' !== $class ) {
					$text->setAttribute( 'class', $class );
				}
				if ( $first->hasAttribute( 'style' ) ) {
					$text->setAttribute( 'style', trim( $first->getAttribute( 'style' ) . ';' . $text->getAttribute( 'style' ), ';' ) );
				}
			}
			while ( $text->firstChild ) {
				$text->removeChild( $text->firstChild );
			}
			$text->appendChild( $doc->createTextNode( $template ) );
			$text->setAttribute( 'data-yp-slot', $template );
			$slots = array_merge( $slots, array_map( 'strtolower', $m[1] ) );
		}

		// Text flows, and the fields only this template asks for.
		$own_fields = [];
		foreach ( self::all_elements( $root ) as $el ) {
			if ( 'desc' === strtolower( $el->localName ) && 'label-fields' === $el->getAttribute( 'id' ) ) {
				$own_fields = self::clean_own_fields( (string) $el->textContent );
				if ( ! $own_fields ) {
					$warnings[] = __( 'The label-fields list could not be read, so this template has no fields of its own.', 'yeffoprint-core' );
				}
			}
			if ( ! $el->hasAttribute( 'data-flow' ) ) {
				continue;
			}
			$flow = self::clean_flow( $el->getAttribute( 'data-flow' ) );
			if ( ! $flow ) {
				$el->removeAttribute( 'data-flow' );
				$warnings[] = __( 'A data-flow list could not be read, so its text won’t print.', 'yeffoprint-core' );
				continue;
			}
			$el->setAttribute( 'data-flow', (string) wp_json_encode( $flow ) );
			$el->setAttribute( 'style', 'fill:none;stroke:none' );
			foreach ( $flow as $line ) {
				if ( preg_match_all( '/\{([a-z0-9_-]+)\}/i', (string) ( $line['text'] ?? '' ), $m ) ) {
					$slots = array_merge( $slots, array_map( 'strtolower', $m[1] ) );
				}
				foreach ( [ 'needs', 'when' ] as $key ) {
					if ( isset( $line[ $key ] ) ) {
						$slots[] = $line[ $key ];
					}
				}
				if ( ! empty( $line['note'] ) ) {
					$el->setAttribute( 'data-flow-note', '1' );
				}
			}
		}
		$slots = array_values( array_unique( $slots ) );

		if ( ! $parts ) {
			$warnings[] = __( 'No color parts found. Name layers bg, text, accent, stripe-1… so customers can recolor them.', 'yeffoprint-core' );
		}
		if ( ! $slots ) {
			$warnings[] = __( 'No text slots found. Type {compound}, {strength}, {batch}, {exp} where customer text goes.', 'yeffoprint-core' );
		}

		$root->removeAttribute( 'width' );
		$root->removeAttribute( 'height' );
		$root->setAttribute( 'viewBox', implode( ' ', array_map( static function ( $n ) {
			return rtrim( rtrim( number_format( $n, 3, '.', '' ), '0' ), '.' );
		}, $box ) ) );
		$root->setAttribute( 'class', trim( 'yp-svg ' . $scope ) );
		$root->setAttribute( 'xmlns', 'http://www.w3.org/2000/svg' );

		$markup = $doc->saveXML( $root );
		// Plain svg namespace only: drop leftover editor xmlns declarations.
		$markup = preg_replace( '/\sxmlns:(?!xlink)[a-z0-9_-]+="[^"]*"/i', '', $markup );

		return [
			'markup'   => $markup,
			'parts'    => $parts,
			'slots'    => $slots,
			'qr'       => $qr,
			'shows'    => array_values( array_unique( $shows ) ),
			'logos'    => array_values( $logos ),
			'fields'   => $own_fields,
			'width'    => (float) $box[2],
			'height'   => (float) $box[3],
			'warnings' => $warnings,
		];
	}

	/** `bg`, `text`, `accent`, `accent-2`, `stripe-3`, `color-border`… from a layer name, else ''. */
	public static function part_key( string $name ): string {
		$name = self::normalize_name( $name );
		if ( 'background' === $name ) {
			return 'bg';
		}
		if ( preg_match( '/^(bg|text|accent|accent-\d{1,2}|stripe-\d{1,2}|color-[a-z0-9][a-z0-9-]{0,30})$/', $name ) ) {
			return $name;
		}
		return '';
	}

	/** `qr`, `box-<slot>`, `note-on`/`note-off` or `qr-on`/`qr-off`, else ''. */
	private static function special_name( string $name ): string {
		$name = self::normalize_name( $name );
		if ( 'qr' === $name || 'box-qr' === $name ) {
			return 'qr';
		}
		if ( 'note-on' === $name || 'note-off' === $name || 'qr-on' === $name || 'qr-off' === $name ) {
			return $name;
		}
		if ( preg_match( '/^show-[a-z0-9-]+$/', $name ) ) {
			return $name;
		}
		if ( preg_match( '/^logo-[a-z0-9][a-z0-9-]{0,29}$/', $name ) ) {
			return $name;
		}
		return preg_match( '/^box-[a-z0-9_-]+$/', $name ) ? $name : '';
	}

	/** Lowercase, spaces/underscores to dashes, Illustrator's `_2_` duplicate suffix dropped. */
	private static function normalize_name( string $name ): string {
		$name = strtolower( trim( $name ) );
		$name = preg_replace( '/_x([0-9a-f]{2})_/', '', $name ); // Illustrator's escaped characters.
		$name = preg_replace( '/_\d+_$/', '', $name );
		$name = preg_replace( '/[\s_]+/', '-', $name );
		return trim( $name, '-' );
	}

	private static function part_label( string $key ): array {
		if ( 'bg' === $key ) {
			return [ 'label' => __( 'Background', 'yeffoprint-core' ), 'hint' => __( 'Behind everything', 'yeffoprint-core' ), 'group' => 'bg' ];
		}
		if ( 'text' === $key ) {
			return [ 'label' => __( 'Text', 'yeffoprint-core' ), 'hint' => __( 'Compound name and details', 'yeffoprint-core' ), 'group' => 'text' ];
		}
		if ( preg_match( '/^(accent|stripe)-(\d+)$/', $key, $m ) ) {
			$plural = 'stripe' === $m[1] ? __( 'Stripes', 'yeffoprint-core' ) : __( 'Accents', 'yeffoprint-core' );
			return [ 'label' => ucfirst( $m[1] ) . ' ' . $m[2], 'hint' => '', 'group' => $plural ];
		}
		if ( 'accent' === $key ) {
			return [ 'label' => __( 'Accent', 'yeffoprint-core' ), 'hint' => __( 'Logo and highlights', 'yeffoprint-core' ), 'group' => 'accent' ];
		}
		$label = ucfirst( str_replace( '-', ' ', preg_replace( '/^color-/', '', $key ) ) );
		return [ 'label' => $label, 'hint' => '', 'group' => $key ];
	}

	private static function part_order( string $key ): int {
		if ( 'bg' === $key ) {
			return 0;
		}
		if ( 'text' === $key ) {
			return 1;
		}
		if ( 0 === strpos( $key, 'accent' ) ) {
			return 2;
		}
		if ( 0 === strpos( $key, 'stripe' ) ) {
			return 3;
		}
		return 4;
	}

	/** Allow-list pass: unknown elements, scripts, event handlers and outside URLs are removed. */
	private static function clean( \DOMElement $root, array &$warnings ): void {
		$dropped = [];
		foreach ( array_reverse( self::all_elements( $root ) ) as $el ) {
			$tag = strtolower( $el->localName );
			if ( $el !== $root && ( ! in_array( $tag, self::ELEMENTS, true ) || ( $el->namespaceURI && 'http://www.w3.org/2000/svg' !== $el->namespaceURI ) ) ) {
				// Editor data (other namespaces, <metadata>) goes quietly; only
				// real drawing parts that can't be shown are worth a warning.
				$foreign = $el->namespaceURI && 'http://www.w3.org/2000/svg' !== $el->namespaceURI;
				if ( ! $foreign && ! in_array( $tag, [ 'metadata', 'namedview', 'script', 'foreignobject' ], true ) ) {
					$dropped[ $tag ] = true;
				}
				$el->parentNode->removeChild( $el );
				continue;
			}

			$remove = [];
			foreach ( $el->attributes as $attr ) {
				$name  = strtolower( $attr->nodeName );
				$value = (string) $attr->value;
				$local = strtolower( $attr->localName );

				if ( 0 === strpos( $local, 'on' ) ) {
					$remove[] = $attr;
				} elseif ( 'href' === $local ) {
					if ( ! self::safe_href( $value ) ) {
						$remove[] = $attr;
					}
				} elseif ( $attr->namespaceURI && 'xml:space' !== $name ) {
					$remove[] = $attr; // Editor-only attributes (inkscape:, sodipodi:, i:…).
				} elseif ( preg_match( '/javascript:|expression\s*\(|@import/i', $value ) ) {
					$remove[] = $attr;
				} elseif ( preg_match_all( '/url\(\s*([\'"]?)([^)\'"]*)\1\s*\)/i', $value, $urls ) ) {
					foreach ( $urls[2] as $url ) {
						if ( '#' !== substr( trim( $url ), 0, 1 ) ) {
							$remove[] = $attr;
							break;
						}
					}
				}
			}
			foreach ( $remove as $attr ) {
				$el->removeAttributeNode( $attr );
			}

			// <use> may only point inside the file.
			if ( 'use' === $tag && ! $el->hasAttribute( 'href' ) && ! $el->hasAttributeNS( 'http://www.w3.org/1999/xlink', 'href' ) ) {
				$el->parentNode->removeChild( $el );
				continue;
			}
			if ( 'use' === $tag ) {
				$href = $el->getAttribute( 'href' ) ?: $el->getAttributeNS( 'http://www.w3.org/1999/xlink', 'href' );
				if ( '#' !== substr( $href, 0, 1 ) ) {
					$el->parentNode->removeChild( $el );
				}
			}
		}
		if ( $dropped ) {
			$warnings[] = sprintf( __( 'Removed parts the site can’t show: %s.', 'yeffoprint-core' ), implode( ', ', array_keys( $dropped ) ) );
		}
	}

	private static function safe_href( string $value ): bool {
		$value = trim( $value );
		return '#' === substr( $value, 0, 1 ) || (bool) preg_match( '#^data:image/(png|jpe?g|gif|webp);base64,#i', $value );
	}

	/** Scopes every selector to the file's own class and drops anything that loads from outside. */
	private static function scope_css( string $css, string $scope ): string {
		$css = preg_replace( '#/\*.*?\*/#s', '', $css );
		$css = preg_replace( '/@import[^;]*;?/i', '', $css );
		$css = preg_replace( '/url\(\s*([\'"]?)(?!#|data:font|data:application\/(x-)?font)[^)]*\)/i', 'none', $css );
		$css = preg_replace( '/expression\s*\(|javascript:|behavior\s*:/i', '', $css );
		$css = str_replace( '<', '', $css );

		$out    = '';
		$offset = 0;
		while ( preg_match( '/([^{}]+)\{([^{}]*)\}/', $css, $m, PREG_OFFSET_CAPTURE, $offset ) ) {
			$selectors = trim( $m[1][0] );
			$body      = $m[2][0];
			$offset    = $m[0][1] + strlen( $m[0][0] );
			if ( 0 === stripos( $selectors, '@font-face' ) ) {
				$out .= '@font-face{' . $body . '}';
				continue;
			}
			if ( '@' === substr( $selectors, 0, 1 ) ) {
				continue; // Other at-rules aren't needed for a static label.
			}
			$scoped = implode( ',', array_map( static function ( $selector ) use ( $scope ) {
				// Re-saving a file that was already scoped (stored markup sent
				// back after an edit) must not stack a second scope: the root
				// gets a new yp-svg-* class, so the old prefix would match
				// nothing and every class style would be lost.
				$selector = preg_replace( '/^(\s*\.yp-svg-[0-9a-f]{8}\s+)+/', '', $selector );
				return '.' . $scope . ' ' . trim( $selector );
			}, explode( ',', $selectors ) ) );
			$out .= $scoped . '{' . $body . '}';
		}
		return $out;
	}

	/** .st0 → [ fill, stroke ] from the file's <style> blocks. */
	private static function class_paint( \DOMDocument $doc ): array {
		$map = [];
		foreach ( $doc->getElementsByTagName( 'style' ) as $style ) {
			if ( ! preg_match_all( '/([^{}]+)\{([^{}]*)\}/', (string) $style->textContent, $rules, PREG_SET_ORDER ) ) {
				continue;
			}
			foreach ( $rules as $rule ) {
				$decl = self::parse_style( $rule[2] );
				foreach ( explode( ',', $rule[1] ) as $selector ) {
					if ( preg_match( '/^\s*\.([a-z0-9_-]+)\s*$/i', $selector, $sm ) ) {
						$map[ $sm[1] ] = array_merge( $map[ $sm[1] ] ?? [], array_intersect_key( $decl, [ 'fill' => 1, 'stroke' => 1 ] ) );
					}
				}
			}
		}
		return $map;
	}

	private static function parse_style( string $style ): array {
		$out = [];
		foreach ( explode( ';', $style ) as $decl ) {
			$pair = explode( ':', $decl, 2 );
			if ( 2 === count( $pair ) ) {
				$out[ strtolower( trim( $pair[0] ) ) ] = trim( $pair[1] );
			}
		}
		return $out;
	}

	/**
	 * Points every solid fill/stroke inside a part at the part's CSS
	 * variable. Returns the solid colors it replaced (hex), so the
	 * most common one becomes the part's starting color.
	 */
	private static function recolor( \DOMElement $part, string $key, array $class_paint ): array {
		$found = [];
		$els   = array_merge( [ $part ], self::all_elements( $part, false ) );
		foreach ( $els as $el ) {
			$tag = strtolower( $el->localName );
			if ( ! in_array( $tag, self::PAINTED, true ) && 'g' !== $tag ) {
				continue;
			}
			$style = self::parse_style( $el->getAttribute( 'style' ) );
			foreach ( [ 'fill', 'stroke' ] as $prop ) {
				$value = $style[ $prop ] ?? $el->getAttribute( $prop );
				if ( '' === $value ) {
					foreach ( preg_split( '/\s+/', trim( $el->getAttribute( 'class' ) ) ) as $class ) {
						if ( isset( $class_paint[ $class ][ $prop ] ) ) {
							$value = $class_paint[ $class ][ $prop ];
						}
					}
				}
				$hex = self::to_hex( $value );
				// Already-processed markup (a stored file sent back after
				// an edit) paints with var(--yp-part,#HEX): the fallback is
				// the real starting color, not "no color".
				if ( ! $hex && preg_match( '/^var\(\s*--yp-[a-z0-9_-]+\s*,\s*(#[0-9a-f]{3,6})\s*\)$/i', trim( $value ), $vm ) ) {
					$hex = self::to_hex( $vm[1] );
				}
				if ( $hex ) {
					$found[]        = $hex;
					$style[ $prop ] = 'var(--yp-' . $key . ',@@)';
				} elseif ( '' === $value && 'fill' === $prop && $el === $part ) {
					// Unpainted children inherit from the part itself.
					$style['fill'] = 'var(--yp-' . $key . ',@@)';
				}
			}
			if ( $style ) {
				if ( isset( $style['fill'] ) && false !== strpos( $style['fill'], '--yp-' ) ) {
					$el->removeAttribute( 'fill' );
				}
				if ( isset( $style['stroke'] ) && false !== strpos( $style['stroke'], '--yp-' ) ) {
					$el->removeAttribute( 'stroke' );
				}
				$el->setAttribute( 'style', self::build_style( $style ) );
			}
		}
		return $found;
	}

	private static function set_fallback( \DOMElement $part, string $key, string $hex ): void {
		foreach ( array_merge( [ $part ], self::all_elements( $part, false ) ) as $el ) {
			if ( $el->hasAttribute( 'style' ) ) {
				$el->setAttribute( 'style', str_replace( 'var(--yp-' . $key . ',@@)', 'var(--yp-' . $key . ',' . $hex . ')', $el->getAttribute( 'style' ) ) );
			}
		}
	}

	private static function build_style( array $style ): string {
		$out = [];
		foreach ( $style as $prop => $value ) {
			if ( '' !== $prop && '' !== $value ) {
				$out[] = $prop . ':' . $value;
			}
		}
		return implode( ';', $out );
	}

	/** #RGB/#RRGGBB/rgb()/a few names → #RRGGBB; none/url()/currentColor → ''. */
	public static function to_hex( string $value ): string {
		$value = strtolower( trim( $value ) );
		$named = [ 'black' => '#000000', 'white' => '#FFFFFF', 'red' => '#FF0000', 'blue' => '#0000FF', 'green' => '#008000', 'yellow' => '#FFFF00', 'gray' => '#808080', 'grey' => '#808080', 'navy' => '#000080', 'gold' => '#FFD700' ];
		if ( isset( $named[ $value ] ) ) {
			return $named[ $value ];
		}
		if ( preg_match( '/^#([0-9a-f]{3})$/', $value, $m ) ) {
			return strtoupper( '#' . $m[1][0] . $m[1][0] . $m[1][1] . $m[1][1] . $m[1][2] . $m[1][2] );
		}
		if ( preg_match( '/^#[0-9a-f]{6}$/', $value ) ) {
			return strtoupper( $value );
		}
		// rgb(12, 34, 56) or rgb(9.2%, 10.4%, 21.4%) (PDF → SVG converters write the latter).
		if ( preg_match( '/^rgba?\(\s*([\d.]+)(%?)\s*,\s*([\d.]+)(%?)\s*,\s*([\d.]+)(%?)/', $value, $m ) ) {
			$channel = static function ( $n, $pct ) {
				return (int) round( max( 0, min( 255, '%' === $pct ? (float) $n * 2.55 : (float) $n ) ) );
			};
			return sprintf( '#%02X%02X%02X', $channel( $m[1], $m[2] ), $channel( $m[3], $m[4] ), $channel( $m[5], $m[6] ) );
		}
		return '';
	}

	private static function most_common( array $colors ): string {
		if ( ! $colors ) {
			return '';
		}
		$counts = array_count_values( $colors );
		arsort( $counts );
		return (string) array_key_first( $counts );
	}

	/** @return \DOMElement[] */
	private static function all_elements( \DOMElement $root, bool $include_root = true ): array {
		$out = $include_root ? [ $root ] : [];
		foreach ( $root->getElementsByTagName( '*' ) as $el ) {
			$out[] = $el;
		}
		return $out;
	}
}
