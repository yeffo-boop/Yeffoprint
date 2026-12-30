/**
 * YeffoScan: counter stands with a scan code, a tap chip or both. Used by the
 * live preview and the print file (yeffovault-worker.js).
 *
 * A stand is { kind, shape, head, sub, foot, name, icon, tap, code, net: [ network, password ],
 * sides: [ { head, sub } ], top, number, codes: [ rows of '1' and '0' ] }, checked by
 * clean() in class-print-scan.php. texts() says which words it carries and how
 * much room each has; the page turns them into outlines with words() in
 * yeffovault-art.js, and build() takes those back.
 *
 * Every sign prints lying on its face, so the code and the words are flush,
 * crisp, and only the first five layers change colors.
 *
 * mm. A face is drawn the way people read it: x right, y up, 0,0 = middle of
 * its bottom edge (middle of the puck). Finished pose: x right, y back, z up.
 */
export const KINDS = ['review', 'pay', 'follow', 'menu', 'wifi', 'tap'];
export const SHAPES = ['card', 'arch', 'round'];
export const T = 4.4; // a sign's thickness
const DEEP = 1; // the front color, thick enough that the frame doesn't show through
const INK = 0.6; // the code and words, set into the front color
const LEAN = 11; // degrees back
const BASE = { d: 56, h: 18, slot: 10.4, at: 14, clear: 0.2 }; // at = from the front edge to the sign's face at the top
const PLATE = { h: 13, t: 2.2, sunk: 1.4, clear: 0.2 }; // the name plate, glued into the base
const CHIP = { d: 26, deep: 0.8 }; // a 25 mm round NFC sticker
const TOWER = { s: 88, h: 118, lip: 1.6, panel: 2.4, clear: 0.3, wall: 1, w: 76, floor: 2, disc: 64, dh: 6, cap: 3 };
const TOP = { r: 24, up: 22, tab: 24 };
const PUCK = { top: 56, r: 62, h: 22, bevel: 16, skin: 2.6, wall: 3, lid: 2.2 };

/** Where everything sits. Panel style ('pay', the tower, the puck) puts the code on a light panel and prints the words on the frame's color. */
const FACES = {
	card: { w: 106, h: 130, tab: 84, foot: [17, 12, 90], full: { code: [62, 60], head: [114, 11, 90], row: [99.5, 11, 90] }, plain: { code: [66, 62], head: [109, 14, 90] }, panel: { code: [56, 60], head: [118, 9, 88], row: [103, 14, 88], foot: [13, 9, 90] } },
	arch: { w: 110, h: 150, tab: 84, foot: [12.5, 10, 92], full: { code: [64, 58], head: [118, 11, 74], row: [102, 11, 90] }, plain: { code: [68, 60], head: [111, 16, 78] }, panel: { code: [60, 57], head: [118.5, 9, 72], row: [103, 14, 84], foot: [10.5, 9, 92] } },
	round: { r: 67, w: 134, h: 130, tab: 62, foot: [19, 11, 70], full: { code: [58, 60], head: [109.5, 8, 68], row: [98, 9, 80] }, plain: { code: [58, 60], head: [102.5, 14, 74] }, panel: { code: [50, 62], head: [113.5, 6.5, 58], row: [102.5, 11, 72], foot: [19, 10, 66] } },
};
const INSET = 4;

const isPanel = (kind) => ['pay', 'menu', 'tap'].includes(kind);

