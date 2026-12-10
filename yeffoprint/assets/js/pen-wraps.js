/**
 * YeffoWraps gallery (blocks/pen-wraps): each card shows its wrap design
 * on a 3D pen. One off-screen renderer (vial-3d.js) takes a snapshot per
 * card, so a page of designs doesn't open a WebGL context per card. The
 * design is the template's SVG filled with sample text, or its artwork
 * image when it has no SVG. Pen chips filter the cards.
 */
( function () {
	'use strict';

	var root = document.querySelector( '[data-yp-wraps]' );
	if ( ! root ) {
		return;
	}
	var cards = Array.prototype.slice.call( root.querySelectorAll( '[data-yp-wrap-card]' ) );

	/* ---------- Pen filter ---------- */

	var chips = Array.prototype.slice.call( root.querySelectorAll( '[data-yp-wrap-pen]' ) );
	chips.forEach( function ( chip ) {
		chip.addEventListener( 'click', function () {
			var pen = chip.getAttribute( 'data-yp-wrap-pen' );
			chips.forEach( function ( c ) { c.setAttribute( 'aria-pressed', c === chip ? 'true' : 'false' ); } );
			cards.forEach( function ( card ) {
				var pens = ( card.getAttribute( 'data-pens' ) || '' ).split( ' ' );
				card.hidden = !! pen && pens.indexOf( pen ) === -1;
			} );
		} );
	} );

	/* ---------- 3D snapshots ---------- */

	var V = window.YPVial3D;
	var cfg = window.yeffoprintPenWraps || {};
	if ( ! cards.length || ! V || ! V.supported() || ! cfg.threeUrl ) {
		return;
	}

	var CONTAINER = { v2: 'penV2', v3: 'penV3', savvio: 'penSavvio' };

	function loadImage( url ) {
		return new Promise( function ( resolve, reject ) {
			var img = new Image();
			img.crossOrigin = 'anonymous';
			img.onload = function () { resolve( img ); };
			img.onerror = reject;
			img.src = url;
		} );
	}

	/** The card's wrap art as a canvas/image for the pen. */
	function artFor( card ) {
		var tpl = card.querySelector( 'template[data-yp-wrap-svg]' );
		var svg = tpl && tpl.content ? tpl.content.querySelector( 'svg' ) : null;
		if ( svg ) {
			var holder = document.createElement( 'div' );
			holder.className = 'yp-wraps__stage';
			holder.appendChild( document.importNode( svg, true ) );
			document.body.appendChild( holder );
			return V.svgToCanvas( holder.querySelector( 'svg' ), 1400 ).then( function ( canvas ) {
				holder.remove();
				return canvas;
			}, function ( e ) {
				holder.remove();
				throw e;
			} );
		}
		var art = card.getAttribute( 'data-art' );
		return art ? loadImage( art ) : Promise.reject( new Error( 'no art' ) );
	}

	var stage = document.createElement( 'div' );
	stage.className = 'yp-wraps__stage';
	stage.setAttribute( 'aria-hidden', 'true' );
	document.body.appendChild( stage );

	var viewer = V.mount( stage, { threeUrl: cfg.threeUrl, container: 'penV2', finish: 'glossy', preserveDrawingBuffer: true } );

	function nextFrame() {
		return new Promise( function ( resolve ) { requestAnimationFrame( function () { requestAnimationFrame( resolve ); } ); } );
	}

	function shoot( card ) {
		return artFor( card ).then( function ( art ) {
			var pen = card.getAttribute( 'data-pen' ) || 'v2';
			viewer.setContainer( CONTAINER[ pen ] || 'penV2', { w: parseFloat( card.getAttribute( 'data-w' ) ) || 51, h: parseFloat( card.getAttribute( 'data-h' ) ) || 45 } );
			viewer.setLabel( art );
			return nextFrame();
		} ).then( function () {
			viewer.render();
			var url = viewer.renderer.domElement.toDataURL( 'image/png' );
			var shot = card.querySelector( '[data-yp-wrap-shot]' );
			var flat = card.querySelector( '[data-yp-wrap-flat]' );
			shot.src = url;
			shot.hidden = false;
			if ( flat ) {
				flat.hidden = true;
			}
		} ).catch( function () {
			// Keeps the flat artwork.
		} );
	}

	viewer.ready.then( function () {
		return cards.reduce( function ( chain, card ) {
			return chain.then( function () { return shoot( card ); } );
		}, Promise.resolve() );
	} ).then( function () {
		viewer.destroy();
		stage.remove();
	} ).catch( function () {
		stage.remove();
	} );
} )();
