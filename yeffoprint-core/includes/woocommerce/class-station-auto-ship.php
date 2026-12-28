<?php
/**
 * Auto-bought shipping labels for the station app's Pack screen (direct
 * request 2026-12-16: "I would need this to handle the packing
 * verification and then once an order is all verified, the label is
 * purchased automatically and printed").
 *
 * Two steps, both on a box the Pack screen marked done with nothing short
 * (class-admin-pack-controller.php):
 * - quote(): rates the box with the default package (the prints' own box
 *   when it holds 3D prints, class-print-parcel.php), picks the rate the
 *   Ship screen would pre-select (the carrier service saved by live
 *   checkout rates, else the best match for the checkout shipping
 *   method, else the cheapest) and says why it must not be bought
 *   automatically, if it mustn't. Rating is free on Shippo's side.
 * - buy(): buys exactly the quoted rate (kept here for 15 minutes) and
 *   queues the label for the station's label printer.
 *
 * The station asks staff instead (opens the Ship screen) when auto-buy is
 * off on the Print station page, the order is local pickup, already has a
 * label, the address doesn't verify, or the rate is over the page's
 * postage limit.
 *
 * International boxes (direct request 2026-12-18: "My customs forms are
 * electronic so there's no extra step needed"): the customs form is
 * filled from the same defaults the Ship screen prefills (Settings ›
 * Shipping description/HS code/signer, value = what the customer paid for
 * the goods) and rides on the shipment, so the carrier gets it
 * electronically. Only a value over $2,500 (needs an AES/ITN filing)
 * still goes to the Ship screen. Shippo's address check is US only here:
 * abroad the carrier checks the address when the label is bought.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Station_Auto_Ship {

	private const QUOTE_TRANSIENT = 'yp_autoship_quote_';

	private const LOCK_OPTION = 'yp_autoship_lock_';

	private const QUOTE_SECONDS = 15 * MINUTE_IN_SECONDS;

	/** Words the Ship screen ignores when matching a checkout method name to a rate. */
	private const GENERIC_WORDS = [ 'international', 'shipping', 'flat', 'rate' ];

	/**
	 * @return array{ok:bool, reason:string, message:string, rate:?array, tracking:string}
	 */
	public static function quote( \WC_Order $root, array $pack, ?array $remake = null ): array {
		$hold = static function ( string $reason, string $message, string $tracking = '' ): array {
			return [ 'ok' => false, 'reason' => $reason, 'message' => $message, 'rate' => null, 'tracking' => $tracking ];
		};

		if ( empty( $pack['done'] ) ) {
			return $hold( 'not_packed', __( 'Check every item first.', 'yeffoprint-core' ) );
		}
		if ( '' !== (string) ( $pack['short'] ?? '' ) ) {
			return $hold( 'short', __( 'Packed short: buy the label on the Ship screen once it’s sorted.', 'yeffoprint-core' ) );
		}
		if ( $remake ) {
			// A remake ships on its own label from its (shipped) order.
			if ( '' !== (string) ( $remake['tracking'] ?? '' ) ) {
				return $hold( 'has_label', __( 'This remake already has a shipping label.', 'yeffoprint-core' ), (string) $remake['tracking'] );
			}
			if ( 'new' !== ( $remake['ship'] ?? 'new' ) ) {
				return $hold( 'remake_ship', 'next' === $remake['ship']
					? __( 'This remake goes in the box with their next order.', 'yeffoprint-core' )
					: __( 'Pickup remake: no label needed.', 'yeffoprint-core' ) );
			}
			if ( ! in_array( (string) $remake['status'], [ 'print', 'ready' ], true ) ) {
				return $hold( 'status', __( 'This remake is already shipped or cancelled.', 'yeffoprint-core' ) );
			}
		} else {
			$active = self::active_label( $root );
			if ( '' !== $active ) {
				return $hold( 'has_label', __( 'This order already has a shipping label.', 'yeffoprint-core' ), $active );
			}
		}
		if ( ! $remake && ! in_array( $root->get_status(), [ 'processing', 'in-production', 'curing', 'preparing', 'on-hold' ], true ) ) {
			return $hold( 'status', sprintf(
				/* translators: %s: order status */
				__( 'The order is %s, so no label is bought.', 'yeffoprint-core' ),
				wc_get_order_status_name( $root->get_status() )
			) );
		}
		foreach ( $root->get_shipping_methods() as $line ) {
			if ( in_array( $line->get_method_id(), [ 'local_pickup', 'pickup_location', 'yp_local_pickup' ], true ) ) {
				return $hold( 'pickup', __( 'Local pickup: no label needed.', 'yeffoprint-core' ) );
			}
		}

		$setup = YeffoPrint_Admin_Print_Queue_Controller::current_setup();
		if ( empty( $setup['auto_ship'] ) ) {
			return $hold( 'off', __( 'Auto-buy is off on the Print station page.', 'yeffoprint-core' ) );
		}

		$address = YeffoPrint_Admin_Shippo_Controller::address_to( $root );
		if ( '' === trim( $address['street1'] ) || '' === trim( $address['zip'] ) ) {
			return $hold( 'address', __( 'The order has no complete address.', 'yeffoprint-core' ) );
		}
		$customs = null;
		if ( 'international' === YeffoPrint_Shippo_Settings::region_for_country( (string) $address['country'] ) ) {
			// Carriers refuse a label abroad over a bad phone number: say so first.
			if ( null === YeffoPrint_Phone_Number::format( (string) $address['phone'], (string) $address['country'] ) ) {
				return $hold( 'phone', '' === trim( (string) $address['phone'] )
					? __( 'International labels need the customer’s phone number. Add it on the order page.', 'yeffoprint-core' )
					: __( 'The customer’s phone number doesn’t look right. Fix it on the order page.', 'yeffoprint-core' ) );
			}
			$customs = self::customs( $root, ! $remake );
			if ( is_string( $customs ) ) {
				return $hold( 'customs', $customs );
			}
		}

		$client = YeffoPrint_Admin_Shippo_Controller::client();
		if ( is_wp_error( $client ) ) {
			return $hold( 'shippo', $client->get_error_message() );
		}

		if ( ! $customs ) {
			$check = $client->validate_address( $address );
			if ( is_wp_error( $check ) ) {
				return $hold( 'address', sprintf(
					/* translators: %s: error */
					__( 'Couldn’t verify the address: %s', 'yeffoprint-core' ),
					$check->get_error_message()
				) );
			}
			if ( empty( $check['is_valid'] ) ) {
				$why = implode( ' ', array_slice( (array) $check['messages'], 0, 2 ) );
				return $hold( 'address', trim( __( 'The address didn’t verify.', 'yeffoprint-core' ) . ' ' . $why ) );
			}
		}

		$value   = YeffoPrint_Order_Value::package_value( $root );
		// A remake box isn't the order's value: no automatic insurance.
		$insured = ! $remake && class_exists( 'YeffoPrint_Shipping_Insurance' ) && YeffoPrint_Shipping_Insurance::should_insure( $root ) ? round( (float) $value['value'], 2 ) : 0.0;
		$insured = min( 10000.0, max( 0.0, $insured ) );
		$result  = $client->get_rates( $address, YeffoPrint_Print_Parcel::for_order( $root, $remake ), $customs, [
			'insurance_amount' => $insured,
			'currency'         => $value['currency'],
			'content'          => YeffoPrint_Admin_Shippo_Controller::generic_contents( $root ),
			'metadata'         => sprintf(
				/* translators: %s: order number */
				__( 'Order #%s · packed at the station', 'yeffoprint-core' ),
				$remake ? YeffoPrint_Order_Remakes::number( $root, $remake ) : $root->get_order_number()
			),
		] );
		if ( is_wp_error( $result ) ) {
			return $hold( 'rates', $result->get_error_message() );
		}

		$rate = self::pick_rate( (array) $result['rates'], $root );
		if ( ! $rate ) {
			return $hold( 'rates', __( 'Shippo returned no rates for this address/package.', 'yeffoprint-core' ) );
		}
		$rate['insured'] = $insured;

		set_transient( self::box_key( $root, $remake ), $rate, self::QUOTE_SECONDS );

		$max = (float) ( $setup['auto_ship_max'] ?? YeffoPrint_Admin_Print_Queue_Controller::AUTO_SHIP_MAX_DEFAULT );
		if ( (float) $rate['amount'] > $max ) {
			return [
				'ok'       => false,
				'reason'   => 'over_max',
				'message'  => sprintf(
					/* translators: 1: rate price, 2: limit */
					__( 'Postage is %1$s, over the %2$s auto-buy limit.', 'yeffoprint-core' ),
					self::money( (float) $rate['amount'] ),
					self::money( $max )
				),
				'rate'     => self::public_rate( $rate ),
				'tracking' => '',
			];
		}

		return [ 'ok' => true, 'reason' => '', 'message' => '', 'rate' => self::public_rate( $rate ), 'tracking' => '' ];
	}

	/**
	 * Buys the quoted rate. $confirm_over_max is the station's "Buy anyway"
	 * after staff saw an over-limit price.
	 *
	 * @return array|\WP_Error { label, job }
	 */
	public static function buy( \WC_Order $root, array $pack, string $rate_id, bool $confirm_over_max = false, ?array $remake = null ) {
		$quote = get_transient( self::box_key( $root, $remake ) );
		if ( ! is_array( $quote ) || '' === $rate_id || ! hash_equals( (string) $quote['id'], $rate_id ) ) {
			return new \WP_Error( 'yeffoprint_autoship_quote', __( 'That price expired. Check it again.', 'yeffoprint-core' ), [ 'status' => 409 ] );
		}
		if ( empty( $pack['done'] ) || '' !== (string) ( $pack['short'] ?? '' ) ) {
			return new \WP_Error( 'yeffoprint_autoship_not_packed', __( 'Check every item first.', 'yeffoprint-core' ), [ 'status' => 409 ] );
		}
		$setup = YeffoPrint_Admin_Print_Queue_Controller::current_setup();
		if ( empty( $setup['auto_ship'] ) ) {
			return new \WP_Error( 'yeffoprint_autoship_off', __( 'Auto-buy is off on the Print station page.', 'yeffoprint-core' ), [ 'status' => 409 ] );
		}
		$max = (float) ( $setup['auto_ship_max'] ?? YeffoPrint_Admin_Print_Queue_Controller::AUTO_SHIP_MAX_DEFAULT );
		if ( (float) $quote['amount'] > $max && ! $confirm_over_max ) {
			return new \WP_Error( 'yeffoprint_autoship_over_max', __( 'Postage is over the auto-buy limit.', 'yeffoprint-core' ), [ 'status' => 409 ] );
		}

		// One purchase per box, even if two requests race: add_option()
		// is a single INSERT, so only one of them gets the lock.
		$lock = self::LOCK_OPTION . $root->get_id() . ( $remake ? '_' . strtolower( (string) $remake['id'] ) : '' );
		if ( ! add_option( $lock, time(), '', false ) ) {
			if ( time() - (int) get_option( $lock, 0 ) < 2 * MINUTE_IN_SECONDS ) {
				return new \WP_Error( 'yeffoprint_autoship_busy', __( 'A label is already being bought for this order.', 'yeffoprint-core' ), [ 'status' => 409 ] );
			}
			update_option( $lock, time(), false );
		}

		try {
			// Fresh copy: another screen may have bought a label meanwhile.
			$fresh = wc_get_order( $root->get_id() );
			if ( ! $fresh instanceof \WC_Order ) {
				return new \WP_Error( 'yeffoprint_order_not_found', __( 'No order with that number.', 'yeffoprint-core' ), [ 'status' => 404 ] );
			}
			if ( $remake ) {
				$now = YeffoPrint_Order_Remakes::find( $fresh, (string) $remake['id'] );
				if ( ! $now || '' !== (string) ( $now['tracking'] ?? '' ) || ! in_array( (string) $now['status'], [ 'print', 'ready' ], true ) ) {
					return new \WP_Error( 'yeffoprint_autoship_has_label', __( 'This remake already has a shipping label.', 'yeffoprint-core' ), [ 'status' => 409 ] );
				}
			} elseif ( '' !== self::active_label( $fresh ) ) {
				return new \WP_Error( 'yeffoprint_autoship_has_label', __( 'This order already has a shipping label.', 'yeffoprint-core' ), [ 'status' => 409 ] );
			}
			$client = YeffoPrint_Admin_Shippo_Controller::client();
			if ( is_wp_error( $client ) ) {
				return $client;
			}

			$label = YeffoPrint_Admin_Shippo_Controller::buy_label( $fresh, $client, (string) $quote['id'], (string) $quote['carrier_id'], (string) $quote['carrier_label'], (float) $quote['amount'], (float) $quote['insured'], $remake ? (string) $remake['id'] : '' );
			if ( is_wp_error( $label ) ) {
				return $label;
			}
			delete_transient( self::box_key( $root, $remake ) );
			$fresh->add_order_note( ( $remake ? 'Remake ' . YeffoPrint_Order_Remakes::number( $fresh, $remake ) . ': ' : '' ) . sprintf(
				/* translators: 1: carrier and service, 2: price, 3: tracking number */
				__( 'Label bought automatically at the print station after scan-to-pack: %1$s, %2$s (tracking %3$s).', 'yeffoprint-core' ),
				trim( $quote['carrier_label'] . ' ' . $quote['service'] ),
				self::money( (float) $quote['amount'] ),
				$label['tracking_number']
			), false, true );

			// International: say on the order if the carrier didn't confirm
			// the paperless invoice, so it can be printed from the order page.
			$customs = null;
			foreach ( YeffoPrint_Order_Tracking::get_shippo_labels( $fresh ) as $saved ) {
				if ( $saved['tracking_number'] === (string) $label['tracking_number'] ) {
					$customs = $saved['customs'] ?? null;
				}
			}
			if ( is_array( $customs ) && empty( $customs['sent_electronically'] ) && '' !== (string) ( $customs['commercial_invoice_url'] ?? '' ) ) {
				$fresh->add_order_note( __( 'Auto-bought international label: the carrier didn’t confirm the paperless customs invoice. Print it from the label on the order page and put it in the box.', 'yeffoprint-core' ), false, true );
			}

			$job   = null;
			$queue = YeffoPrint_Admin_Print_Queue_Controller::instance();
			if ( $queue ) {
				$queued = $queue->queue_label( $fresh, (string) $label['tracking_number'] );
				$job    = is_wp_error( $queued ) ? null : $queued;
			}

			return [
				'label' => [
					'tracking_number' => (string) $label['tracking_number'],
					'carrier'         => trim( $quote['carrier_label'] . ' ' . $quote['service'] ),
					'amount'          => (float) $quote['amount'],
				],
				'job'   => $job,
			];
		} finally {
			delete_option( $lock );
		}
	}

	/**
	 * The customs form for an international box, as the Ship screen
	 * prefills it (YeffoPrint_Admin_Shippo_Controller::customs_payload()),
	 * or why it can't be filled in automatically.
	 *
	 * $whole_box: count the linked orders packed in the same box too.
	 *
	 * @return array{description:string,value:float,currency:string,tariff_number:string,signer:string}|string
	 */
	public static function customs( \WC_Order $order, bool $whole_box = false ) {
		$payload = YeffoPrint_Admin_Shippo_Controller::customs_payload( $order );
		$value   = (float) $payload['value'];
		foreach ( $whole_box ? array_diff( YeffoPrint_Order_Addon_Shipping::box_ids( $order ), [ $order->get_id() ] ) : [] as $id ) {
			$linked = wc_get_order( $id );
			$value += $linked instanceof \WC_Order ? YeffoPrint_Order_Value::merchandise_value( $linked ) : 0;
		}
		$value = round( $value, 2 );
		if ( $value <= 0 ) {
			return __( 'International: the order has no item value for the customs form. Enter it on the Ship screen.', 'yeffoprint-core' );
		}
		if ( $value > 2500 ) {
			return __( 'International over $2,500: it needs an export filing (AES/ITN). Buy this label in the Shippo dashboard.', 'yeffoprint-core' );
		}

		return [
			'description'   => (string) $payload['description'],
			'value'         => $value,
			'currency'      => (string) $payload['currency'],
			'tariff_number' => (string) $payload['tariff_number'],
			'signer'        => (string) YeffoPrint_Shippo_Settings::get_customs_defaults()['signer'],
		];
	}

	/** Where a box's quote is kept: the order, or one of its remakes. */
	private static function box_key( \WC_Order $root, ?array $remake ): string {
		return self::QUOTE_TRANSIENT . $root->get_id() . ( $remake ? '_' . strtolower( (string) $remake['id'] ) : '' );
	}

	/** Tracking number of the order's newest label that isn't voided, or ''. */
	public static function active_label( \WC_Order $order ): string {
		$labels = array_values( array_filter( YeffoPrint_Order_Tracking::get_shippo_labels( $order ), static fn( array $l ): bool => empty( $l['voided'] ) ) );
		return $labels ? (string) end( $labels )['tracking_number'] : '';
	}

	/** The rate the Ship screen pre-selects (app.js findBestMatchingRateId()), else the cheapest. */
	public static function pick_rate( array $rates, \WC_Order $order ): ?array {
		if ( ! $rates ) {
			return null;
		}
		usort( $rates, static fn( $a, $b ) => (float) $a['amount'] <=> (float) $b['amount'] );

		$service = '';
		foreach ( $order->get_shipping_methods() as $line ) {
			$service = (string) $line->get_meta( YeffoPrint_Live_Shipping_Rates::SERVICE_META );
			if ( '' !== $service ) {
				break;
			}
		}
		if ( '' !== $service ) {
			$wanted = self::norm( $service );
			foreach ( $rates as $rate ) {
				if ( self::norm( $rate['carrier_label'] . ' ' . $rate['service'] ) === $wanted ) {
					return $rate;
				}
			}
		}

		$words = array_values( array_diff( array_filter( explode( ' ', self::norm( $order->get_shipping_method() ) ) ), self::GENERIC_WORDS ) );
		if ( $words ) {
			$haystack = implode( ' ', $words );
			$best     = null;
			$score    = 0.0;
			foreach ( $rates as $rate ) {
				$s       = 0.0;
				$carrier = self::norm( $rate['carrier_label'] );
				if ( '' !== $carrier && false !== strpos( $haystack, $carrier ) ) {
					$s += 1;
				}
				$service_words = array_values( array_diff( array_filter( explode( ' ', self::norm( $rate['service'] ) ) ), self::GENERIC_WORDS ) );
				if ( $service_words ) {
					$s += 2 * ( count( array_intersect( $service_words, $words ) ) / count( $service_words ) );
				}
				if ( $s > $score ) {
					$score = $s;
					$best  = $rate;
				}
			}
			if ( $best ) {
				return $best;
			}
		}

		return $rates[0];
	}

	private static function norm( string $text ): string {
		return trim( preg_replace( '/[^a-z0-9]+/', ' ', strtolower( $text ) ) );
	}

	private static function public_rate( array $rate ): array {
		return [
			'id'      => (string) $rate['id'],
			'carrier' => trim( $rate['carrier_label'] . ' ' . $rate['service'] ),
			'amount'  => (float) $rate['amount'],
			'days'    => $rate['days'],
			'insured' => (float) $rate['insured'],
		];
	}

	private static function money( float $amount ): string {
		return '$' . number_format( $amount, 2 );
	}
}
