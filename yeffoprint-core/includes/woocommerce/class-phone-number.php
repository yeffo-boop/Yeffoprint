<?php
/**
 * Checks a phone number against its country's rules and writes it the way
 * carriers read it: +447911123456 abroad, 503-555-0123 in the US.
 *
 * Direct report: a UK order's label wouldn't buy because the customer had
 * typed the number the way it's dialed at home, with no country code.
 * The country comes from the address the number belongs to, so customers
 * can keep typing it that way.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Phone_Number {

	/** @var array<string,array{0:string,1:string,2:string,3:string,4:string}>|null */
	private static ?array $rules = null;

	/** The tidy number, or null when it can't be a real one. A number starting with + or 00 may belong to any country. */
	public static function format( string $phone, string $country ): ?string {
		// An extension can't go on a label.
		$phone   = (string) preg_replace( '/\s*(?:;?ext\.?=?|extension|x|#)\s*\d{1,6}\s*$/i', '', trim( $phone ) );
		$digits  = (string) preg_replace( '/\D+/', '', $phone );
		$country = strtoupper( $country ) ?: 'US';
		$rules   = self::rules();
		$rule    = $rules[ $country ] ?? null;

		// Letters mean something other than a number was typed.
		if ( '' === $digits || preg_match( '/\p{L}/u', $phone ) || preg_match( '/^(\d)\1+$/', $digits ) ) {
			return null;
		}

		if ( preg_match( '/^[\s(]*\+/', $phone ) ) {
			$abroad = self::with_code( $digits, $country );
			if ( null !== $abroad ) {
				return $abroad;
			}
			// A + with no country code after it (+7951… in the UK) is read as
			// a home number, but a home code with wrong digits is just wrong.
			if ( $rule && 0 === strpos( $digits, $rule[0] ) ) {
				return null;
			}
		} else {
			$dialed_abroad = '(?:00' . ( $rule && '' !== $rule[4] ? '|' . $rule[4] : '' ) . ')';
			if ( preg_match( '/^' . $dialed_abroad . '(\d+)$/', $digits, $match ) ) {
				$abroad = self::with_code( (string) end( $match ), $country );
				if ( null !== $abroad ) {
					return $abroad;
				}
			}
		}

		if ( ! $rule ) {
			// A few tiny territories have no rules: only check the length.
			return strlen( $digits ) >= 5 && strlen( $digits ) <= 15 ? $digits : null;
		}

		$national  = self::national( $digits, $rule );
		$code_less = 0 === strpos( $digits, $rule[0] ) ? self::with_code( $digits, $country ) : null;

		// Twelve digits or more that open with the country's own code are the
		// code without its +, even where numbers may be that long (Germany).
		if ( null === $national || ( null !== $code_less && strlen( $digits ) >= 12 ) ) {
			return $code_less;
		}
		return self::write( $rule[0], $national, $country );
	}

	/** What to send a carrier: the tidy number, or what's on file when it can't be read. */
	public static function for_label( string $phone, string $country ): string {
		return self::format( $phone, $country ) ?? $phone;
	}

	/** Tells the customer what to fix. $which: "shipping", "billing" or "". */
	public static function error_message( string $country, string $which = '' ): string {
		$name = html_entity_decode( (string) ( WC()->countries->get_countries()[ strtoupper( $country ) ] ?? '' ) );

		if ( 'shipping' === $which ) {
			$start = __( 'The shipping phone', 'yeffoprint-core' );
		} elseif ( 'billing' === $which ) {
			$start = __( 'The billing phone', 'yeffoprint-core' );
		} else {
			$start = __( 'This', 'yeffoprint-core' );
		}

		return '' !== $name
			/* translators: 1: "The shipping phone", 2: country name */
			? sprintf( __( '%1$s doesn’t look like a complete %2$s phone number. If it’s from another country, start with + and the country code.', 'yeffoprint-core' ), $start, $name )
			/* translators: %s: "The shipping phone" */
			: sprintf( __( '%s doesn’t look like a complete phone number.', 'yeffoprint-core' ), $start );
	}

	/** Digits that open with a country code. */
	private static function with_code( string $digits, string $country ): ?string {
		$rules = self::rules();
		// Several countries can share a code: try the address's own first.
		if ( isset( $rules[ $country ] ) ) {
			$rules = [ $country => $rules[ $country ] ] + $rules;
		}
		foreach ( $rules as $rule ) {
			if ( 0 !== strpos( $digits, $rule[0] ) ) {
				continue;
			}
			$national = self::national( substr( $digits, strlen( $rule[0] ) ), $rule );
			if ( null !== $national ) {
				return self::write( $rule[0], $national, $country );
			}
		}
		return null;
	}

	/** The number without the digits only dialed inside the country, or null when it doesn't fit. */
	private static function national( string $digits, array $rule ): ?string {
		[ $code, $pattern, $prefix, $rewrite ] = $rule;

		$fits = static function ( string $number ) use ( $code, $pattern ): bool {
			// Google's US pattern lets an exchange start with 0 or 1, which none does.
			return (bool) preg_match( '/^(?:' . $pattern . ')$/', $number )
				&& ( '1' !== $code || preg_match( '/^[2-9]\d{2}[2-9]\d{6}$/', $number ) );
		};

		if ( '' !== $prefix && preg_match( '/^(?:' . $prefix . ')/', $digits, $match ) && '' !== $match[0] ) {
			$groups = count( $match ) - 1;
			$short  = '' !== $rewrite && $groups > 0 && '' !== $match[ $groups ]
				? (string) preg_replace( '/^(?:' . $prefix . ')/', $rewrite, $digits )
				: substr( $digits, strlen( $match[0] ) );
			if ( $fits( $short ) ) {
				return $short;
			}
		}

		return $fits( $digits ) ? $digits : null;
	}

	private static function write( string $code, string $national, string $country ): string {
		return '1' === $code && 'US' === $country
			? substr( $national, 0, 3 ) . '-' . substr( $national, 3, 3 ) . '-' . substr( $national, 6 )
			: '+' . $code . $national;
	}

	private static function rules(): array {
		if ( null === self::$rules ) {
			self::$rules = require dirname( __DIR__ ) . '/data/phone-rules.php';
		}
		return self::$rules;
	}
}
