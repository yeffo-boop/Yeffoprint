/**
 * The strength math for a label whose vial holds more than 1 mL
 * (direct request 2026-12-21, the 10mL Clinical label): the customer
 * types the strength of each mL and the label shows the whole vial too,
 * "250mg" -> "2,500 mg" with "250 mg/mL" under it.
 *
 * A template asks for it in its label-fields list (class-label-svg.php):
 * the field with `times` holds the strength per mL, and the shared
 * Strength field holds the total. A field with `amount` starts with the
 * same per-mL strength ("250 mg. Also contains...") and follows it.
 * Everything is written into the label's own values, so the cart, order
 * and print files need no math. PHP copy: YeffoPrint_Label_Svg::fill_own().
 *
 *   YPVialStrength.fields( schema )                 -> { per, total } or null
 *   YPVialStrength.typed( schema, values )          -> what belongs in the box
 *   YPVialStrength.apply( schema, values, '250mg' ) -> fills values, returns true when it could do the math
 */
( function () {
	'use strict';

	var UNITS = { mg: 'mg', mcg: 'mcg', '\u00b5g': 'mcg', ug: 'mcg', iu: 'IU', g: 'g', unit: 'units', units: 'units' };
	var PATTERN = /^([\d,]*\.?\d+)\s*(mg|mcg|\u00b5g|ug|iu|g|units?)\s*(?:(?:\/|per)\s*(\d*\.?\d*)\s*ml)?$/i;

	function format( number, unit ) {
		return Number( number.toPrecision( 12 ) ).toLocaleString( 'en-US', { maximumFractionDigits: 4 } ) + ' ' + unit;
	}

	function fields( schema ) {
		var per = schema.filter( function ( field ) { return field.times > 0; } )[ 0 ];
		var total = schema.filter( function ( field ) { return ! field.own && 'text' === field.type && /strength/i.test( field.label ); } )[ 0 ];
		return per && total ? { per: per, total: total } : null;
	}

	/** "250mg", "250 mg/mL" and "2500mg/10mL" all read as 250 mg in each mL. */
	function read( text, times ) {
		var m = PATTERN.exec( String( text || '' ).trim() );
		var amount = m ? parseFloat( m[ 1 ].replace( /,/g, '' ) ) / ( parseFloat( m[ 3 ] ) || 1 ) : 0;
		if ( ! amount ) {
			return null; // A blend or free wording: prints as typed.
		}
		var unit = UNITS[ m[ 2 ].toLowerCase() ];
		return { amount: format( amount, unit ), total: format( amount * times, unit ) };
	}

	function typed( schema, values ) {
		var pair = fields( schema );
		return String( values[ pair.per.id ] || '' ).replace( /\s*\/\s*ml$/i, '' ) || String( values[ pair.total.id ] || '' );
	}

	/** The amount a value opens with, up to its first full stop. */
	function lead( text ) {
		var end = String( text || '' ).indexOf( '. ' );
		return end > 0 ? text.slice( 0, end ) : '';
	}

	function apply( schema, values, text ) {
		var pair = fields( schema );
		var before = typed( schema, values );
		var math = read( text, pair.per.times );
		text = String( text || '' ).trim();
		values[ pair.per.id ] = math ? math.amount + '/mL' : '';
		values[ pair.total.id ] = math ? math.total : text;

		schema.forEach( function ( field ) {
			var value = String( values[ field.id ] || '' );
			var start = lead( value );
			// Only an amount we put there, never the customer's own words.
			if ( field.amount && start && ( start === before || start === lead( field.default ) ) ) {
				values[ field.id ] = ( math ? math.amount : text || lead( field.default ) ) + value.slice( start.length );
			}
		} );
		return !! math;
	}

	window.YPVialStrength = { fields: fields, typed: typed, apply: apply };
}() );
