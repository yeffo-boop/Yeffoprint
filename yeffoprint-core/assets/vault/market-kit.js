/**
 * YeffoMarket: table displays for makers and vendors. Used by the live preview
 * and the print file (yeffovault-worker.js), with the shapes in kit-tools.js.
 *
 * A piece is { kind, made: { option: value }, words: { key: text }, rows: [ { name, price } ], font, icon },
 * checked by clean() in class-print-kit.php. texts() says which words it carries
 * and how much room each has; the page turns them into outlines with words() in
 * yeffovault-art.js, and build() takes those back.
 *
 * Signs, tags and name plates print lying on their faces, so words are flush and
 * crisp. A price stand's front lies up, because its number track stands on it. mm.
 */
const IN = 25.4;
const INK = 0.6; // words, set into the face
const DEEP = 1; // a face color, thick enough that what's behind doesn't show
const PLATE = { t: 2.2, sunk: 1.4, clear: 0.2 }; // glued-in name plates
const SIGN = { t: 5, slot: 11, lean: 8, base: { d: 62, h: 18, at: 18 }, clear: 0.2 };
const PRICE = { w: 78, h: 60, t: 4, slot: 9, lean: 14, base: { d: 46, h: 13, at: 11 } };
const TILE = { w: 12, dot: 6, h: 25, t: 2.6, slope: 1.7, gap: 0.25, y: 21.5 };
export const TILES = ['$', '.', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '5']; // what every stand comes with
const CARD = { wide: { w: 93, front: 34, back: 46, name: 20 }, tall: { w: 55, front: 48, back: 72, name: 22 }, d: 24, wall: 3, floor: 3 };
const RISER = { rise: 38, top: 3, wall: 2.4, front: 3.4, leg: 26, plate: 27 };
const BAR = { w: 172, post: 9, t: 8, bar: 3.2, tall: 11, slot: 14, base: { d: 76, h: 24 }, pairs: 6 };
const CLIP = { w: 120, h: 62, t: 3.6, hook: 15, x: 36, pad: 24, sunk: 1, thick: 3 };
export const CRATE = { half: 16.5, threequarter: 23, inch: 29.5 }; // from the tag's back to the hook's leg: the board, the pad and a little room

const signSize = (made) => {
	const w = +made.width * IN;
	return { w, h: w * { oval: 0.56, rect: 0.5, arch: 0.6 }[made.shape] };
};

/** The words: [ { key, text, x, y, w, h (the room, x,y = its middle), font, lines, cap = letter height when it's fixed } ]. */
export function texts(s) {
	const out = [];
	const add = (key, text, x, y, w, h, font = 'bold', lines = 1) => text && out.push({ key, text, x, y, w, h, font, lines });
	const w = s.words || {};
	if ('sign' === s.kind) {
		const { w: W, h: H } = signSize(s.made);
		const k = W / 229;
		const up = 'arch' === s.made.shape ? -0.06 : 0;
		const mid = H * (0.5 + up) + (w.line ? 5 : 0) * k - (s.icon ? 5 : 0) * k;
		add('name', w.name, 0, mid, W * ('rect' === s.made.shape ? 0.82 : 0.76), H * (s.icon ? 0.34 : 0.4), s.font, 2);
		add('line', w.line, 0, H * (0.215 + up * 0.6), W * ('oval' === s.made.shape ? 0.52 : 0.72), 10 * k);
	} else if ('price' === s.kind) {
		s.rows.forEach((r, i) => add('row' + i, r.name, 0, PRICE.h - 11, PRICE.w - 12, 8));
		[...new Set(TILES)].forEach((c) => out.push({ key: 'tile' + c, text: c, x: 0, y: 0, w: TILE.w - 1, h: TILE.h - 2, font: 'bold', cap: 13 }));
	} else if ('card' === s.kind) {
		const c = CARD[s.made.way];
		const side = s.icon && 'wide' === s.made.way;
		// Beside the icon on the wide one, under it on the tall one.
		if (side) add('name', w.name, 13, 0, c.w - 38, c.name - 5, s.font, 2);
		else add('name', w.name, 0, s.icon ? -8 : 0, c.w - 8, s.icon ? 15 : 24, s.font, 2);
	} else if ('riser' === s.kind) {
		add('name', w.name, 0, 0, +s.made.width * IN - 34 - (s.icon ? 56 : 0), RISER.plate - 8, s.font);
	} else if ('earring' === s.kind) {
		add('name', w.name, 0, 0, BAR.w - 30 - (s.icon ? 40 : 0), 13.5, s.font);
	} else if ('clip' === s.kind) {
		s.rows.forEach((r, i) => {
			add('row' + i, r.name, 0, r.price ? CLIP.h - 15 : CLIP.h / 2, CLIP.w - 20, r.price ? 10 : 26, 'bold', r.price ? 1 : 2);
			add('price' + i, r.price, 0, 23, CLIP.w - 22, r.name ? 25 : 34);
		});
	}
	return out;
}

