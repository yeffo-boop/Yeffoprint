/**
 * YeffoPrint global UI behavior.
 *
 * Vanilla JS, no dependencies. Two small pieces of presentation logic:
 * header compaction on scroll, and a generic accessible drawer
 * primitive (open/close, focus trap, ESC, backdrop click) reused by
 * the search overlay now and the cart/mobile-filter drawers later.
 */
( function () {
	'use strict';

	var FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

	/* ---------- Header compaction on scroll ---------- */

	function initHeaderScroll() {
		var header = document.querySelector( '.yp-header' );
		if ( ! header ) {
			return;
		}

		var threshold = 24;
		var ticking = false;

		// Published as a CSS custom property so anything needing to clear
		// the sticky header (e.g. the configurator's sticky preview panel,
		// assets/css/configurator.css) can read the real, current height
		// instead of a guessed pixel value — the header's own height
		// changes with scroll compaction, nav wrapping, and zoom.
		function publishHeaderHeight() {
			document.documentElement.style.setProperty( '--yp-header-height', header.offsetHeight + 'px' );
		}

		function update() {
			header.classList.toggle( 'is-scrolled', window.scrollY > threshold );
			publishHeaderHeight();
			ticking = false;
		}

		window.addEventListener(
			'scroll',
			function () {
				if ( ! ticking ) {
					window.requestAnimationFrame( update );
					ticking = true;
				}
			},
			{ passive: true }
		);

		if ( 'ResizeObserver' in window ) {
			new ResizeObserver( publishHeaderHeight ).observe( header );
		} else {
			window.addEventListener( 'resize', publishHeaderHeight );
		}

		update();
	}

	/* ---------- Drawer primitive ---------- */

	var lastFocused = null;

	function trapFocus( panel, event ) {
		if ( event.key !== 'Tab' ) {
			return;
		}

		var focusable = panel.querySelectorAll( FOCUSABLE );
		if ( ! focusable.length ) {
			return;
		}

		var first = focusable[ 0 ];
		var last = focusable[ focusable.length - 1 ];

		if ( event.shiftKey && document.activeElement === first ) {
			event.preventDefault();
			last.focus();
		} else if ( ! event.shiftKey && document.activeElement === last ) {
			event.preventDefault();
			first.focus();
		}
	}

	function openDrawer( drawer ) {
		if ( drawer.dataset.open === 'true' ) {
			return;
		}

		lastFocused = document.activeElement;
		drawer.dataset.open = 'true';
		drawer.setAttribute( 'aria-hidden', 'false' );
		document.body.style.overflow = 'hidden';

		var panel = drawer.querySelector( '.yp-drawer__panel' );
		var focusable = panel ? panel.querySelectorAll( FOCUSABLE ) : [];
		if ( focusable.length ) {
			focusable[ 0 ].focus();
		}

		drawer._keydownHandler = function ( event ) {
			if ( event.key === 'Escape' ) {
				closeDrawer( drawer );
				return;
			}
			if ( panel ) {
				trapFocus( panel, event );
			}
		};
		document.addEventListener( 'keydown', drawer._keydownHandler );
	}

	function closeDrawer( drawer ) {
		if ( drawer.dataset.open !== 'true' ) {
			return;
		}

		drawer.dataset.open = 'false';
		drawer.setAttribute( 'aria-hidden', 'true' );
		document.body.style.overflow = '';

		if ( drawer._keydownHandler ) {
			document.removeEventListener( 'keydown', drawer._keydownHandler );
			drawer._keydownHandler = null;
		}

		if ( lastFocused && typeof lastFocused.focus === 'function' ) {
			lastFocused.focus();
		}
	}

	function initDrawers() {
		var triggers = document.querySelectorAll( '[data-yp-drawer-trigger]' );
		triggers.forEach( function ( trigger ) {
			var targetId = trigger.getAttribute( 'data-yp-drawer-trigger' );
			var drawer = document.getElementById( targetId );
			if ( ! drawer ) {
				return;
			}

			trigger.addEventListener( 'click', function () {
				openDrawer( drawer );
			} );
		} );

		document.querySelectorAll( '.yp-drawer' ).forEach( function ( drawer ) {
			drawer.querySelectorAll( '[data-yp-drawer-close]' ).forEach( function ( closer ) {
				closer.addEventListener( 'click', function () {
					closeDrawer( drawer );
				} );
			} );

			var backdrop = drawer.querySelector( '.yp-drawer__backdrop' );
			if ( backdrop ) {
				backdrop.addEventListener( 'click', function () {
					closeDrawer( drawer );
				} );
			}
		} );
	}

	/* ---------- Gallery sort auto-submit ---------- */

	/**
	 * The sort <select> in blocks/gallery-toolbar/render.php is a real
	 * form with an Apply button, so this is optional enhancement only —
	 * without it, sorting still works via the button.
	 */
	function initGalleryToolbar() {
		var select = document.getElementById( 'yp-sort-select' );
		if ( ! select ) {
			return;
		}

		select.addEventListener( 'change', function () {
			select.form.submit();
		} );
	}

	/* ---------- Referral link copy (My Account → Rewards) ---------- */

	function initReferralCopy() {
		var button = document.querySelector( '[data-yp-copy-referral-link]' );
		var input = document.querySelector( '.yp-referrals__link' );
		if ( ! button || ! input || ! navigator.clipboard ) {
			return;
		}

		button.addEventListener( 'click', function () {
			navigator.clipboard.writeText( input.value ).then( function () {
				var original = button.textContent;
				button.textContent = 'Copied!';
				setTimeout( function () {
					button.textContent = original;
				}, 1500 );
			} ).catch( function () {} );
		} );
	}

	/* ---------- Cart drawer ---------- */

	/**
	 * PROJECT_SPEC §14: Add to Cart opens the drawer (not immediate
	 * navigation). configurator.js does the actual add-to-cart REST
	 * call and dispatches `yp:cart-updated` with the server-rendered
	 * drawer contents on success — this just renders that payload and
	 * opens the drawer that's already been here since Phase 2. Also
	 * refreshes on open in case the cart changed in another tab.
	 */
	function initCartDrawer() {
		var cartDrawer = document.getElementById( 'yp-cart-drawer' );
		if ( ! cartDrawer || typeof yeffoprintCart === 'undefined' ) {
			return;
		}

		var body = cartDrawer.querySelector( '.yp-drawer__body' );
		var countEls = document.querySelectorAll( '[data-yp-cart-count]' );

		function setCount( count ) {
			countEls.forEach( function ( el ) {
				var prev = el.textContent;
				el.textContent = count;
				if ( String( prev ) !== String( count ) ) {
					el.classList.remove( 'is-pulse' );
					// Force reflow so the animation can replay.
					void el.offsetWidth;
					el.classList.add( 'is-pulse' );
				}
			} );
		}

		function setDrawerHtml( html ) {
			if ( body && html ) {
				body.innerHTML = html;
			}
		}

		function refreshDrawer() {
			fetch( yeffoprintCart.restUrl + 'cart/drawer', {
				headers: yeffoprintCart.nonce ? { 'X-WP-Nonce': yeffoprintCart.nonce } : {}
			} )
				.then( function ( response ) {
					return response.ok ? response.json() : null;
				} )
				.then( function ( data ) {
					if ( data ) {
						setCount( data.cart_count );
						setDrawerHtml( data.drawer_html );
					}
				} )
				.catch( function () {} );
		}

		var trigger = document.querySelector( '[data-yp-drawer-trigger="yp-cart-drawer"]' );
		if ( trigger ) {
			trigger.addEventListener( 'click', refreshDrawer );
		}

		// So the header badge reflects an existing session's cart
		// immediately, not just after the next add/open.
		refreshDrawer();

		// "Boxing these up?" offer (class-cart-controller.php): adds the
		// matching Vial Box stickers for that label line.
		if ( body ) {
			body.addEventListener( 'click', function ( event ) {
				var capButton = event.target.closest( '[data-yp-cap-offer-add]' );
				var button = event.target.closest( '[data-yp-box-offer-add]' );
				var path = 'cart/add-box';
				var payload = { key: button ? button.getAttribute( 'data-yp-box-offer-add' ) : '' };
				// "Match the caps?" offer (class-cap-stickers.php): color dots for that label line.
				if ( capButton ) {
					button = capButton;
					path = 'cart/add-caps';
					payload = { key: capButton.getAttribute( 'data-yp-cap-offer-add' ), mode: 'dot' };
				}
				if ( ! button ) {
					return;
				}
				button.disabled = true;
				button.textContent = 'Adding…';
				var headers = { 'Content-Type': 'application/json' };
				if ( yeffoprintCart.nonce ) {
					headers[ 'X-WP-Nonce' ] = yeffoprintCart.nonce;
				}
				fetch( yeffoprintCart.restUrl + path, {
					method: 'POST',
					headers: headers,
					body: JSON.stringify( payload )
				} )
					.then( function ( response ) {
						return response.ok ? response.json() : Promise.reject( new Error( 'add-box-failed' ) );
					} )
					.then( function ( data ) {
						setCount( data.cart_count );
						setDrawerHtml( data.drawer_html );
					} )
					.catch( function () {
						button.disabled = false;
						button.textContent = 'Try again';
					} );
			} );
		}

		document.addEventListener( 'yp:cart-updated', function ( event ) {
			var detail = event.detail || {};
			setCount( detail.count );
			setDrawerHtml( detail.drawerHtml );
			openDrawer( cartDrawer );
		} );
	}

	/* ---------- Splash screen ---------- */

	/**
	 * The markup only exists in the page when there's actually something
	 * to show (functions.php's wp_footer renderer) — this just opens it
	 * once per browser session and remembers a dismissal for the rest of
	 * that session, so returning to the homepage mid-session doesn't
	 * show it again. A new session (new tab/window, or the old one
	 * closed and reopened) sees it again — deliberate, not a bug: the
	 * kill switch for "stop showing this at all" is the Settings screen
	 * checkbox, not this.
	 */
	function initSplashScreen() {
		var splash = document.getElementById( 'yp-splash-drawer' );
		if ( ! splash ) {
			return;
		}

		var DISMISSED_KEY = 'ypSplashDismissed';

		try {
			if ( sessionStorage.getItem( DISMISSED_KEY ) ) {
				return;
			}
		} catch ( e ) {
			// Storage unavailable (private mode, blocked site data, etc.) —
			// falls through to showing the splash every visit rather than
			// never at all.
		}

		// One observer covers every way the drawer can close (the X
		// button, "Continue to the site," the backdrop, Escape) instead
		// of binding a dismiss handler to each trigger individually.
		new MutationObserver( function () {
			if ( 'false' === splash.dataset.open ) {
				try {
					sessionStorage.setItem( DISMISSED_KEY, '1' );
				} catch ( e ) {}
			}
		} ).observe( splash, { attributes: true, attributeFilter: [ 'data-open' ] } );

		openDrawer( splash );
	}

	/* ---------- Homepage promo rotator (2+ active banners) ---------- */

	/**
	 * Only present in the markup at all once render.php actually has 2+
	 * active banners to rotate (blocks/promo-banner/render.php) — a
	 * single active banner renders as a bare `.yp-promo` with no
	 * `.yp-promo-rotator` wrapper, so this is a no-op on that page and
	 * every other page site-wide. Auto-advances on a timer, pauses on
	 * hover/keyboard focus (a countdown a reader can't stop is a real
	 * accessibility problem, not a nicety), and skips the timer
	 * entirely under prefers-reduced-motion — manual dot navigation
	 * still works either way.
	 */
	function initPromoRotator() {
		var rotator = document.querySelector( '.yp-promo-rotator' );
		if ( ! rotator ) {
			return;
		}

		var slides = Array.prototype.slice.call( rotator.querySelectorAll( '.yp-promo--slide' ) );
		var dots = Array.prototype.slice.call( rotator.querySelectorAll( '.yp-promo-rotator__dot' ) );
		if ( slides.length < 2 ) {
			return;
		}

		var INTERVAL_MS = 7000;
		var reducedMotion = window.matchMedia && window.matchMedia( '(prefers-reduced-motion: reduce)' ).matches;
		var current = 0;
		var timer = null;

		function show( index ) {
			slides[ current ].classList.remove( 'is-active' );
			slides[ current ].setAttribute( 'aria-hidden', 'true' );
			if ( dots[ current ] ) {
				dots[ current ].classList.remove( 'is-active' );
			}

			current = index;

			slides[ current ].classList.add( 'is-active' );
			slides[ current ].removeAttribute( 'aria-hidden' );
			if ( dots[ current ] ) {
				dots[ current ].classList.add( 'is-active' );
			}
		}

		function start() {
			if ( reducedMotion || timer ) {
				return;
			}
			timer = window.setInterval( function () {
				show( ( current + 1 ) % slides.length );
			}, INTERVAL_MS );
		}

		function stop() {
			if ( timer ) {
				window.clearInterval( timer );
				timer = null;
			}
		}

		dots.forEach( function ( dot, index ) {
			dot.addEventListener( 'click', function () {
				if ( index === current ) {
					return;
				}
				show( index );
				// Restart the countdown fresh rather than letting a manual
				// pick get auto-advanced away moments later.
				stop();
				start();
			} );
		} );

		rotator.addEventListener( 'mouseenter', stop );
		rotator.addEventListener( 'mouseleave', start );
		rotator.addEventListener( 'focusin', stop );
		rotator.addEventListener( 'focusout', function ( event ) {
			if ( ! rotator.contains( event.relatedTarget ) ) {
				start();
			}
		} );

		start();
	}

	/* ---------- Work page title strip step chips (blocks/work-strip) ---------- */

	/**
	 * Each chip scrolls to that step of the page below: the Nth match of
	 * the strip's selector, or the first match whose text contains the
	 * chip's data-yp-ws-match keyword. Chips whose step isn't on the page
	 * (e.g. a template without color choices) are hidden.
	 */
	function initWorkStrip() {
		var nav = document.querySelector( '[data-yp-ws-jump]' );
		if ( ! nav ) {
			return;
		}
		var selector = nav.getAttribute( 'data-yp-ws-jump' );
		var targetFor = function ( chip ) {
			var list = Array.prototype.slice.call( document.querySelectorAll( selector ) ).filter( function ( el ) {
				return el.offsetParent !== null;
			} );
			var word = chip.getAttribute( 'data-yp-ws-match' );
			if ( word ) {
				word = word.toLowerCase();
				return list.filter( function ( el ) {
					return el.textContent.toLowerCase().indexOf( word ) !== -1;
				} )[ 0 ] || null;
			}
			return list[ parseInt( chip.getAttribute( 'data-yp-ws-step' ), 10 ) ] || null;
		};
		var chips = Array.prototype.slice.call( nav.querySelectorAll( '[data-yp-ws-step]' ) );
		var sync = function () {
			chips.forEach( function ( chip ) {
				chip.hidden = ! targetFor( chip );
			} );
		};
		chips.forEach( function ( chip ) {
			chip.addEventListener( 'click', function () {
				var target = targetFor( chip );
				if ( ! target ) {
					return;
				}
				var top = target.getBoundingClientRect().top + window.pageYOffset;
				var header = document.querySelector( 'header.wp-block-template-part' );
				var offset = header && /sticky|fixed/.test( getComputedStyle( header ).position ) ? header.offsetHeight : 0;
				var reduce = window.matchMedia && window.matchMedia( '(prefers-reduced-motion: reduce)' ).matches;
				window.scrollTo( { top: Math.max( 0, top - offset - 16 ), behavior: reduce ? 'auto' : 'smooth' } );
			} );
		} );
		// The designers fill in their steps after loading their settings.
		window.addEventListener( 'load', sync );
		setTimeout( sync, 2500 );
	}

	/* ---------- Homepage full-screen hero (patterns/home-hero.php) ---------- */

	function initHomeHero() {
		var hero = document.querySelector( '[data-yp-home-hero]' );
		if ( ! hero ) {
			return;
		}

		var slides = Array.prototype.slice.call( hero.querySelectorAll( '[data-yp-hh-slide]' ) );
		var tabs = Array.prototype.slice.call( hero.querySelectorAll( '[data-yp-hh-tab]' ) );
		if ( slides.length < 2 ) {
			return;
		}

		var INTERVAL_MS = 7000;
		var reducedMotion = window.matchMedia && window.matchMedia( '(prefers-reduced-motion: reduce)' ).matches;
		var current = 0;
		var timer = null;

		hero.style.setProperty( '--yp-hh-interval', INTERVAL_MS + 'ms' );

		function show( index ) {
			current = ( index + slides.length ) % slides.length;
			slides.forEach( function ( slide, i ) {
				var on = i === current;
				slide.classList.toggle( 'is-active', on );
				if ( on ) {
					slide.removeAttribute( 'aria-hidden' );
				} else {
					slide.setAttribute( 'aria-hidden', 'true' );
				}
			} );
			tabs.forEach( function ( tab, i ) {
				tab.classList.toggle( 'is-active', i === current );
				tab.classList.toggle( 'is-done', i < current );
				tab.setAttribute( 'aria-current', i === current ? 'true' : 'false' );
			} );
			// Restart the progress bar animation on the new tab.
			hero.classList.remove( 'is-playing' );
			void hero.offsetWidth;
			if ( timer ) {
				hero.classList.add( 'is-playing' );
			}
		}

		function stop() {
			if ( timer ) {
				window.clearInterval( timer );
				timer = null;
			}
			hero.classList.remove( 'is-playing' );
		}

		function start() {
			if ( reducedMotion || timer ) {
				return;
			}
			timer = window.setInterval( function () {
				show( current + 1 );
			}, INTERVAL_MS );
			hero.classList.remove( 'is-paused' );
			show( current );
		}

		function pick( index ) {
			stop();
			show( index );
			start();
		}

		tabs.forEach( function ( tab, i ) {
			tab.addEventListener( 'click', function () {
				pick( i );
			} );
		} );

		var prev = hero.querySelector( '[data-yp-hh-prev]' );
		var next = hero.querySelector( '[data-yp-hh-next]' );
		if ( prev ) {
			prev.addEventListener( 'click', function () {
				pick( current - 1 );
			} );
		}
		if ( next ) {
			next.addEventListener( 'click', function () {
				pick( current + 1 );
			} );
		}

		// Swipe on phones.
		var touchX = null;
		hero.addEventListener( 'touchstart', function ( e ) {
			touchX = e.touches[ 0 ].clientX;
		}, { passive: true } );
		hero.addEventListener( 'touchend', function ( e ) {
			if ( null === touchX ) {
				return;
			}
			var dx = e.changedTouches[ 0 ].clientX - touchX;
			touchX = null;
			if ( Math.abs( dx ) > 50 ) {
				pick( current + ( dx < 0 ? 1 : -1 ) );
			}
		}, { passive: true } );

		// Pause while the pointer or keyboard focus is on the copy, so a
		// reader isn't moved on mid-sentence.
		hero.addEventListener( 'focusin', stop );
		hero.addEventListener( 'focusout', function ( event ) {
			if ( ! hero.contains( event.relatedTarget ) ) {
				start();
			}
		} );
		document.addEventListener( 'visibilitychange', function () {
			if ( document.hidden ) {
				stop();
			} else {
				start();
			}
		} );

		show( 0 );
		start();
	}

	/* ---------- Mobile nav modal class ---------- */

	/**
	 * Mirror WordPress' has-modal-open onto a theme-owned class so our
	 * fullscreen-header CSS still applies if core's html class lags or
	 * is missing. Watches the Navigation block overlay for is-menu-open.
	 */
	function initMobileNavModalClass() {
		var containers = document.querySelectorAll(
			'.yp-header__nav .wp-block-navigation__responsive-container'
		);
		if ( ! containers.length || !( 'MutationObserver' in window ) ) {
			return;
		}

		function sync() {
			var open = false;
			for ( var i = 0; i < containers.length; i++ ) {
				if ( containers[ i ].classList.contains( 'is-menu-open' ) ) {
					open = true;
					break;
				}
			}
			document.documentElement.classList.toggle( 'yp-nav-modal-open', open );
		}

		var observer = new MutationObserver( sync );
		for ( var j = 0; j < containers.length; j++ ) {
			observer.observe( containers[ j ], {
				attributes: true,
				attributeFilter: [ 'class' ],
			} );
		}
		sync();
	}

	/**
	 * Review photos (functions.php yeffoprint_render_review_cards())
	 * open full-size in a <dialog> instead of leaving the page. Without
	 * <dialog> support the link just opens the image.
	 */
	function initReviewPhotos() {
		if ( typeof HTMLDialogElement === 'undefined' ) {
			return;
		}
		var dialog = null;

		document.addEventListener( 'click', function ( event ) {
			var link = event.target.closest && event.target.closest( '[data-yp-review-photo]' );
			if ( ! link ) {
				return;
			}
			event.preventDefault();

			if ( ! dialog ) {
				dialog = document.createElement( 'dialog' );
				dialog.className = 'yp-review-lightbox';
				dialog.innerHTML = '<img alt="" /><button type="button" class="yp-review-lightbox__close" aria-label="Close">&times;</button>';
				dialog.addEventListener( 'click', function ( e ) {
					if ( e.target === dialog || e.target.closest( '.yp-review-lightbox__close' ) ) {
						dialog.close();
					}
				} );
				document.body.appendChild( dialog );
			}

			var img = dialog.querySelector( 'img' );
			img.src = link.getAttribute( 'href' );
			img.alt = ( link.querySelector( 'img' ) || {} ).alt || '';
			dialog.showModal();
		} );
	}

	/**
	 * The rating button under a product title smooth-scrolls to the
	 * Customer Reviews section instead of jumping.
	 */
	function initRatingJump() {
		document.addEventListener( 'click', function ( event ) {
			var link = event.target.closest && event.target.closest( '[data-yp-rating-jump]' );
			var target = link && document.getElementById( 'reviews' );
			if ( ! target ) {
				return;
			}
			event.preventDefault();
			var reduce = window.matchMedia && window.matchMedia( '(prefers-reduced-motion: reduce)' ).matches;
			target.scrollIntoView( { behavior: reduce ? 'auto' : 'smooth', block: 'start' } );
		} );
	}

	document.addEventListener( 'DOMContentLoaded', function () {
		initRatingJump();
		initReviewPhotos();
		initHeaderScroll();
		initDrawers();
		initGalleryToolbar();
		initCartDrawer();
		initSplashScreen();
		initReferralCopy();
		initPromoRotator();
		initHomeHero();
		initWorkStrip();
		initMobileNavModalClass();
	} );
} )();
