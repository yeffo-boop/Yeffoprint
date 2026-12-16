<?php
/** Offline fixture. No WordPress bootstrap or network. */
define( 'ABSPATH', __DIR__ );
define( 'DAY_IN_SECONDS', 86400 );
define( 'HOUR_IN_SECONDS', 3600 );
require __DIR__ . '/../yeffoprint-core/includes/accounts/class-restock.php';

function expect_restock( $result, $name ) {
	if ( ! $result ) {
		throw new RuntimeException( $name );
	}
	echo "PASS $name\n";
}

function purchases( $ages, $latest = 100 ) {
	$rows = [];
	foreach ( $ages as $age ) {
		$rows[] = [ 'time' => time() - $age * DAY_IN_SECONDS, 'qty' => $rows ? 100 : $latest ];
	}
	return $rows;
}
expect_restock( ! YeffoPrint_Restock_History::interval( purchases( [ 1, 31 ] ) ), 'Two orders are insufficient' );
expect_restock( 30 === YeffoPrint_Restock_History::interval( purchases( [ 0, 29, 60 ] ) ), 'Monthly pattern' );
expect_restock( 60 === YeffoPrint_Restock_History::interval( purchases( [ 0, 30, 60 ], 200 ) ), 'Double quantity extends forecast' );
expect_restock( 14 === YeffoPrint_Restock_History::interval( purchases( [ 0, 14, 28, 42, 73 ] ) ), 'Recent faster cadence' );
expect_restock( ! YeffoPrint_Restock_History::interval( purchases( [ 0, 10, 80 ] ) ), 'Irregular purchases do not predict' );

function add_action() {}
function add_filter() {}
function get_userdata( $uid ) { return (object) [ 'user_email' => 'demo@example.invalid' ]; }
function get_user_meta( $uid, $key ) { return $GLOBALS['meta'][ $key ] ?? ''; }
function update_user_meta( $uid, $key, $value ) { $GLOBALS['meta'][ $key ] = $value; }
function wp_get_environment_type() { return $GLOBALS['environment']; }
function wc_get_page_permalink() { return 'https://example.invalid/account/'; }
function get_option( $key ) { return $GLOBALS['options'][ $key ] ?? false; }
function add_option( $key, $value ) { $GLOBALS['options'][ $key ] = $value; return true; }
function delete_option( $key ) { unset( $GLOBALS['options'][ $key ] ); }
function wp_mail( $to, $subject, $body ) { $GLOBALS['emails'][] = $body; return true; }
function wp_json_encode( $data ) { return json_encode( $data ); }
function get_post_type() { return 'yp_template'; }
function get_post_status() { return 'publish'; }
function get_the_title() { return 'Fixture'; }
class YeffoPrint_Customer_Template {
	public static function can_access( $id, $uid ) { return 7 === $uid; }
}
class YeffoPrint_Telegram_Account_Link {
	public static function get_chat_id() { return 12; }
	public static function get_user_id_for_chat() { return 7; }
}
class YeffoPrint_Telegram_Settings {
	public static function is_enabled() { return true; }
	public static function get_bot_token() { return 'fixture'; }
}
class YeffoPrint_Telegram_Client {
	public function send_message( $chat, $body, $buttons ) { $GLOBALS['messages'][] = $body; return true; }
}
class Restock_Order {
	public int $age;
	public string $art = 'a';
	public string $finish = 'Glossy';
	public function __construct( $age ) { $this->age = $age; }
	public function get_id() { return $this->age; }
	public function get_order_number() { return $this->age; }
	public function get_customer_id() { return 7; }
	public function get_total_refunded() { return 0; }
	public function get_date_created() { return new DateTimeImmutable( "-$this->age days" ); }
	public function get_date_completed() { return $this->get_date_created(); }
	public function get_items() { return [ $this ]; }
	public function get_total() { return 25; }
	public function get_currency() { return 'USD'; }
	public function has_status( $status ) { return true; }
	public function get_meta( $key ) {
		return [
			'_yp_template_snapshot' => '{"id":1}',
			'_yp_variants' => json_encode( [ [ 'values' => [ 'name' => $this->art ], 'quantity' => 100 ] ] ),
			'_yp_batch_quantity' => 100, 'Material' => $this->finish,
		][ $key ] ?? '';
	}
}
function wc_get_orders() { return $GLOBALS['orders']; }
$orders = array_map( static fn( $age ) => new Restock_Order( $age ), [ 26, 56, 86 ] );
$orders[1]->art = 'b';
expect_restock( 2 === count( YeffoPrint_Restock::plans( 7 ) ), 'Distinct artwork' );
$orders[1]->art = 'a';
$orders[1]->finish = 'Matte';
expect_restock( 2 === count( YeffoPrint_Restock::plans( 7 ) ), 'Distinct material' );
$orders[1]->finish = 'Glossy';
expect_restock( ! YeffoPrint_Restock::plans( 8 ), 'Different account denied' );
$service = new YeffoPrint_Restock();
$environment = 'production';
$emails = $messages = [];
$service->notify( 7 );
expect_restock( ! $emails && ! $messages, 'No implicit opt-in' );
$key = array_key_first( YeffoPrint_Restock::plans( 7 ) );
$p = &$meta[ YeffoPrint_Restock::META ][ $key ];
$p = [ 'consent' => time(), 'channel' => 'email' ];
$environment = 'staging';
$service->notify( 7 );
expect_restock( ! $emails, 'Staging transport disabled' );
$environment = 'production';
$service->notify( 7 );
$service->notify( 7 );
expect_restock( 1 === count( $emails ), 'One email despite duplicate invocation' );
$meta['_yp_restock_last'] = 0;
$service->notify( 7 );
expect_restock( 1 === count( $emails ), 'Follow-up waits 14 days' );
$p['events'] = [ time() - 15 * DAY_IN_SECONDS ];
$service->notify( 7 );
$meta['_yp_restock_last'] = 0;
$p['events'] = [ time() - 15 * DAY_IN_SECONDS ];
$service->notify( 7 );
expect_restock( 2 === count( $emails ), 'Pauses after one follow-up' );
$p = [ 'consent' => time(), 'channel' => 'telegram', 'chat' => 13 ];
$service->notify( 7 );
expect_restock( ! $messages, 'Changed Telegram link suppresses send' );
$p['chat'] = 12;
$service->notify( 7 );
expect_restock( 1 === count( $messages ), 'Linked Telegram only' );