/** The number tiles that show a typed price: "18" and "$18" both read $18. */
export const tilesFor = (price) => {
	const list = [...String(price || '')].filter((c) => TILES.includes(c));
	return list.length && !list.includes('$') ? ['$', ...list] : list;
};

export function createMarket(wasm, T) {
	const { Manifold } = wasm;
	const { now, none, has, U2, U, rect, round, circle, ellipse, poly, box, flat, icon, face, item, solid, leaning, block } = T;
	let screen = false;

	const lettering = (s, words) => {
		const all = texts(s);
		return (key, x = null, y = null) => {
			const t = all.find((q) => q.key === key);
			return t && words[key] ? flat(words[key]).translate([null === x ? t.x : x, null === y ? t.y : y]) : none();
		};
	};

	/** A name plate glued into an upright front at y = `y`: { item, cut }. Null with nothing on it. */
	function badge(shape, layers, y, z) {
		if (!layers.some(([, cs]) => has(cs))) return null;
		const b = shape.bounds();
		const [w, h] = [b.max[0] - b.min[0], b.max[1] - b.min[1]];
		const m = leaning(0, y + PLATE.sunk - PLATE.t, z);
		const made = face({ body: 'frame', outline: shape, thick: PLATE.t, layers }, screen);
		return {
			item: item('Name plate, glue in', made, m),
			cut: box(-w / 2 - PLATE.clear, w / 2 + PLATE.clear, -h / 2 - PLATE.clear, h / 2 + PLATE.clear, PLATE.t - PLATE.sunk, PLATE.t + 0.1).transform(m),
		};
	}

	function sign(s, words) {
		const { w, h } = signSize(s.made);
		const k = w / 229;
		const put = lettering(s, words);
		// Cut flat at the bottom, where the base takes it.
		const whole = { oval: () => ellipse(w / 2, h / 2 + 4, 0, h / 2 - 4), rect: () => round(w, h + 20, 12, 0, h / 2 - 10), arch: () => U2([ellipse(w / 2, h * 0.62, 0, h * 0.38), rect(w, h * 0.38 + 20, 0, h * 0.19 - 10)]) }[s.made.shape]();
		const edge = whole.intersect(rect(500, 400, 0, 200));
		const tab = w * ('oval' === s.made.shape ? 0.5 : 0.72);
		const inner = whole.offset(-6 * k, 'Round', 2, 96).intersect(rect(500, 400, 0, 200 + ('oval' === s.made.shape ? 2.5 : 6) * k));
		const [out, back] = [9.5 * k, 9.5 * k + 1.4].map((q) => whole.offset(-q, 'Round', 2, 96).intersect(rect(500, 400, 0, 200 + ('oval' === s.made.shape ? 5 : 9.5) * k + (q > 9.5 * k ? 1.4 : 0))));
		const top = h * ('arch' === s.made.shape ? 0.8 : 0.795);
		const mark = 'sprig' === s.icon ? U2([icon('sprig', 27 * k).rotate(-90).translate([17 * k, top]), icon('sprig', 27 * k).rotate(90).translate([-17 * k, top])]) : icon(s.icon, 19 * k, 0, top);
		const made = face(
			{
				body: 'frame',
				outline: U2([edge, rect(tab, SIGN.slot + 6, 0, 6 - (SIGN.slot + 6) / 2)]),
				thick: SIGN.t,
				layers: [
					['ink', U2([put('name'), mark]), INK],
					['accent', U2([put('line'), out.subtract(back)]), INK],
					['front', inner, DEEP],
				],
			},
			screen
		);
		const B = SIGN.base;
		const y0 = -B.d / 2;
		const m = leaning(SIGN.lean, y0 + B.at, B.h);
		const W = tab + 22;
		const slot = box(-tab / 2 - SIGN.clear, tab / 2 + SIGN.clear, -SIGN.slot - 0.3, 6, -SIGN.clear, SIGN.t + SIGN.clear).transform(m);
		const base = now(block(round(W, B.d, 6), B.h).subtract(slot));
		return { objects: [item('Sign', made, m), solid('Base', 'frame', base)], size: { w, d: B.d, h: B.h + h * Math.cos((SIGN.lean * Math.PI) / 180) } };
	}

	/** Number track and tiles share this slope, so a tile can only leave sideways. */
	function priceStand(s, words, i, x) {
		const { w, h, t, slot, lean, base: B } = PRICE;
		const put = lettering(s, words);
		const label = put('row' + i);
		const head = round(w - 7, 13, 3, 0, h - 11);
		const made = face({ body: 'front', outline: U2([round(w, h, 4, 0, h / 2), rect(w - 10, slot + 6, 0, 6 - (slot + 6) / 2)]), thick: t, layers: [['frame', head.subtract(label), INK + 0.2]] }, screen);
		// The track stands on the face: z < 0. Drawn from the side: [ out from the face, up ].
		const half = TILE.h / 2 + TILE.gap;
		const tall = TILE.t + 0.5;
		const lip = (dir) => {
			const side = poly([[0.5, dir * half], [-tall, dir * (half - TILE.slope * (tall / TILE.t))], [-tall, dir * (half + 1.4)], [0.5, dir * (half + 3)]]);
			// Side view to solid: x along the track, first axis is z, second y.
			return side.extrude(w - 6).transform([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0, -(w - 6) / 2, 0, 0, 1]).translate(0, TILE.y, 0);
		};
		const stop = box(w / 2 - 5, w / 2 - 3, TILE.y - half - 1, TILE.y + half + 1, -tall, 0.5); // the reader's left
		made.body.front = U([made.body.front, lip(1), lip(-1), stop]);
		const y0 = -B.d / 2;
		const m = leaning(lean, y0 + B.at, B.h, x);
		const front = item('Front ' + (i + 1), made, m);
		// Prints on its back.
		front.flat = Object.fromEntries(Object.entries(front.flat).map(([p, q]) => [p, now(q.rotate([180, 0, 0]).translate(0, 0, t))]));
		const slotCut = box(-(w - 10) / 2 - 0.2, (w - 10) / 2 + 0.2, -slot - 0.3, 6, -0.2, t + 0.2).transform(leaning(lean, y0 + B.at, B.h));
		const base = now(block(round(w + 4, B.d, 5), B.h).subtract(slotCut));
		const list = [front, { name: 'Base ' + (i + 1), flat: { frame: base }, seen: [['frame', now(base.translate(x, 0, 0)), false]] }];
		// The tiles in the picture only; the set to print is below.
		const shown = tilesFor(s.rows[i].price).slice(0, 6);
		const wide = (c) => ('.' === c ? TILE.dot : TILE.w) + 0.3;
		let at = -shown.reduce((q, c) => q + wide(c), 0) / 2;
		shown.forEach((c) => {
			const made = tile(c, put);
			const there = (list, on) => Object.entries(list).map(([p, q]) => [p, now(q.translate(-(at + wide(c) / 2), TILE.y, -TILE.t).transform(m)), on]);
			list.push({ name: '', seen: [...there(made.body, false), ...there(made.faces, true)] });
			at += wide(c);
		});
		return list;
	}

	const tileShape = (c) => rect('.' === c ? TILE.dot : TILE.w, TILE.h - 2 * TILE.slope);
	/** One number tile on its face, its back wider so the track holds it. */
	function tile(c, put) {
		const made = face({ body: 'ink', outline: tileShape(c), thick: TILE.t, layers: [['front', put('tile' + c), INK]] }, screen);
		const w = '.' === c ? TILE.dot : TILE.w;
		const wedge = (dir) =>
			Manifold.hull([box(-w / 2, w / 2, ...[dir * (TILE.h / 2 - TILE.slope - 0.5), dir * (TILE.h / 2 - TILE.slope)].sort((a, b) => a - b), 0, 0.01), box(-w / 2, w / 2, ...[dir * (TILE.h / 2 - TILE.slope - 0.5), dir * (TILE.h / 2)].sort((a, b) => a - b), TILE.t - 0.6, TILE.t)]);
		made.body.ink = U([made.body.ink, wedge(1), wedge(-1)]);
		return made;
	}

	function price(s, words) {
		const put = lettering(s, words);
		const n = s.rows.length;
		const seen = screen ? Math.min(3, n) : n;
		const step = PRICE.w + 9;
		const objects = [];
		for (let i = 0; i < seen; i++) objects.push(...priceStand(s, words, i, (i - (seen - 1) / 2) * step));
		if (!screen) {
			// The full set for every stand, and more of a number when their own prices need it.
			const typed = s.rows.flatMap((r) => tilesFor(r.price));
			[...new Set(TILES)].forEach((c) => objects.push({ ...item('Tile ' + c, tile(c, put), null), kind: 'Number tiles', times: Math.max(n * TILES.filter((q) => q === c).length, typed.filter((q) => q === c).length) }));
		}
		return { objects, size: { w: seen * step - 5, d: PRICE.base.d, h: PRICE.base.h + PRICE.h } };
	}

	function card(s, words) {
		const c = CARD[s.made.way];
		const put = lettering(s, words);
		const W = c.w + 2 * CARD.wall;
		const D = CARD.d + 2 * CARD.wall;
		const y0 = -D / 2;
		const wall = (h, r) => round(W, h + 10, r, 0, h / 2 - 5).intersect(rect(300, 300, 0, 150));
		const upright = (cs, y) => cs.extrude(CARD.wall).transform([1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, y, 0, 1]);
		let body = U([upright(wall(c.front, 5), y0), upright(wall(c.back, 9), D / 2 - CARD.wall), ...[-1, 1].map((d) => box(d * W / 2 - (d > 0 ? CARD.wall : 0), d * W / 2 + (d > 0 ? 0 : CARD.wall), y0 + 1, D / 2 - 1, 0, 14)), block(round(W + 6, D + 8, 4), CARD.floor + 1, 0.8)]);
		const plateH = s.icon && 'tall' === s.made.way ? 38 : 'tall' === s.made.way ? 34 : 25;
		const side = 'wide' === s.made.way;
		const [ix, iy] = side ? [-c.w / 2 + 16, 0] : [0, 9];
		const disc = s.icon ? circle(side ? 10 : 8.5, ix, iy) : none();
		const b = badge(round(c.w - 3, plateH, 3), [['frame', icon(s.icon, side ? 14 : 12, ix, iy), INK], ['front', U2([disc, put('name')]), DEEP]], y0, CARD.floor + 1.5 + plateH / 2);
		const objects = [];
		if (b) {
			body = body.subtract(b.cut);
			objects.push(b.item);
		}
		body = now(body);
		objects.unshift(solid('Holder', 'frame', body));
		if (screen) {
			const [cw, ch] = side ? [88.9, 50.8] : [50.8, 88.9];
			objects.push({ name: '', seen: [['paper', now(box(-cw / 2, cw / 2, y0 + CARD.wall + 1, y0 + CARD.wall + 17, CARD.floor + 1, CARD.floor + 1 + ch)), false]] });
		}
		return { objects, size: { w: W + 6, d: D + 8, h: side ? 56 : 94 } };
	}

	/** Steps are separate benches, printed upside down, so nothing hangs and nothing is wasted behind the front. */
	function riser(s, words) {
		const n = +s.made.steps;
		const W = +s.made.width * IN;
		const D = +s.made.depth * IN;
		const { rise, top, wall, front, leg } = RISER;
		const put = lettering(s, words);
		const objects = [];
		const whole = n * D;
		for (let i = 0; i < n; i++) {
			const H = (i + 1) * rise;
			const y0 = -whole / 2 + i * D;
			const y1 = y0 + D - 0.4;
			const yc = (y0 + y1) / 2;
			const outer = block(round(W, D - 0.4, 3), H, 1).translate(0, yc, 0);
			const cuts = [box(-W / 2 + wall, W / 2 - wall, y0 + front, y1 - wall, -1, H - top)];
			// Open where the step in front hides it, and at the back: less plastic, same strength.
			if (i) cuts.push(box(-W / 2 + leg, W / 2 - leg, y0 - 1, y0 + front + 1, -1, i * rise - 8));
			cuts.push(box(-W / 2 + leg, W / 2 - leg, y1 - wall - 1, y1 + 1, -1, H - 16));
			// Room under neighboring walls for the U clips that hold two steps together.
			const notch = (y, y2) => [-1, 1].map((d) => box(d * (W / 2 - 15) - 6.2, d * (W / 2 - 15) + 6.2, y, y2, -1, 2.4));
			if (i) cuts.push(...notch(y0 - 1, y0 + front + 1));
			if (i < n - 1) cuts.push(...notch(y1 - wall - 1, y1 + 1));
			let bench = outer.subtract(U(cuts));
			bench = bench.add(box(-W / 2 + 1, W / 2 - 1, yc - 1, yc + 1, H - top - 10, H - top + 0.5)); // a rib under the middle
			if (!i) {
				const h = RISER.plate;
				const w = W - 16;
				const at = w / 2 - 17;
				const b = badge(round(w, h, 3), [['front', U2([put('name'), s.icon ? U2([icon(s.icon, 16, -at, 0), icon(s.icon, 16, at, 0)]) : none()]), DEEP]], y0, rise / 2 - 0.8);
				if (b) {
					bench = bench.subtract(b.cut);
					objects.push(b.item);
				}
			}
			bench = now(bench);
			objects.push(solid('Step ' + (i + 1), 'frame', bench, now(bench.translate(0, -yc, -H).rotate([180, 0, 0]))));
		}
		if (n > 1) {
			const gap = wall + front + 0.4 + 0.35;
			const u = rect(gap + 5, 16, 0, 8).subtract(rect(gap, 20, 0, 12.2));
			const clip = now(u.extrude(12));
			objects.push({ name: 'Clip', flat: { frame: clip }, seen: [], times: 2 * (n - 1) });
		}
		return { objects, size: { w: W, d: whole, h: n * rise } };
	}

	function earring(s, words) {
		const H = +s.made.height * IN - BAR.base.h;
		const n = +s.made.bars;
		const { w, post, t, bar, tall, slot, base: B } = BAR;
		const put = lettering(s, words);
		const r = w / 2;
		const squash = Math.min(1, (H * 0.36) / r);
		const loop = (inset) => {
			const q = r - inset;
			return U2([ellipse(q, r * squash - inset, 0, H - r * squash), rect(2 * q, H - r * squash + 60, 0, (H - r * squash) / 2 - 30)]);
		};
		const hoop = loop(0).subtract(loop(post)).intersect(rect(400, 400, 0, 200 - slot));
		const frame = U2([hoop, rect(w, slot, 0, -slot / 2)]);
		// Bars from 38 mm up to where the arch starts to close in.
		const [low, high] = [40, H - r * squash + r * squash * 0.42];
		const parts = [frame.mirror([1, 0]).extrude(t)];
		for (let i = 0; i < n; i++) {
			const y = low + ((high - low) * i) / (n - 1);
			let strip = rect(w, tall, 0, y).intersect(loop(post / 2));
			const pitch = (w - 2 * post - 14) / BAR.pairs;
			const spots = Array.from({ length: BAR.pairs }, (_, q) => (q - (BAR.pairs - 1) / 2) * pitch).flatMap((c) => [c - 5, c + 5]);
			// A hole for studs, and a notch above it so hooks and hoops stay put.
			strip = strip.subtract(U2(spots.flatMap((x) => [circle(0.95, x, y - 1.2, 20), poly([[x - 1.6, y + tall / 2 + 0.1], [x + 1.6, y + tall / 2 + 0.1], [x, y + tall / 2 - 1.8]])])));
			parts.push(strip.extrude(bar));
		}
		const rack = U(parts);
		const y0 = -B.d / 2;
		const m = leaning(0, -t / 2 + 6, B.h);
		const W = w + 20;
		const cuts = [box(-w / 2 - 0.2, w / 2 + 0.2, -slot - 0.3, 5, -0.2, t + 0.2).transform(m)];
		const h = 18;
		const at = (W - 14) / 2 - 11;
		const b = badge(round(W - 14, h, 2), [['front', U2([put('name'), s.icon ? U2([icon(s.icon, 14, -at, 0), icon(s.icon, 14, at, 0)]) : none()]), DEEP]], y0, (B.h - 1.6) / 2 + 0.4);
		const objects = [solid('Rack', 'frame', now(rack.transform(m)), rack)];
		if (b) {
			cuts.push(b.cut);
			objects.push(b.item);
		}
		objects.push(solid('Base', 'frame', now(block(round(W, B.d, 6), B.h).subtract(U(cuts)))));
		return { objects, size: { w: W, d: B.d, h: B.h + H } };
	}

	/** Tags for crates and baskets, with two hooks glued into the back. */
	function clip(s, words) {
		const { w, h, t, hook, x, pad, sunk, thick } = CLIP;
		const room = CRATE[s.made.crate];
		const put = lettering(s, words);
		const objects = [];
		const m = leaning(0, -t, 0);
		const seen = screen ? 1 : s.rows.length;
		for (let i = 0; i < seen; i++) {
			const edge = round(w, h, 7, 0, h / 2);
			const pocket = [-x, x].map((q) => box(q - hook / 2 - 0.2, q + hook / 2 + 0.2, h - 5 - pad, h - 4.8, t - sunk, t + 1));
			const made = face({ body: 'frame', outline: edge, thick: t, layers: [['frame', put('row' + i), INK], ['ink', put('price' + i), INK], ['front', edge.offset(-3.2, 'Round', 2, 48), DEEP]], cut: pocket }, screen);
			objects.push(item('Tag ' + (i + 1), made, m));
		}
		// Side view of a hook: y back from the tag's back, z up. The board stands between the tag and the leg.
		const top = 1.5;
		const back = room + thick;
		const side = U2([rect(thick + sunk, pad + 5 + top, (thick - sunk) / 2, -5 + (5 + top - pad) / 2), rect(back + sunk, thick, (back - sunk) / 2, top - thick / 2), poly([[room, top], [back, top], [back - 1, -27], [room - 1.6, -30], [room - 1.6, -23]])]);
		// The pocket is only as tall as the pad, so the part above it stays off the tag.
		const one = now(side.subtract(rect(sunk, 20, -sunk / 2, 5.3)).extrude(hook));
		const place = (dx) => one.transform([0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, dx - hook / 2, 0, h, 1]);
		objects.push({ name: 'Hook', flat: { frame: one }, seen: [['frame', U([place(x), place(-x)]), false]], times: 2 * s.rows.length });
		if (screen) objects.push({ name: '', seen: [['wood', now(box(-95, 95, thick + 0.3, room - 1.7, 0, h + top - thick - 0.3)), false]] });
		return { objects, size: { w: screen ? 160 : w, d: room + 10, h: h + 4 } };
	}

	/** onScreen: for the live preview, not for printing. */
	function build(s, words = {}, onScreen = false) {
		screen = onScreen;
		return { sign, price, card, riser, earring, clip }[s.kind](s, words);
	}

	return { build, texts };
}
