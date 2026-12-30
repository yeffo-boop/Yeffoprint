/**
 * Shapes shared by the customizable 3D print kits (market-kit.js). mm.
 *
 * A face is drawn the way people read it: x right, y up. face() turns it into
 * solids lying on that face, the way it prints, so seen from above it reads
 * mirrored. Finished pose: x right, y back, z up.
 */
export function createTools({ Manifold, CrossSection }) {
	const now = (m) => {
		m.volume();
		return m;
	};
	const none = () => new CrossSection([]);
	const has = (cs) => !!cs && !cs.isEmpty();
	const U2 = (list) => (list.length ? CrossSection.union(list) : none());
	const U = (list) => now(1 === list.length ? list[0] : Manifold.union(list));
	const rect = (w, h, x = 0, y = 0) => CrossSection.square([w, h], true).translate([x, y]);
	const round = (w, h, r, x = 0, y = 0) => CrossSection.square([w - 2 * r, h - 2 * r], true).offset(r, 'Round', 2, 48).translate([x, y]);
	const circle = (r, x = 0, y = 0, n = 96) => CrossSection.circle(r, n).translate([x, y]);
	const ellipse = (a, b, x = 0, y = 0) => CrossSection.circle(1, 200).scale([a, b]).translate([x, y]);
	const poly = (points) => {
		const area = points.reduce((q, [x, y], i) => q + x * points[(i + 1) % points.length][1] - points[(i + 1) % points.length][0] * y, 0);
		return new CrossSection([area < 0 ? points.slice().reverse() : points], 'Positive');
	};
	const box = (x0, x1, y0, y1, z0, z1) => Manifold.cube([x1 - x0, y1 - y0, z1 - z0]).translate(x0, y0, z0);

	/** Outlines from yeffovault-art.js. */
	const flat = (loops) => {
		if (!loops || !loops.length) return none();
		const size = loops.reduce((sum, p) => sum + p.reduce((q, [x, y], i) => q + x * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * y, 0), 0);
		return new CrossSection(size < 0 ? loops.map((p) => p.slice().reverse()) : loops, 'Positive');
	};

	/** The little pictures a customer can pick, about `size` tall and centered on x,y. */
	function icon(name, size, x = 0, y = 0) {
		const k = size / 20;
		const turn = (n, make) => Array.from({ length: n }, (_, i) => make().rotate((i * 360) / n));
		const leaf = (l, w) => {
			const r = (l * l + w * w) / (4 * (w / 2) * 2);
			return circle(r, 0, r - w / 2, 160).intersect(circle(r, 0, w / 2 - r, 160)).translate([l / 2, 0]);
		};
		const made = {
			sprig: () => U2([rect(19, 1.3, -0.5, 0), leaf(8, 4.6).translate([7, 0]), ...[-7, -1, 5].flatMap((q) => [55, -55].map((a) => leaf(9, 4.8).rotate(a).translate([q - 1.5, 0])))]).rotate(90),
			heart: () =>
				poly(
					Array.from({ length: 72 }, (_, i) => {
						const t = Math.PI - (i * Math.PI) / 36;
						return [10 * Math.sin(t) ** 3, 0.625 * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t) + 2.5)];
					})
				),
			star: () =>
				poly(
					Array.from({ length: 10 }, (_, i) => {
						const a = Math.PI / 2 + (i * Math.PI) / 5;
						const q = i % 2 ? 4.8 : 10.5;
						return [q * Math.cos(a), q * Math.sin(a) - 0.8];
					})
				).offset(0.4, 'Round', 2, 24),
			flower: () => U2(turn(6, () => ellipse(4.4, 2.9, 5.8, 0))).subtract(circle(2.9)).add(circle(1.7)),
			sun: () => U2([circle(5.2), ...turn(8, () => round(4, 2, 0.9, 8.4, 0))]),
			paw: () => U2([ellipse(5.4, 4.4, 0, -4), ellipse(2.1, 2.9, -7.2, 1.6).rotate(8), ellipse(2.1, 2.9, 7.2, 1.6).rotate(-8), ellipse(2.2, 3.1, -2.8, 6), ellipse(2.2, 3.1, 2.8, 6)]),
		}[name];
		return made ? made().scale([k, k]).translate([x, y]) : none();
	}

	const ex = (cs, z0, z1) => cs.mirror([1, 0]).extrude(z1 - z0).translate(0, 0, z0);

	/**
	 * One face into solids: d = { body: part, outline, thick, layers: [ [ part, shape, how deep ] ],
	 * cut: solids to take away }. Earlier layers win where they overlap. screen: colors lie on top
	 * of each other, because set-in edges would let light through in specks.
	 */
	function face(d, screen) {
		const layers = d.layers.filter(([, cs]) => has(cs));
		const parts = {};
		const add = (part, m) => (parts[part] = parts[part] ? U([parts[part], m]) : m);
		if (screen) {
			layers.forEach(([part, cs], i) => add(part, now(ex(cs.intersect(d.outline), -0.08 * (layers.length - i), 0.2))));
			let body = ex(d.outline, 0, d.thick);
			if (d.cut && d.cut.length) body = body.subtract(U(d.cut));
			return { body: { [d.body]: now(body) }, faces: parts };
		}
		const done = [];
		layers.forEach(([part, cs, deep]) => {
			let m = ex(cs, 0, deep);
			if (done.length) m = m.subtract(U(done));
			m = now(m);
			if (m.isEmpty()) return;
			done.push(m);
			add(part, m);
		});
		const cut = done.concat(d.cut || []);
		let body = ex(d.outline, 0, d.thick);
		if (cut.length) body = body.subtract(U(cut));
		return { body: { [d.body]: now(body) }, faces: parts };
	}

	/** One printed thing from face(): what the print file takes, and where it shows. */
	function item(name, made, matrix, more = {}) {
		const both = Object.keys({ ...made.body, ...made.faces });
		const flatParts = Object.fromEntries(both.map((p) => [p, U([made.body[p], made.faces[p]].filter(Boolean))]));
		const seen = matrix ? [...Object.entries(made.body).map(([p, m]) => [p, now(m.transform(matrix)), false]), ...Object.entries(made.faces).map(([p, m]) => [p, now(m.transform(matrix)), true])] : [];
		return { name, flat: flatParts, seen, ...more };
	}

	/** A plain solid in its finished pose; `turn` lays it down to print. */
	const solid = (name, part, m, print = m, more = {}) => ({ name, flat: { [part]: print }, seen: [[part, m, false]], ...more });

	/** A face leaning back `deg`, its 0,0,0 at y,z (and x). */
	const leaning = (deg, y, z, x = 0) => {
		const s = Math.sin((deg * Math.PI) / 180);
		const c = Math.cos((deg * Math.PI) / 180);
		return [-1, 0, 0, 0, 0, s, c, 0, 0, c, -s, 0, x, y, z, 1];
	};

	/** A block with softened edges, its bottom at 0. */
	const block = (plan, h, soft = 1.6) => Manifold.hull([plan.offset(-0.6, 'Miter').extrude(0.1), plan.extrude(h - soft - 1).translate(0, 0, 0.6), plan.offset(-soft, 'Miter').extrude(0.01).translate(0, 0, h - 0.01)]);

	const EDGE = 5;
	const GAP = 4;
	const CORNER = { x: 19.5, y: 29.5 };
	const BACK = 207; // the color change tower stands behind this

	/**
	 * Objects onto P1S plates in rows, away from the corner it can't reach. Two-color
	 * pieces share plates with their tower; the rest goes on plates of its own color.
	 */
	function plates(objects, colors, titles, bounds) {
		const all = objects.filter((o) => o.flat).flatMap((o) => {
			const pieces = Object.entries(o.flat).map(([part, m]) => ({ part, title: titles[part] || part, color: String(colors[part]), m: o.turn ? now(m.rotate([0, 0, o.turn])) : m }));
			const one = { name: o.name, kind: o.kind, brim: !!o.brim, pieces, box: bounds(pieces.map((p) => p.m)) };
			return Array.from({ length: o.times || 1 }, () => one);
		});
		const groups = new Map();
		all.forEach((o) => {
			const used = new Set(o.pieces.map((p) => p.color));
			const key = used.size > 1 ? 'multi' : [...used][0];
			groups.set(key, [...(groups.get(key) || []), o]);
		});
		const out = [];
		groups.forEach((list, key) => {
			const limit = 'multi' === key ? BACK : 256 - EDGE;
			let plate = null;
			let [x, y, deep] = [0, 0, 0];
			const fresh = () => {
				plate = { objects: [], spots: [] };
				out.push(plate);
				[x, y, deep] = [EDGE, EDGE, 0];
			};
			const spot = (b) => {
				if (x + b.w > 256 - EDGE + 0.01) [x, y, deep] = [EDGE, y + deep + GAP, 0];
				if (x < CORNER.x && y < CORNER.y) {
					if (CORNER.x + b.w <= 256 - EDGE) x = CORNER.x;
					else y = CORNER.y;
				}
				return y + b.d <= limit + 0.01;
			};
			fresh();
			list.slice()
				.sort((a, b) => b.box.d - a.box.d)
				.forEach((o) => {
					if (!spot(o.box)) {
						fresh();
						if (!spot(o.box)) throw new Error(o.name + ' does not fit on the plate');
					}
					plate.objects.push(o);
					plate.spots.push([x + o.box.w / 2, y + o.box.d / 2]);
					x += o.box.w + GAP;
					deep = Math.max(deep, o.box.d);
				});
		});
		return out.map((p, i) => {
			// Rows start at the front left; the whole layout moves to the middle when the corner allows it.
			const span = (axis, size) => [Math.min(...p.spots.map((s, n) => s[axis] - p.objects[n].box[size] / 2)), Math.max(...p.spots.map((s, n) => s[axis] + p.objects[n].box[size] / 2))];
			const [x0, x1] = span(0, 'w');
			const dx = Math.max(0, (256 - x1 - x0) / 2);
			const names = [...new Set(p.objects.map((o) => o.kind || o.name.replace(/ \d+$/, '')))];
			return {
				name: i + 1 + ' ' + (names.length > 2 ? names.slice(0, 2).join(', ') + ' and more' : names.join(' and ')),
				objects: p.objects,
				at: { at: p.spots.map(([a, b]) => [a + dx, b]), tower: true },
				colors: [...new Set(p.objects.flatMap((o) => o.pieces.map((q) => q.color)))],
			};
		});
	}

	return { now, none, has, U2, U, rect, round, circle, ellipse, poly, box, flat, icon, face, item, solid, leaning, block, plates };
}
