( function () {
	const day = 86400;
	document.querySelectorAll( '.yr-plan' ).forEach( form => {
		const data = form.dataset;
		const format = time => new Date( time * 1000 ).toLocaleDateString( undefined, {
			timeZone: /^[+-]/.test( data.zone ) ? undefined : data.zone, month: 'short', day: 'numeric', year: 'numeric'
		} );
		function preview() {
			const weekly = form.elements.weekly.valueAsNumber;
			const days = weekly ? Math.ceil( 7 * data.qty / weekly ) : Number( data.interval );
			const lead = Number( form.elements.lead.value ) || Number( data.auto );
			const target = Number( weekly ? data.delivered : data.start ) + days * day;
			const due = Math.max( Number( data.delivered ), target - lead * day );
			const now = Date.now() / 1000;
			let text = 'Reminder ' + ( due <= now ? 'due now' : 'on ' + format( due ) ) +
				( weekly ? ' · Estimated to run out ' : ' · Usual reorder around ' ) + format( target );
			if ( target < now - 30 * day ) text = 'This estimate is over a month old. Messages will wait for your next purchase.';
			const reason = weekly ? 'Based on your weekly usage, you may be running low.' :
				'Your recent orders suggest you restock about every ' + days + ' days.';
			form.querySelector( '[data-yr-preview]' ).textContent = 'Hi from YeffoBot! ' + reason +
				' Is it time to reorder your labels from order #' + data.number + '?';
			form.querySelector( 'output' ).textContent = form.elements.weekly.validity.valid ? text : 'Enter your weekly usage.';
		}
		form.addEventListener( 'input', preview );
		preview();
	} );
	function reveal() {
		const plan = document.getElementById( location.hash.slice( 1 ) );
		if ( plan && plan.matches( '.yr-plan' ) ) plan.querySelector( 'details' ).open = true;
	}
	window.addEventListener( 'hashchange', reveal );
	reveal();
} )();
