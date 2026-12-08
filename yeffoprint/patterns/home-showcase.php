<?php
/**
 * Title: Home showcase
 * Slug: yeffoprint/home-showcase
 * Categories: yeffoprint
 * Inserter: no
 *
 * Homepage body: the full-screen rotating hero (home-hero.php) then the
 * photo grid + reviews row (home-grid.php). Kept under this already
 * registered slug because WordPress caches the theme's pattern list, so
 * a brand-new pattern slug can render empty until that cache clears.
 */

defined( 'ABSPATH' ) || exit;

include __DIR__ . '/home-hero.php';
?>
<!-- wp:yeffoprint/away-card /-->
<?php
include __DIR__ . '/home-grid.php';
