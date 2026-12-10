/**
 * Car Decals (/car-decals/): the "Printed decal" / "Vinyl lettering"
 * tabs. ?tab=lettering opens on lettering. Switching tells the
 * designers to resize their canvases (they measure while visible).
 */
( function () {
	'use strict';

	var tabs = Array.prototype.slice.call( document.querySelectorAll( '[data-decal-tab]' ) );
	if ( ! tabs.length ) {
		return;
	}

	function show( key, focus ) {
		tabs.forEach( function ( t ) {
			var on = t.getAttribute( 'data-decal-tab' ) === key;
			t.setAttribute( 'aria-selected', String( on ) );
			t.tabIndex = on ? 0 : -1;
			if ( on && focus ) { t.focus(); }
		} );
		document.querySelectorAll( '[data-decal-panel]' ).forEach( function ( p ) {
			p.hidden = p.getAttribute( 'data-decal-panel' ) !== key;
		} );
		document.dispatchEvent( new CustomEvent( 'yp:decal-tab', { detail: key } ) );
		window.dispatchEvent( new Event( 'resize' ) );
		if ( window.history && window.history.replaceState ) {
			var url = new URL( window.location.href );
			if ( 'lettering' === key ) { url.searchParams.set( 'tab', 'lettering' ); } else { url.searchParams.delete( 'tab' ); }
			window.history.replaceState( null, '', url );
		}
	}

	tabs.forEach( function ( t, i ) {
		t.addEventListener( 'click', function () { show( t.getAttribute( 'data-decal-tab' ) ); } );
		t.addEventListener( 'keydown', function ( e ) {
			if ( 'ArrowRight' !== e.key && 'ArrowLeft' !== e.key ) { return; }
			var next = tabs[ ( i + ( 'ArrowRight' === e.key ? 1 : tabs.length - 1 ) ) % tabs.length ];
			show( next.getAttribute( 'data-decal-tab' ), true );
		} );
	} );

	if ( 'lettering' === new URLSearchParams( window.location.search ).get( 'tab' ) ) {
		show( 'lettering' );
	}
} )();
