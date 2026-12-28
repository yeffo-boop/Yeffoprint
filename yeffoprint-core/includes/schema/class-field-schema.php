<?php
/**
 * The generic field-schema engine.
 *
 * PROJECT_SPEC §10: templates define a "generic field schema... not
 * hard-coded to compound/strength" — internal ID, label, field type,
 * default, required flag, max chars, position, alignment, font sizing
 * (with minimum), formatting rules, preview behavior, admin
 * description. This class is the single place that knows the shape of
 * a field definition and how to sanitize one; the admin editor
 * (includes/admin/class-template-editor.php) and, from Phase 5
 * onward, the configurator's schema-fetch endpoint both go through it
 * rather than re-implementing validation.
 *
 * V1 shipped with just two field types (text, textarea) — the type
 * list is a single constant specifically so more could be added later
 * without touching the sanitize logic. `color` (V2: a customer-facing
 * color picker, e.g. "pick your cap color") is the first of those —
 * its value is a hex string rather than free text, sanitized/validated
 * as one everywhere a field value is read or written (below, and
 * class-cart-controller.php's shared sanitize_variants()), and
 * rendered on the configurator stage as a swatch instead of text
 * (configurator.js) since a hex string as literal text would look
 * wrong there.
 *
 * `qr_code` (direct request: let a customer put a URL on their label
 * as a scannable QR code) is the second — its value is a URL,
 * sanitized with esc_url_raw() everywhere a value is read or written,
 * same pattern as `color`'s sanitize_hex_color(). Unlike every other
 * type it doesn't render as text or a swatch at all: configurator.js
 * points an <img> at YeffoPrint_Qr_Renderer's REST endpoint
 * (class-qr-controller.php), sized/positioned via the new `qr_size`
 * field property below rather than font_size_min/max (which this type
 * ignores — still present with their defaults for schema-shape
 * uniformity with every other field, same reasoning as `color` leaving
 * them unused rather than branching the stored shape per type).
 *
 * `corner_style` (direct request: "a radio selector set to specify
 * which type of corners they want on their labels, squared or
 * rounded") is the third — a fixed two-choice radio, not free text, so
 * its value is constrained to CORNER_STYLE_OPTIONS' own keys
 * everywhere a value is read or written, same "closed set" pattern as
 * `color`/`qr_code`'s own format-specific sanitizing. Unlike those two
 * it has nothing sensible to draw on the configurator's print-stage
 * preview at all (it's a fulfillment choice about the label's physical
 * die-cut, not printed artwork) — configurator.js excludes it from
 * stage rendering outright rather than leaving that to the per-Template
 * show_in_preview toggle. Rendered customer-side as two option pills
 * (matching the Size/Material picker's own convention) rather than a
 * native radio input, with a built-in "?" tooltip showing a small
 * squared-vs-rounded diagram — no admin_description needed to unlock
 * it, since the graphic is intrinsic to the type rather than authored
 * per-Template content.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Field_Schema {

	public const META_KEY = '_yp_field_schema';

	/**
	 * "Extra Text on Label" (owner ask 2026-12-28): the shared field whose
	 * words print in the design's note spot (class-label-svg.php
	 * `box-note`), live on the template page. Design Notes next to it is
	 * for staff to read before printing.
	 */
	public const EXTRA_TEXT_ID = 'extra-text';

	private const EXTRA_TEXT_ADDED = 'yeffoprint_extra_text_added';

	public const TYPES = [
		'text'         => 'Text (single line)',
		'textarea'     => 'Text (multi-line)',
		'color'        => 'Color picker',
		'qr_code'      => 'QR code (URL)',
		'corner_style' => 'Corner style (Squared / Rounded)',
		'yes_no'       => 'Yes / No (e.g. Research Use Only)',
	];

	/**
	 * yes_no's fixed choice set (direct request 2026-12-09: "Research Use
	 * Only" as a checkable yes/no on the customization form that the
	 * system places on every label that has a spot for it). Stored as
	 * "yes" / "no"; blank means never answered (an order placed before the
	 * field existed), which a template's show-<name> layer treats as shown
	 * so old orders print as they always did. 'no' first so a plain select
	 * (admin Create Order) starts on No.
	 */
	public const YES_NO_OPTIONS = [
		'no'  => 'No',
		'yes' => 'Yes',
	];

	/** corner_style's own fixed, non-admin-editable choice set — see the class docblock's own paragraph on this type for why it's a closed set rather than free text. */
	public const CORNER_STYLE_OPTIONS = [
		'squared' => 'Squared',
		'rounded' => 'Rounded',
	];

	public const ALIGNMENTS = [
		'left'   => 'Left',
		'center' => 'Center',
		'right'  => 'Right',
	];

	public const FORMATTING_RULES = [
		'none'       => 'None',
		'uppercase'  => 'UPPERCASE',
		'lowercase'  => 'lowercase',
		'capitalize' => 'Capitalize Each Word',
	];

	public const PREVIEW_BEHAVIORS = [
		'scale-to-fit' => 'Scale to fit, then warn if still too long',
		'fixed'        => 'Fixed size (no auto-scaling)',
	];

	/**
	 * DEFAULT_FIELD's generic 40-char max_chars is sized for a short
	 * label-printed value (a compound name, a strength) — a qr_code
	 * field's value is a URL instead, which routinely runs well past
	 * that. QR_MIN_MAX_CHARS is the floor sanitize() raises a qr_code
	 * field's max_chars to whenever it's at or below the generic
	 * default (covers both a freshly-added field, still holding
	 * field-schema.js's createDefaultField() default, and a Template
	 * saved before this fix existed) — never a value an admin could have
	 * deliberately chosen for a URL field. QR_MAX_CHARS is the ceiling,
	 * matching YeffoPrint_Qr_Controller::MAX_TEXT_LENGTH exactly, so
	 * this class can never accept a value the renderer's own limit
	 * would then turn around and 400 on.
	 */
	public const QR_MIN_MAX_CHARS = 300;
	public const QR_MAX_CHARS     = 500;

	private const DEFAULT_FIELD = [
		'id'                => '',
		'label'             => '',
		'type'              => 'text',
		'default'           => '',
		'required'          => false,
		/** Whether this field's value is drawn on the configurator's visual stage at all — direct request: some fields (e.g. a color picker standing in for a cap color, not anything printed on the label artwork) have nowhere sensible to render, so the field stays fully usable (input, pricing, order data) but simply isn't shown on the preview. */
		'show_in_preview'   => true,
		'max_chars'         => 40,
		'position'          => [ 'x' => 50.0, 'y' => 50.0 ],
		'alignment'         => 'center',
		'font_size_min'     => 10,
		'font_size_max'     => 24,
		'text_color'        => '#000000',
		'formatting_rule'   => 'none',
		'preview_behavior'  => 'scale-to-fit',
		'admin_description' => '',
		/** qr_code only — the rendered QR square's width, as a percentage of the stage width. `position` is its center, same convention as every other field type. */
		'qr_size'           => 20.0,
	];

	/**
	 * @param array $raw Decoded JSON from the admin editor (or any
	 *                   other future caller) — untrusted input.
	 * @return array<int, array> Clean, fully-shaped field definitions.
	 */
	public static function sanitize( array $raw ): array {
		$clean     = [];
		$used_ids  = [];

		foreach ( $raw as $index => $field ) {
			if ( ! is_array( $field ) ) {
				continue;
			}

			$label = isset( $field['label'] ) ? trim( sanitize_text_field( $field['label'] ) ) : '';
			if ( '' === $label ) {
				continue; // A field with no customer-facing label can't be shown or edited.
			}

			$id = isset( $field['id'] ) ? sanitize_title( $field['id'] ) : '';
			if ( '' === $id ) {
				$id = sanitize_title( $label );
			}
			if ( '' === $id ) {
				$id = 'field-' . ( $index + 1 );
			}

			$suffix   = 2;
			$unique_id = $id;
			while ( isset( $used_ids[ $unique_id ] ) ) {
				$unique_id = $id . '-' . $suffix;
				$suffix++;
			}
			$used_ids[ $unique_id ] = true;

			$type = isset( $field['type'] ) && array_key_exists( $field['type'], self::TYPES )
				? $field['type']
				: self::DEFAULT_FIELD['type'];

			$alignment = isset( $field['alignment'] ) && array_key_exists( $field['alignment'], self::ALIGNMENTS )
				? $field['alignment']
				: self::DEFAULT_FIELD['alignment'];

			$formatting_rule = isset( $field['formatting_rule'] ) && array_key_exists( $field['formatting_rule'], self::FORMATTING_RULES )
				? $field['formatting_rule']
				: self::DEFAULT_FIELD['formatting_rule'];

			$preview_behavior = isset( $field['preview_behavior'] ) && array_key_exists( $field['preview_behavior'], self::PREVIEW_BEHAVIORS )
				? $field['preview_behavior']
				: self::DEFAULT_FIELD['preview_behavior'];

			$max_chars = isset( $field['max_chars'] ) ? absint( $field['max_chars'] ) : self::DEFAULT_FIELD['max_chars'];
			$max_chars = max( 1, $max_chars );
			$max_chars = self::normalize_qr_max_chars( $type, $max_chars );

			$font_size_min = isset( $field['font_size_min'] ) ? (float) $field['font_size_min'] : self::DEFAULT_FIELD['font_size_min'];
			$font_size_max = isset( $field['font_size_max'] ) ? (float) $field['font_size_max'] : self::DEFAULT_FIELD['font_size_max'];
			$font_size_min = max( 1, $font_size_min );
			$font_size_max = max( $font_size_min, $font_size_max );

			$position_x = isset( $field['position']['x'] ) ? (float) $field['position']['x'] : self::DEFAULT_FIELD['position']['x'];
			$position_y = isset( $field['position']['y'] ) ? (float) $field['position']['y'] : self::DEFAULT_FIELD['position']['y'];
			$position_x = min( 100, max( 0, $position_x ) );
			$position_y = min( 100, max( 0, $position_y ) );

			$text_color = isset( $field['text_color'] ) ? sanitize_hex_color( $field['text_color'] ) : null;
			if ( ! $text_color ) {
				$text_color = self::DEFAULT_FIELD['text_color'];
			}

			$default = isset( $field['default'] ) ? (string) $field['default'] : '';
			if ( 'color' === $type ) {
				$default = (string) ( sanitize_hex_color( $default ) ?: '' );
			} elseif ( 'qr_code' === $type ) {
				$default = '' !== $default ? esc_url_raw( $default ) : '';
			} elseif ( 'corner_style' === $type ) {
				$default = array_key_exists( $default, self::CORNER_STYLE_OPTIONS ) ? $default : 'squared';
			} elseif ( 'yes_no' === $type ) {
				$default = array_key_exists( $default, self::YES_NO_OPTIONS ) ? $default : 'no';
			} else {
				$default = sanitize_text_field( $default );
			}

			$qr_size = isset( $field['qr_size'] ) ? (float) $field['qr_size'] : self::DEFAULT_FIELD['qr_size'];
			$qr_size = min( 60, max( 5, $qr_size ) ); // Sane bounds: unreadably small below 5%, dominates the whole label above 60%.

			// Defaults to true (not the "!empty() -> false" shorthand used
			// for `required` below) so a field saved before this option
			// existed — the key simply absent, not explicitly false —
			// keeps showing on the preview exactly as it always did.
			// assets/admin/field-schema.js always sends an explicit
			// true/false for this key once a field's gone through the
			// repeater UI at all, same as it already does for `required`.
			$show_in_preview = isset( $field['show_in_preview'] ) ? (bool) $field['show_in_preview'] : self::DEFAULT_FIELD['show_in_preview'];

			$clean[] = [
				'id'                => $unique_id,
				'label'             => $label,
				'type'              => $type,
				'default'           => $default,
				'required'          => ! empty( $field['required'] ),
				'max_chars'         => $max_chars,
				'position'          => [ 'x' => $position_x, 'y' => $position_y ],
				'alignment'         => $alignment,
				'font_size_min'     => $font_size_min,
				'font_size_max'     => $font_size_max,
				'text_color'        => $text_color,
				'formatting_rule'   => $formatting_rule,
				'preview_behavior'  => $preview_behavior,
				'show_in_preview'   => $show_in_preview,
				'admin_description' => isset( $field['admin_description'] ) ? sanitize_text_field( $field['admin_description'] ) : '',
				'qr_size'           => $qr_size,
			];
		}

		return $clean;
	}

	/**
	 * A qr_code field's max_chars is never allowed below QR_MIN_MAX_CHARS
	 * or above QR_MAX_CHARS — see those constants' own doc comment.
	 * Applied both here (sanitize(), the write path) and in get() below
	 * (the read path), so a Template saved before this floor/ceiling
	 * existed gets fixed the moment it's next read, not just the next
	 * time someone happens to re-save it.
	 */
	private static function normalize_qr_max_chars( string $type, int $max_chars ): int {
		if ( 'qr_code' !== $type ) {
			return $max_chars;
		}

		return min( self::QR_MAX_CHARS, max( $max_chars, self::QR_MIN_MAX_CHARS ) );
	}

	public static function get( int $post_id ): array {
		$effective_id = self::resolve_effective_id( $post_id );
		$stored = get_post_meta( $effective_id, self::META_KEY, true );
		$decoded = is_string( $stored ) && '' !== $stored ? json_decode( $stored, true ) : [];

		if ( ! is_array( $decoded ) ) {
			return [];
		}

		foreach ( $decoded as &$field ) {
			if ( is_array( $field ) && isset( $field['type'], $field['max_chars'] ) ) {
				$field['max_chars'] = self::normalize_qr_max_chars( (string) $field['type'], (int) $field['max_chars'] );
			}
		}
		unset( $field );

		return $decoded;
	}

	/**
	 * get() plus the Template's own color choices as `color_choice`
	 * fields (YeffoPrint_Label_Color_Meta::virtual_fields()). Used by
	 * everything customer-facing (configurator, cart, checkout snapshot,
	 * saved designs); the admin field editors keep using get() so the
	 * choices never get written into the shared Label Fields set.
	 */
	public static function get_with_colors( int $post_id ): array {
		return array_merge( self::get( $post_id ), YeffoPrint_Label_Color_Meta::virtual_fields( $post_id ) );
	}

	/**
	 * The fields asked for on one size: a field with `for_size` ("bag")
	 * is left out unless the size's name has that word in it. Mirrored by
	 * fieldFitsSize() in the theme's configurator.js and custom-order-form.js.
	 */
	public static function for_size( array $field_schema, int $size_id ): array {
		$name = $size_id ? strtolower( (string) get_the_title( $size_id ) ) : '';
		return array_values( array_filter( $field_schema, static function ( $field ) use ( $name ): bool {
			$word = (string) ( $field['for_size'] ?? '' );
			return '' === $word || false !== strpos( $name, $word );
		} ) );
	}

	/**
	 * Direct request: "I want every template to use the default template
	 * preset I made... IF I add a field there, it adds to all templates."
	 * A designated yp_field_preset (Settings → Label Configurator,
	 * YeffoPrint_Admin_Menu::DEFAULT_FIELD_PRESET_ID_OPTION) becomes the
	 * single live source every yp_template reads through — not a
	 * one-time copy like "Insert Preset" already was (that stays
	 * unchanged, and still makes sense for anyone who wants a starting
	 * point rather than a permanent link). Every one of get()'s ~11
	 * call sites (configurator, cart/checkout validation, the checkout
	 * snapshot, admin editors, pricing display, …) goes through this one
	 * function, so this is the only place the "shared schema" behavior
	 * has to be implemented — nothing else needed to change.
	 *
	 * Deliberately keyed off post type, not a passed-in flag: a Field
	 * Preset's own editor also calls get() (to load ITS OWN fields for
	 * editing) — redirecting that too would make it impossible to ever
	 * edit the designated preset's fields at all. Falls back to
	 * $post_id unchanged whenever no default is configured, or the
	 * configured one has since been trashed/deleted — never a hard
	 * failure, just reverts to that Template's own (pre-existing, and
	 * therefore never destroyed by turning this feature on or off)
	 * stored field_schema.
	 */
	private static function resolve_effective_id( int $post_id ): int {
		if ( 'yp_template' !== get_post_type( $post_id ) ) {
			return $post_id;
		}

		$default_id = self::get_default_preset_id();
		return ( $default_id && get_post( $default_id ) ) ? $default_id : $post_id;
	}

	public static function get_default_preset_id(): int {
		return (int) get_option( YeffoPrint_Admin_Menu::DEFAULT_FIELD_PRESET_ID_OPTION, 0 );
	}

	/** True only for an actual yp_template whose fields are currently sourced from the shared default preset — used by class-admin-template-controller.php to skip writing a Template's own (now-moot) field_schema on save, rather than letting it silently drift from what's actually shown. */
	public static function is_shared_for_template( int $post_id ): bool {
		return 'yp_template' === get_post_type( $post_id ) && self::resolve_effective_id( $post_id ) !== $post_id;
	}

	/**
	 * The designated default preset's own summary — null when none is
	 * configured, or the configured id no longer points at a real
	 * yp_field_preset. Localized once for the whole admin app
	 * (class-admin-app.php) so views/templates.js knows, before any
	 * Template's own REST call, whether to render the interactive
	 * field-schema editor or a read-only "these fields are shared" view.
	 *
	 * @return array{id:int, title:string, fields:array}|null
	 */
	public static function default_preset(): ?array {
		$default_id = self::get_default_preset_id();
		if ( ! $default_id ) {
			return null;
		}

		$post = get_post( $default_id );
		if ( ! $post || 'yp_field_preset' !== $post->post_type ) {
			return null;
		}

		return [
			'id'     => $default_id,
			'title'  => $post->post_title,
			'fields' => self::get( $default_id ),
		];
	}

	/**
	 * Direct request: "I would like the ability to add/edit/remove form
	 * fields somewhere in the admin dashboard, but that just needs to be
	 * in one place since we're using global fields." Every Template
	 * reads its fields from the one designated preset (resolve_effective_id()
	 * above), and the admin app's Label Fields screen edits that preset
	 * directly — this makes sure one always exists, so that screen never
	 * has to ask anyone to pick or create one first.
	 *
	 * Reuses an existing preset when there is one (the live site's own
	 * "Default Template" preset), otherwise creates "Label Fields" seeded
	 * from the most recently edited published Template's own fields, so
	 * turning this on never changes what customers already see — and
	 * keeps every field id, which saved designs, carts and past orders
	 * are keyed by.
	 */
	public static function ensure_global_preset(): int {
		$current = self::default_preset();
		if ( $current ) {
			return $current['id'];
		}

		$existing = get_posts( [
			'post_type'      => 'yp_field_preset',
			'post_status'    => 'publish',
			'posts_per_page' => 1,
			'orderby'        => 'modified',
			'order'          => 'DESC',
			'fields'         => 'ids',
		] );

		if ( $existing ) {
			$preset_id = (int) $existing[0];
		} else {
			$preset_id = wp_insert_post( [
				'post_type'   => 'yp_field_preset',
				'post_status' => 'publish',
				'post_title'  => __( 'Label Fields', 'yeffoprint-core' ),
			] );
			if ( ! $preset_id || is_wp_error( $preset_id ) ) {
				return 0;
			}

			$source = get_posts( [
				'post_type'      => 'yp_template',
				'post_status'    => 'publish',
				'posts_per_page' => 1,
				'orderby'        => 'modified',
				'order'          => 'DESC',
				'fields'         => 'ids',
			] );
			if ( $source ) {
				update_post_meta( $preset_id, self::META_KEY, wp_json_encode( self::get( (int) $source[0] ) ) );
			}
		}

		update_option( YeffoPrint_Admin_Menu::DEFAULT_FIELD_PRESET_ID_OPTION, $preset_id );

		return $preset_id;
	}

	/**
	 * Every published yp_field_preset, each with its own saved
	 * field_schema (same meta key/shape as a Template's) — for the
	 * Template editor's "Insert from preset" control (assets/admin/
	 * field-schema.js) to copy fields from without a separate REST
	 * round-trip; localized wholesale since there's no reason to expect
	 * more than a handful of presets on a real site.
	 *
	 * @return array<int, array{id:int, name:string, fields:array}>
	 */
	public static function get_presets(): array {
		$posts = get_posts( [
			'post_type'      => 'yp_field_preset',
			'post_status'    => 'publish',
			'posts_per_page' => -1,
			'orderby'        => 'title',
			'order'          => 'ASC',
		] );

		return array_map( static function ( \WP_Post $post ) {
			return [
				'id'     => $post->ID,
				// Raw post_title, not get_the_title() — field-schema.js
				// renders this through its own escapeHtml()
				// (textContent/innerHTML) when building the preset
				// <option>, so a texturized title (e.g. one containing
				// an apostrophe, which 'the_title' converts to a curly-
				// quote HTML entity) would have its "&" escaped a
				// second time and show up on the page as literal entity
				// text — same bug as class-custom-sticker-controller.php's
				// options().
				'name'   => $post->post_title,
				'fields' => self::get( $post->ID ),
			];
		}, $posts );
	}

	/** One time: adds Extra Text on Label to the shared Label Fields, right before Design Notes. */
	public static function maybe_add_extra_text(): void {
		if ( get_option( self::EXTRA_TEXT_ADDED ) ) {
			return;
		}
		$preset_id = self::get_default_preset_id();
		$fields    = $preset_id ? json_decode( (string) get_post_meta( $preset_id, self::META_KEY, true ), true ) : null;
		if ( ! is_array( $fields ) || ! $fields ) {
			return;
		}
		update_option( self::EXTRA_TEXT_ADDED, 1, true );
		if ( in_array( self::EXTRA_TEXT_ID, array_column( $fields, 'id' ), true ) ) {
			return;
		}

		$at = array_search( 'design-notes', array_column( $fields, 'id' ), true );
		if ( false === $at ) {
			$at = count( $fields );
		} elseif ( '' === (string) ( $fields[ $at ]['admin_description'] ?? '' ) ) {
			$fields[ $at ]['admin_description'] = 'A note to us about your design. It does not print on the label. We read it before we print.';
		}
		array_splice( $fields, $at, 0, [ array_merge( self::DEFAULT_FIELD, [
			'id'                => self::EXTRA_TEXT_ID,
			'label'             => 'Extra Text on Label',
			'type'              => 'textarea',
			'max_chars'         => 200,
			'admin_description' => 'Prints on your label exactly as you type it, like dosing or storage directions.',
		] ) ] );
		self::update( $preset_id, $fields );
	}

	public static function update( int $template_id, array $fields ): void {
		$clean = self::sanitize( $fields );
		// Slashed: WordPress strips one level, and a quote in a help text would
		// otherwise break the JSON and empty the whole field list.
		update_post_meta( $template_id, self::META_KEY, wp_slash( wp_json_encode( $clean ) ) );
	}

	public static function default_field(): array {
		return self::DEFAULT_FIELD;
	}

	/**
	 * Validates and cleans a whole batch's variants array against a
	 * Template's field_schema — shared by every entry point that
	 * accepts customer-submitted batch data (cart add, saved designs),
	 * so the same rules (quantity, max_chars, which fields exist) can
	 * never drift between them.
	 *
	 * $enforce_required is the one behavioral difference between
	 * callers: cart/checkout must reject a missing required field
	 * outright (it's about to be printed), but a *saved* design is
	 * explicitly allowed to be an unfinished draft the customer intends
	 * to come back and complete later — rejecting an incomplete save
	 * would defeat the point of saving it.
	 *
	 * @param mixed $raw
	 * @return array|\WP_Error
	 */
	public static function sanitize_variants( $raw, array $field_schema, bool $enforce_required = true ) {
		if ( ! is_array( $raw ) || empty( $raw ) ) {
			return new \WP_Error( 'yeffoprint_no_variants', __( 'Add at least one label to this batch.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$clean = [];

		foreach ( $raw as $variant ) {
			if ( ! is_array( $variant ) ) {
				continue;
			}

			$quantity = isset( $variant['quantity'] ) ? absint( $variant['quantity'] ) : 0;
			if ( $quantity < 1 ) {
				return new \WP_Error( 'yeffoprint_invalid_quantity', __( 'Each label needs a quantity of at least 1.', 'yeffoprint-core' ), [ 'status' => 400 ] );
			}

			$submitted_values = is_array( $variant['values'] ?? null ) ? $variant['values'] : [];
			$values = [];

			foreach ( $field_schema as $field ) {
				$raw_value = isset( $submitted_values[ $field['id'] ] ) ? (string) $submitted_values[ $field['id'] ] : '';
				$type      = $field['type'] ?? '';

				if ( 'color' === $type ) {
					$value = (string) ( sanitize_hex_color( $raw_value ) ?: '' );
				} elseif ( 'color_choice' === $type ) {
					$value = YeffoPrint_Label_Color_Meta::sanitize_pick( $field, $raw_value );
				} elseif ( 'qr_code' === $type ) {
					$value = '' !== trim( $raw_value ) ? esc_url_raw( $raw_value ) : '';
					if ( '' !== $value && ! wp_http_validate_url( $value ) ) {
						return new \WP_Error(
							'yeffoprint_invalid_qr_url',
							/* translators: %s: field label */
							sprintf( __( '"%s" needs a valid web address (starting with https://).', 'yeffoprint-core' ), $field['label'] ),
							[ 'status' => 400 ]
						);
					}
				} elseif ( 'corner_style' === $type ) {
					// A closed set, not free text — an invalid/blank submission
					// is simply "nothing chosen" rather than a value to reject
					// outright, same as any other unfilled field; the required-
					// field check right below still catches that if this field
					// is marked required.
					$value = array_key_exists( $raw_value, self::CORNER_STYLE_OPTIONS ) ? $raw_value : '';
				} elseif ( 'yes_no' === $type ) {
					$value = array_key_exists( $raw_value, self::YES_NO_OPTIONS ) ? $raw_value : '';
				} elseif ( 'choice' === $type ) {
					// A template's own pick list (YeffoPrint_Label_Svg::own_fields()); blank = none.
					$value = in_array( $raw_value, (array) ( $field['options'] ?? [] ), true ) ? $raw_value : '';
				} elseif ( 'logo' === $type ) {
					$value = class_exists( 'YeffoPrint_Logo_Files' ) ? YeffoPrint_Logo_Files::sanitize_value( $field, $raw_value ) : '';
				} else {
					$value = sanitize_text_field( $raw_value );
				}

				if ( $enforce_required && $field['required'] && '' === $value ) {
					return new \WP_Error(
						'yeffoprint_missing_field',
						/* translators: %s: field label */
						sprintf( __( '"%s" is required.', 'yeffoprint-core' ), $field['label'] ),
						[ 'status' => 400 ]
					);
				}

				if ( mb_strlen( $value ) > $field['max_chars'] ) {
					return new \WP_Error(
						'yeffoprint_field_too_long',
						/* translators: 1: field label, 2: max character count */
						sprintf( __( '"%1$s" must be %2$d characters or fewer.', 'yeffoprint-core' ), $field['label'], $field['max_chars'] ),
						[ 'status' => 400 ]
					);
				}

				$values[ $field['id'] ] = $value;
			}

			$clean[] = [ 'quantity' => $quantity, 'values' => $values ];
		}

		return $clean;
	}

	/**
	 * Renders one batch variant's customization as a single
	 * human-readable line (e.g. "Compound: NAD+ — Strength: 500mg") for
	 * cart/checkout item data and order line item meta — using each
	 * field's own label, not its internal id, and skipping anything the
	 * customer left blank.
	 *
	 * @param array $variant      One entry from a batch's variants
	 *                            array: ['quantity' => int, 'values' => [field_id => string]].
	 * @param array $field_schema The owning Template's field_schema (self::get()).
	 */
	public static function format_variant_summary( array $variant, array $field_schema ): string {
		$values = (array) ( $variant['values'] ?? [] );
		$parts  = [];

		foreach ( $field_schema as $field ) {
			$value = trim( (string) ( $values[ $field['id'] ] ?? '' ) );
			if ( '' === $value ) {
				continue;
			}
			// A template's own standard wording (storage line…) left as is
			// would bury the name and strength in the cart and emails.
			if ( ! empty( $field['own'] ) && YeffoPrint_Label_Svg::is_standard_wording( $field, $value ) ) {
				continue;
			}
			$parts[] = $field['label'] . ': ' . self::display_value( $field, $value );
		}

		return implode( ' — ', $parts );
	}

	/**
	 * A corner_style value is stored as its canonical key ("squared"/
	 * "rounded"), not its display label — this is the one place both
	 * format_variant_summary() above and class-order-item-meta.php's own
	 * variant_field_pairs() (admin order screen + emails) go through so
	 * "Squared"/"Rounded" only has to be spelled out once. Every other
	 * type's stored value already is its own display value.
	 */
	public static function display_value( array $field, string $value ): string {
		if ( 'corner_style' === ( $field['type'] ?? '' ) && isset( self::CORNER_STYLE_OPTIONS[ $value ] ) ) {
			return self::CORNER_STYLE_OPTIONS[ $value ];
		}

		if ( 'yes_no' === ( $field['type'] ?? '' ) && isset( self::YES_NO_OPTIONS[ $value ] ) ) {
			return self::YES_NO_OPTIONS[ $value ];
		}

		if ( 'color_choice' === ( $field['type'] ?? '' ) ) {
			return YeffoPrint_Label_Color_Meta::display_pick( $field, $value );
		}

		if ( 'logo' === ( $field['type'] ?? '' ) && class_exists( 'YeffoPrint_Logo_Files' ) ) {
			return YeffoPrint_Logo_Files::display( $field, $value );
		}

		return $value;
	}
}