/** The words on a stand: [ { key, text, x, y, w, h (the room, x,y = its middle), on: 'ink' | 'accent' | 'front', lines } ]. */
export function texts(s) {
	const out = [];
	const add = (key, text, [y, h, w], on, lines = 1, x = 0) => text && out.push({ key, text, x, y, w, h, on, lines });
	if ('menu' === s.kind) {
		s.sides.forEach((side, i) => {
			add('head' + i, side.head, [101.5, 15, 64], 'front', 2);
			add('sub' + i, side.sub, [85.5, 8, 64], 'accent');
		});
		add('top', s.top, [8.5, 5.5, 30], 'front');
		numbers(s).forEach((n, i) => add('number' + i, n, s.top ? [-4.5, 15, 36] : [0, 20, 38], 'front'));
	} else if ('tap' === s.kind) {
		if (s.code) {
			add('head', s.head, [37, 8, 58], 'front');
			add('foot', s.foot, [-32, 7, s.tap ? 56 : 70], 'front');
			add('name', s.name, [-42, 6, 46], 'accent');
		} else {
			add('head', s.head, [-9, 11, 84], 'front');
			add('foot', s.foot, [-21.5, 8, 74], 'front');
			add('name', s.name, [-35, 8, 58], 'accent');
		}
	} else {
		const f = FACES[s.shape];
		const p = isPanel(s.kind);
		const l = layout(s);
		add('head', s.head, l.head, p ? 'front' : 'review' === s.kind ? 'ink' : 'accent', 2);
		if (p) add('sub', s.sub, l.row, 'accent');
		const [fy, fh, fw] = l.foot || f.foot;
		const color = p ? 'front' : 'ink';
		if ('wifi' === s.kind) {
			const lines = [s.net[0] && 'Network: ' + s.net[0], s.net[1] && 'Password: ' + s.net[1]].filter(Boolean);
			if (!lines.length) add('foot', s.foot, [fy, fh, fw], color, 2);
			lines.forEach((line, i) => add('net' + i, line, [fy + (lines.length > 1 ? (0.5 - i) * (fh / 2 + 0.6) : 0), fh / 2 - 0.4, fw], color));
		} else add('foot', s.foot, [fy, fh, s.tap ? fw - 12 : fw], color, 2);
		add('name', s.name, [0, 8.6, baseWidth(s) - 18], 'front');
	}
	return out;
}

/** The table numbers this order needs: more than one stand counts up from the first. */
export function numbers(s) {
	const n = String(s.number || '');
	const count = Math.max(1, s.count || 1);
	return /^\d+$/.test(n) ? Array.from({ length: count }, (_, i) => String(+n + i)) : [n];
}

function layout(s) {
	const f = FACES[s.shape];
	return isPanel(s.kind) ? (s.sub ? f.panel : { ...f.panel, head: [(f.panel.head[0] + f.panel.row[0]) / 2, 15, f.panel.head[2]] }) : 'review' === s.kind ? f.full : f.plain;
}

const baseWidth = (s) => ('round' === s.shape ? 104 : FACES[s.shape].w + 6);

