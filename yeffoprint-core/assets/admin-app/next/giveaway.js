/**
 * Customers › Giveaway (#/giveaway): open or close the weekly YeffoVault
 * giveaway, set each week's case, see who entered and draw the winners.
 * Data: rest/admin/class-admin-giveaway-controller.php.
 */
( function () {
	'use strict';

	var YP = window.YPAdminApp;
	if ( ! YP || typeof yeffoprintAdminApp === 'undefined' || 'next' !== yeffoprintAdminApp.shell ) {
		return;
	}

	var esc = YP.escapeHtml;
	var escAttr = YP.escapeAttr;
	var base = yeffoprintAdminApp.restUrl + 'admin/giveaway';
	var mediaUrl = yeffoprintAdminApp.restUrl.replace( /yeffoprint-core\/v1\/?$/, '' ) + 'wp/v2/media';

	function post( path, body ) {
		return YP.request( base + path, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify( body || {} )
		} );
	}

	function plural( n, one, many ) {
		return Number( n ).toLocaleString() + ' ' + ( 1 === n ? one : many );
	}

	/** A spreadsheet runs a cell that starts with = + - or @, so those get a leading apostrophe. */
	function csvCell( value ) {
		var text = String( value );
		return '"' + ( /^[=+\-@\t\r]/.test( text ) ? "'" + text : text ).replace( /"/g, '""' ) + '"';
	}

	YP.views.giveaway = function ( viewEl ) {
		var data = null;

		function kpi( label, value, note ) {
			return '<div class="ypn-card ypn-kpi"><span class="ypn-kpi__label">' + label + '</span><span class="ypn-kpi__value">' + value + '</span><span class="ypn-kpi__note">' + note + '</span></div>';
		}

		function winnerHtml( r ) {
			var last = r.draws[ r.draws.length - 1 ];
			var passed = r.draws.filter( function ( d ) { return 'passed' === d.status; } ).map( function ( d ) { return d.name; } );
			var html = '';
			if ( last && 'passed' !== last.status ) {
				var open = 'claimed' !== last.status;
				var act = function ( action, label, primary ) {
					return '<button type="button" class="ypn-btn' + ( primary ? ' ypn-btn--primary' : '' ) + '" data-gw-winner="' + action + '" data-gw-round="' + r.number + '">' + label + '</button>';
				};
				html = '<p><b>' + esc( last.name ) + '</b> · ' + esc( last.email ) + '<br><small class="ypn-muted">Drawn from ' + plural( last.from, 'entry', 'entries' ) + '. ' +
					( 'drawn' === last.status ? 'Not emailed yet.' :
						'emailed' === last.status ? ( last.late ? 'Didn’t reply by ' : 'Emailed. Has until ' ) + esc( last.reply_by ) + ( last.late ? '.' : ' to send a shipping address.' ) :
						last.order ? 'Sent a shipping address. Order ' + esc( last.order.number ) + ': ' + esc( last.order.status ) + '.' : 'Claimed.' ) + '</small></p>' +
					'<div class="ypn-gw__acts">' +
						( 'drawn' === last.status ? act( 'email', 'Email winner', true ) : '' ) +
						( last.order ? ( last.order.ship ? '<a class="ypn-btn ypn-btn--primary" href="#/ship/' + last.order.id + '">Buy shipping label</a>' : '' ) + '<a class="ypn-btn" href="#/order/' + last.order.id + '">View order</a>' : '' ) +
						( open ? act( 'pass', 'Pick someone else', last.late ) : '' ) +
						( 'emailed' === last.status && ! last.late ? act( 'email', 'Send email again' ) : '' ) +
					'</div>' +
					( 'emailed' === last.status ? '<p class="ypn-muted ypn-gw__alt">Did they reply with an address instead? <a href="' + escAttr( last.claim_url ) + '" target="_blank" rel="noopener">Enter it for them</a>. Handing it over in person? <button type="button" class="ypn-more" data-gw-winner="claimed" data-gw-round="' + r.number + '">Mark claimed</button></p>' : '' );
			} else if ( 'closed' === r.state ) {
				html = '<div class="ypn-gw__acts"><button type="button" class="ypn-btn ypn-btn--primary" data-gw-draw="' + r.number + '"' + ( r.entries ? '' : ' disabled' ) + '>Draw a winner</button></div>';
			} else {
				html = '<p class="ypn-muted">You can draw after ' + esc( r.closes_on ) + '.</p>';
			}
			return html + ( passed.length ? '<p class="ypn-muted">Passed over: ' + esc( passed.join( ', ' ) ) + '</p>' : '' );
		}

		function roundCard( r ) {
			var pill = { open: [ 'grn', data.open ? 'Open now' : 'This week' ], upcoming: [ '', 'Upcoming' ], closed: [ 'yel', 'Closed' ] }[ r.state ];
			return '<section class="ypn-card"><h3 class="ypn-card__title">Week ' + r.number + ': ' + esc( r.name ) +
				' <span class="ypn-pill' + ( pill[ 0 ] ? ' ypn-pill--' + pill[ 0 ] : '' ) + '">' + pill[ 1 ] + '</span></h3>' +
				'<p>' + plural( r.entries, 'confirmed entry', 'confirmed entries' ) + '</p>' + winnerHtml( r ) + '</section>';
		}

		function field( r, i, key, label, type, extra ) {
			return '<label class="ypn-gw__f"><span>' + label + '</span><input type="' + type + '" data-gw-field="' + i + '.' + key + '" value="' + escAttr( r[ key ] ) + '"' + ( extra || '' ) + '></label>';
		}

		function photoField( r, i, key, noun ) {
			return '<div class="ypn-gw__photo">' + ( r[ key ] ? '<img src="' + escAttr( r[ key + '_url' ] ) + '" alt="">' : '<span class="ypn-muted">No ' + noun + '</span>' ) +
				'<label class="ypn-btn">' + ( r[ key ] ? 'Change ' : 'Add ' ) + noun + '<input type="file" accept="image/jpeg,image/png,image/webp" data-gw-photo="' + i + '" data-gw-key="' + key + '" hidden></label></div>';
		}

		function setupRow( r, i ) {
			return '<fieldset class="ypn-gw__set"><legend>Week ' + r.number + '</legend>' +
				'<div class="ypn-gw__photos">' + photoField( r, i, 'photo', 'photo' ) + ( r.photo ? photoField( r, i, 'photo2', '2nd photo' ) : '' ) + '</div>' +
				'<div class="ypn-gw__fields">' +
					field( r, i, 'name', 'YeffoVault…', 'text', ' maxlength="40"' ) +
					field( r, i, 'worth', 'Worth about ($)', 'number', ' min="1" step="1"' ) +
					field( r, i, 'start', 'First day', 'date' ) +
					field( r, i, 'end', 'Last day', 'date' ) +
					'<label class="ypn-gw__f ypn-gw__f--wide"><span>About it</span><input type="text" maxlength="200" data-gw-field="' + i + '.text" value="' + escAttr( r.text ) + '"></label>' +
				'</div></fieldset>';
		}

		function draw( d ) {
			data = d;
			if ( ! document.body.contains( viewEl ) ) {
				return;
			}
			viewEl.innerHTML =
				'<section class="ypn-card ypn-gw__top"><div><h3 class="ypn-card__title">' + ( d.open ? 'The giveaway page is open' : 'Only you can see the giveaway page' ) + '</h3>' +
					'<p class="ypn-muted">' + ( d.open ? 'Shoppers can enter during each week’s dates.' : ( d.missing.length ? 'Before you can open it: ' + esc( d.missing.join( ' ' ) ) : 'Everything it needs is filled in.' ) ) + '</p></div>' +
					'<div class="ypn-gw__acts"><a class="ypn-btn" href="' + escAttr( d.page_url + ( d.open ? '' : '?week=1' ) ) + '" target="_blank" rel="noopener">' + ( d.open ? 'View page' : 'Preview page' ) + '</a>' +
					'<button type="button" class="ypn-btn' + ( d.open ? '' : ' ypn-btn--primary' ) + '" data-gw-open' + ( ! d.open && d.missing.length ? ' disabled' : '' ) + '>' + ( d.open ? 'Close it' : 'Open the giveaway' ) + '</button></div></section>' +
				'<div class="ypn-kpis ypn-gw__kpis">' +
					kpi( 'Confirmed people', d.counts.confirmed.toLocaleString(), 'In at least one draw' ) +
					kpi( 'Waiting to confirm', d.counts.waiting.toLocaleString(), 'Haven’t tapped the email link' ) +
					kpi( 'Want launch news', d.counts.news.toLocaleString(), 'Asked to hear about YeffoVault' ) +
				'</div>' +
				'<div class="ypn-gw__rounds">' + d.rounds.map( roundCard ).join( '' ) + '</div>' +
				'<section class="ypn-card"><h3 class="ypn-card__title">Cases and dates</h3>' +
					'<p class="ypn-muted">Each week runs from midnight on the first day to 11:59 PM on the last, Pacific. These fill in the Official Rules, so leave them alone once people have entered.</p>' +
					'<form data-gw-setup>' + d.rounds.map( setupRow ).join( '' ) +
					'<label class="ypn-gw__f ypn-gw__coupon"><span>Thank-you coupon (optional)</span><input type="text" data-gw-coupon value="' + escAttr( d.coupon ) + '" placeholder="None"></label>' +
					'<p class="ypn-muted">Everyone who enters gets this code by email. Make it in <a href="#/coupons">Coupons</a> first.' + ( d.coupon_text ? ' Now: ' + esc( d.coupon_text ) + '.' : '' ) + '</p>' +
					'<button type="submit" class="ypn-btn ypn-btn--primary">Save</button></form></section>' +
				'<section class="ypn-card"><h3 class="ypn-card__title">Latest entries' + ( d.counts.confirmed ? ' <button type="button" class="ypn-more" data-gw-export>Download all</button>' : '' ) + '</h3>' +
					( d.entries.length ? '<div class="ypn-gw__scroll"><table class="ypn-table"><thead><tr><th>Name</th><th>Email</th><th>Weeks</th><th class="ypn-hide-phone">Entered</th><th></th></tr></thead><tbody>' +
						d.entries.map( function ( e ) {
							return '<tr><td>' + esc( e.name ) + '</td><td>' + esc( e.email ) + '</td><td>' +
								( e.removed ? '<span class="ypn-pill ypn-pill--red">Removed</span>' : e.weeks.length ? e.weeks.join( ', ' ) : '<span class="ypn-pill ypn-pill--yel">Waiting</span>' ) + '</td>' +
								'<td class="ypn-hide-phone">' + esc( new Date( e.at ).toLocaleString( 'en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' } ) ) + '</td>' +
								'<td><button type="button" class="ypn-more" data-gw-entry="' + e.id + '" data-gw-removed="' + ( e.removed ? '' : '1' ) + '">' + ( e.removed ? 'Put back' : 'Remove' ) + '</button></td></tr>';
						} ).join( '' ) + '</tbody></table></div>' : '<p class="ypn-muted">No entries yet.</p>' ) +
				'</section>' +
				( ! d.open && d.entries.length ? '<p><button type="button" class="ypn-more" data-gw-clear>Delete all entries and draws</button></p>' : '' );
		}

		/** Sends an action and redraws. Anything typed in the setup form is sent with Save only. */
		function run( button, promise ) {
			button.disabled = true;
			return promise.then( draw ).catch( function ( error ) {
				button.disabled = false;
				window.alert( error.message );
			} );
		}

		function readSetup() {
			var rounds = data.rounds.map( function ( r ) { return { photo: r.photo, photo2: r.photo2 }; } );
			viewEl.querySelectorAll( '[data-gw-field]' ).forEach( function ( input ) {
				var at = input.getAttribute( 'data-gw-field' ).split( '.' );
				rounds[ at[ 0 ] ][ at[ 1 ] ] = input.value;
			} );
			return { rounds: rounds, coupon: viewEl.querySelector( '[data-gw-coupon]' ).value };
		}

		viewEl.addEventListener( 'submit', function ( e ) {
			if ( e.target.hasAttribute( 'data-gw-setup' ) ) {
				e.preventDefault();
				run( e.target.querySelector( '[type="submit"]' ), post( '', readSetup() ) );
			}
		} );

		viewEl.addEventListener( 'change', function ( e ) {
			var i = e.target.getAttribute( 'data-gw-photo' );
			var file = e.target.files && e.target.files[ 0 ];
			if ( null === i || ! file ) {
				return;
			}
			var setup = readSetup();
			var words = e.target.closest( 'label' ).firstChild;
			var before = words.textContent;
			words.textContent = 'Uploading…';
			run( e.target, YP.request( mediaUrl, {
				method: 'POST',
				headers: {
					'Content-Type': file.type,
					// A plain name: header values must be ASCII, and the file's own name could give a secret case away.
					'Content-Disposition': 'attachment; filename="yeffovault-' + Date.now() + '.' + file.type.replace( 'image/', '' ).replace( 'jpeg', 'jpg' ) + '"'
				},
				body: file
			} ).then( function ( media ) {
				setup.rounds[ i ][ e.target.getAttribute( 'data-gw-key' ) ] = media.id;
				return post( '', setup );
			} ) ).then( function () {
				words.textContent = before; // Only still on the page when it failed.
			} );
		} );

		viewEl.addEventListener( 'click', function ( e ) {
			var t = e.target.closest( 'button' );
			if ( ! t || ! data ) {
				return;
			}
			var round = Number( t.getAttribute( 'data-gw-draw' ) || t.getAttribute( 'data-gw-round' ) || 0 );
			var name = round ? data.rounds[ round - 1 ].name : '';
			var action = t.getAttribute( 'data-gw-winner' );

			if ( t.hasAttribute( 'data-gw-open' ) ) {
				YP.confirmModal( data.open ? {
					title: 'Close the giveaway?',
					message: 'Shoppers won’t see the page or be able to enter. Entries are kept, and you can still draw winners.',
					confirmLabel: 'Close it',
					onConfirm: function () { run( t, post( '', { open: false } ) ); }
				} : {
					title: 'Open the giveaway?',
					message: 'Anyone with the link can see the page. Check the dates, cases and Official Rules on the preview first.',
					confirmLabel: 'Open it',
					onConfirm: function () { run( t, post( '', { open: true } ) ); }
				} );
			} else if ( t.hasAttribute( 'data-gw-draw' ) ) {
				run( t, post( '/draw', { round: round } ) );
			} else if ( 'email' === action ) {
				var winner = data.rounds[ round - 1 ].draws.slice( -1 )[ 0 ];
				YP.confirmModal( {
					title: 'Email the winner?',
					message: winner.name + ' (' + winner.email + ') will be told they won the YeffoVault ' + name + ' and get a link to enter their shipping address. That makes a free order you can buy a label for.',
					confirmLabel: 'Send email',
					onConfirm: function () { run( t, post( '/winner', { round: round, action: action } ) ); }
				} );
			} else if ( 'pass' === action ) {
				YP.confirmModal( {
					title: 'Pick someone else?',
					message: 'Do this only if the winner can’t win under the rules or didn’t reply in time. They aren’t emailed, and they’re left out of later draws.',
					confirmLabel: 'Pass on this winner',
					danger: true,
					onConfirm: function () { run( t, post( '/winner', { round: round, action: action } ) ); }
				} );
			} else if ( 'claimed' === action ) {
				YP.confirmModal( {
					title: 'Mark it claimed?',
					message: 'Use this when no shipping label is needed. No order is made, and their link stops working.',
					confirmLabel: 'Mark claimed',
					onConfirm: function () { run( t, post( '/winner', { round: round, action: action } ) ); }
				} );
			} else if ( action ) {
				run( t, post( '/winner', { round: round, action: action } ) );
			} else if ( t.hasAttribute( 'data-gw-entry' ) ) {
				run( t, post( '/entries/' + t.getAttribute( 'data-gw-entry' ), { removed: !! t.getAttribute( 'data-gw-removed' ) } ) );
			} else if ( t.hasAttribute( 'data-gw-export' ) ) {
				YP.request( base + '/export' ).then( function ( rows ) {
					var csv = [ [ 'Name', 'Email', 'Weeks', 'Wants launch news', 'Entered' ] ].concat( rows.map( function ( r ) {
						return [ r.name, r.email, r.weeks.join( ' ' ), r.news ? 'Yes' : 'No', r.at ];
					} ) ).map( function ( r ) { return r.map( csvCell ).join( ',' ); } ).join( '\r\n' );
					var a = document.createElement( 'a' );
					a.href = URL.createObjectURL( new Blob( [ '\ufeff' + csv ], { type: 'text/csv' } ) );
					a.download = 'giveaway-entries.csv';
					a.click();
					URL.revokeObjectURL( a.href );
				} ).catch( function ( error ) { window.alert( error.message ); } );
			} else if ( t.hasAttribute( 'data-gw-clear' ) ) {
				YP.confirmModal( {
					title: 'Delete all entries and draws?',
					message: 'Everyone’s names and emails are erased, and so are the winners. This can’t be undone. Download the list first if you still need it.',
					confirmLabel: 'Delete everything',
					danger: true,
					onConfirm: function () { run( t, post( '/clear' ) ); }
				} );
			}
		} );

		viewEl.innerHTML = '<p class="yp-field__hint">Loading&hellip;</p>';
		YP.request( base ).then( draw ).catch( function ( error ) {
			viewEl.innerHTML = '<p class="yp-form__error">Couldn’t load the giveaway: ' + esc( error.message ) + '</p>';
		} );
	};
}() );
