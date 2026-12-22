<?php
/**
 * Shop Labels must list every published template, featured first and then
 * newest first, whether or not a template has saved sort meta.
 * Runs the real sort clauses from YeffoPrint_Template_Query on SQLite.
 */
if ( ! extension_loaded( 'pdo_sqlite' ) ) {
	echo "SKIPPED gallery sort test: pdo_sqlite is not installed\n";
	exit( 0 );
}

define( 'ABSPATH', __DIR__ );
function add_action() {}
function add_filter() {}

class WP_Query {
	public function __construct( private string $key ) {}
	public function get( $name ) {
		return 'yp_sort_meta' === $name ? $this->key : '';
	}
}

$wpdb = new class() {
	public string $posts    = 'wp_posts';
	public string $postmeta = 'wp_postmeta';
	public function prepare( $sql, $value ) {
		return str_replace( '%s', "'" . $value . "'", $sql );
	}
};

require dirname( __DIR__ ) . '/yeffoprint-core/includes/query/class-template-query.php';

$db = new PDO( 'sqlite::memory:' );
$db->setAttribute( PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION );
$db->exec( 'CREATE TABLE wp_posts (ID INTEGER, post_date TEXT); CREATE TABLE wp_postmeta (post_id INTEGER, meta_key TEXT, meta_value TEXT)' );

// id => [ date, featured, popularity ]; null = no row saved.
$templates = [
	1 => [ '2026-08-20', '0', '100' ],
	2 => [ '2026-09-05', '1', '0' ],
	3 => [ '2026-12-08', '', '' ],
	4 => [ '2026-12-20', null, null ],
	5 => [ '2026-12-21', '0', '0' ],
	6 => [ '2026-12-22', null, null ],
];
foreach ( $templates as $id => [ $date, $featured, $popularity ] ) {
	$db->prepare( 'INSERT INTO wp_posts VALUES (?, ?)' )->execute( [ $id, $date ] );
	foreach ( [ '_yp_featured' => $featured, '_yp_popularity' => $popularity ] as $key => $value ) {
		if ( null !== $value ) {
			$db->prepare( 'INSERT INTO wp_postmeta VALUES (?, ?, ?)' )->execute( [ $id, $key, $value ] );
		}
	}
}

$sorter = new YeffoPrint_Template_Query();
$failed = false;
foreach ( [
	'_yp_featured'   => [ 2, 6, 5, 4, 3, 1 ],
	'_yp_popularity' => [ 1, 6, 5, 4, 3, 2 ],
] as $key => $expected ) {
	$c   = $sorter->sort_by_meta_clauses( [ 'join' => '', 'orderby' => '' ], new WP_Query( $key ) );
	$got = $db->query( "SELECT wp_posts.ID FROM wp_posts {$c['join']} ORDER BY {$c['orderby']}" )->fetchAll( PDO::FETCH_COLUMN );
	if ( array_map( 'intval', $got ) !== $expected ) {
		fwrite( STDERR, "FAIL {$key}: expected " . implode( ',', $expected ) . ' got ' . implode( ',', $got ) . "\n" );
		$failed = true;
	}
}
if ( $failed ) {
	exit( 1 );
}
echo "gallery sort test passed\n";
