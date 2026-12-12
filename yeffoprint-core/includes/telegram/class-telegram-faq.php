<?php
/**
 * Keyword-matched FAQ answers for the Telegram bot. Most copy
 * deliberately mirrors yeffoprint/patterns/faq.php's own FAQ entries
 * rather than reading them from the theme — PROJECT_SPEC §3:
 * business-critical functionality (this plugin) must never depend on
 * the active theme. Bulk pricing is the one exception, and
 * deliberately not mirrored copy: pricing_answer() below reads
 * YeffoPrint_Pricing_Rule's live base price/tiers directly (the same
 * authoritative source the storefront and checkout price off of,
 * includes/pricing/class-pricing-rule.php), since those numbers are
 * admin-edited and would silently drift out of sync with a hardcoded
 * answer the next time someone changed a tier.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Telegram_Faq {

	/**
	 * `requires` (optional): the entry only counts when at least one of
	 * these also appears, so a booster keyword like "iphone" alone
	 * ("my proof won't load on my iphone") doesn't pull up this answer
	 * instead of escalating to a person.
	 *
	 * @return array{keywords:string[],requires?:string[],answer:string}[]
	 */
	private static function entries(): array {
		// Order matters: ties go to the earlier entry. Short words are
		// space-padded (" pen ") so they only match whole words, since
		// matching is plain substring search on the lowercased text.
		// Refreshed 2026-12-08 (chat bot restyle): stickers, food labels,
		// 3D prints, web design, YeffoHealth, add-on orders, changes,
		// payments, My Designs, QR links, rewards and contact.
		return [
			[
				'keywords' => [ 'what can you', 'what do you do', 'help with', 'topics', 'what else', 'menu' ],
				'answer'   => self::topics_text(),
			],
			[
				// Before the Home Screen entry so a general YeffoHealth
				// question ties here; install questions score higher there.
				'keywords' => [ 'yeffohealth', 'yeffo health', 'dose tracker', 'tracker', 'calculator', 'reconstitut', 'peptide calc', 'dose reminder', 'track my dose', 'track doses' ],
				'answer'   => self::yeffohealth_answer(),
			],
			[
				// Direct request: a customer asked the bot how to add the
				// calculator/tracker to their Home Screen and it couldn't
				// answer. Listed before the order-tracking entry so
				// "tracker" questions don't tie with its "track" keyword
				// and lose (ties go to the earlier entry).
				'keywords' => [ 'home screen', 'homescreen', 'home-screen', 'add to home', 'install', 'shortcut', 'an app', 'the app', 'app store', 'play store', 'google play', 'download', 'calculator', 'tracker', 'yeffohealth', 'yeffo health', 'iphone', 'ipad', ' ios', 'android', 'safari', 'chrome', 'phone' ],
				'requires' => [ 'home screen', 'homescreen', 'home-screen', 'add to home', 'install', 'shortcut', 'an app', 'the app', 'app store', 'play store', 'google play', 'download', 'calculator', 'tracker', 'yeffohealth', 'yeffo health' ],
				'answer'   => self::home_screen_answer(),
			],
			[
				// Direct request: customers asked where to put a QR code on an order and the bot couldn't answer.
				'keywords' => [ 'qr', 'q.r', 'scan', 'scannable', 'barcode', 'bar code', 'short link', '/v/' ],
				'answer'   => self::qr_code_answer(),
			],
			[
				'keywords' => [ 'food', 'pantry', 'jam', 'jar label', 'cottage', 'ingredient', 'allergen', 'net weight', 'nutrition', 'baked goods', 'bakery', 'granola', 'cookie', 'sauce', 'honey', 'home kitchen' ],
				'answer'   => sprintf(
					/* translators: %s: food labels page URL */
					__( "🍯 Food & pantry labels: %s\n\nFor jars, pouches, bakery boxes and lids. Type your product name, net weight, ingredients (heaviest first), allergens and your kitchen name and address once, and the builder lays it out and shows it live on your jar. It can add your state's home kitchen statement too.\n\nNo design fee, waterproof and oil-safe vinyl, and priced like stickers, so bulk discounts count every label and sticker in your cart. You can ask for a proof by email (adds about a day). We print exactly what you type and don't check it for legal requirements, so check your state's rules before you sell.", 'yeffoprint-core' ),
					home_url( '/food-labels/' )
				),
			],
			[
				'keywords' => [ 'thank you sticker', 'thank-you sticker', 'thank you pack', 'sticker pack', 'packs of', 'candle', 'packaging sticker', 'review sticker' ],
				'answer'   => sprintf(
					/* translators: %s: sticker packs page URL */
					__( "🎁 Thank-you sticker packs: %s\n\nReady-made designs in packs of 25, 50 or 100. Add your shop name, @handle, logo or a QR code (for your review page, Instagram or website) and you see exactly what prints. No design fee and no waiting for a proof. There are candle and jar versions too, with matching bottom safety labels.", 'yeffoprint-core' ),
					home_url( '/sticker-packs/' )
				),
			],
			[
				'keywords' => [ 'sticker', 'die-cut', 'die cut', 'kiss-cut', 'kiss cut', 'decal', 'laptop', 'water bottle' ],
				'answer'   => sprintf(
					/* translators: 1: custom stickers designer URL, 2: stickers page URL, 3: sticker packs URL */
					__( "✨ Custom stickers: %1\$s\n\nUpload your art (PNG, SVG, PDF or JPG) and watch it get cut live. Pick die-cut, kiss-cut or a sticker sheet (up to 12 designs per sheet), a shape, a size from 2×2\" up to a custom size, and White Glossy, White Matte, Holographic, Prism or Clear. You can add text too. Prices start around \$0.37 each, the minimum is 10 stickers, and bulk savings kick in automatically. The price updates as you go.\n\nA designer checks every file and cut line before printing. A proof is optional: tick \"Send me a proof\" if you want one. Holographic stickers rest 24 hours after printing so they arrive flat and scratch-free (adds 1 business day).\n\nIdeas and examples: %2\$s\nThank-you packs for your orders: %3\$s", 'yeffoprint-core' ),
					home_url( '/custom-stickers/' ),
					home_url( '/stickers/' ),
					home_url( '/sticker-packs/' )
				),
			],
			[
				'keywords' => [ '3d', '3-d', 'filament', 'storage case', 'pen station', 'pen case', 'vial box', 'vial storage', 'caddy', 'printed case' ],
				'answer'   => sprintf(
					/* translators: %s: 3D prints page URL */
					__( "🖨️ 3D prints: %s\n\nStorage cases for vials and pens, pen stations, a labeler guide and more, printed to order. You pick the filament color for each part, and some cases can have text or an image on the lid. Prices start at \$6.\n\nNeed a different size, color or something for your business? Tell me what you have in mind and I'll pass it to our team.", 'yeffoprint-core' ),
					home_url( '/3d-prints/' )
				),
			],
			[
				'keywords' => [ 'web design', 'website', 'web site', 'online store', 'woocommerce', 'shopify', 'hosting', 'domain', 'build a site', 'build my site', 'seo' ],
				'answer'   => sprintf(
					/* translators: 1: web design page URL, 2: quote page URL, 3: showcase URL */
					__( "💻 Web design: %1\$s\n\nWe design, build and launch stores for peptide resellers and small brands: Basic \$175, Starter \$250, Pro \$450 and Ultimate + Graphics \$600. Fixed-price packages can be paid right away; anything else starts with a quote: %2\$s\n\nAdd-ons: maintenance & monitoring \$35/mo, hosting with a domain and business email from \$35/mo. See sites we've built: %3\$s", 'yeffoprint-core' ),
					home_url( '/web-design/' ),
					home_url( '/web-design-quote/' ),
					home_url( '/our-work/' )
				),
			],
			[
				'keywords' => [ 'add to order', 'add to my order', 'add-on', 'add on', 'forgot to add', 'ship together', 'combine', 'add more', 'another item' ],
				'answer'   => sprintf(
					/* translators: %s: add to order page URL */
					__( "Forgot something? Add it to an order you already placed: %s\n\nEnter your order number and checkout email, and if the order hasn't shipped yet you can check out the extra items with no extra shipping. Everything ships together in one box.", 'yeffoprint-core' ),
					home_url( '/add-to-order/' )
				),
			],
			[
				'keywords' => [ 'cancel', 'refund', 'return', 'change my order', 'change my label', 'typo', 'mistake', 'wrong', 'edit my order', 'fix my label' ],
				'answer'   => sprintf(
					/* translators: 1: refund policy URL */
					__( "Need a change? Use \"Request a label change\" in your order confirmation email or on the order in My Account. It works until your order goes into production. Proofs can also be changed before you approve them.\n\nYou can cancel for a full refund any time before printing starts. Because everything is printed to order, orders are final once printing starts, unless we made the mistake, in which case we'll make it right. Damaged or missing package? Tell us within 7 days.\n\nFull policy: %1\$s\n\nSend your order number and email here, or reply \"yes\" later to reach our team.", 'yeffoprint-core' ),
					home_url( '/refund-policy/' )
				),
			],
			[
				'keywords' => [ 'pay', 'payment', 'venmo', 'zelle', 'crypto', 'usdt', 'usdc', 'bitcoin', 'card', 'klarna', 'afterpay', 'affirm', 'apple pay' ],
				'answer'   => __( "We take cards, Affirm, Klarna and Afterpay at checkout, plus Venmo, Zelle and crypto (USDT or USDC). For Venmo or Zelle, follow the instructions on your order page and we start once the payment arrives.", 'yeffoprint-core' ),
			],
			[
				'keywords' => [ 'rush', 'express', 'asap', 'deadline', 'how long', 'turnaround', 'production time', 'when will', 'fast' ],
				'answer'   => sprintf(
					/* translators: %s: shipping policy URL */
					__( "Most orders are printed and shipped within about 1 week. Fully custom designs start after you approve the proof, and big batches or busy weeks can add a little time.\n\nIn a hurry? When Express is offered at checkout, your order jumps to the front of the line for a small fee. Working to a deadline? Add a note at checkout.\n\nMore: %s", 'yeffoprint-core' ),
					home_url( '/shipping-policy/' )
				),
			],
			[
				'keywords' => [ 'my designs', 'saved design', 'my design', 'past design', 'reorder', 're-order', 'order again', 'same labels' ],
				'answer'   => sprintf(
					/* translators: 1: My Designs URL, 2: custom design URL */
					__( "Ordering the same labels again? Sign in and open My Account › My Designs (%1\$s) for designs we made just for you, or My Account › Saved Designs for template designs you saved.\n\nTo reprint a custom label you approved before, pick \"Reorder a past design\" on %2\$s. There's no design fee for a reorder.", 'yeffoprint-core' ),
					home_url( '/my-account/my-designs/' ),
					home_url( '/custom-design/' )
				),
			],
			[
				'keywords' => [ 'refer', 'referral', 'referrals', 'invite a friend', 'friend code' ],
				'answer'   => sprintf(
					/* translators: 1: friend percent off, 2: referrer credit, 3: rewards URL */
					__( "Share your own link or QR code from My Account › Rewards. Friends get %1\$s off their first order, and you get %2\$s store credit for each one once their order ships: %3\$s", 'yeffoprint-core' ),
					class_exists( 'YeffoPrint_Referrals' ) ? rtrim( rtrim( number_format( YeffoPrint_Referrals::friend_percent(), 2 ), '0' ), '.' ) . '%' : '10%',
					class_exists( 'YeffoPrint_Referrals' ) ? YeffoPrint_Referrals::money( YeffoPrint_Referrals::credit_dollars() ) : '$10',
					home_url( '/my-account/rewards/' )
				),
			],
			[
				'keywords' => [ 'reward', 'points', 'loyalty' ],
				'answer'   => sprintf(
					/* translators: %s: rewards URL */
					__( "You earn reward points on every paid order when you're signed in. Use them for money off your next order from My Account › Rewards: %s", 'yeffoprint-core' ),
					home_url( '/my-account/rewards/' )
				),
			],
			[
				'keywords' => [ 'material', 'materials', 'finish', 'finishes', 'glossy', 'matte', 'holographic', 'holo', 'metallic', 'prism', 'clear', 'waterproof', 'size', 'sizes', ' ml', 'vial', ' pen ', 'pens', 'dropper' ],
				'answer'   => sprintf(
					/* translators: 1: how it works URL, 2: templates URL */
					__( "Label materials: White Glossy, White Matte, Prism, Holographic, Clear and Metallic. Each template shows which ones it comes in. What each looks like: %1\$s\n\nSizes depend on the design: 3 mL and 10 mL vials, pens, dropper bottles, supplement bags and more, plus a custom size on custom labels. Browse templates: %2\$s\n\nHolographic labels rest 24 hours after printing so they arrive crisp (adds 1 business day).", 'yeffoprint-core' ),
					home_url( '/how-it-works/' ),
					home_url( '/shop-labels/' )
				),
			],
			[
				'keywords' => [ 'bulk', 'discount', 'discounts', 'pricing', 'price', 'prices', 'priced', 'tier', 'tiers', 'how much', 'cost', 'costs', 'wholesale', 'quantity discount' ],
				'answer'   => self::pricing_answer(),
			],
			[
				'keywords' => [ 'batch', 'variant', 'variants', 'multiple designs', 'different labels', 'split order', 'mix and match' ],
				'answer'   => __( 'Yes — split a single order quantity across multiple personalized variants of the same design, size, and material. Your combined quantity still counts toward bulk pricing.', 'yeffoprint-core' ),
			],
			[
				'keywords' => [ 'custom design', 'design fee', '$25', '25 fee', 'custom label', 'proof', 'fully custom', 'my own design', 'print-ready', 'print ready', 'ai art', 'chatgpt', 'designer' ],
				'answer'   => sprintf(
					/* translators: %s: custom design URL */
					__( "Custom labels: %s\n\n• Design something new: our designer builds it from your brand, colors and notes. One-time \$25 design fee, and you approve a proof before anything prints.\n• Use our online Designer to build it yourself on a live canvas (same \$25 fee, still proofed).\n• Already have a print-ready file? Upload it with no fee. AI artwork is welcome.\n• Reorder a past design: no fee.", 'yeffoprint-core' ),
					home_url( '/custom-design/' )
				),
			],
			[
				'keywords' => [ 'shipping', 'ship', 'delivery', 'usps', 'ups', 'fedex', 'dhl', 'international', 'pickup', 'pick up', 'customs', 'duties' ],
				'answer'   => sprintf(
					/* translators: %s: shipping policy URL */
					__( "Shipping is priced live at checkout from your address and package, so you see the exact options and cost before you pay. We ship with USPS, UPS, FedEx or DHL, with tracking on every package, and most orders ship within about 1 week.\n\nWe ship internationally too; your country may charge import duties or fees. Local pickup shows up at checkout when everything in your cart qualifies.\n\nMore: %s", 'yeffoprint-core' ),
					home_url( '/shipping-policy/' )
				),
			],
			[
				'keywords' => [ 'account', 'guest', 'sign up', 'login', 'log in', 'create account', 'register', 'password' ],
				'answer'   => sprintf(
					/* translators: %s: my account URL */
					__( "No account needed: you can check out as a guest, and if you make an account later with the same email, those orders show up in it. An account lets you track orders, approve proofs, reorder, keep your designs and earn reward points: %s", 'yeffoprint-core' ),
					home_url( '/my-account/' )
				),
			],
			[
				'keywords' => [ 'track', 'tracking', 'status', 'where is my order', 'order status', 'my order', 'my package', 'arrive' ],
				'answer'   => __( "Send me your order number and the email you used at checkout — for example:\nYP-1042 jane@example.com\n— and I'll pull up its status.", 'yeffoprint-core' ),
			],
			[
				'keywords' => [ 'contact', 'whatsapp', 'telegram', 'email you', 'phone number', 'talk to someone', 'real person' ],
				'answer'   => sprintf(
					/* translators: 1: contact page URL, 2: support email */
					__( "You can reach our team on Telegram (https://t.me/senoryeffo), WhatsApp (https://wa.me/12538304840), the contact page (%1\$s) or by email at %2\$s.\n\nOr type your question here, and if I can't answer it I'll offer to send it to the team.", 'yeffoprint-core' ),
					home_url( '/contact/' ),
					get_option( YeffoPrint_Admin_Menu::CONTACT_RECIPIENT_EMAIL_OPTION, YeffoPrint_Admin_Menu::CONTACT_RECIPIENT_EMAIL_DEFAULT )
				),
			],
		];
	}

	/** YeffoHealth overview (/health/ landing page). */
	private static function yeffohealth_answer(): string {
		return sprintf(
			/* translators: 1: health page URL, 2: tracker URL, 3: calculator URL, 4: Google Play URL */
			__( "💊 YeffoHealth: free tools for people who mix and track their own peptides and medications. %1\$s\n\n• Tracker: log doses, get reminders, see what's left in each vial or pen, and track your progress. Your dose data is encrypted. %2\$s\n• Calculator: how many units to draw on a U-100 syringe for any vial, blends included. Works signed out. %3\$s\n• Android app: %4\$s\n\nBoth open like an app from your Home Screen (ask me \"home screen\" for steps). YeffoHealth doesn't give medical or dosage advice.", 'yeffoprint-core' ),
			home_url( '/health/' ),
			home_url( '/tracker/' ),
			home_url( '/peptide-calculator/' ),
			'https://play.google.com/store/apps/details?id=com.yeffohealth.app'
		);
	}

	/** Matches the "QR code" box on the Custom Labels form (yeffoprint/assets/js/custom-order-form.js) and on templates with a QR code field. */
	private static function qr_code_answer(): string {
		return sprintf(
			/* translators: 1: Custom Labels page URL, 2: QR Links account page URL */
			__( "You can add a QR code to your labels. Just paste the web address you want it to open, and we turn it into the QR code for you.\n\n✏️ Custom Labels (%1\$s)\nEach label has a \"QR code\" box under Quantity, next to Product details. Paste the full web address there, starting with https://. Each label can have its own QR code, or leave the box empty for none.\n\n🏷️ Templates\nOn a template's page, look for the \"QR code\" box with the other label details and paste the web address there. You'll see the code on the label preview.\n\nTips: copy the address from your browser's address bar so it's exact, and open it once on your phone to make sure it works before you order. Already have a QR code image, or need it to hold something other than a web address? Tell me here and I'll pass it to our team.\n\n🔗 Sticker packs and vial-top QR stickers use a short link (like yeffodesign.com/v/ABC123) that you can point somewhere new any time from My Account › QR Links (%2\$s), even after printing.", 'yeffoprint-core' ),
			home_url( '/custom-design/' ),
			home_url( '/my-account/qr-links/' )
		);
	}

	/** Picture version: /home-screen/ (class-home-screen-help.php). Steps match the install cards on the pages themselves (assets/tracker/tracker.js, yeffoprint/assets/js/peptide-calculator.js). */
	private static function home_screen_answer(): string {
		return sprintf(
			/* translators: 1: Peptide Calculator URL, 2: Dose Tracker URL, 3: picture guide URL, 4: Google Play URL */
			__( "You can put the YeffoHealth Peptide Calculator and Dose Tracker on your Home Screen so they open like an app. They're free. On Android there's also the YeffoHealth app on Google Play: %4\$s\n\nPeptide Calculator: %1\$s\nDose Tracker: %2\$s\n\nStep-by-step with pictures: %3\$s\n\n📱 iPhone or iPad (Safari)\n1. Open the link above in Safari.\n2. Tap the menu button with three lines (☰) just left of the web address, then tap Share. On older iPhones, the Share button (a square with an arrow pointing up) is right in the bottom bar.\n3. Scroll down and tap \"Add to Home Screen\".\n4. If you see \"Open as Web App\", leave it on, then tap Add.\n\n🤖 Android (Chrome)\n1. Open the link above in Chrome.\n2. If the page shows an \"Install app\" button, tap it and you're done.\n3. Otherwise tap ⋮ at the top right, then \"Add to Home screen\" (or \"Install app\"), then Install.\n\nThe calculator and the tracker are two separate icons, so add each one you want. For the Dose Tracker, open it from the new icon and sign in once; it keeps you signed in. On iPhone, dose reminders only work when the tracker is opened from the Home Screen (iOS 16.4 or newer).", 'yeffoprint-core' ),
			home_url( '/peptide-calculator/' ),
			home_url( '/tracker/' ),
			YeffoPrint_Home_Screen_Help::url(),
			'https://play.google.com/store/apps/details?id=com.yeffohealth.app'
		);
	}

	/**
	 * Built from YeffoPrint_Pricing_Rule's live base price + bulk
	 * discount tiers — see this class's own docblock for why this one
	 * entry isn't static copy. Mirrors that class's own `calculate()`
	 * logic for what a tier actually resolves to (a `percent` tier
	 * discounts the base rate; a `fixed_unit_price` tier sets it
	 * directly) rather than re-deriving it a different way.
	 */
	private static function pricing_answer(): string {
		$base  = YeffoPrint_Pricing_Rule::get_base_unit_price();
		$tiers = YeffoPrint_Pricing_Rule::get_tiers();

		if ( ! $tiers ) {
			return sprintf(
				/* translators: %s: base per-label price */
				__( 'Our base price is %s per label, with no minimum order. Material and size choices can add to that — ask me about those if you want specifics.', 'yeffoprint-core' ),
				'$' . number_format_i18n( $base, 2 )
			);
		}

		$lines = [];
		foreach ( $tiers as $tier ) {
			$resulting_base = 'percent' === $tier['type']
				? $base * ( 1 - $tier['value'] / 100 )
				: (float) $tier['value'];

			$lines[] = sprintf(
				/* translators: 1: minimum label quantity for this tier, 2: resulting per-label base price */
				__( '• %1$s+ labels: %2$s each', 'yeffoprint-core' ),
				number_format_i18n( $tier['threshold'] ),
				'$' . number_format_i18n( max( 0, $resulting_base ), 2 )
			);
		}

		return sprintf(
			/* translators: 1: base per-label price, 2: bulk discount tier lines, one per line */
			__( "Our base price is %1\$s per label, and it drops automatically as your quantity goes up:\n%2\$s\n\nYou can mix multiple designs, sizes, or materials in one order and your combined quantity still counts toward these tiers — material/size charges are added on top of the discounted base price, not discounted themselves.", 'yeffoprint-core' ),
			'$' . number_format_i18n( $base, 2 ),
			implode( "\n", $lines )
		);
	}

	/** Best keyword-overlap match, or null if nothing scored. */
	public static function match( string $text ): ?string {
		$haystack    = ' ' . strtolower( $text ) . ' ';
		$best_score  = 0;
		$best_answer = null;

		foreach ( self::entries() as $entry ) {
			if ( isset( $entry['requires'] ) && ! self::contains_any( $haystack, $entry['requires'] ) ) {
				continue;
			}

			$score = 0;
			foreach ( $entry['keywords'] as $keyword ) {
				if ( false !== strpos( $haystack, strtolower( $keyword ) ) ) {
					++$score;
				}
			}

			if ( $score > $best_score ) {
				$best_score  = $score;
				$best_answer = $entry['answer'];
			}
		}

		return $best_answer;
	}

	/** @param string[] $keywords */
	private static function contains_any( string $haystack, array $keywords ): bool {
		foreach ( $keywords as $keyword ) {
			if ( false !== strpos( $haystack, strtolower( $keyword ) ) ) {
				return true;
			}
		}
		return false;
	}

	public static function topics_text(): string {
		return __( "Ask me about:\n• 🏷️ Label templates, sizes & materials\n• 💲 Bulk pricing & discounts\n• ✏️ Custom labels, the \$25 design fee & proofs\n• ✨ Custom stickers & thank-you sticker packs\n• 🍯 Food & pantry labels\n• 🖨️ 3D prints\n• 💻 Web design\n• 💊 YeffoHealth tracker & calculator\n• 🔗 QR codes & short links\n• 🚚 Shipping, turnaround & Express\n• 💳 Payment options\n• ➕ Adding to an order you already placed\n• 🔁 Reorders, My Designs & rewards\n• ↩️ Changes, cancellations & refunds\n\nOr send your order number and checkout email to check an order's status.", 'yeffoprint-core' );
	}
}
