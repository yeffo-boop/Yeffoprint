<?php
/**
 * Dose Tracker "What's new" entries, newest first. Shown on the Me tab
 * and as a one-time banner on Today when there's something the customer
 * hasn't seen yet.
 *
 * Direct request (Jeff): keep this updated every time a tracker feature
 * ships. Every PR that changes what customers see in the tracker adds an
 * entry at the top: `id` must be new and sort after the previous one
 * (date plus a letter), `title` a few words, `text` one or two plain
 * sentences written for customers.
 */

defined( 'ABSPATH' ) || exit;

return [
	[
		'id'    => '2026-12-01b',
		'date'  => '2026-12-01',
		'title' => 'QR cap stickers with your labels',
		'text'  => 'Ordering labels from Supply? Tick “Add matching QR cap stickers” on the last step. Each cap is linked to its Supply line, so tapping “Used one” after a scan takes a vial off here.',
	],
	[
		'id'    => '2026-12-01a',
		'date'  => '2026-12-01',
		'title' => 'Vial-top QR stickers count down Supply',
		'text'  => 'Got our vial-top QR stickers? In My Account › QR Links, link a vial page to a line in Supply. Tapping “Used one” after you scan the cap then takes a vial off here too.',
	],
	[
		'id'    => '2026-11-18e',
		'date'  => '2026-11-18',
		'title' => 'A tidier look',
		'text'  => 'The + button now shows everything you can add on one screen, Progress starts with your weight, and Me is shorter with one Settings card (now with units). Turn on reminders right from Today, and the chart’s dose labels no longer overlap.',
	],
	[
		'id'    => '2026-11-18d',
		'date'  => '2026-11-18',
		'title' => 'YeffoHealth en español',
		'text'  => 'YeffoHealth now speaks Spanish. It switches on by itself when your phone is set to Spanish, or pick it under Me › Settings.',
	],
	[
		'id'    => '2026-11-18c',
		'date'  => '2026-11-18',
		'title' => 'Back up, restore and import',
		'text'  => 'Me › Backup, restore & import saves everything to one file and brings it back later. Coming from another tracker app? Pick its CSV export and your past doses and weigh-ins come in too.',
	],
	[
		'id'    => '2026-11-18b',
		'date'  => '2026-11-18',
		'title' => 'Smarter injection sites',
		'text'  => 'The spot picker now warns you when a spot was used in the last couple of days or keeps getting sore, and suggests those spots last. History shows tips like a spot that’s carrying most of your shots.',
	],
	[
		'id'    => '2026-11-18a',
		'date'  => '2026-11-18',
		'title' => 'Goal weight and maintenance',
		'text'  => 'Set a goal weight on Progress to see how far you’ve come and how far to go, with your goal on the chart. Once you reach it, switch to maintenance to keep a range around it and see when your weight drifts.',
	],
	[
		'id'    => '2026-11-15a',
		'date'  => '2026-11-15',
		'title' => 'Tabs on the side on iPhone Duo',
		'text'  => 'On an iPhone Duo, where the clock and status icons run down the side of the screen, the Today, Progress, Add, Supply and Calculator buttons now sit in that side strip under the clock, so more of the screen is left for your day. Other phones keep the bar along the bottom.',
	],
	[
		'id'    => '2026-11-09b',
		'date'  => '2026-11-09',
		'title' => 'Length and weeks on/off work together',
		'text'  => 'If you set a Length that ends before your weeks on are done, the edit screen now warns you and offers to clear it, so your on/off cycle keeps repeating instead of stopping early.',
	],
	[
		'id'    => '2026-11-09a',
		'date'  => '2026-11-09',
		'title' => 'Clearer weeks on and off',
		'text'  => 'When a cycle goes into its off weeks or reaches its set length, Today now says so, shows the start date the weeks count from, and has a Change link if that date is wrong. Pausing something with a cycle now stops the clock, so it picks up where it left off when you turn it back on.',
	],
	[
		'id'    => '2026-10-30a',
		'date'  => '2026-10-30',
		'title' => 'Made for bigger screens',
		'text'  => 'On a foldable phone opened up, a tablet or a computer, Today, Progress, Supply and the Calculator now use two side-by-side panels, so you see more at once. On a regular phone nothing changes.',
	],
	[
		'id'    => '2026-10-14a',
		'date'  => '2026-10-14',
		'title' => 'YeffoHealth is on Google Play',
		'text'  => 'Android users can now install the YeffoHealth app from the Google Play Store. Sign in with the same account and everything is already there, with reminders that arrive right on your phone and a Home Screen widget.',
	],
	[
		'id'    => '2026-10-11a',
		'date'  => '2026-10-11',
		'title' => 'Search foods and scan barcodes',
		'text'  => 'On the Food & water card, search any food or scan a package\'s barcode, pick how much you had, and its calories, protein, carbs and fat add to your day. Save foods you eat often to My foods for one-tap adding.',
	],
	[
		'id'    => '2026-10-10r',
		'date'  => '2026-10-10',
		'title' => 'Food & water',
		'text'  => 'Keep count of protein, water and calories against your own daily goals. Turn it on from + Add, then tap to add a glass of water or 10 g of protein right on Today. Progress shows how your days add up.',
	],
	[
		'id'    => '2026-10-10q',
		'date'  => '2026-10-10',
		'title' => 'Estimated levels',
		'text'  => 'The Progress tab now charts roughly how much of each medication is still active, worked out from its half-life and the doses you logged, with the week ahead dashed in. It\'s an estimate, not a measurement.',
	],
	[
		'id'    => '2026-10-10p',
		'date'  => '2026-10-10',
		'title' => 'Compound library',
		'text'  => 'Look up the half-life, approval status and storage for common peptides, hormones and medications. Find it on Me under Tools.',
	],
	[
		'id'    => '2026-10-10n',
		'date'  => '2026-10-10',
		'title' => 'Add your profile picture',
		'text'  => 'Tap your initial at the top, then the circle on Me, to add a photo of yourself. It\'s also your picture on your YeffoDesign account, and you can change it in My Account too.',
	],
	[
		'id'    => '2026-10-10m',
		'date'  => '2026-10-10',
		'title' => 'Pens look like pens',
		'text'  => 'On the Supply tab, pens you\'ve mixed now show an injection pen picture instead of a vial, so you can tell them apart at a glance.',
	],
	[
		'id'    => '2026-10-10k',
		'date'  => '2026-10-10',
		'title' => 'The calculator is now a tab',
		'text'  => 'The dose calculator lives inside YeffoHealth now: tap Calculator at the bottom for peptides, HGH and HCG, hormones and blends, and save the result as a vial in one tap. Me moved to your initial at the top, next to the bell. Friends can use the calculator without an account too.',
	],
	[
		'id'    => '2026-10-06c',
		'date'  => '2026-10-06',
		'title' => 'Snooze a reminder',
		'text'  => 'Not ready for a dose yet? Tap "Remind me in 30 min" on the reminder, or on the dose in Today, and we\'ll remind you again.',
	],
	[
		'id'    => '2026-10-06b',
		'date'  => '2026-10-06',
		'title' => 'Lab results',
		'text'  => 'Keep your bloodwork on the Progress tab. Add results like testosterone, estradiol or A1C from your lab report, see each test charted with your doses underneath, and see which results are outside the normal range. They\'re in your PDF report too.',
	],
	[
		'id'    => '2026-10-06a',
		'date'  => '2026-10-06',
		'title' => 'Dark mode and a new look',
		'text'  => 'YeffoHealth now goes dark when your phone does. You can also pick Light or Dark on the Me tab. There\'s a new bar at the top too: tap the bell to set up reminders.',
	],
	[
		'id'    => '2026-10-04b',
		'date'  => '2026-10-04',
		'title' => 'Meet YeffoHealth',
		'text'  => 'The Dose Tracker has a new name: YeffoHealth. Everything you\'ve logged is right where you left it. It has a new icon too. If it\'s on your Home Screen, the new name and icon show up the next time your phone refreshes the app, or remove it and add it again to see them now.',
	],
	[
		'id'    => '2026-10-04a',
		'date'  => '2026-10-04',
		'title' => 'Stay signed in',
		'text'  => 'If you added the tracker to your Home Screen, it now keeps you signed in instead of asking you to log in every time you open it. Sign in once more and you\'re set. Signing out still works the same and clears your data from the phone.',
	],
	[
		'id'    => '2026-10-03b',
		'date'  => '2026-10-03',
		'title' => 'New Progress tab and Add menu',
		'text'  => 'Progress now has its own tab for your weight, measurements and photos. Today shows your week at a glance, and the calendar button next to the date opens your full history and PDF report. The + button now lets you log a dose, add a medication, mix a vial, or log your weight or a photo from anywhere.',
	],
	[
		'id'    => '2026-10-03a',
		'date'  => '2026-10-03',
		'title' => 'Dosage for pills',
		'text'  => 'Adding a tablet or capsule now asks for its dosage too, like 500 mg, next to how many you take. Today, History, reminders and your PDF report show both, for example "2 tablets (500 mg each)".',
	],
	[
		'id'    => '2026-10-02h',
		'date'  => '2026-10-02',
		'title' => 'Progress log',
		'text'  => 'Track your weight, measurements and progress photos on History > Progress. Each chart shows the doses you took underneath, so you can see what changed when. Photos are encrypted like everything else and only you can see them.',
	],
	[
		'id'    => '2026-10-02g',
		'date'  => '2026-10-02',
		'title' => 'Printable report',
		'text'  => 'Seeing a doctor or coach? On the History tab, tap "Create PDF report" to make a clean PDF of your medications, doses taken, side effects, injection spots and progress for any time period. It\'s made on your phone and only shared if you share it.',
	],
	[
		'id'    => '2026-10-02f',
		'date'  => '2026-10-02',
		'title' => 'Reorder labels from Supply',
		'text'  => 'When a vial is running low, Supply now has an "Order labels" button so you can get labels for the new vials at the same time. The compound and strength are filled in for you.',
	],
	[
		'id'    => '2026-10-02e',
		'date'  => '2026-10-02',
		'title' => 'Vial expiry countdown',
		'text'  => 'Mixed vials now count down from the day you mixed them (28 days unless you change it for that vial). Supply shows the days left, Today warns you a few days before, and you can get a reminder before one expires.',
	],
	[
		'id'    => '2026-10-02d',
		'date'  => '2026-10-02',
		'title' => 'Cycles and titration',
		'text'  => 'Edit a medication to plan weeks on and weeks off, or to raise the dose over time (for example, up 0.25 mg every 4 weeks). Your schedule, reminders and supply plan follow the plan automatically.',
	],
	[
		'id'    => '2026-10-02c',
		'date'  => '2026-10-02',
		'title' => 'How you felt',
		'text'  => 'Tap a taken dose to note how you felt: nausea, headache, good sleep, more energy or your own tags. History shows which ones come up most and whether they followed a dose increase.',
	],
	[
		'id'    => '2026-10-02b',
		'date'  => '2026-10-02',
		'title' => 'Injection site rotation',
		'text'  => 'Each injection now shows the next spot to use, picked from the one that has rested longest. Tap "Change" to choose a different spot on the body map, and see where you\'ve injected lately on the History tab. Choose the spots you use when you edit a peptide.',
	],
	[
		'id'    => '2026-10-02a',
		'date'  => '2026-10-02',
		'title' => 'Help & feedback',
		'text'  => 'Got a question, found a problem or have an idea? Open the Me tab and tap Help & feedback to send us a note, with a screenshot if you like. We reply by email, and your tracker data is only included if you turn it on.',
	],
	[
		'id'    => '2026-09-29x',
		'date'  => '2026-09-29',
		'title' => 'Bac water in your supply',
		'text'  => 'Add your bac water on Supply > On hand. It counts down by the water you use each time you mix a vial, and you\'ll get a heads-up before you run short for your next mix.',
	],
	[
		'id'    => '2026-09-29w',
		'date'  => '2026-09-29',
		'title' => 'Private reminders',
		'text'  => 'Don\'t want medication names on your lock screen? On the Me tab, turn off "Show names in reminders" and dose and supply notifications will just say something is due.',
	],
	[
		'id'    => '2026-09-29v',
		'date'  => '2026-09-29',
		'title' => 'Travel mode',
		'text'  => 'Flying somewhere with a different time zone? Today asks how to handle your reminders: ease into local time a couple of hours a day, switch right away, or keep your home time.',
	],
	[
		'id'    => '2026-09-29u',
		'date'  => '2026-09-29',
		'title' => 'Share a protocol',
		'text'  => 'Open any peptide or medication and tap "Share this protocol" to send a link with the dose and schedule (and how to mix it, if you like). Whoever opens it can add it to their own tracker in one tap. Your name and history are never included, and you can stop any link from Me › Shared links.',
	],
	[
		'id'    => '2026-09-29t',
		'date'  => '2026-09-29',
		'title' => 'Your whole supply',
		'text'  => 'The Vials tab is now Supply. Add the vials, pens and pills you have at home to see how long they\'ll last, plan when to mix each new vial, and get a heads-up before you run low.',
	],
	[
		'id'    => '2026-09-29s',
		'date'  => '2026-09-29',
		'title' => 'Extra privacy on shared devices',
		'text'  => 'Signing out anywhere on YeffoDesign now also clears the tracker copy saved on that device, so the next person to use it can\'t see your entries.',
	],
	[
		'id'    => '2026-09-28c',
		'date'  => '2026-09-28',
		'title' => 'Blends',
		'text'  => 'Tracking a blend like BPC-157 + TB-500? When you mix a vial, pick "Blend" and enter each peptide. It works for vials you bought blended and ones you mix yourself. Dose by the whole blend or by one peptide, and every dose shows how much of each you\'re getting.',
	],
	[
		'id'    => '2026-09-28b',
		'date'  => '2026-09-28',
		'title' => 'Multi-dose pens',
		'text'  => 'Using a pen instead of a syringe? Pick "Multi-dose pen" when you add an injection, then mix your pen just like a vial (3 mL is filled in for you). Each dose shows the units to dial and how many doses are left in the pen.',
	],
	[
		'id'    => '2026-09-28a',
		'date'  => '2026-09-28',
		'title' => 'Track any medication',
		'text'  => 'The tracker now works for more than peptides. Choose how you take it (pill, nasal spray, inhaler, patch, drops and more), with matching units like tablets and sprays. Start typing a name for suggestions, or enter anything.',
	],
	[
		'id'    => '2026-09-27b',
		'date'  => '2026-09-27',
		'title' => 'Order labels from your vials',
		'text'  => 'On the Vials tab, tap "Order labels" to get a label for every vial in one order, with each peptide and strength filled in.',
	],
	[
		'id'    => '2026-09-27a',
		'date'  => '2026-09-27',
		'title' => 'Dose Tracker is here',
		'text'  => 'Log doses, see how many units to draw, keep track of your vials and get reminders when it\'s time. Everything you enter is encrypted.',
	],
];
