<?php
/**
 * Live shipping rates at checkout. Direct request: "Can we look into
 * charging customers live rates for shipping based on their address? ...
 * Can we automatically add an additional $1 to whatever the live rate is
 * to cover packing materials?" Then: "I'd like a toggle in my dashboard
 * to turn live rates on/off."
 *
 * Once the customer's address (at least a ZIP) is known, Shippo is asked
 * for real prices for the Settings › Shipping default package (or, with 3D
 * prints in the cart, the box class-print-parcel.php works out), and each
 * of the zone's own flat rates is repriced in place: USPS Ground
 * Advantage, UPS 2nd Day Air and International keep their rate ids and
 * instance ids, so everything keyed by those (3D print shipping prices in
 * class-print-shipping.php, add-on orders, reports) keeps working. Only
 * the cost changes, to the live price plus the packing add-on. Services
 * the zone has no flat rate for (USPS Priority Mail, UPS Ground) are
 * added as extra rates when ticked.
 *
 * Anything Shippo doesn't return in time leaves that flat rate as it was,
 * so a slow or failed quote never leaves a customer without a way to
 * check out. Free shipping and local pickup are left alone, unless free
 * shipping over the zone's minimum is switched off here.
 *
 * WooCommerce caches rates per package, so every change to these options
 * bumps the shipping transient version (same as class-local-pickup.php),
 * and quotes are cached per address for a few hours so a checkout
 * re-render doesn't call Shippo again.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Live_Shipping_Rates {

	public const ENABLED_OPTION   = 'yeffoprint_live_rates_enabled';
	public const MARKUP_OPTION    = 'yeffoprint_live_rates_markup';
	public const KEEP_FREE_OPTION = 'yeffoprint_live_rates_keep_free';
	public const SERVICES_OPTION  = 'yeffoprint_live_rates_services';

	/**
	 * On (default, owner's pick 2026-12-28): a cart whose 3D prints all have
	 * a weight pays the live price, and the prints' own shipping prices only
	 * stand in when Shippo gives none. Off: those prices stay the least a
	 * customer pays.
	 */
	public const PRINTS_OPTION = 'yeffoprint_live_rates_prints';

	/** Rate id prefix for services added on top of the zone's flat rates. */
	public const METHOD_ID = 'yp_live_rate';

	/** Shipping line meta: "Carrier Service" the live price was quoted from. */
	public const SERVICE_META = '_yp_live_service';

	/** Cheapest international rate from any carrier, rather than one Shippo service. */
	public const INTERNATIONAL = 'international';

	/**
	 * Direct request: "Can we allow international customers to choose the
	 * shipping option they want?" Ticked, international checkout lists each
	 * carrier service Shippo quotes (cheapest first) instead of one
	 * "International Shipping" option at the cheapest price.
	 */
	public const INTERNATIONAL_CHOICE = 'international_choice';

	/** Most international options shown, cheapest first. */
	private const INTERNATIONAL_CHOICE_LIMIT = 6;

	/** Rate id part for one international carrier service: yp_live_rate:intl_<token>. */
	private const INTERNATIONAL_RATE_PREFIX = 'intl_';

	/** Checkbox on Settings › Shipping › Live shipping rates; not a Shippo service. */
	private const EXTRA_SETTINGS = [
		self::INTERNATIONAL_CHOICE => 'Let international customers pick the carrier (UPS, FedEx, USPS…)',
	];

	private const DEFAULT_MARKUP = 1.0;

	/**
	 * Shippo servicelevel token => name shown at checkout, the words that
	 * find the zone's matching flat rate by its title, and the carrier's
	 * usual transit time, shown when Shippo gives no estimate (or live
	 * rates are off).
	 */
	public const SERVICES = [
		'usps_ground_advantage' => [ 'label' => 'USPS Ground Advantage', 'match' => 'ground advantage', 'days' => '2–5' ],
		'ups_second_day_air'    => [ 'label' => 'UPS 2nd Day Air', 'match' => '2nd day', 'days' => '2' ],
		'usps_priority'         => [ 'label' => 'USPS Priority Mail', 'match' => 'priority', 'days' => '1–3' ],
		'ups_ground'            => [ 'label' => 'UPS Ground', 'match' => 'ups ground', 'days' => '1–5' ],
		self::INTERNATIONAL     => [ 'label' => 'Cheapest international option', 'match' => 'international', 'days' => '6–15' ],
	];

	private const DEFAULT_SERVICES = [ 'usps_ground_advantage', 'ups_second_day_air', 'usps_priority', self::INTERNATIONAL, self::INTERNATIONAL_CHOICE ];

	/** Short, so checkout never hangs on Shippo: past this the flat rates show instead. */
	private const TIMEOUT = 5;

	private const CACHE_TTL         = 6 * HOUR_IN_SECONDS;
	private const FAILURE_CACHE_TTL = 5 * MINUTE_IN_SECONDS;

	public function __construct() {
		// Before class-print-shipping.php (90), so a 3D print's own price
		// still wins when it's higher than the live rate, and before local
		// pickup (100) and add-on orders (110).
		add_filter( 'woocommerce_package_rates', [ $this, 'apply_live_rates' ], 80, 2 );

		// Direct request: "Can checkout show delivery time estimates?" Last,
		// so it also covers rates other filters add or reprice. The Checkout
		// block shows a rate's delivery_time under its name.
		add_filter( 'woocommerce_package_rates', [ $this, 'add_delivery_times' ], 120, 2 );

		foreach ( [ self::ENABLED_OPTION, self::MARKUP_OPTION, self::KEEP_FREE_OPTION, self::SERVICES_OPTION, self::PRINTS_OPTION ] as $option ) {
			add_action( 'add_option_' . $option, [ YeffoPrint_Local_Pickup::class, 'bust_rate_cache' ] );
			add_action( 'update_option_' . $option, [ YeffoPrint_Local_Pickup::class, 'bust_rate_cache' ] );
		}
	}

	public static function is_enabled(): bool {
		return (bool) get_option( self::ENABLED_OPTION, false );
	}

	public static function markup(): float {
		return max( 0.0, (float) get_option( self::MARKUP_OPTION, self::DEFAULT_MARKUP ) );
	}

	public static function keep_free_shipping(): bool {
		return (bool) get_option( self::KEEP_FREE_OPTION, true );
	}

	public static function prints_pay_live(): bool {
		return self::is_enabled() && (bool) get_option( self::PRINTS_OPTION, true );
	}

	/** Whether this cart's prints keep their own shipping prices as the least it pays. */
	private static function keeps_print_prices( array $package ): bool {
		return ! empty( $package[ YeffoPrint_Print_Shipping::PACKAGE_KEY ] )
			&& ! ( self::prints_pay_live() && YeffoPrint_Print_Parcel::cart_is_measured( (array) $package['contents'] ) );
	}

	/** @return string[] Every key the services checkboxes can hold. */
	private static function service_keys(): array {
		return array_merge( array_keys( self::SERVICES ), array_keys( self::EXTRA_SETTINGS ) );
	}

	/** @return string[] Ticked service keys from SERVICES (plus INTERNATIONAL_CHOICE). */
	public static function services(): array {
		$saved = get_option( self::SERVICES_OPTION, null );
		if ( ! is_array( $saved ) ) {
			return self::DEFAULT_SERVICES;
		}
		// Saved before the international choice box existed: on, as asked.
		if ( in_array( self::INTERNATIONAL, $saved, true ) && ! get_option( self::SERVICES_OPTION . '_choice_seen' ) ) {
			$saved[] = self::INTERNATIONAL_CHOICE;
		}
		return array_values( array_intersect( self::service_keys(), $saved ) );
	}

	public static function international_choice(): bool {
		$services = self::services();
		return in_array( self::INTERNATIONAL, $services, true ) && in_array( self::INTERNATIONAL_CHOICE, $services, true );
	}

	/** Settings screen payload. */
	public static function settings(): array {
		return [
			'enabled'    => self::is_enabled(),
			'markup'     => self::markup(),
			'keep_free'  => self::keep_free_shipping(),
			'prints'     => (bool) get_option( self::PRINTS_OPTION, true ),
			'services'   => self::services(),
			'all'        => array_merge(
				array_map( static fn( string $key, array $service ): array => [ 'key' => $key, 'label' => $service['label'] ], array_keys( self::SERVICES ), self::SERVICES ),
				array_map( static fn( string $key, string $label ): array => [ 'key' => $key, 'label' => $label ], array_keys( self::EXTRA_SETTINGS ), self::EXTRA_SETTINGS )
			),
			'configured' => YeffoPrint_Shippo_Settings::is_configured(),
		];
	}

	/** Int, not bool: update_option( key, false ) never creates a missing row, and keep_free defaults to on. */
	public static function save( array $params ): void {
		update_option( self::ENABLED_OPTION, (int) ! empty( $params['enabled'] ) );
		update_option( self::MARKUP_OPTION, round( max( 0.0, (float) ( $params['markup'] ?? self::DEFAULT_MARKUP ) ), 2 ) );
		update_option( self::KEEP_FREE_OPTION, (int) ! empty( $params['keep_free'] ) );
		update_option( self::PRINTS_OPTION, (int) ! empty( $params['prints'] ) );
		update_option( self::SERVICES_OPTION, array_values( array_intersect( self::service_keys(), array_map( 'strval', (array) ( $params['services'] ?? [] ) ) ) ) );
		update_option( self::SERVICES_OPTION . '_choice_seen', 1 );
	}

	/**
	 * @param \WC_Shipping_Rate[] $rates
	 * @return \WC_Shipping_Rate[]
	 */
	public function apply_live_rates( array $rates, array $package ): array {
		if ( ! self::is_enabled() || ! YeffoPrint_Shippo_Settings::is_configured() || empty( $package['contents'] ) ) {
			return $rates;
		}

		$destination = (array) ( $package['destination'] ?? [] );
		$country     = strtoupper( (string) ( $destination['country'] ?? '' ) );
		$postcode    = trim( (string) ( $destination['postcode'] ?? '' ) );
		$domestic    = YeffoPrint_Shippo_Settings::domestic_country() === $country;

		// No quote is possible yet; the flat rates show until the ZIP is in.
		if ( '' === $country || ( $domestic && '' === $postcode ) ) {
			return $rates;
		}

		if ( ! self::keep_free_shipping() ) {
			foreach ( $rates as $id => $rate ) {
				if ( 'free_shipping' === $rate->get_method_id() ) {
					unset( $rates[ $id ] );
				}
			}
		}

		$quotes = self::quotes( $destination, $domestic, (float) ( $package['contents_cost'] ?? 0 ), YeffoPrint_Print_Parcel::for_cart( (array) $package['contents'] ) );
		if ( null === $quotes ) {
			return $rates;
		}

		$services = self::services();
		$markup   = self::markup();
		$repriced = [];
		$floors   = self::keeps_print_prices( $package );

		foreach ( $rates as $id => $rate ) {
			if ( 'flat_rate' !== $rate->get_method_id() ) {
				continue;
			}

			$key = $domestic ? self::service_for_label( $rate->get_label() ) : self::INTERNATIONAL;
			if ( null === $key || ( ! $domestic && ! in_array( self::INTERNATIONAL, $services, true ) ) ) {
				continue;
			}

			if ( $domestic && ! in_array( $key, $services, true ) ) {
				unset( $rates[ $id ] );
				continue;
			}

			// One option per carrier service instead of the cheapest one.
			// Not for carts with a 3D print priced per shipping option: that
			// price is keyed by this flat rate, so it stays the only option.
			$choices = $domestic ? [] : (array) ( $quotes[ self::INTERNATIONAL_RATE_PREFIX ] ?? [] );
			if ( $choices && self::international_choice() && ! $floors ) {
				unset( $rates[ $id ] );
				foreach ( $choices as $token => $choice ) {
					$option = new WC_Shipping_Rate( self::METHOD_ID . ':' . self::INTERNATIONAL_RATE_PREFIX . $token, $choice['service'], 0, [], self::METHOD_ID );
					self::reprice( $option, $choice, $markup, $package );
					$rates[ $option->get_id() ] = $option;
				}
				continue;
			}

			$repriced[] = $key;
			if ( isset( $quotes[ $key ] ) ) {
				self::reprice( $rate, $quotes[ $key ], $markup, $package );
			}
		}

		// Extra services the zone has no flat rate for. Not for carts with a
		// 3D print priced per shipping option: those prices only cover the
		// zone's own options.
		if ( $domestic && ! $floors ) {
			foreach ( $services as $key ) {
				if ( self::INTERNATIONAL === $key || in_array( $key, $repriced, true ) || ! isset( $quotes[ $key ] ) ) {
					continue;
				}
				$rate = new WC_Shipping_Rate( self::METHOD_ID . ':' . $key, self::SERVICES[ $key ]['label'], 0, [], self::METHOD_ID );
				self::reprice( $rate, $quotes[ $key ], $markup, $package );
				$rates[ $rate->get_id() ] = $rate;
			}
		}

		uasort( $rates, static fn( $a, $b ) => (float) $a->get_cost() <=> (float) $b->get_cost() );

		return $rates;
	}

	/**
	 * The pay page's shipping options (class-order-pay-address.php) at live
	 * prices. Direct request: "Pay links I send should let them choose
	 * shipping with live rates". Same rules as apply_live_rates(): saved
	 * options are repriced, unticked services go, extra services and
	 * international carriers are added, a print's own prices hold when they
	 * should, and anything Shippo doesn't quote keeps its saved price.
	 *
	 * @param array<int, array{key:string, label:string, amount:float, region:string}> $options
	 * @param array $address WooCommerce field names: address_1, city, state, postcode, country.
	 * @param array $parcel  YeffoPrint_Print_Parcel::for_order().
	 * @return array<int, array{key:string, label:string, amount:float, region:string, eta:string, live?:float, service?:string}>
	 */
	public static function for_order( \WC_Order $order, array $options, array $address, array $parcel ): array {
		$country  = strtoupper( (string) ( $address['country'] ?? '' ) );
		$domestic = YeffoPrint_Shippo_Settings::domestic_country() === $country;
		$options  = array_values( array_filter( $options, static fn( array $option ): bool => YeffoPrint_Shippo_Settings::option_ships_to( $option, $country ) ) );
		$prices   = YeffoPrint_Print_Shipping::order_shipping( $order );
		$live     = self::is_enabled() && YeffoPrint_Shippo_Settings::is_configured();
		$on_live  = self::prints_pay_live() && YeffoPrint_Print_Parcel::order_is_measured( $order );
		$quotes   = null;

		if ( $live && '' !== $country && ( ! $domestic || '' !== (string) ( $address['postcode'] ?? '' ) ) ) {
			$quotes = self::quotes( $address, $domestic, (float) $order->get_subtotal() - (float) $order->get_discount_total(), $parcel );
		}

		$services = self::services();
		$only_own = $prices && ! $on_live;
		$out      = [];
		$seen     = [];
		$quoted   = static fn( array $option, array $quote ): array => array_merge( $option, [
			'amount'  => round( $quote['amount'] + self::markup(), 2 ),
			'live'    => round( (float) $quote['amount'], 2 ),
			'service' => (string) ( $quote['service'] ?? '' ),
			'days'    => (string) ( $quote['days'] ?: '' ),
		] );

		foreach ( $options as $option ) {
			$free = 'free' === $option['key'];
			$intl = ! $domestic && 'international' === $option['region'];
			$key  = $free ? 'usps_ground_advantage' : ( $intl ? self::INTERNATIONAL : self::service_for_label( $option['label'] ) );

			if ( null !== $quotes && ! $free && null !== $key ) {
				if ( $domestic && ! in_array( $key, $services, true ) ) {
					continue;
				}
				if ( $intl && in_array( self::INTERNATIONAL, $services, true ) ) {
					// Every saved international option stands for the same live price.
					if ( isset( $seen[ $key ] ) && isset( $quotes[ $key ] ) ) {
						continue;
					}
					$choices = (array) ( $quotes[ self::INTERNATIONAL_RATE_PREFIX ] ?? [] );
					if ( $choices && self::international_choice() && ! $only_own ) {
						foreach ( $choices as $token => $choice ) {
							$out[] = $quoted( [ 'key' => 'live_' . self::INTERNATIONAL_RATE_PREFIX . $token, 'label' => $choice['service'], 'region' => 'international' ], $choice );
						}
						$seen[ $key ] = true;
						continue;
					}
				}
				if ( isset( $quotes[ $key ] ) && ( $domestic || ( $intl && in_array( self::INTERNATIONAL, $services, true ) ) ) ) {
					$option = $quoted( $option, $quotes[ $key ] );
				}
				$seen[ $key ] = true;
			}

			if ( $prices && ! $free && ! ( $on_live && isset( $option['live'] ) ) ) {
				$option['amount'] = max( (float) $option['amount'], YeffoPrint_Print_Shipping::floor_for_option( $prices, $option ) );
			}
			$option['days'] = ( $option['days'] ?? '' ) ?: (string) ( self::SERVICES[ $key ]['days'] ?? '' );
			$out[]          = $option;
		}

		if ( $domestic && null !== $quotes && ! $only_own ) {
			foreach ( $services as $key ) {
				if ( isset( self::SERVICES[ $key ], $quotes[ $key ] ) && self::INTERNATIONAL !== $key && ! isset( $seen[ $key ] ) ) {
					$out[] = $quoted( [ 'key' => 'live_' . $key, 'label' => self::SERVICES[ $key ]['label'], 'region' => 'domestic' ], $quotes[ $key ] );
				}
			}
		}

		foreach ( $out as &$option ) {
			$days          = $option['days'] ?: ( 'international' === $option['region'] ? self::SERVICES[ self::INTERNATIONAL ]['days'] : '' );
			$option['eta'] = '' !== $days ? self::delivery_text( $days, [] ) : '';
			unset( $option['days'] );
		}
		unset( $option );

		if ( null !== $quotes ) {
			usort( $out, static fn( array $a, array $b ): int => $a['amount'] <=> $b['amount'] );
		}
		return $out;
	}

	/** @param array{amount:float, days:?int, service?:string} $quote */
	private static function reprice( WC_Shipping_Rate $rate, array $quote, float $markup, array $package ): void {
		$rate->set_cost( (string) round( $quote['amount'] + $markup, 2 ) );
		$rate->set_taxes( [] );
		$rate->add_meta_data( '_yp_live_rate', (string) round( $quote['amount'], 2 ) );
		// The carrier service the price came from, so the admin Ship screen
		// can pre-select it. International checkout only says "International
		// Shipping", which names no carrier.
		if ( ! empty( $quote['service'] ) ) {
			$rate->add_meta_data( self::SERVICE_META, $quote['service'] );
		}
		if ( $quote['days'] ) {
			$rate->set_delivery_time( self::delivery_text( (string) $quote['days'], $package ) );
		} elseif ( 0 === strpos( $rate->get_id(), self::METHOD_ID . ':' . self::INTERNATIONAL_RATE_PREFIX ) ) {
			$rate->set_delivery_time( self::delivery_text( self::SERVICES[ self::INTERNATIONAL ]['days'], $package ) );
		}
	}

	/**
	 * Direct request: "Make sure to somehow indicate that those dates are
	 * after labels are produced, not from the date of order."
	 */
	private static function delivery_text( string $days, array $package ): string {
		// With live production time on, real dates that already include it.
		$arrival = YeffoPrint_Production_Time::arrival_text( $package, $days );
		if ( null !== $arrival ) {
			return $arrival;
		}

		return '1' === $days
			/* translators: shown under a shipping option at checkout */
			? __( 'Arrives 1 business day after your order is made and shipped', 'yeffoprint-core' )
			/* translators: %s: number or range of business days, e.g. 2–5 */
			: sprintf( __( 'Arrives %s business days after your order is made and shipped', 'yeffoprint-core' ), $days );
	}

	/**
	 * Fills in the usual transit time on every shipping option that has
	 * none yet: live rates with a Shippo estimate already carry their own
	 * (reprice()). Free shipping goes out by USPS Ground Advantage. Local
	 * pickup and add-on orders' "ships with" rate get nothing.
	 *
	 * @param \WC_Shipping_Rate[] $rates
	 * @return \WC_Shipping_Rate[]
	 */
	public function add_delivery_times( array $rates, array $package ): array {
		foreach ( $rates as $rate ) {
			if ( '' !== (string) $rate->get_delivery_time() ) {
				continue;
			}

			$method = $rate->get_method_id();
			if ( 'free_shipping' === $method ) {
				$key = 'usps_ground_advantage';
			} elseif ( self::METHOD_ID === $method ) {
				$key = substr( $rate->get_id(), strlen( self::METHOD_ID ) + 1 );
			} elseif ( 'flat_rate' === $method ) {
				$key = false !== stripos( $rate->get_label(), 'international' ) ? self::INTERNATIONAL : self::service_for_label( $rate->get_label() );
			} else {
				continue;
			}

			if ( isset( self::SERVICES[ $key ] ) ) {
				$rate->set_delivery_time( self::delivery_text( self::SERVICES[ $key ]['days'], $package ) );
			}
		}

		return $rates;
	}

	/** The SERVICES key a zone flat rate stands for, from its title, or null for one live rates don't touch. */
	public static function service_for_label( string $label ): ?string {
		$label = strtolower( $label );
		foreach ( self::SERVICES as $key => $service ) {
			if ( self::INTERNATIONAL !== $key && false !== strpos( $label, $service['match'] ) ) {
				return $key;
			}
		}
		return null;
	}

	/**
	 * Live price per SERVICES key for one address, from cache when it's
	 * there. Null when Shippo couldn't be reached (also cached briefly, so
	 * a Shippo outage doesn't slow every checkout render down).
	 *
	 * @return array<string, array{amount:float, days:?int}>|null
	 */
	private static function quotes( array $destination, bool $domestic, float $value, array $parcel ): ?array {
		$address = [
			'street1' => (string) ( $destination['address_1'] ?? $destination['address'] ?? '' ),
			'street2' => (string) ( $destination['address_2'] ?? '' ),
			'city'    => (string) ( $destination['city'] ?? '' ),
			'state'   => (string) ( $destination['state'] ?? '' ),
			'zip'     => (string) ( $destination['postcode'] ?? '' ),
			'country' => strtoupper( (string) ( $destination['country'] ?? '' ) ),
		];

		$customs = null;
		if ( ! $domestic ) {
			$customs = YeffoPrint_Shippo_Settings::get_customs_defaults() + [ 'value' => max( 1.0, $value ), 'currency' => get_woocommerce_currency() ];
		}

		// Domestic prices only depend on the ZIP, so the street isn't part of
		// the key; international ones get the full address.
		$cache_address = $domestic ? [ $address['country'], $address['zip'] ] : $address;
		$cache_key     = 'yp_live_rates_v4_' . md5( wp_json_encode( [ $cache_address, $parcel, $domestic ? null : round( $value ) ] ) );

		$cached = get_transient( $cache_key );
		if ( is_array( $cached ) ) {
			return $cached['ok'] ? $cached['quotes'] : null;
		}

		$client = new YeffoPrint_Shippo_Client( YeffoPrint_Shippo_Settings::get_api_key(), self::TIMEOUT );
		$result = $client->get_rates( $address, $parcel, $customs );

		if ( is_wp_error( $result ) ) {
			set_transient( $cache_key, [ 'ok' => false ], self::FAILURE_CACHE_TTL );
			return null;
		}

		$quotes  = [];
		$choices = [];
		foreach ( $result['rates'] as $rate ) {
			if ( 'USD' !== strtoupper( $rate['currency'] ) || $rate['amount'] <= 0 ) {
				continue;
			}
			if ( ! $domestic ) {
				$name  = self::service_name( $rate );
				$token = sanitize_key( $rate['service_token'] ?: $name );
				if ( '' !== $token && ( ! isset( $choices[ $token ] ) || $rate['amount'] < $choices[ $token ]['amount'] ) ) {
					// Carriers' own transit estimate, so faster services show it.
					$choices[ $token ] = [ 'amount' => $rate['amount'], 'days' => $rate['days'] ?: null, 'service' => $name ];
				}
			}
			$key = $domestic ? $rate['service_token'] : self::INTERNATIONAL;
			if ( isset( self::SERVICES[ $key ] ) && ( ! isset( $quotes[ $key ] ) || $rate['amount'] < $quotes[ $key ]['amount'] ) ) {
				// Carriers' international estimates leave out customs, so those keep the usual range.
				$quotes[ $key ] = [
					'amount'  => $rate['amount'],
					'days'    => $domestic ? ( $rate['days'] ?: null ) : null,
					'service' => self::service_name( $rate ),
				];
			}
		}

		if ( $choices ) {
			uasort( $choices, static fn( $a, $b ) => $a['amount'] <=> $b['amount'] );
			$quotes[ self::INTERNATIONAL_RATE_PREFIX ] = array_slice( $choices, 0, self::INTERNATIONAL_CHOICE_LIMIT, true );
		}

		set_transient( $cache_key, [ 'ok' => true, 'quotes' => $quotes ], self::CACHE_TTL );

		return $quotes;
	}

	/** "UPS Worldwide Expedited": carrier plus service, without saying the carrier twice. */
	private static function service_name( array $rate ): string {
		$carrier = trim( (string) $rate['carrier_label'] );
		$service = trim( (string) $rate['service'] );
		if ( '' !== $carrier && 0 === stripos( $service, $carrier ) ) {
			return $service;
		}
		return trim( $carrier . ' ' . $service );
	}
}