export function createScan({ Manifold, CrossSection }) {
	const now = (m) => {
		m.volume();
		return m;
	};
	const none = () => new CrossSection([]);
	const U2 = (list) => (list.length ? CrossSection.union(list) : none());
	const U = (list) => now(1 === list.length ? list[0] : Manifold.union(list));
	const rect = (w, h, x = 0, y = 0) => CrossSection.square([w, h], true).translate([x, y]);
	const round = (w, h, r, x = 0, y = 0) => CrossSection.square([w - 2 * r, h - 2 * r], true).offset(r, 'Round', 2, 48).translate([x, y]);
	const circle = (r, x = 0, y = 0, n = 128) => CrossSection.circle(r, n).translate([x, y]);
	const box = (x0, x1, y0, y1, z0, z1) => Manifold.cube([x1 - x0, y1 - y0, z1 - z0]).translate(x0, y0, z0);
	const has = (cs) => !cs.isEmpty();

	/** Outlines from yeffovault-art.js. */
	const flat = (loops) => {
		if (!loops || !loops.length) return none();
		const size = loops.reduce((sum, p) => sum + p.reduce((q, [x, y], i) => q + x * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * y, 0), 0);
		return new CrossSection(size < 0 ? loops.map((p) => p.slice().reverse()) : loops, 'Positive');
	};

	/** The code's dark squares, `size` across and centered on x,y. */
	function code(rows, size, x, y) {
		const n = rows.length;
		const m = size / n;
		const runs = [];
		rows.forEach((row, r) => {
			for (const hit of row.matchAll(/1+/g)) {
				const [a, b, low, high] = [hit.index, hit.index + hit[0].length, n - r - 1, n - r];
				runs.push([[a, low], [b, low], [b, high], [a, high]]);
			}
		});
		// Joined as whole numbers, so neighbors meet exactly.
		return new CrossSection(runs, 'Positive').simplify(0.01).translate([-n / 2, -n / 2]).scale([m, m]).translate([x, y]);
	}

	function star(r, x, y) {
		const pts = Array.from({ length: 10 }, (_, i) => {
			const a = Math.PI / 2 + (i * Math.PI) / 5;
			const q = i % 2 ? r * 0.46 : r;
			return [x + q * Math.cos(a), y + q * Math.sin(a)];
		});
		return new CrossSection([pts], 'Positive');
	}

	function heart(size, x, y) {
		const pts = Array.from({ length: 72 }, (_, i) => {
			const t = Math.PI - (i * Math.PI) / 36;
			return [(size / 32) * 16 * Math.sin(t) ** 3 + x, (size / 32) * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t) + 2.5) + y];
		});
		const area = pts.reduce((q, [a, b], i) => q + a * pts[(i + 1) % 72][1] - pts[(i + 1) % 72][0] * b, 0);
		return new CrossSection([area < 0 ? pts.reverse() : pts], 'Positive');
	}

	/** Part of a ring from angle a to b (degrees), ends cut straight. */
	function arc(r, thick, a, b) {
		const at = (q, d) => [q * Math.cos((d * Math.PI) / 180), q * Math.sin((d * Math.PI) / 180)];
		const steps = 28;
		const out = Array.from({ length: steps + 1 }, (_, i) => at(r + thick / 2, a + ((b - a) * i) / steps));
		const back = Array.from({ length: steps + 1 }, (_, i) => at(r - thick / 2, b - ((b - a) * i) / steps));
		return new CrossSection([out.concat(back)], 'Positive');
	}

	/** "Tap here": a dot sending waves to the right, h tall and centered. */
	function waves(h, x, y) {
		const k = h / 24;
		return U2([circle(3.1, 0, 0, 40), arc(8, 3, -45, 45), arc(14, 3, -45, 45), arc(20, 3, -45, 45)]).scale([k, k]).translate([x - 9.2 * k, y]);
	}

	/** The words, by the color they print in. */
	function lettering(s, words) {
		const all = texts(s);
		const put = (key) => {
			const t = all.find((q) => q.key === key);
			return t && words[key] ? flat(words[key]).translate([t.x, t.y]) : none();
		};
		return { all, put };
	}

	/** The tap mark beside the last line, as one centered group. */
	function footer(line, y, tap) {
		if (!tap) return line;
		const mark = 9;
		if (!has(line)) return waves(mark, 0, y);
		const b = line.bounds();
		const wide = mark * 0.98 + 3;
		const w = b.max[0] - b.min[0];
		return U2([line.translate([wide / 2 - (b.min[0] + b.max[0]) / 2, 0]), waves(mark, -(w + wide) / 2 + mark * 0.49, y)]);
	}

	/**
	 * One face into solids, lying on its face the way it prints (seen from
	 * above it reads mirrored). d = { outline, thick, front, ink, accent, marks }:
	 * accent sits on the front color, marks are accent straight on the frame.
	 */
	function face(d, take = null) {
		const ex = (cs, z0, z1) => cs.mirror([1, 0]).extrude(z1 - z0).translate(0, 0, z0);
		if (show) {
			// On screen the colors lie on top of each other: set-in edges would let light through in specks.
			const lay = (list, up) => list.filter((cs) => cs && has(cs)).map((cs) => ex(cs, -up, 0.2));
			const all = { ink: lay([d.ink], 0.16), accent: lay([d.accent], 0.16).concat(lay([d.marks], 0.08)), front: lay([d.front], 0.08) };
			return Object.fromEntries([['frame', now(ex(d.outline, 0, d.thick))], ...Object.entries(all).filter(([, l]) => l.length).map(([k, l]) => [k, U(l)])]);
		}
		const parts = {};
		const ink = has(d.ink) ? now(ex(d.ink, 0, INK)) : null;
		const top = d.accent && has(d.accent) ? now(ex(d.accent, 0, INK)) : null;
		const marks = d.marks && has(d.marks) ? now(ex(d.marks, 0, DEEP)) : null;
		const field = has(d.front) ? now(ex(d.front, 0, DEEP)) : null;
		const accents = [top, marks].filter(Boolean);
		if (ink) parts.ink = ink;
		if (accents.length) parts.accent = U(accents);
		if (field) parts.front = now(field.subtract(U([ink, top].filter(Boolean).length ? [ink, top].filter(Boolean) : [box(500, 501, 0, 1, 0, 1)])));
		const cut = [field, marks].filter(Boolean);
		if (d.chip) cut.push(circle(CHIP.d / 2, -d.chip[0], d.chip[1]).extrude(CHIP.deep + 1).translate(0, 0, d.thick - CHIP.deep));
		if (take) cut.push(...take);
		let body = ex(d.outline, 0, d.thick);
		if (cut.length) body = body.subtract(U(cut));
		return { frame: now(body), ...parts };
	}

	/** A printed face to where it sits: matrix columns for its own x, y, z, then where 0,0,0 goes. */
	const place = (parts, m) => Object.fromEntries(Object.entries(parts).map(([k, p]) => [k, now(p.transform(m))]));
	const leaning = (deg, y, z) => {
		const s = Math.sin((deg * Math.PI) / 180);
		const c = Math.cos((deg * Math.PI) / 180);
		return [-1, 0, 0, 0, 0, s, c, 0, 0, c, -s, 0, 0, y, z, 1];
	};
	const turned = (parts, deg) => Object.fromEntries(Object.entries(parts).map(([k, p]) => [k, now(p.rotate([0, 0, deg]))]));

	/** The outline of a sign above its base, without the tongue that goes in the slot. */
	function outline(shape) {
		const f = FACES[shape];
		if ('round' === shape) return circle(f.r, 0, 63, 200).intersect(rect(200, 200, 0, 100));
		const r = 'card' === shape ? 9 : f.w / 2;
		const tall = 'card' === shape ? round(f.w, f.h + 20, r, 0, f.h / 2 - 10) : U2([circle(r, 0, f.h - r, 200), rect(f.w, f.h - r + 20, 0, (f.h - r - 20) / 2)]);
		return tall.intersect(rect(300, 400, 0, 200));
	}

	/** Card, arch or round sign in a base. */
	function sign(s, words) {
		const f = FACES[s.shape];
		const l = layout(s);
		const { put } = lettering(s, words);
		const [size, cy] = l.code;
		const edge = outline(s.shape);
		// Whole at the bottom edge, where the base covers it.
		const inner = 'round' === s.shape ? circle(f.r - INSET, 0, 63, 200).intersect(rect(200, 200, 0, 100)) : U2([edge.offset(-INSET, 'Round', 2, 96), rect(f.w - 2 * INSET, 12, 0, 6)]);
		const dark = code(s.codes[0], size, 0, cy);
		const foot = footer(U2(['foot', 'net0', 'net1'].map(put)), (l.foot || f.foot)[0], s.tap);
		let shape = U2([edge, rect(f.tab, BASE.slot + 4, 0, 4 - (BASE.slot + 4) / 2)]);
		let front;
		let ink;
		let accent = none();
		let marks = none();
		if (isPanel(s.kind)) {
			front = U2([round(size + 12, size + 12, 4, 0, cy), put('head'), foot]);
			ink = dark;
			marks = put('sub');
		} else {
			front = inner;
			ink = U2([dark, foot, ...('review' === s.kind ? [put('head')] : [])]);
			accent = 'review' === s.kind ? U2([-2, -1, 0, 1, 2].map((i) => star(l.row[1] / 2 + 0.6, i * (l.row[1] + 3.4), l.row[0] - 0.4))) : put('head');
		}
		if ('wifi' === s.kind) {
			// Waves standing on top, joined by their stem.
			const y = f.h - 1;
			shape = U2([shape, rect(5, 38, 0, y + 18), circle(5.2, 0, y + 11, 48), arc(17, 5.5, 45, 135).translate([0, y + 9]), arc(29, 5.5, 45, 135).translate([0, y + 9])]);
		}
		if (s.icon && 'follow' === s.kind) {
			const [x, y] = { card: [48, 126], arch: [46, 134], round: [52, 113] }[s.shape];
			const [out, mid] = 'star' === s.icon ? [star(19, x, y).offset(1.2, 'Round', 2, 32), star(14.5, x, y).offset(0.6, 'Round', 2, 32)] : [heart(33, x, y), heart(33, x, y).offset(-2.8, 'Round', 2, 48)];
			shape = U2([shape, out]);
			front = front.subtract(out);
			ink = ink.subtract(out);
			accent = accent.subtract(out);
			marks = U2([marks, mid]);
		}
		const flatSign = face({ outline: shape, thick: T, front, ink, accent, marks, chip: s.tap ? [0, cy] : null });

		// The base. Its slot leans back with the sign.
		const W = baseWidth(s);
		const y0 = -BASE.d / 2;
		const stand = leaning(LEAN, y0 + BASE.at, BASE.h);
		const plan2 = round(W, BASE.d, 5);
		let base = Manifold.hull([plan2.offset(-0.6, 'Miter').extrude(0.1), plan2.extrude(BASE.h - 2.6).translate(0, 0, 0.6), plan2.offset(-1.6, 'Miter').extrude(0.01).translate(0, 0, BASE.h - 0.01)]);
		const slot = box(-f.tab / 2 - BASE.clear, f.tab / 2 + BASE.clear, -BASE.slot - 0.3, 6, -BASE.clear, T + BASE.clear).transform(stand);
		const cuts = [slot];
		const name = put('name');
		let badge = null;
		if (has(name)) {
			const w = W - 14;
			const z = (BASE.h - 1.6) / 2 + 0.3;
			badge = face({ outline: round(w, PLATE.h, 2), thick: PLATE.t, front: name, ink: none() });
			badge = { flat: badge, m: leaning(0, y0 + PLATE.sunk - PLATE.t, z) };
			cuts.push(box(-w / 2 - PLATE.clear, w / 2 + PLATE.clear, -PLATE.h / 2 - PLATE.clear, PLATE.h / 2 + PLATE.clear, PLATE.t - PLATE.sunk, PLATE.t + 0.1).transform(badge.m));
		}
		base = now(base.subtract(U(cuts)));
		const objects = [{ name: 'Sign', flat: flatSign, seen: place(flatSign, stand) }, { name: 'Base', flat: { frame: base }, seen: { frame: base } }];
		if (badge) objects.push({ name: 'Name plate (glue into the base)', flat: badge.flat, seen: place(badge.flat, badge.m) });
		const top = objects[0].seen.frame.boundingBox().max[2];
		return { objects, size: { w: Math.max(W, f.w), d: BASE.d, h: top } };
	}

	/** Four-sided table tower: panels slide into a core, the cap holds them and the table number. */
	function tower(s, words) {
		const { s: S, h: H, lip, panel, clear, wall, w, floor, disc, dh, cap } = TOWER;
		const { put } = lettering(s, words);
		const tall = H - floor - 0.4;
		const half = S / 2;
		const inside = half - lip - panel - clear - wall; // the hollow
		const square = round(S, S, 3);
		let ring = square.subtract(rect(2 * inside, 2 * inside));
		for (const a of [0, 90, 180, 270]) {
			const slot = U2([rect(w + 0.6, panel + clear, 0, -half + lip + (panel + clear) / 2), rect(w - 6, lip + 1, 0, -half + lip / 2 - 0.4)]);
			ring = ring.subtract(slot.rotate(a));
		}
		const core = U([ring.extrude(H - floor + 0.01).translate(0, 0, floor - 0.01), square.offset(-0.3, 'Miter').extrude(floor).subtract(rect(50.6, 50.6).extrude(9).translate(0, 0, -3))]);
		const objects = [{ name: 'Core', flat: { frame: core }, seen: { frame: now(core.translate(0, 0, dh)) } }];
		for (let i = 0; i < 4; i++) {
			const n = i % s.sides.length;
			const side = s.sides[n];
			const cy = 41.5;
			const sub = put('sub' + n);
			const chip = s.tap && !i;
			const flatPanel = face({
				outline: rect(w, tall, 0, tall / 2),
				thick: panel,
				front: U2([round(66, 66, 4, 0, cy), put('head' + n)]),
				ink: code(s.codes[side.code || 0], 54, 0, cy),
				marks: chip ? footer(sub, 85.5, true) : sub,
				chip: chip ? [0, cy] : null,
			});
			objects.push({ name: 'Side ' + (i + 1), flat: flatPanel, seen: turned(place(flatPanel, leaning(0, -half + lip + clear / 2, floor + dh + 0.1)), i * 90) });
		}
		// The foot, a big disc in the accent color with a peg for the core.
		const c = circle(disc, 0, 0, 200);
		const foot = U([Manifold.hull([c.offset(-0.5, 'Round').extrude(0.1), c.extrude(dh - 2).translate(0, 0, 0.5), c.offset(-1.2, 'Round').extrude(0.01).translate(0, 0, dh - 0.01)]), rect(50, 50).extrude(floor - 0.2 + 1).translate(0, 0, dh - 1)]);
		objects.push({ name: 'Foot', flat: { accent: foot }, seen: { accent: foot } });
		// The cap, printed on its top.
		const plug = inside - 0.3;
		const numbered = s.top || s.number;
		let lid = U([Manifold.hull([square.offset(-1, 'Round').extrude(0.01), square.extrude(cap - 1).translate(0, 0, 1)]), rect(2 * plug, 2 * plug).subtract(rect(2 * plug - 4, 2 * plug - 4)).extrude(5).translate(0, 0, cap - 1), rect(TOP.tab + 8, T + 8).extrude(8).translate(0, 0, cap - 1)]);
		if (numbered) lid = now(lid.subtract(rect(TOP.tab + 0.5, T + 0.4).extrude(11).translate(0, 0, -1)));
		objects.push({ name: 'Cap', flat: { frame: lid }, seen: { frame: now(lid.rotate([180, 0, 0]).translate(0, 0, dh + H + cap)) } });
		if (numbered) {
			const ends = numbers(s).map((n, i) => {
				const mark = U2([put('top'), put('number' + i)]);
				const shape = U2([circle(TOP.r, 0, 0, 128), rect(TOP.tab, 14, 0, -TOP.up - 1.5)]);
				const flatTop = face({ outline: shape, thick: T, front: mark, ink: none() }, has(mark) ? [mark.extrude(DEEP + 0.5).translate(0, 0, T - DEEP)] : null);
				const both = { accent: flatTop.frame };
				// Both sides: the back reads right from behind.
				if (flatTop.front) both.front = U([flatTop.front, mark.extrude(DEEP).translate(0, 0, T - DEEP + (show ? 0.08 : 0))]);
				return { name: 'Table number ' + n, extra: i > 0, flat: both, seen: place(both, leaning(0, -T / 2, dh + H + cap + TOP.up)) };
			});
			objects.push(...ends);
		}
		return { objects, size: { w: 2 * disc, d: 2 * disc, h: dh + H + cap + (numbered ? TOP.up + TOP.r : 0) } };
	}

	/** A low puck to lay a phone on. The chip sits inside, under the top. */
	function puck(s, words) {
		const { put } = lettering(s, words);
		const c = (r) => circle(r, 0, 0, 200);
		const ring = c(PUCK.top - 2.4).subtract(c(PUCK.top - 5));
		const foot = put('foot');
		const d = { outline: c(PUCK.top), thick: 1.2, ink: none() };
		if (s.code) {
			d.front = U2([round(48, 48, 4, 0, 2), put('head'), footer(foot, -32, s.tap)]);
			d.ink = code(s.codes[0], 40, 0, 2);
			d.marks = U2([ring, put('name')]);
		} else {
			d.front = U2([put('head'), foot]);
			d.marks = U2([ring, waves(27, 0, 17), put('name')]);
		}
		const flatTop = face(d);
		const outer = Manifold.hull([c(PUCK.top).extrude(0.1).translate(0, 0, 1.1), c(PUCK.r).extrude(PUCK.h - PUCK.bevel).translate(0, 0, PUCK.bevel)]);
		const hollow = Manifold.hull([c(PUCK.top - PUCK.wall).extrude(0.1).translate(0, 0, PUCK.skin), c(PUCK.r - PUCK.wall - 1.4).extrude(PUCK.h).translate(0, 0, PUCK.bevel)]);
		// A shallow ring shows where the chip goes.
		const spot = c(CHIP.d / 2 + 1.2).subtract(c(CHIP.d / 2)).extrude(1).translate(0, 0, PUCK.skin - 0.4);
		const ledge = c(PUCK.r - PUCK.wall + 0.9).extrude(9).translate(0, 0, PUCK.h - PUCK.lid);
		flatTop.frame = now(U([flatTop.frame, outer]).subtract(U([hollow, spot, ledge])));
		const lid = now(c(PUCK.r - PUCK.wall + 0.7).extrude(PUCK.lid));
		const down = [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, PUCK.h, 1];
		return {
			objects: [
				{ name: 'Puck', flat: flatTop, seen: place(flatTop, down) },
				{ name: 'Bottom (glue in after the chip)', flat: { frame: lid }, seen: { frame: lid } },
			],
			size: { w: 2 * PUCK.r, d: 2 * PUCK.r, h: PUCK.h },
		};
	}

	let show = false;

	/** screen: true = for the live preview, not for printing. */
	function build(s, words = {}, screen = false) {
		show = screen;
		return ('menu' === s.kind ? tower : 'tap' === s.kind ? puck : sign)(s, words);
	}

	const TITLES = { frame: 'Frame', front: 'Front', ink: 'Code and words', accent: 'Accent' };

	/** Laid out on P1S plates. Two-color pieces share a plate, away from the corner the printer can't reach and its color change tower. */
	function plates(o, colors, bounds) {
		const object = ({ name, flat: parts }, turn = 0) => {
			const pieces = Object.entries(parts).map(([part, m]) => ({ part, title: TITLES[part], color: String(colors[part]), m: turn ? now(m.rotate([0, 0, turn])) : m }));
			return { name, brim: false, pieces, box: bounds(pieces.map((p) => p.m)) };
		};
		const out = [];
		const plate = (name, list) => out.push({ name: out.length + 1 + ' ' + name, objects: list.map((q) => q[0]), at: { at: list.map((q) => [q[1], q[2]]), tower: true }, colors: [...new Set(list.flatMap((q) => q[0].pieces.map((p) => p.color)))] });
		const get = (name) => o.objects.find((x) => x.name.startsWith(name));
		if (get('Core')) {
			const sides = [1, 2, 3, 4].map((i) => object(get('Side ' + i), 90));
			const { w, d } = sides[0].box;
			plate('Sides', sides.map((x, i) => [x, 128 + (i % 2 ? 1 : -1) * (w / 2 + 2), 32 + d / 2 + (i > 1 ? d + 5 : 0)]));
			plate('Core and cap', [[object(get('Core')), 74, 128], [object(get('Cap')), 180, 128]]);
			const tops = o.objects.filter((x) => x.name.startsWith('Table number')).map((x) => object(x));
			const many = tops.length > 1;
			plate('Foot' + (tops.length && !many ? ' and table number' : ''), [[object(get('Foot')), 90, 98], ...(many ? [] : tops.map((x) => [x, 190, 98]))]);
			// Counting up: every number once, however many towers the other plates are printed for.
			for (let i = 0; many && i < tops.length; i += 12) plate('Table numbers, print once', tops.slice(i, i + 12).map((x, n) => [x, 48 + (n % 4) * 53, 40 + Math.floor(n / 4) * 62]));
		} else if (get('Puck')) {
			const [a, b] = o.objects.map((x) => object(x));
			if (a.box.w + b.box.w + 14 <= 246) plate('Puck', [[a, 5 + a.box.w / 2, 110], [b, 251 - b.box.w / 2, 110]]);
			else {
				plate('Puck', [[a, 128, 110]]);
				plate('Bottom', [[b, 128, 128]]);
			}
		} else {
			const signs = object(get('Sign'));
			const base = object(get('Base'), 90);
			const badge = get('Name plate') ? object(get('Name plate'), 90) : null;
			const wide = signs.box.w + base.box.w + (badge ? badge.box.w + 6 : 0) + 6;
			// The base stands behind the reach of the tower, which is at the back right.
			let x = Math.max(20, (256 - wide) / 2);
			const list = [];
			const put = (q, y) => {
				list.push([q, x + q.box.w / 2, y]);
				x += q.box.w + 6;
			};
			const low = (q) => Math.max(6, (200 - q.box.d) / 2) + q.box.d / 2;
			put(signs, 6 + signs.box.d / 2);
			put(base, low(base));
			if (badge) put(badge, low(badge));
			plate('Everything', list);
		}
		return out;
	}

	/** Seen pieces merged by color for the live preview: [ [ color, solid, true = a flat color lying on a face ] ]. */
	function pieces(o) {
		return o.objects.filter((x) => !x.extra).flatMap((x) => Object.entries(x.seen).map(([part, m]) => [part, m, 'frame' !== part && !('accent' === part && /^(Foot|Table)/.test(x.name))]));
	}

	return { build, pieces, plates, texts };
}
