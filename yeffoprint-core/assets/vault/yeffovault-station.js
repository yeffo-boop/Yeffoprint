/**
 * YeffoVault Outpost, the pen station: injection pens stand in the back tier,
 * vials in the middle, needles, pen cartridges and alcohol pads in front. No
 * lid, no screws: one printed body, plus a small name plate when the customer
 * asks for a name.
 *
 * plan() is plain arithmetic, so the product page uses it to keep the counts
 * to what prints; station_plan() in class-print-vault.php is a copy and
 * tools/yeffovault-test.php keeps them equal. createStation() draws the model
 * for the live preview (yeffovault-worker.js) and the print file
 * (yeffovault-3mf.js).
 *
 * mm. x = width, y = depth (front is -y), z = up. A pick is { pens, v3, v10,
 * needles, carts, pads }. Every hole opens upward, so it prints standing up
 * without supports.
 */

/** Holes: d across, z deep, p = room each takes. The sizes come from the pen holder this one replaces. */
export const HOLES = {
	pen: { d: 21, z: 66, p: 27.5 },
	v3: { d: 16.8, z: 14, p: 20.5 },
	v10: { d: 23.5, z: 16, p: 27.5 },
	needle: { d: 12, z: 22, p: 18.4 },
	cart: { d: 13, z: 30, p: 18.4 },
};
const PAD = { w: 54, t: 14, z: 30 };
const TIER = [34, 46, 72];
const SIDE = 7; // from the outside to the first hole
export const RIB = 1.8; // how far the side ribs stand out

/** The most of each; what fits together is plan()'s answer. */
export const MOST = { pens: 8, v3: 40, v10: 24, needles: 40, carts: 20, pads: 1 };

/** The rows for one width: { W, D, rows, t1, ps } where t1 and ps are where the middle and the back tier start. */
function rowsAt(pick, W) {
	const inner = W - 2 * SIDE;
	const rows = [];
	const per = (k, room) => Math.max(1, Math.floor((room + HOLES[k].p - HOLES[k].d - 1) / HOLES[k].p));
	let needles = pick.needles;
	let carts = pick.carts;
	if (pick.pads) {
		// The pads take the right side; cartridges, else needles, stand beside them.
		const beside = per('needle', inner - PAD.w - 3);
		const items = [];
		if (carts) {
			const n = Math.min(beside, carts);
			items.push(['cart', n]);
			carts -= n;
		} else if (needles) {
			const n = Math.min(beside, needles);
			items.push(['needle', n]);
			needles -= n;
		}
		rows.push({ tier: 0, pad: true, items, d: PAD.t + 5 });
	}
	const small = per('needle', inner);
	while (needles + carts > 0) {
		const left = needles + carts;
		const take = Math.ceil(left / Math.ceil(left / small));
		const a = Math.min(needles, take);
		const b = take - a;
		rows.push({ tier: 0, items: [['needle', a], ['cart', b]].filter((q) => q[1]), d: HOLES.needle.p });
		needles -= a;
		carts -= b;
	}
	const front = rows.length;
	['v3', 'v10'].forEach((k) => {
		let n = pick[k];
		for (let r = Math.ceil(n / per(k, inner)); r > 0; r--) {
			const c = Math.ceil(n / r);
			rows.push({ tier: 1, items: [[k, c]], d: HOLES[k].p });
			n -= c;
		}
	});
	let y = 5;
	let t1 = null;
	rows.forEach((r, i) => {
		if (1 === r.tier && null === t1) {
			t1 = front ? y - 1.5 : 0;
			y += front ? 3 : 0;
		}
		r.y = y + r.d / 2;
		y += r.d;
	});
	// Deep enough to stand steady with full pens, even without anything in front of them.
	const ps = Math.max(40, y + 1.5);
	const last = rows.length ? rows[rows.length - 1].tier : 0;
	rows.filter((r) => r.tier === last).forEach((r) => (r.y += (ps - y - 1.5) / 2));
	return { W, D: ps + 4 + HOLES.pen.d + 5, rows, t1, ps };
}

