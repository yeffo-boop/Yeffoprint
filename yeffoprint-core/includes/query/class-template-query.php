<?php
/**
 * Shop Labels gallery query rules: default ordering, sort options, and
 * page size.
 *
 * PROJECT_SPEC §9: "Default order: featured/relevant → newest →
 * popularity. Sort options: Featured / Newest / Most Popular." This
 * runs entirely server-side against the ?orderby= query arg — no JS
 * needed, matching the spec's "richer JS is justified [only in] the
 * configurator" performance stance. Style/Color/Material filters need
 * no code at all: their taxonomies are registered with matching
 * query_vars (see class-template-taxonomies.php) and WordPress folds
 * ?yp_style=...&yp_color=... into the main archive query automatically.
 *
 * Direct request: show every template on one page instead of paginating.
 * templates/archive-yp_template.html's Query block is deliberately
 * `"inherit":true` (not its own `perPage`) — that's what lets the
 * filters/sort above work at all, since they hook is_main_query() and a
 * non-inherited query builds a separate WP_Query these wouldn't touch —
 * but it also means the block's own `perPage` attribute is ignored in
 * favor of Settings → Reading's site-wide posts-per-page. Overriding
 * posts_per_page here, in the same already-correctly-gated hook, is the
 * one place that can change this archive's page size without disturbing
 * either of those or the blog's own unrelated per-page setting.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Template_Query {

	public const SORTS = [ 'featured', 'newest', 'popularity' ];

	public function __construct() {
		add_action( 'pre_get_posts', [ $this, 'apply_shop_labels_sort' ] );
		add_filter( 'posts_clauses', [ $this, 'sort_by_meta_clauses' ], 10, 2 );
	}

	public function apply_shop_labels_sort( \WP_Query $query ): void {
		if ( is_admin() || ! $query->is_main_query() ) {
			return;
		}

		if ( ! $query->is_post_type_archive( 'yp_template' ) ) {
			return;
		}

		// -1: every template on one page — see the class doc comment.
		$query->set( 'posts_per_page', -1 );

		$sort = isset( $_GET['sort'] ) ? sanitize_key( wp_unslash( $_GET['sort'] ) ) : 'featured';
		if ( ! in_array( $sort, self::SORTS, true ) ) {
			$sort = 'featured';
		}

		switch ( $sort ) {
			case 'newest':
				$query->set( 'orderby', 'date' );
				$query->set( 'order', 'DESC' );
				break;

			case 'popularity':
				$query->set( 'yp_sort_meta', YeffoPrint_Template_Meta::POPULARITY );
				break;

			case 'featured':
			default:
				$query->set( 'yp_sort_meta', YeffoPrint_Template_Meta::FEATURED );
				break;
		}
	}

	/**
	 * Featured / Most Popular order by a meta value through a LEFT JOIN.
	 *
	 * The old `meta_key` + meta_value orderby made WordPress INNER JOIN
	 * the meta row, so a template that never saved _yp_featured (every
	 * template created from the dashboard or REST, e.g. the 15 added
	 * 2026-12-20) silently dropped out of the default gallery view. With
	 * the LEFT JOIN those templates stay, and ties sort newest first.
	 */
	public function sort_by_meta_clauses( array $clauses, \WP_Query $query ): array {
		$key = $query->get( 'yp_sort_meta' );
		if ( ! is_string( $key ) || '' === $key ) {
			return $clauses;
		}
		global $wpdb;
		$clauses['join']   .= $wpdb->prepare(
			" LEFT JOIN {$wpdb->postmeta} AS yp_sort ON ( {$wpdb->posts}.ID = yp_sort.post_id AND yp_sort.meta_key = %s )",
			$key
		);
		// Missing, '' and '0' all mean "not set" and must rank the same.
		// Otherwise a new template with no saved row lands at the very
		// bottom, under every older one that has a stored 0.
		$value              = "CAST( COALESCE( NULLIF( yp_sort.meta_value, '' ), '0' ) AS SIGNED )";
		$clauses['orderby'] = "{$value} DESC, {$wpdb->posts}.post_date DESC";
		return $clauses;
	}
}
