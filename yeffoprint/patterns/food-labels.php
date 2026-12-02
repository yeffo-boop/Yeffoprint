<?php
/**
 * Title: Food & pantry labels
 * Slug: yeffoprint/food-labels
 * Categories: yeffoprint
 * Inserter: no
 *
 * The /food-labels/ page: a hero with jar, pouch and box renders, the
 * food label builder (assets/js/food-labels.js fills the choices, draws
 * the labels and previews them in 3D), a "what usually goes on a food
 * label" checklist and the price table. Server side is
 * yeffoprint-core/includes/woocommerce/class-food-labels.php.
 */

defined( 'ABSPATH' ) || exit;

$yp_fl_img = static function ( $file ) {
	return esc_url( get_theme_file_uri( 'assets/images/food-labels/' . $file ) );
};
?>
<!-- wp:html -->
<div id="yp-food-labels" class="yp-fl">

	<section class="yp-fl-hero" aria-labelledby="yp-fl-title">
		<div class="yp-fl-hero__wrap">
			<div class="yp-fl-hero__copy">
				<p class="yp-fl-eyebrow">Food &amp; pantry labels</p>
				<h1 id="yp-fl-title">Labels that list <em>everything.</em></h1>
				<p class="yp-fl-hero__lede">Jam, granola, cookies, sauces. Type your ingredients once and we lay out the name, net weight, ingredients, allergens and your kitchen address on a label that looks like a brand.</p>
				<div class="yp-fl-hero__ctas">
					<a class="yp-fl-btn yp-fl-btn--accent" href="#yp-fl-builder">Start your label &rarr;</a>
					<a class="yp-fl-btn yp-fl-btn--ghost" href="#yp-fl-guide-h">What goes on a food label?</a>
				</div>
				<ul class="yp-fl-hero__ticks">
					<li>Waterproof, oil-safe vinyl</li>
					<li>Live preview on your jar</li>
					<li>No design fee</li>
				</ul>
			</div>
			<div class="yp-fl-hero__shelf" aria-hidden="true">
				<img class="yp-fl-hero__pouch" src="<?php echo $yp_fl_img( 'pouch-front.webp' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>" alt="" width="505" height="800" />
				<img class="yp-fl-hero__jar" src="<?php echo $yp_fl_img( 'jar-front.webp' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>" alt="" width="453" height="600" />
				<img class="yp-fl-hero__box" src="<?php echo $yp_fl_img( 'box.webp' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>" alt="" width="570" height="500" />
			</div>
		</div>
	</section>

	<section class="yp-fl-section" id="yp-fl-builder" aria-labelledby="yp-fl-builder-h">
		<div class="yp-fl-head">
			<p class="yp-fl-eyebrow">Food label builder</p>
			<h2 id="yp-fl-builder-h">Fill it in, watch it build</h2>
			<p>Every answer lands on the label as you type. Drag the preview to turn it.</p>
		</div>

		<div class="yp-configurator__status yp-fl__status" role="status" aria-live="polite" data-fl-status>Loading the label builder&hellip;</div>

		<div class="yp-fl__layout" data-fl-layout hidden>

			<div class="yp-fl__preview">
				<div class="yp-fl__views" role="group" aria-label="Preview" data-fl-views hidden>
					<button type="button" data-fl-view="3d" aria-pressed="true">On a jar</button>
					<button type="button" data-fl-view="flat" aria-pressed="false">Flat</button>
				</div>
				<div class="yp-fl__stage" data-fl-stage hidden>
					<p class="yp-fl__turn" data-fl-turn-hint hidden>Turn the pouch to see the back label.</p>
				</div>
				<div class="yp-fl__flat-wrap">
					<p class="yp-fl__flat-h">Your label set <small>shown at real proportions</small></p>
					<div class="yp-fl__flat" data-fl-flat></div>
				</div>
				<div class="yp-fl__overflow" data-fl-overflow role="alert" hidden></div>
				<div class="yp-fl__stmt-note" data-fl-statement role="status" hidden></div>
			</div>

			<form class="yp-fl__form" data-fl-form novalidate>

				<fieldset class="yp-fl__step">
					<legend><span class="yp-fl__n" aria-hidden="true"></span>What are you labeling?</legend>
					<div class="yp-fl__cards" data-fl-containers role="radiogroup" aria-label="Packaging"></div>
				</fieldset>

				<fieldset class="yp-fl__step">
					<legend><span class="yp-fl__n" aria-hidden="true"></span>Label set</legend>
					<div class="yp-fl__options" data-fl-sets role="radiogroup" aria-label="Label set"></div>
				</fieldset>

				<fieldset class="yp-fl__step">
					<legend><span class="yp-fl__n" aria-hidden="true"></span>Pick a style <small>All 6 fit every size</small></legend>
					<div class="yp-fl__styles" data-fl-styles role="radiogroup" aria-label="Style"></div>
					<div class="yp-fl__field">
						<label for="yp-fl-logo">Logo <small>optional, replaces the brand line</small></label>
						<input type="file" id="yp-fl-logo" accept="image/png,image/jpeg,image/webp" />
						<p class="yp-fl__hint" data-fl-upload-status></p>
					</div>
				</fieldset>

				<fieldset class="yp-fl__step">
					<legend><span class="yp-fl__n" aria-hidden="true"></span>Product</legend>
					<div class="yp-fl__grid2">
						<div class="yp-fl__field">
							<label for="yp-fl-brand">Brand or kitchen name</label>
							<input type="text" id="yp-fl-brand" maxlength="32" autocomplete="organization" placeholder="Hilltop Farm" />
						</div>
						<div class="yp-fl__field">
							<label for="yp-fl-product">Product name <i>*</i> <small>what it is</small></label>
							<input type="text" id="yp-fl-product" maxlength="40" placeholder="Strawberry Jam" />
						</div>
					</div>
					<div class="yp-fl__grid2">
						<div class="yp-fl__field">
							<label for="yp-fl-tagline">Tagline <small>optional</small></label>
							<input type="text" id="yp-fl-tagline" maxlength="48" placeholder="Small batch · hand-stirred" />
						</div>
						<div class="yp-fl__field">
							<label for="yp-fl-count">Count <small>optional</small></label>
							<input type="text" id="yp-fl-count" maxlength="24" placeholder="12 cookies" />
						</div>
					</div>
					<div class="yp-fl__net">
						<div class="yp-fl__field">
							<label for="yp-fl-net">Net weight or volume <i data-fl-req-info>*</i></label>
							<input type="text" id="yp-fl-net" inputmode="decimal" maxlength="8" placeholder="9" />
						</div>
						<div class="yp-fl__field">
							<label for="yp-fl-unit">Unit</label>
							<select id="yp-fl-unit">
								<option value="oz">oz (weight)</option>
								<option value="lb">lb</option>
								<option value="fl oz">fl oz (liquid)</option>
								<option value="g">g</option>
								<option value="kg">kg</option>
								<option value="mL">mL</option>
								<option value="L">L</option>
							</select>
						</div>
					</div>
					<p class="yp-fl__hint" data-fl-net-preview>Weight for solids, fluid ounces for liquids. We add the metric for you.</p>
				</fieldset>

				<fieldset class="yp-fl__step" data-fl-info-only>
					<legend><span class="yp-fl__n" aria-hidden="true"></span>Ingredients <i>*</i> <small>Heaviest first</small></legend>
					<ul class="yp-fl__ingr-list" data-fl-ingr-list hidden></ul>
					<div class="yp-fl__ingr-add">
						<label class="screen-reader-text" for="yp-fl-ingr-add">Add an ingredient</label>
						<textarea id="yp-fl-ingr-add" rows="1" placeholder="Add an ingredient, or paste your whole list"></textarea>
						<button type="button" class="yp-fl-btn yp-fl-btn--outline" data-fl-ingr-add>Add</button>
					</div>
					<p class="yp-fl__hint">Use the arrows to reorder. Store-bought parts (like chocolate chips) can list their own ingredients, which print in brackets.</p>
					<div class="yp-fl__printline" data-fl-ingr-preview></div>
				</fieldset>

				<fieldset class="yp-fl__step" data-fl-info-only>
					<legend><span class="yp-fl__n" aria-hidden="true"></span>Allergens <small>The 9 major US allergens</small></legend>
					<div class="yp-fl__spot" data-fl-spotted hidden></div>
					<div class="yp-fl__allergens" data-fl-allergens></div>
					<div class="yp-fl__field" data-fl-detail="tree_nuts" hidden>
						<label for="yp-fl-detail-tree_nuts">Which tree nuts? <small>they print by name</small></label>
						<input type="text" id="yp-fl-detail-tree_nuts" maxlength="80" placeholder="pecans, almonds" />
					</div>
					<div class="yp-fl__field" data-fl-detail="fish" hidden>
						<label for="yp-fl-detail-fish">Which fish?</label>
						<input type="text" id="yp-fl-detail-fish" maxlength="80" placeholder="salmon" />
					</div>
					<div class="yp-fl__field" data-fl-detail="shellfish" hidden>
						<label for="yp-fl-detail-shellfish">Which shellfish?</label>
						<input type="text" id="yp-fl-detail-shellfish" maxlength="80" placeholder="shrimp" />
					</div>
					<div class="yp-fl__printline" data-fl-contains-preview></div>
					<div class="yp-fl__field">
						<label for="yp-fl-shared">Shared kitchen line <small>optional</small></label>
						<input type="text" id="yp-fl-shared" maxlength="140" placeholder="Made in a kitchen that also handles peanuts and milk." />
					</div>
				</fieldset>

				<fieldset class="yp-fl__step">
					<legend><span class="yp-fl__n" aria-hidden="true"></span><span data-fl-info-only>Maker &amp; dates</span><span data-fl-no-info hidden>Dates</span></legend>
					<div data-fl-info-only>
						<button type="button" class="yp-fl__link yp-fl__use-account" data-fl-use-account hidden>Use my account&rsquo;s name and address</button>
						<div class="yp-fl__grid2">
							<div class="yp-fl__field">
								<label for="yp-fl-business">Business name <i>*</i></label>
								<input type="text" id="yp-fl-business" maxlength="48" autocomplete="organization" placeholder="Hilltop Farm Kitchen" />
							</div>
							<div class="yp-fl__field">
								<label for="yp-fl-website">Website <small>optional</small></label>
								<input type="text" id="yp-fl-website" maxlength="60" inputmode="url" placeholder="hilltopfarmkitchen.com" />
							</div>
						</div>
						<label class="yp-fl__check yp-fl__check--small"><input type="checkbox" id="yp-fl-qr" /> <span>Print my website as a QR code</span></label>
						<div class="yp-fl__field">
							<label for="yp-fl-address">Address <i>*</i> <small>city, state and ZIP at least</small></label>
							<input type="text" id="yp-fl-address" maxlength="120" autocomplete="street-address" placeholder="1450 Orchard Ln, Springfield, OR 97477" />
						</div>
						<div class="yp-fl__field">
							<label for="yp-fl-state">Your state <small>for the home kitchen statement</small></label>
							<select id="yp-fl-state" data-fl-state>
								<option value="">Pick your state</option>
							</select>
						</div>
						<div class="yp-fl__suggest" data-fl-state-suggest role="status" aria-live="polite" hidden></div>
						<div class="yp-fl__field">
							<label for="yp-fl-statement">Home kitchen statement <small>if your state asks for one</small></label>
							<textarea id="yp-fl-statement" rows="2" maxlength="400" placeholder="Made in a home kitchen that is not inspected by the state."></textarea>
							<p class="yp-fl__hint">We print it exactly as you type it, at 10-point or larger.</p>
						</div>
						<p class="yp-fl__hint" data-fl-nutrition-off hidden>Need a Nutrition Facts panel? Pick <b>Pouch or bag</b> with <b>Front + back</b> and you can upload yours for the back label.</p>
						<div class="yp-fl__field">
							<label for="yp-fl-storage">Storage <small>optional</small></label>
							<input type="text" id="yp-fl-storage" maxlength="120" placeholder="Refrigerate after opening." />
						</div>
					</div>
					<p class="yp-fl__label">Dates <small>optional</small></p>
					<div class="yp-fl__grid3">
						<div class="yp-fl__field">
							<label for="yp-fl-batch">Batch</label>
							<input type="text" id="yp-fl-batch" maxlength="20" placeholder="12" />
						</div>
						<div class="yp-fl__field">
							<label for="yp-fl-made">Made on</label>
							<input type="text" id="yp-fl-made" maxlength="20" placeholder="11/28/26" />
						</div>
						<div class="yp-fl__field">
							<label for="yp-fl-best">Best by</label>
							<input type="text" id="yp-fl-best" maxlength="20" placeholder="11/2027" />
						</div>
					</div>
					<label class="yp-fl__check yp-fl__check--small"><input type="checkbox" id="yp-fl-best-blank" /> <span>Leave a blank &ldquo;Best by&rdquo; line to write or stamp myself</span></label>
					<p class="yp-fl__hint" data-fl-dates-where></p>
					<div class="yp-fl__field" data-fl-nutrition hidden>
						<label for="yp-fl-nutrition-file">Nutrition Facts panel <small>optional, prints on the back label</small></label>
						<input type="file" id="yp-fl-nutrition-file" accept="image/png,image/jpeg,image/webp" />
						<p class="yp-fl__hint" data-fl-upload-status></p>
					</div>
				</fieldset>

				<fieldset class="yp-fl__step">
					<legend><span class="yp-fl__n" aria-hidden="true"></span>Material</legend>
					<div class="yp-fl__chips" data-fl-materials role="radiogroup" aria-label="Material"></div>
					<label class="yp-fl__check yp-fl__check--small"><input type="checkbox" id="yp-fl-proof" /> <span>Email me a proof before printing <small>adds about a day</small></span></label>
				</fieldset>

				<label class="yp-fl__check yp-fl__confirm" data-fl-confirm-wrap>
					<input type="checkbox" id="yp-fl-confirm" />
					<span><b>I checked my ingredients, allergens and address.</b> YeffoDesign prints them exactly as typed and doesn&rsquo;t review them for legal requirements.</span>
				</label>

				<div class="yp-fl__sum">
					<p class="yp-fl__sum-h" id="yp-fl-qty-h">How many of each?</p>
					<div class="yp-fl__qty" role="group" aria-labelledby="yp-fl-qty-h">
						<button type="button" data-fl-qty="25" aria-pressed="false">25</button>
						<button type="button" data-fl-qty="50" aria-pressed="false">50</button>
						<button type="button" data-fl-qty="100" aria-pressed="true">100</button>
						<button type="button" data-fl-qty="250" aria-pressed="false">250</button>
						<button type="button" data-fl-qty="500" aria-pressed="false">500</button>
						<label class="yp-fl__qty-other"><span class="screen-reader-text">Other quantity</span><input type="number" id="yp-fl-qty" min="10" max="10000" step="1" value="100" /></label>
					</div>
					<div data-fl-sum-rows></div>
					<div class="yp-fl__total"><span data-fl-each></span><strong data-fl-total>&mdash;</strong></div>
					<button type="submit" class="yp-fl-btn yp-fl-btn--accent yp-fl__add" data-fl-add>Add to cart &rarr;</button>
					<div class="yp-fl__note" data-fl-note role="status" aria-live="polite"></div>
					<small class="yp-fl__sum-foot">Printed to order &middot; free proof on request</small>
				</div>
			</form>
		</div>
	</section>

	<section class="yp-fl-section yp-fl-section--tint" aria-labelledby="yp-fl-guide-h">
		<div class="yp-fl-head">
			<p class="yp-fl-eyebrow">Good to know</p>
			<h2 id="yp-fl-guide-h">What usually goes on a food label</h2>
			<p>The builder asks for each of these, so nothing gets left off.</p>
		</div>
		<div class="yp-fl-guide">
			<div class="yp-fl-guide__pics" data-fl-guide>
				<figure data-fl-guide-piece="front"><canvas role="img" aria-label="Sample front label"></canvas><figcaption>Front</figcaption></figure>
				<figure data-fl-guide-piece="back"><canvas role="img" aria-label="Sample back label"></canvas><figcaption>Back</figcaption></figure>
			</div>
			<div>
				<ol class="yp-fl-guide__list">
					<li><span class="yp-fl__pin">1</span><div><b>Product name</b><p>The common name of the food, on the front: &ldquo;Strawberry Jam&rdquo;, &ldquo;Maple Pecan Granola&rdquo;.</p></div></li>
					<li><span class="yp-fl__pin">2</span><div><b>Net weight</b><p>On the front, near the bottom, in ounces and grams. The builder adds the grams.</p></div></li>
					<li><span class="yp-fl__pin">3</span><div><b>Ingredients, heaviest first</b><p>In order by weight. Store-bought parts list their own ingredients.</p></div></li>
					<li><span class="yp-fl__pin">4</span><div><b>Allergens</b><p>The 9 major US allergens: milk, eggs, fish, shellfish, tree nuts, peanuts, wheat, soy and sesame, usually in a &ldquo;Contains:&rdquo; line.</p></div></li>
					<li><span class="yp-fl__pin">5</span><div><b>Maker name and address</b><p>The business name with city, state and ZIP.</p></div></li>
					<li><span class="yp-fl__pin is-optional">6</span><div><b>Home kitchen statement</b><p>Many states&rsquo; cottage food rules ask for set wording.</p></div></li>
					<li><span class="yp-fl__pin is-optional">7</span><div><b>Dates and Nutrition Facts</b><p>Best-by and batch dates are optional but popular. Many small makers qualify for a Nutrition Facts exemption, but not all: upload your panel on a Front + back pouch set if you need one.</p></div></li>
				</ol>
				<p class="yp-fl-guide__disc">This is a general checklist, not legal advice. Rules depend on your state and your product, so check with your state&rsquo;s agriculture or health department before you sell.</p>
			</div>
		</div>
	</section>

	<section class="yp-fl-section" aria-labelledby="yp-fl-price-h">
		<div class="yp-fl-head">
			<p class="yp-fl-eyebrow">Pricing</p>
			<h2 id="yp-fl-price-h">Same simple pricing as stickers</h2>
			<p>Priced by size. Bulk discounts apply automatically and count every label and sticker in your cart.</p>
		</div>
		<table class="yp-fl-prices">
			<thead><tr><th scope="col">Label</th><th scope="col">Fits</th><th scope="col">Each at 100</th></tr></thead>
			<tbody>
				<tr><td><b>Jar wrap 6&times;2&Prime;</b></td><td>8&ndash;16 oz jars</td><td data-fl-price="wrap">&mdash;</td></tr>
				<tr><td><b>Pouch label 3.5&times;4.5&Prime;</b></td><td>Pouches, bags</td><td data-fl-price="all">&mdash;</td></tr>
				<tr><td><b>Box label 4&times;2.5&Prime;</b></td><td>Bakery boxes, tins</td><td data-fl-price="box">&mdash;</td></tr>
				<tr><td><b>Lid sticker 2.5&Prime; round</b></td><td>Regular-mouth lids</td><td data-fl-price="lid">&mdash;</td></tr>
				<tr><td><b>Date seal 1.75&Prime; round</b></td><td>Seals, date dots</td><td data-fl-price="seal">&mdash;</td></tr>
			</tbody>
		</table>
		<p class="yp-fl__hint yp-fl-prices__note">Need another size? The <a href="/custom-stickers/">Sticker Designer</a> makes any size, priced by area.</p>
	</section>
</div>
<!-- /wp:html -->