/** The narrowest station that holds the pick without getting much deeper than it's wide, or null when none fits the plate. */
export function plan(pick) {
	if (pick.pens < 1 || Object.keys(MOST).some((k) => pick[k] < 0 || pick[k] > MOST[k])) return null;
	for (let W = Math.max(pick.pens * HOLES.pen.p + 2 * SIDE - 3, PAD.w + 2 * SIDE + 24); W <= 240; W += 4) {
		const L = rowsAt(pick, W);
		// The second rule keeps big ones off the printer's front left corner, both leave room for the color change tower.
		if (L.D <= Math.min(1.35 * W, 200) && (W <= 228 || L.D <= 178)) return L;
	}
	return null;
}

export function createStation({ Manifold, CrossSection }) {
	const now = (m) => {
		m.volume();
		return m;
	};
	const U = (a) => now(Manifold.union(a.map(now)));
	const box = (x0, x1, y0, y1, z0, z1) => Manifold.cube([x1 - x0, y1 - y0, z1 - z0]).translate(x0, y0, z0);
	const cyl = (d, h, x, y, z) => Manifold.cylinder(h, d / 2, d / 2, 72).translate(x, y, z);
	const PLATE = { h: 19, z: 16, t: 2.4, sunk: 1.6, ink: 0.8 };

	/** Room for the name on the front, in mm. */
	const frontArea = (L) => ({ w: L.W - 40, h: 11 });

	/** One tier: corners cut like the YeffoVault cases, with a chamfer around the top and a small one at the plate. */
	function tier(W, y0, y1, h) {
		const c = 7,
			x = W / 2;
		const F = new CrossSection(
			[[[-x + c, y0], [x - c, y0], [x, y0 + c], [x, y1 - c], [x - c, y1], [-x + c, y1], [-x, y1 - c], [-x, y0 + c]]],
			'Positive',
		);
		return Manifold.hull([
			F.offset(-0.5, 'Miter').extrude(0.1),
			F.extrude(h - 1.8).translate(0, 0, 0.5),
			F.offset(-1.3, 'Miter').extrude(0.01).translate(0, 0, h - 0.01),
		]);
	}

	/**
	 * art.front = the name's outlines from yeffovault-art.js, center = 0,0.
	 * inlay.ring, inlay.ink: true = its own color, set in flush; else cut in.
	 * Parts: [ name, solid ] where they sit in the finished station.
	 */
	function build(pick, { inlay = {}, art = null } = {}) {
		const L = plan(pick);
		if (!L) return null;
		const { W, D, rows, t1, ps } = L,
			sh = (y) => y - D / 2,
			cut = [],
			ring = [],
			slots = [],
			ribs = [];
		const hole = (k, x, y, z) => {
			const { d, z: deep } = HOLES[k];
			cut.push(cyl(d, deep + 1, x, y, z - deep), Manifold.cylinder(0.9, d / 2, d / 2 + 0.8, 72).translate(x, y, z - 0.8));
			ring.push(cyl(d + 4.4, 0.4, x, y, z - 0.4).subtract(cyl(d + 1.6, 3, x, y, z - 1)));
		};
		rows.forEach((r) => {
			const z = TIER[r.tier],
				y = sh(r.y),
				x0 = -W / 2 + SIDE;
			let x1 = W / 2 - SIDE;
			if (r.pad) {
				const px = x1 - PAD.w / 2,
					around = (e, z0, z1) => box(px - PAD.w / 2 - e, px + PAD.w / 2 + e, y - PAD.t / 2 - e, y + PAD.t / 2 + e, z0, z1);
				cut.push(around(0, z - PAD.z, z + 1));
				ring.push(around(2.2, z - 0.4, z).subtract(around(0.8, z - 2, z + 1)));
				slots.push({ type: 'swab', x: px, y: z - PAD.z, z: -y });
				x1 -= PAD.w + 4;
			}
			const n = r.items.reduce((sum, q) => sum + q[1], 0);
			if (!n) return;
			const p = Math.min((x1 - x0) / n, HOLES[r.items[0][0]].p * 1.55);
			let x = (x0 + x1) / 2 - ((n - 1) * p) / 2;
			r.items.forEach(([k, count]) => {
				for (let i = 0; i < count; i++, x += p) {
					hole(k, x, y, z);
					slots.push({ type: { v3: 's', v10: 'l', needle: 'ndl', cart: 'cart' }[k], x, y: 'needle' === k ? z - 20.6 : z - HOLES[k].z, z: -y });
				}
			});
		});
		const pitch = Math.min((W - 2 * SIDE) / pick.pens, 34),
			py = sh(ps + 4 + HOLES.pen.d / 2 + 0.5);
		for (let i = 0; i < pick.pens; i++) {
			const x = (i - (pick.pens - 1) / 2) * pitch;
			hole('pen', x, py, TIER[2]);
			slots.push({ type: 'up', i, x, y: TIER[2] - HOLES.pen.z, z: -py });
		}

		// Ribs up the sides of each tier, clear of the cut corners.
		const rib = (s, y, h) =>
			Manifold.hull([
				box(Math.min(0, s * RIB), Math.max(0, s * RIB), y - 2.2, y + 2.2, 4, h - 9),
				box(Math.min(0, s * 0.2), Math.max(0, s * 0.2), y - 2.2, y + 2.2, 2.2, h - 6),
			]).translate((s * W) / 2, 0, 0);
		const side = (a, b, h) => {
			if (b - a < 0) return;
			const n = Math.max(1, Math.round((b - a) / 11));
			for (let i = 0; i <= n; i++) [-1, 1].forEach((s) => ribs.push(rib(s, sh(a + ((b - a) * i) / n), h)));
		};
		const mid = null === t1 ? ps : t1;
		if (mid > 0) side(10, mid - 1, TIER[0]);
		if (null !== t1) side(t1 + 10.5, ps - 1, TIER[1]);
		side(ps + 10.5, D - 10, TIER[2]);

		let body = U([...(mid > 0 ? [tier(W, sh(0), sh(D), TIER[0])] : []), ...(null !== t1 ? [tier(W, sh(t1), sh(D), TIER[1])] : []), tier(W, sh(ps), sh(D), TIER[2]), ...ribs]);
		const R = U(ring),
			parts = [];
		const name = art && art.front && art.front.length ? flat(art.front) : null;
		if (name) {
			const b = name.bounds(),
				w = Math.min(b.max[0] - b.min[0] + 16, W - 18),
				upright = (c, h, y) => c.extrude(h).rotate([90, 0, 0]).translate(0, sh(0) + y, PLATE.z),
				ink = now(upright(name, PLATE.ink, 0));
			// Glued into a pocket, standing 0.8 mm proud. It prints face down.
			cut.push(upright(CrossSection.square([w + 0.4, PLATE.h + 0.4], true), 4, PLATE.sunk));
			const slab = upright(CrossSection.square([w - 4, PLATE.h - 4], true).offset(2, 'Miter'), PLATE.t, PLATE.sunk);
			parts.push(['plate', now(slab.subtract(ink))]);
			if (inlay.ink) parts.push(['ink', ink]);
		}
		body = now(body.subtract(U([...cut, R])));
		return { station: true, L: { ...L, H: TIER[2] }, parts: [['base', body], ...(inlay.ring ? [['ring', R]] : []), ...parts], slots };
	}

	const flat = (loops) => {
		const size = loops.reduce((sum, p) => sum + p.reduce((q, [x, y], i) => q + x * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * y, 0), 0);
		return new CrossSection(size < 0 ? loops.map((p) => p.slice().reverse()) : loops, 'Positive');
	};

	/** The parts the way they print: the name plate lies on its face. */
	const printed = (o) => o.parts.map(([n, m]) => [n, 'plate' === n || 'ink' === n ? now(m.rotate([90, 0, 0])) : m]);

	return { plan, build, printed, frontArea, size: (L) => ({ w: L.W + 2 * RIB, d: L.D, h: TIER[2] }) };
}
