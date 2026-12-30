/**
 * YeffoVault: builds a vial case with any count of 3 mL, 10 mL and 30 mL slots,
 * and the YeffoCaddy, an open organizer with the same kind of picks.
 *
 * The customer page (live preview) and the dashboard (Bambu Studio file) both
 * run this, so what a customer sees is what prints. Only the Field style is
 * sold so far; Carry and Stack are here for when their test prints pass.
 *
 * Units are mm. Every part is modelled the way it prints: z up, plate at
 * z = 0. The base's front is -y; the lid lies face down with its front at +y.
 * createVault( wasm ) takes an initialised manifold-3d module.
 */
export function createVault(wasm) {
	const { Manifold, CrossSection } = wasm;
	const T = { s: { r: 8.5, p: 20, dep: 19.5, vial: 38 }, l: { r: 11.75, p: 26.5, dep: 30, vial: 53.5 }, x: { r: 18.75, p: 40.5, dep: 30, vial: 78 } };
	const C = {
		wall: 2.6,
		floor: 2.4,
		top: 3,
		lip: 3.4,
		ch: 13,
		pad: 2.5,
		fit: 0.2,
		grip: 0.35,
		tube: 1.35,
		cap: 1.4,
		LH: 24,
		hr: 4.5,
		hingeOut: 8.25,
		tap: 2.9,
		loose: 3.5,
		headD: 6.2,
		headH: 3.2,
		latchOut: 7.4,
		latchUp: 11,
		snapD: 0.65,
	};
	// Room for the slots (mm) on each printer's plate, less the walls, hinges, latches and a small edge. The P1S comes first and also has
	// to stay off its front left corner, so a case that fits it keeps the shape it always had; anything bigger is for the H3C (330 x 320).
	const PLATES = [
		{ w: 228, d: 210, cornerW: 213.5, cornerD: 185.5 },
		{ w: 302, d: 274, cornerW: 999, cornerD: 999 },
	];
	const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
	const STYLE = {
		field: { ratio: 1.12, floor: 2.4, top: 3 },
		carry: { ratio: 1.4, floor: 2.4, top: 3 },
		stack: { ratio: 1.9, floor: 4, top: 4.6 },
	};
	// colors set into a face that prints on the plate go this deep (four layers)
	const ART = 0.8;
	/* ---- layout: 3 mL block on the left, 10 mL block on the right, exact counts, every row spread evenly ---- */
	/* ---- pen insert: pens lie across the front, needles and alcohol pads behind them ---- */
	// pen slot 170 x 21 as in the YeffoPen Case; the bottom is a V so any pen up to 21 mm centers itself and nothing needs support
	// needle: 15.5 mm across, the snug one of the four Jeff tried on 2026-12-30
	const N = { len: 170, r: 10.5, p: 24, straight: 6, flat: 2, w: 178, gap: 9, needle: 7.75, np: 19, ndep: 20, pad: 53, pp: 56 };
	function penLayout(style, { pens, needles = 0, pads = 0 }) {
		const S = STYLE[style],
			P = C.pad,
			W = N.w,
			slots = [];
		if (pens < 1 || pens > 10 || pads < 0 || pads > 2 || needles < 0) return null;
		// width left for the needles, then how many rows of them
		const nw = W - pads * N.pp - (pads ? 4 : 0),
			cols = Math.floor(nw / N.np),
			rows = Math.ceil(needles / cols);
		if (rows > 3) return null;
		const strip = pads ? 57 : rows * N.np,
			D0 = pens * N.p + (strip ? N.gap + strip : 0) + 6,
			D = Math.max(50, D0);
		if (D > PLATES[1].d) return null;
		let y = -D / 2 + (D - D0) / 2 + 3;
		for (let i = 0; i < pens; i++) slots.push({ type: 'pen', x: 0, y: y + (i + 0.5) * N.p });
		const penTop = (y += pens * N.p);
		y += N.gap;
		for (let r = 0; r < rows; r++) {
			const m = Math.floor(needles / rows) + (r < needles % rows ? 1 : 0), step = Math.min(nw / m, N.np * 1.35);
			for (let k = 0; k < m; k++) slots.push({ type: 'ndl', x: -W / 2 + nw / 2 + (k - (m - 1) / 2) * (nw / m > step ? step : nw / m), y: y + strip - (r + 0.5) * (strip / rows) });
		}
		for (let k = 0; k < pads; k++) slots.push({ type: 'pad', x: W / 2 - 2 - (k + 0.5) * N.pp, y: y + strip / 2 });
		const IW = W + 1 + 2 * P, ID = D + 1 + 2 * P, ins = 26.4, RIM = S.floor + 0.2 + ins + 4, H = RIM + C.LH;
		return { S, slots, pens, penTop, notch: [[-1, strip ? penTop + N.gap / 2 : 0], [1, strip ? penTop + N.gap / 2 : 0]], IW, ID, w: IW + 2 * C.wall, d: ID + 2 * C.wall, ins, RIM, LH: H - RIM, H, rows: [[pens, needles, pads]] };
	}
	function penShapes(L, grow = 0) {
		const out = { solid: [], cut: [], ring: [] }, t = 1.5;
		const trough = (g, z0, y) => {
			const h = N.r + g, a = N.straight + g * 0.414, f = N.flat + g * 0.414, len = N.len + 2 * g;
			return Manifold.hull([box(-len / 2, len / 2, y - h, y + h, z0, a), box(-len / 2, len / 2, y - f, y + f, z0, a + h - f)]);
		};
		const round = (x, y, h, r, z = 0) => Manifold.cylinder(h, r, r, 64).translate(x, y, z);
		L.slots.forEach((s, i) => {
			const y = -s.y;
			if (s.type === 'pen') {
				out.solid.push(trough(t, 0, y));
				out.cut.push(trough(0, -1, y));
				out.ring.push(box(-N.len / 2 - 1.2, N.len / 2 + 1.2, y - N.r - 1.2, y + N.r + 1.2, 0, ART));
			} else if (s.type === 'ndl') {
				const r = s.r || N.needle, q = 3;
				out.solid.push(round(s.x, y, i % 3 ? N.ndep + 4 : L.ins, r + C.tube));
				out.cut.push(Manifold.cylinder(1.1, r + 1, r).translate(s.x, y, -0.6), round(s.x, y, N.ndep + 1, r, -1), Manifold.cylinder(r - q, r, q).translate(s.x, y, N.ndep), round(s.x, y, L.ins, q, N.ndep + r - q - 0.01));
				out.ring.push(round(s.x, y, ART, r + 0.9));
			} else {
				const a = N.pad / 2, fy = y + a - 3; // finger notch on the pens' side
				out.solid.push(box(s.x - a - t, s.x + a + t, y - a - t, y + a + t, 0, L.ins), round(s.x, fy, L.ins, 11 + t));
				out.cut.push(box(s.x - a, s.x + a, y - a, y + a, -1, L.ins + 1), round(s.x, fy, L.ins + 2, 11, -1));
				out.ring.push(box(s.x - a - 1.2, s.x + a + 1.2, y - a - 1.2, y + a + 1.2, 0, ART), round(s.x, fy, ART, 12.2));
			}
		});
		return out;
	}
	function penInsert(L, K, tools) {
		const { plate, skirt, line, ribs, nt } = tools,
			q = penShapes(L);
		const y1 = -L.penTop,
			y0 = y1 + L.pens * N.p,
			two = L.slots.some((s) => s.type !== 'pen');
		// thumb scoop across the pens, a little deeper than half a pen
		const sy = two ? y1 - N.gap + 1.6 : y1 + 2,
			sx = 14;
		q.cut.push(box(-sx, sx, sy, y0 - 2, -1, N.straight));
		if (two) q.solid.push(box(-sx - 1.5, sx + 1.5, sy - 1.5, y1 + 3, 0, N.straight + 1.6));
		L.ring = { s: now(U(q.ring)), l: null };
		return U([plate, ...q.solid, skirt, ...line, ...ribs]).subtract(U([...q.cut, ...L.notch.map(([a, y]) => nt(a, y, 10))]));
	}
	// Ribs inside the lid that stop just above the pens and the pads, so nothing leaves its slot when the closed case is
	// turned over. They stand straight up from the lid as it prints. Needles need none: the lid is closer than their holes are deep.
	function penLidRibs(L) {
		const top = L.S.top - 0.5,
			tray = L.LH + 4, // the tray's face, measured from the lid's outside
			// a pen as thick as its slot rests on the V's two sides and stands this far above the tray
			tall = N.r * (1 + Math.SQRT2) - (N.straight + N.r),
			pen = tray - tall - 0.6,
			y1 = -L.penTop,
			out = [];
		[-1, 1].forEach((q) => out.push(box(q * 50 - 1.3, q * 50 + 1.3, y1 + 1, y1 + L.pens * N.p - 1, top, pen)));
		L.slots
			.filter((s) => s.type === 'pad')
			.forEach((s) => out.push(box(s.x - 1.3, s.x + 1.3, -s.y - 20, -s.y + 20, top, tray - 1), box(s.x - 20, s.x + 20, -s.y - 1.3, -s.y + 1.3, top, tray - 1)));
		return out;
	}
	/* ---- Loadout, the storage box: three fixed sizes, each with a set insert or none ---- */
	const BOX = { s: [104, 64], m: [150, 104], l: [210, 150] }; // the insert's room, wide x deep
	// Slot sizes: r = round, w x t = flat (cards stand on edge), px x py = room one takes, dep = how deep it stands in the tray (0 = on the case floor)
	const GEAR = {
		aa: { r: 7.6, px: 17.5, py: 17.5, dep: 0 },
		aaa: { r: 5.7, px: 14, py: 14, dep: 0 },
		sd: { w: 25.4, t: 2.9, px: 32, py: 8.6, dep: 20 },
		msd: { w: 12, t: 1.9, px: 17, py: 7.4, dep: 9.5 },
	};
	const SETS = {
		batteries: { s: [['aa', 3], ['aaa', 3]], m: [['aa', 5], ['aaa', 4]], l: [['aa', 7], ['aaa', 6]] },
		cards: { s: [['sd', 1], ['msd', 2]], m: [['sd', 2], ['msd', 3]], l: [['sd', 3], ['msd', 4]] },
	};
	const POCKET = { s: 24, m: 26, l: 36 }; // the memory card insert's open pocket for USB sticks and card readers
	const BINS = { s: [[1], [1, 1]], m: [[1], [1, 1, 1], [1, 1]], l: [[1, 1], [1, 1, 1, 1], [2, 1, 1]] }; // front to back, widths in each row
	function boxLayout(style, { box: size, set }) {
		if (!BOX[size] || (set && 'bins' !== set && !SETS[set])) return null;
		const S = STYLE[style],
			P = C.pad,
			[W, D] = BOX[size],
			slots = [];
		if (SETS[set]) {
			const cols = SETS[set][size],
				pocket = 'cards' === set ? POCKET[size] : 0,
				used = cols.reduce((q, [k, n]) => q + n * GEAR[k].px, pocket),
				gap = (W - used) / (cols.length + (pocket ? 1 : 0));
			let x = -W / 2;
			cols.forEach(([k, n]) => {
				const { px, py, dep } = GEAR[k],
					rows = Math.floor(D / py);
				for (let j = 0; j < rows; j++) for (let i = 0; i < n; i++) slots.push({ type: k, x: x + gap / 2 + (i + 0.5) * px, y: (j + 0.5 - rows / 2) * (D / rows), dep });
				x += n * px + gap;
			});
			// clear of the finger notch and the case's cut-off corners
			if (pocket) slots.push({ type: 'pocket', x: x + gap / 2 + pocket / 2 - 3, y: 0, w: pocket - 4, d: D - 14, dep: 0 });
		}
		const IW = W + 1 + 2 * P,
			ID = D + 1 + 2 * P,
			ins = T.l.dep + C.cap, // deep enough for a standing AA
			RIM = S.floor + 0.2 + ins + 4;
		return { S, box: size, set: set || '', sections: 'bins' === set ? BINS[size].flat().length : 0, slots, notch: 'bins' === set ? [] : pocketNotch(set), IW, ID, w: IW + 2 * C.wall, d: ID + 2 * C.wall, ins, RIM, LH: C.LH, H: RIM + C.LH, rows: [] };
	}
	const pocketNotch = (set) => ('cards' === set ? [[-1, 0]] : [[-1, 0], [1, 0]]);
	/** The open compartments: a tray with a floor and rounded corners. The only insert that prints the right way up. */
	function binInsert(L, K, ribs) {
		const e = -(C.wall + C.fit),
			t = 1.6,
			X = L.w / 2 + e,
			Y = L.d / 2 + e,
			rows = BINS[L.box],
			h = (2 * Y - t) / rows.length,
			inner = K.fr([[e - t, 0], [e - t, L.ins + 2]]),
			cuts = [];
		rows.forEach((row, j) => {
			const u = (2 * X - t) / row.reduce((a, b) => a + b, 0);
			let x = -X + t;
			row.forEach((n) => {
				const bw = n * u - t,
					bd = h - t,
					cx = x + bw / 2,
					cy = -Y + t + j * h + bd / 2;
				// the floor curves up into the walls, so small parts slide out with a finger
				const ring = (g, z) =>
					CrossSection.square([bw - 7, bd - 7], true)
						.offset(3.5 - g, 'Round', 2, 48)
						.toPolygons()[0]
						.map(([p, q]) => [p + cx, q + cy, z]);
				cuts.push(now(Manifold.hull([...ring(3, 1.4), ...ring(0.9, 2.3), ...ring(0, 4.4), ...ring(0, L.ins + 1)]).intersect(inner)));
				L.slots.push({ type: 'bin', x: cx, y: -cy, w: bw, d: bd, dep: L.ins - 1.4 });
				x += n * u;
			});
		});
		return U([K.fr([[e - 0.6, 0], [e, 0.6], [e, L.ins]]), ...ribs]).subtract(U(cuts));
	}
	function gearInsert(L, K, { plate, skirt, line, ribs, nt }) {
		const solid = [],
			cut = L.notch.map(([q, y]) => nt(q, y, 10)),
			ring = [];
		const block = (x, y, a, b, z0, z1) => box(x - a, x + a, y - b, y + b, z0, z1);
		L.slots.forEach((s) => {
			const { r, w, t } = GEAR[s.type] || { w: s.w, t: s.d },
				y = -s.y;
			if (r) {
				// open tubes: a battery stands on the case floor
				const tube = (R, z0, z1, R2 = R) => Manifold.cylinder(z1 - z0, R, R2, 48).translate(s.x, y, z0);
				solid.push(tube(r + 1.2, 0, L.ins));
				cut.push(tube(r, -1, L.ins + 1), tube(r + 0.9, -0.6, 0.5, r));
				ring.push(tube(r + 1.2, 0, ART));
				return;
			}
			const a = w / 2,
				b = t / 2,
				deep = s.dep || L.ins + 2;
			solid.push(block(s.x, y, a + 1.4, b + 1.4, 0, s.dep ? s.dep + 1.4 : L.ins));
			cut.push(block(s.x, y, a, b, -1, deep), Manifold.hull([block(s.x, y, a + 0.7, b + 0.7, -0.1, 0), block(s.x, y, a, b, 0.6, 0.7)]));
			ring.push(block(s.x, y, a + 1.1, b + 1.1, 0, ART));
		});
		L.ring = { s: now(U(ring).intersect(plate)), l: null };
		const e = -(C.wall + C.fit); // nothing past the outline, where the corners are cut off
		return U([plate, U(solid).intersect(K.fr([[e - 0.6, 0], [e, 0.6], [e, L.ins]])), skirt, ...line, ...ribs]).subtract(U(cut));
	}
	// microSD cards stand too shallow to stay put on their own: a rib inside the lid stops just above each column of them
	function cardRibs(L) {
		const cards = L.slots.filter((s) => 'msd' === s.type),
			top = L.S.top - 0.5,
			ys = cards.map((s) => -s.y);
		return [...new Set(cards.map((s) => s.x))].map((x) => box(x - 1.3, x + 1.3, Math.min(...ys) - 2, Math.max(...ys) + 2, top, L.LH + 4 - 6.5));
	}
	/* ---- YeffoCaddy: one open piece. Vial slots on the left, tall cups on the right, a tray across the front ----
	   Sizes come from Jeff's own caddy. x = width, y = depth (front is -y), z = up, printed the way it stands. */
	const CADDY = {
		w: 320, // the widest that prints (H3C)
		least: 70,
		low: 22,
		tall: 75,
		floor: 3,
		edge: 4,
		wall: 3,
		zone: 64,
		tray: 25,
		gap: 5,
		slot: { s: { d: 18.5, p: 21, rows: 3 }, l: { d: 27, p: 30.5, rows: 2 }, x: { d: 37.5, p: 41, rows: 1 } },
		cup: { wide: 48, narrow: 33 },
	};
	function caddyLayout({ n3 = 0, n10 = 0, n30 = 0, wide = 0, narrow = 0 }) {
		const Q = CADDY,
			d = 2 * Q.edge + Q.zone + Q.gap + Q.tray,
			groups = [['s', n3], ['l', n10], ['x', n30]].map(([k, n]) => ({ k, n, cols: Math.ceil(n / Q.slot[k].rows) })),
			cups = [...Array(wide).fill('wide'), ...Array(narrow).fill('narrow')],
			block = groups.reduce((q, g) => q + g.cols * Q.slot[g.k].p, 0),
			cw = cups.length ? cups.reduce((q, c) => q + Q.cup[c] + Q.wall, Q.wall) : 0,
			gap = block && cw ? 4 : 0,
			inside = block + gap + cw,
			w = Math.max(2 * Q.edge + inside, Q.least),
			ym = d / 2 - Q.edge - Q.zone / 2,
			slots = [];
		if (!(block + cw) || w > Q.w) return null;
		let x = -w / 2 + Q.edge + (cw ? 0 : (w - 2 * Q.edge - inside) / 2);
		groups.forEach(({ k, n, cols }) => {
			const { p, rows } = Q.slot[k];
			for (let i = 0; i < n; i++) {
				const c = Math.floor(i / rows),
					here = Math.min(rows, n - c * rows);
				slots.push({ type: k, x: x + (c + 0.5) * p, y: ym + ((here - 1) / 2 - (i % rows)) * p });
			}
			x += cols * p;
		});
		x = w / 2 - Q.edge - cw;
		const tower = cw ? { x, w: cw } : null;
		x += Q.wall;
		cups.forEach((c) => {
			slots.push({ type: c, x: x + Q.cup[c] / 2, y: ym, w: Q.cup[c], d: Q.zone - 2 * Q.wall });
			x += Q.cup[c] + Q.wall;
		});
		slots.push({ type: 'tray', x: 0, y: -d / 2 + Q.edge + Q.tray / 2, w: w - 2 * Q.edge, d: Q.tray });
		return { caddy: true, S: { floor: Q.floor, top: 0 }, slots, tower, w, d, H: cw ? Q.tall : Q.low, screws: [] };
	}
	function caddy(pick) {
		const L = caddyLayout(pick),
			Q = CADDY;
		if (!L) return null;
		const rr = (x, y, w, d, r) => CrossSection.square([w - 2 * r, d - 2 * r], true).offset(r, 'Round', 2, 64).translate([x, y]),
			ym = L.d / 2 - Q.edge - Q.zone / 2,
			solid = [rr(0, 0, L.w, L.d, 10).extrude(Q.low)];
		if (L.tower) solid.push(rr(L.tower.x + L.tower.w / 2, ym, L.tower.w, Q.zone, 10).extrude(Q.tall));
		const cut = L.slots.map((s) => {
			const hole = Q.slot[s.type];
			return (hole ? Manifold.cylinder(99, hole.d / 2, hole.d / 2, 96).translate(s.x, s.y, 0) : rr(s.x, s.y, s.w, s.d, 4).extrude(99)).translate(0, 0, Q.floor);
		});
		return { L, parts: [['base', U(solid).subtract(U(cut)), {}]] };
	}
	// n3, n10, n30 are the slots of each size. In place of n3: { pens, needles, pads } for the pen case, { box, set } for the storage box,
	// { caddy: { n3, n10, n30, wide, narrow } } for the YeffoCaddy
	function layout(style, n3, n10 = 0, n30 = 0) {
		if (n3 && n3.box) return boxLayout(style, n3);
		if (n3 && n3.caddy) return caddyLayout(n3.caddy);
		if (typeof n3 === 'object') return penLayout(style, n3);
		const S = STYLE[style],
			P = C.pad;
		let best = null;
		const block = (n, c, k) => (n ? { k, n, c, r: Math.ceil(n / c), w: c * T[k].p, d: Math.ceil(n / c) * T[k].p } : null);
		const tries = (n, most) => (n ? range(Math.min(n, most), (i) => i + 1) : [0]);
		for (const plate of PLATES) {
			for (const a of tries(n3, 15))
				for (const b of tries(n10, 11))
					for (const c of tries(n30, 7)) {
						const blocks = [block(n3, a, 's'), block(n10, b, 'l'), block(n30, c, 'x')].filter(Boolean);
						if (!blocks.length) return null;
						const w0 = blocks.reduce((q, x) => q + x.w, 0) + 2 * (blocks.length - 1),
							W = Math.max(104, w0),
							D = Math.max(50, ...blocks.map((x) => x.d));
						if (W > plate.w || D > plate.d || (W > plate.cornerW && D > plate.cornerD)) continue;
						const waste = blocks.reduce((q, x) => q + (x.r * x.c - x.n) * T[x.k].p ** 2, 0);
						const score = ((W + 22) * (D + 22) + waste * 0.5) * (1 + 0.55 * Math.abs(Math.log(W / D / S.ratio)));
						if (!best || score < best.score - 1e-6) best = { score, W, D, w0, blocks };
					}
			if (best) break;
		}
		if (!best) return null;
		const slots = [],
			{ blocks, W, D, w0 } = best,
			st = (W - w0) / blocks.length;
		let x = -W / 2;
		const notch = [];
		blocks.forEach((q) => {
			const w = q.w + st,
				sy = D / q.r;
			q.x = x;
			for (let r = 0; r < q.r; r++) {
				const m = Math.floor(q.n / q.r) + (r < q.n % q.r ? 1 : 0);
				for (let k = 0; k < m; k++) slots.push({ type: q.k, x: x + ((k + 0.5) / m) * w, y: D / 2 - (r + 0.5) * sy });
			}
			q.cut = q.r > 1 ? D / 2 - Math.round(q.r / 2) * sy : null;
			x += w + 2;
		});
		const L = blocks[0],
			R = blocks[blocks.length - 1];
		if (L.cut !== null) notch.push([-1, L.cut]);
		if (R.cut !== null) notch.push([1, R.cut]);
		const big = n10 + n30 > 0,
			IW = W + 1 + 2 * P,
			ID = D + 1 + 2 * P,
			ins = big || style === 'carry' ? T.l.dep + C.cap : 26.4,
			RIM = S.floor + 0.2 + ins + 4;
		const H = Math.max(RIM + C.LH + S.top - 3, S.floor + (n30 ? T.x.vial : n10 ? T.l.vial : T.s.vial + 5.5) + 2.5 + S.top);
		return {
			S,
			slots,
			notch,
			IW,
			ID,
			w: IW + 2 * C.wall,
			d: ID + 2 * C.wall,
			ins,
			RIM,
			LH: H - RIM,
			H,
			// with 30 mL vials the lid is too high to hold shorter ones in their slots: vialRibs() does it. free = the lid's part without ribs
			ribs: n30 > 0 && n3 + n10 > 0,
			free: n30 > 0 && n3 + n10 > 0 ? [R.x, W / 2] : null,
			rows: blocks.map((q) => [q.c, q.r]),
		};
	}
	// One rib inside the lid over every row of 3 mL and 10 mL vials, stopping 2 mm above their caps.
	function vialRibs(L) {
		const out = [];
		['s', 'l'].forEach((k) => {
			const t = T[k],
				own = L.slots.filter((s) => k === s.type),
				floor = 's' === k ? L.S.floor + 0.2 + L.ins - t.dep : L.S.floor, // a 3 mL vial rests on its ledge, a 10 mL one on the case floor
				tip = L.H - (floor + t.vial + 2);
			[...new Set(own.map((s) => s.y))].forEach((y) => {
				const xs = own.filter((s) => s.y === y).map((s) => s.x);
				out.push(box(Math.min(...xs) - t.r, Math.max(...xs) + t.r, -y - 1.1, -y + 1.1, L.S.top - 0.5, tip));
			});
		});
		return out;
	}
	/* ---- small solid helpers ---- */
	const box = (x0, x1, y0, y1, z0, z1) => Manifold.cube([x1 - x0, y1 - y0, z1 - z0]).translate(x0, y0, z0);
	// work each piece out as we go; one big lazy tree runs the wasm out of memory
	const now = (m) => {
		m.volume();
		return m;
	};
	const U = (a) => now(Manifold.union(a.filter(Boolean).map(now)));
	function kit(L) {
		const rr = (w, d, r) => CrossSection.square([w - 2 * r, d - 2 * r], true).offset(r, 'Round');
		// chamfered-corner outline, moved out by e
		const cs = (e) => {
			const X = L.w / 2 + e,
				Y = L.d / 2 + e,
				q = C.ch + e * 0.5858;
			return new CrossSection(
				[
					[
						[X - q, -Y],
						[X, -Y + q],
						[X, Y - q],
						[X - q, Y],
						[-X + q, Y],
						[-X, Y - q],
						[-X, -Y + q],
						[-X + q, -Y],
					],
				],
				'Positive',
			);
		};
		const pts = (c, z) => c.toPolygons()[0].map(([x, y]) => [x, y, z]);
		// stack of tapered layers of the outline: [[offset, height], ...]
		const fr = (P, f = cs) => {
			const o = [];
			for (let i = 0; i < P.length - 1; i++)
				if (P[i + 1][1] - P[i][1] > 1e-6) o.push(Manifold.hull([...pts(f(P[i][0]), P[i][1]), ...pts(f(P[i + 1][0]), P[i + 1][1])]));
			return U(o);
		};
		// profile (out from the wall, height) made w wide along the wall. side: f front(-y) b back(+y) l r
		const place = (m, side, c) => {
			const g = { f: 0, r: 90, b: 180, l: 270 }[side],
				R = side === 'f' || side === 'b' ? L.d / 2 : L.w / 2;
			return m
				.translate(0, -R, 0)
				.rotate([0, 0, g])
				.translate(side === 'f' || side === 'b' ? c : 0, side === 'l' || side === 'r' ? c : 0, 0);
		};
		const prism = (P, w) =>
			new CrossSection([P], 'Positive')
				.extrude(w)
				.translate(0, 0, -w / 2)
				.rotate([90, 0, -90]);
		const wall = (P, side, c, w) => place(prism(P, w), side, c);
		const corners = (ext, z0, z1) =>
			U(
				[
					[-1, -1],
					[-1, 1],
					[1, -1],
					[1, 1],
				].map(([a, b]) => {
					const X = [a * (L.w / 2 - ext), a * (L.w / 2 + 20)].sort((p, q) => p - q),
						Y = [b * (L.d / 2 - ext), b * (L.d / 2 + 20)].sort((p, q) => p - q);
					return box(...X, ...Y, z0, z1);
				}),
			);
		return { rr, cs, fr, wall, place, prism, corners };
	}
	const circ = (o, z, r, n = 48) => range(n, (i) => [o + r * Math.cos((i / n) * 2 * Math.PI), z + r * Math.sin((i / n) * 2 * Math.PI)]);
	const cw = (P) => {
		let a = 0;
		P.forEach((p, i) => {
			const q = P[(i + 1) % P.length];
			a += p[0] * q[1] - q[0] * p[1];
		});
		return a < 0 ? P.slice().reverse() : P;
	};
	const hull2 = (P) => CrossSection.hull([new CrossSection([cw(P)], 'Positive')]).toPolygons()[0];
	/* ---- lift-out insert, printed top face down ---- */
	function insert(L) {
		const K = kit(L),
			e = -(C.wall + C.fit),
			lead = [
				[e, L.ins - 1.5],
				[e - 0.3, L.ins],
			];
		const plate = K.fr([
			[e - 0.6, 0],
			[e, 0.6],
			[e, 3],
		]);
		const tubes = [],
			cuts = [];
		// 10 mL and 30 mL tubes are open and the vial stands on the case floor; 3 mL vials rest on a 45 degree ledge. Nothing to bridge.
		L.slots.forEach((s, i) => {
			if (!T[s.type]) return;
			const t = T[s.type],
				y = -s.y,
				big = s.type !== 's',
				len = big || i % 3 === 0 ? L.ins : t.dep + 3.6;
			tubes.push(Manifold.cylinder(len, t.r + C.tube, t.r + C.tube).translate(s.x, y, 0));
			cuts.push(Manifold.cylinder(1.1, t.r + 1, t.r).translate(s.x, y, -0.6));
			if (big) cuts.push(Manifold.cylinder(L.ins + 2, t.r, t.r).translate(s.x, y, -1));
			else {
				const q = 5;
				cuts.push(
					Manifold.cylinder(t.dep + 1, t.r, t.r).translate(s.x, y, -1),
					Manifold.cylinder(t.r - q, t.r, q).translate(s.x, y, t.dep),
					Manifold.cylinder(L.ins, q, q).translate(s.x, y, t.dep + t.r - q - 0.01),
				);
			}
		});
		// full skirt so it reads as one solid block, plus a finger notch on each side
		const skirt = K.fr([[e, 1], ...lead]).subtract(
				K.fr([
					[e - 1.26, 0],
					[e - 1.26, L.ins + 1],
				]),
			),
			edge = L.w / 2 + e;
		const nt = (q, y, r) => Manifold.cylinder(L.ins + 4, r, r).translate(q * (edge + 6), -y, -2);
		const line = L.notch.map(([q, y]) => nt(q, y, 11.3).intersect(K.fr([[e - 0.6, 0], [e, 0.6], ...lead])));
		// grip ribs: low bumps on the springy skirt that press on the case wall, two per side, clear of the finger notches.
		// C.fit = gap all round (mm); C.grip = how far a rib stands off the skirt, so it presses by grip - fit
		const g = C.grip,
			rib = [
				[e - 0.8, 4],
				[e, 4],
				[e + g, 4 + 2 * g],
				[e + g, L.ins - 7],
				[e, L.ins - 3],
				[e - 0.8, L.ins - 3],
			],
			at = (side, half) => {
				const q = side === 'l' || side === 'r' ? Math.min(half - 6, Math.max(...L.notch.map(([, y]) => Math.abs(y)), 0) + 18) : half * 0.55;
				return [-q, q].map((c) => K.wall(cw(rib), side, c, 3));
			};
		const ribs = g ? [...['f', 'b'].flatMap((s) => at(s, L.w / 2 - C.ch)), ...['l', 'r'].flatMap((s) => at(s, L.d / 2 - C.ch))] : [];
		if ('bins' === L.set) return binInsert(L, K, ribs);
		if (L.box) return gearInsert(L, K, { plate, skirt, line, ribs, nt });
		if (L.pens) return penInsert(L, K, { plate, skirt, line, ribs, nt });
		L.ring = { s: null, l: null, x: null };
		['s', 'l', 'x'].forEach((k) => {
			const at = L.slots.filter((s) => s.type === k);
			if (at.length) L.ring[k] = now(U(at.map((s) => Manifold.cylinder(ART, T[k].r + 1.2, T[k].r + 1.2, 96).translate(s.x, -s.y, 0))));
		});
		return U([plate, ...tubes, skirt, ...line, ...ribs]).subtract(U([...cuts, ...L.notch.map(([q, y]) => nt(q, y, 10))]));
	}
	/* ---- shells ---- */
	const P_ = C.lip;
	// M3 socket head (Allen) screws: head sunk in the outer knuckle, 3.5 mm clear through the moving part, cut their own thread in the last knuckle
	const bore = (K, side, o, z, a, b, D) => K.wall(circ(o, z, D / 2, 32), side, (a + b) / 2, Math.abs(b - a));
	function joint(L, K, profile, side, x, o, z, parts, cut) {
		const q = x < 0 ? -1 : 1;
		L.screws.push({ side, x: x + q * 17, q, o, z, len: 30, lid: cut });
		// a = head end, b = far end, measured from the middle along q
		return U(
			parts.map(([a, b, kind]) => {
				let m = profile(x + (q * (a + b)) / 2, Math.abs(a - b));
				if (kind === 'head')
					m = m
						.subtract(bore(K, side, o, z, x + q * (17 - C.headH), x + q * 18, C.headD))
						.subtract(bore(K, side, o, z, x - q * 30, x + q * 30, C.loose));
				if (kind === 'free') m = m.subtract(bore(K, side, o, z, x - q * 30, x + q * 30, C.loose));
				if (kind === 'tap') m = m.subtract(bore(K, side, o, z, x - q * 30, x + q * 30, C.tap));
				return m;
			}),
		);
	}
	const arm = (K, h, o, r, side) => cw(hull2([...circ(o, h, r), [-1, h + r * 0], [-1, h - o - 1 - r * Math.SQRT2]]));
	function hinge(L, K, h, isLid, side, xs) {
		const o = C.hingeOut,
			r = C.hr,
			p = arm(K, h, o, r);
		const prof = (c, W) => U([K.wall(p, side, c, W).intersect(box(-999, 999, -999, 999, 0.8, h - 0.2)), K.wall(circ(o, h, r), side, c, W)]);
		return U(
			xs.map((x) =>
				joint(
					isLid ? { screws: [] } : L,
					K,
					prof,
					side,
					x,
					o,
					h,
					isLid
						? [[8, -8, 'free']]
						: [
								[17, 8.3, 'head'],
								[-8.3, -17, 'tap'],
							],
					false,
				),
			),
		);
	}
	function lugs(L, K, z, o, side, x) {
		const r = 4.6,
			p = cw(hull2([...circ(o, z, r), [-1, z + r], [-1, z - o - 1 - r * Math.SQRT2]]));
		const prof = (c, W) => K.wall(p, side, c, W).intersect(box(-999, 999, -999, 999, 0, 999));
		return joint(
			L,
			K,
			prof,
			side,
			x,
			o,
			z,
			[
				[17, 11.3, 'head'],
				[-11.3, -17, 'tap'],
			],
			true,
		);
	}
	// ledge the latch hooks under. Its lip hangs lower than its root, so on its own it would start in mid-air; the two cheeks
	// rise from the wall at 45 degrees and carry it as a short bridge (and guide the latch, 22 wide, with .5 mm each side)
	const keeper = (K, z, x) =>
		U([
			K.wall(
				cw([
					[2.5, z - 4.18],
					[3.4, z - 4.6],
					[5, z - 5.35],
					[5, z - 4.2],
					[3.4, z - 2.6],
					[2.5, z - 2.6],
				]),
				'f',
				x,
				28,
			),
			...[-1, 1].map((q) =>
				K.wall(
					cw([
						[-1, z - 13.5],
						[5, z - 7.5],
						[5, z - 4.2],
						[3.4, z - 2.6],
						[-1, z - 2.6],
					]),
					'f',
					x + q * 13,
					3,
				),
			),
		]);
	/* spring latch: a thin bowed arm stretches about half a millimetre, so the hook is pulled tight against the ledge.
   snap = how far the hook sits past the ledge (mm), num = engraved test number. Fits the same ledge, arms and M3 screw. */
	const SEG = { 1: 'bc', 2: 'abged', 3: 'abgcd' };
	function springLatch(W, snap = 0.58, num = 0, t = 1.4) {
		const y = -4.93 + snap,
			up = C.latchUp,
			o = C.latchOut,
			X = o + 3.8,
			nx = 4.35,
			top = (x) => y - (x - 3.9) * 0.469,
			n = top(nx) - 0.5;
		const body = cw([
			[nx, top(nx)],
			[3.65, n],
			[3.65, n - 0.9],
			[6.2, y - 4.4],
			[8.6, -13.6],
			[9.4, -14.6],
			[X + 0.6, -14.6],
			[X + 0.6, -13.4],
			[X, -10.5],
			[X, up],
			[X - t, up],
			[X - t, y - 1.1],
			[5.8, top(5.8)],
		]);
		let c = new CrossSection([body], 'Positive')
			.add(new CrossSection([circ(o, up, 3.8)], 'Positive'))
			.offset(1.1, 'Round', 2, 48)
			.offset(-1.1, 'Round', 2, 48)
			.subtract(new CrossSection([circ(o, up, 1.7)], 'Positive'));
		let m = c.extrude(W);
		if (num) {
			const h = 6.4,
				w = 4,
				k = 1.2,
				z0 = -11.6,
				R = {
					a: [0, w, h - k, h],
					b: [w - k, w, h / 2, h],
					c: [w - k, w, 0, h / 2],
					d: [0, w, 0, k],
					e: [0, k, 0, h / 2],
					f: [0, k, h / 2, h],
					g: [0, w, h / 2 - k / 2, h / 2 + k / 2],
				};
			const q = [...SEG[num]].map((s) => {
				const [a, b, u, v] = R[s];
				return box(X - 0.7, X + 3, z0 + u, z0 + v, W / 2 + w / 2 - b, W / 2 + w / 2 - a);
			});
			m = m.subtract(U(q));
		}
		return m;
	}
	/** Outlines from yeffovault-art.js as a flat shape. The modeller only takes loops that run the right way round, holes the other way. */
	const flatShape = (loops) => {
		const size = loops.reduce((sum, p) => sum + p.reduce((q, [x, y], i) => q + x * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * y, 0), 0);
		return new CrossSection(size < 0 ? loops.map((p) => p.slice().reverse()) : loops, 'Positive');
	};
	/* the plate on the front that carries the customer's text: as wide as the latches leave room for */
	const frontPlate = (L) => ({ w: Math.min(90, Math.max(36.6, (L.w / 2 - C.ch) * 2 - 74.4)), h: 11.4 });
	/* the part of it the text may use, clear of the latches that hang over its ends */
	const frontArea = (L) => ({ w: Math.min(frontPlate(L).w - 5.4, (L.w / 2 - C.ch) * 2 - 61.9), h: frontPlate(L).h - 4 });
	/* the part of the lid's outside that customer art may use */
	const artArea = (L) => ({ w: L.w - 36, h: L.d - 36 });
	/* the tray's whole top face: a special design's tray picture runs under the slots, which cut through it */
	const trayArea = (L) => ({ w: L.IW, h: L.ID });
	/* where a special design's message goes inside the lid, y = its middle. The pen case keeps it between the ribs that hold the pens */
	const insideArea = (L) => {
		if (L.free) {
			// beside the ribs, over the 30 mL vials
			const [a, b] = L.free;
			return { w: b - a - 6, h: Math.min(34, L.ID * 0.5), x: (a + b) / 2, y: 0 };
		}
		if ('cards' === L.set) {
			// left of the ribs over the microSD cards
			const right = Math.min(...L.slots.filter((s) => 'msd' === s.type).map((s) => s.x)) - 5;
			const left = -L.IW / 2 + 8;
			return { w: right - left, h: Math.min(34, L.ID * 0.5), x: (left + right) / 2, y: 0 };
		}
		if (!L.pens) return { w: L.IW * 0.72, h: Math.min(34, L.ID * 0.5), y: 0 };
		const h = Math.min(30, L.pens * N.p - 5);
		return { w: 90, h, y: -L.penTop + h / 2 + 2 };
	};
	/* ---- photo lid: a picture-frame window through the lid. A HueForge tile drops in from the inside and a thin back clicks in behind it ----
	   Nothing hangs: the lid prints outside down, so the window's lip lies on the plate and the pocket opens upward. */
	const PHOTO = {
		edge: 13, // from the lid's outside edge to the window
		least: 45, // the smallest window worth a photo, either way
		lip: 1, // what holds the tile in, this thick
		over: 2, // and this wide
		gap: 0.2,
		tile: 2.4, // the thickest tile that fits
		play: 0.05,
		back: 1.2,
		rim: 4.8,
		wall: 2.2,
		snap: 0.65, // how far the back's bumps reach into their groove. Jeff's pick from the fit test (3 dots)
	};
	/* the window (w x h) and the tile behind it (tw x th), or null when the lid is too small. photo_area() in class-print-vault.php is a copy */
	const photoArea = (L) => {
		const w = L.w - 2 * PHOTO.edge,
			h = L.d - 2 * PHOTO.edge,
			q = 2 * PHOTO.over;
		return Math.min(w, h) >= PHOTO.least ? { w, h, tw: w + q, th: h + q } : null;
	};
	/* Cuts the window into a finished lid. ribs = what has to stand on the inside of the lid; the ones over the window move to the back.
	   Returns { lid, back }, both in the lid's own place (z = 0 is the lid's outside). The back prints flat, just like that. */
	function photoLid(L, lid, ribs) {
		const Q = PHOTO,
			{ w, h, tw, th } = photoArea(L),
			rr = (a, b, r) => CrossSection.square([a - 2 * r, b - 2 * r], true).offset(r, 'Round', 2, 48),
			slab = (c, z0, z1) => c.extrude(z1 - z0).translate(0, 0, z0),
			pw = tw + 2 * Q.gap,
			ph = th + 2 * Q.gap,
			zb = Q.lip + Q.tile + Q.play,
			zc = zb + Q.back / 2,
			clips = [];
		const spots = (len) => (len > 70 ? [-0.3 * len, 0.3 * len] : [0]);
		[1, -1].forEach((q) => {
			spots(th).forEach((c) => clips.push(['x', q, c]));
			spots(tw).forEach((c) => clips.push(['y', q, c]));
		});
		// moves something made for the wall at +x to one of the four walls
		const at = (m, [axis, q, c], W, H) =>
			'x' === axis ? (q > 0 ? m : m.mirror([1, 0, 0])).translate((q * W) / 2, c, 0) : (q > 0 ? m : m.mirror([1, 0, 0])).rotate([0, 0, 90]).translate(c, (q * H) / 2, 0);
		// a ridge along the wall: sticks out p, half-height a at the wall and b at its tip
		const ridge = (p, a, b, len, z) =>
			new CrossSection([[[-1, -a], [0, -a], [p, -b], [p, b], [0, a], [-1, a]]], 'Positive')
				.extrude(len)
				.translate(0, 0, -len / 2)
				.rotate([90, 0, 0])
				.translate(0, 0, z);
		// HueForge tiles have square corners, so the pocket's are nearly square too
		const pocket = rr(pw, ph, 0.4),
			top = 99;
		const cuts = [
			Manifold.hull([slab(rr(w + 1.6, h + 1.6, 3.8), -0.01, 0), slab(rr(w, h, 3), 0.8, 0.81)]),
			slab(rr(w, h, 3), -1, Q.lip + 1),
			slab(pocket, Q.lip, top),
			Manifold.hull([slab(pocket, Q.rim - 0.4, Q.rim - 0.39), slab(rr(pw + 0.8, ph + 0.8, 0.8), Q.rim, Q.rim + 0.1)]),
			...clips.map((k) => at(ridge(0.8, 0.95, 0.35, 14, zc), k, pw, ph)),
		];
		lid = now(lid.add(slab(rr(pw + 2 * Q.wall, ph + 2 * Q.wall, 4), Q.lip, Q.rim)).subtract(U(cuts)));
		// the back: springy fingers around its edge, each with a bump that clicks into the lid's groove
		const slot = 2,
			finger = 12,
			hole = Manifold.cylinder(top, 7, 7, 48).translate(tw > 70 ? 0 : tw * 0.31, -th / 2, -1), // a fingertip lifts it out here
			slits = clips.map((k) =>
				at(box(-slot - 1.4, -slot, -finger / 2 - 2, finger / 2 + 2, -1, top).add(box(-slot - 1.4, 1, finger / 2 + 0.8, finger / 2 + 2, -1, top)), k, tw, th),
			),
			bumps = clips.map((k) => at(ridge(Q.gap + Q.snap, Q.back / 2, 0.12, 6, Q.back / 2).intersect(box(-1, 3, -6, 6, 0, Q.back)).translate(0, 3, 0), k, tw, th));
		let back = slab(rr(tw, th, 1), 0, Q.back).subtract(U(slits)).add(U(bumps));
		if (ribs.length) {
			const e = slot + 3.4; // clear of the fingers
			back = back.add(U(ribs).intersect(box(-tw / 2 + e, tw / 2 - e, -th / 2 + e, th / 2 - e, zb + 0.2, top)).translate(0, 0, -zb));
		}
		return { lid, back: now(back.subtract(hole).translate(0, 0, zb)) };
	}
	/* o.snap  latch strength
	   o.photo true = the lid is a frame for a photo tile (photoLid), in place of its art
   o.inlay { lid, name, ring3, ring10, ring30, rim }: true = that detail is its own color, set flush into the part (rim = the band around the base's top)
   o.art   { text, image, images: [ { key: filament, loops } ] }: customer's lid art as contours in mm (lid center = 0,0, +y = back)
   o.art.front: their text for the front, center = 0,0, as read from the front. No text = no plate there
   o.art.tray   [ { key: filament, loops } ] set into the tray's top, o.art.inside: words raised on the inside of the lid. Special designs only */
	function build(style, n3, n10, n30 = 0, o = {}) {
		if (n3 && n3.caddy) {
			const made = caddy(n3.caddy);
			return made && { style, ...made };
		}
		const { snap = 0.58, inlay = {}, art = null } = o,
			plain = false,
			lidArt = !!o.photo || !!art && [art.text, art.image, art.images].some((a) => a && a.length);
		const L = layout(style, n3, n10, n30);
		if (!L || (o.photo && !photoArea(L))) return null;
		const K = kit(L),
			{ w, d, RIM, LH, S } = L,
			parts = [],
			stack = style === 'stack';
		const bc = stack ? 1.2 : 2.4,
			outer = (h) =>
				K.fr([
					[-bc, 0],
					[0, bc],
					[0, h - 9.5],
					[P_, h - 6.1],
					[P_, h - 0.8],
					[P_ - 0.8, h],
				]);
		const cavB = K.fr([
				[-C.wall, S.floor],
				[-C.wall, RIM + 1],
			]),
			cavL = K.fr([
				[-C.wall, S.top],
				[-C.wall, LH + 1],
			]);
		const e = -C.wall - 0.25,
			hollow = K.fr([
				[-C.wall, LH - 7],
				[-C.wall, LH - 5.5],
				[e - 1.3, LH - 3.95],
				[e - 1.3, LH + 3],
			]);
		const tip = K.fr([
				[e, LH - 4],
				[e, LH + 1.5],
				[e - 0.4, LH + 2],
			]).subtract(hollow),
			bridge = K.fr([
				[-C.wall + 0.3, LH - 6],
				[-C.wall + 0.3, LH - 0.6],
			]).subtract(hollow);
		let B = outer(RIM),
			D = outer(LH);
		const addB = [],
			addD = [],
			inD = [tip, bridge],
			cutB = [cavB],
			cutD = [],
			lw = 22;
		const flat = w / 2 - C.ch,
			lx = stack ? [] : flat > 38 ? [-1, 1].map((q) => q * (flat - 18.7)) : [0],
			hx = flat > (stack ? 43 : 36) ? [-1, 1].map((q) => q * (flat - (stack ? 24 : 18))) : [0];
		L.screws = [];
		addB.push(hinge(L, K, RIM, false, 'b', hx), ...lx.map((x) => keeper(K, RIM, x)));
		addD.push(hinge(L, K, LH, true, 'f', hx), ...lx.map((x) => lugs(L, K, LH - C.latchUp, C.latchOut, 'b', x)));
		// raised post: starts at 45 degrees, runs up into the rim flange
		const post = (side, c, W, h, o = 3.4, z0 = 1) =>
			K.wall(
				cw([
					[-2.5, z0],
					[-1, z0],
					[o, z0 + 1 + o],
					[o, h - 6],
					[-2.5, h - 6],
				]),
				side,
				c,
				W,
			);
		const corner = (h, o, r) =>
			K.fr([[0, stack ? 0 : 2.4], [o, (stack ? 0 : 2.4) + o], [o, h - (o > P_ ? 0.8 : 6)], ...(o > P_ ? [[o - 0.8, h]] : [])]).intersect(
				K.corners(r, 0, h),
			);
		// front text, only when the customer asked for it: raised plate, thin frame line, engraved words
		L.badge = null;
		const front = art && art.front && art.front.length ? flatShape(art.front) : null;
		const badge = (z) => {
			if (!front) return;
			const { w: W, h: Hh } = frontPlate(L),
				o = stack ? 3.4 : 2.2;
			const pl = K.wall(
				cw([
					[-1, z - Hh / 2 - o - 1],
					[o, z - Hh / 2],
					[o, z + Hh / 2],
					[-1, z + Hh / 2],
				]),
				'f',
				0,
				W,
			);
			const face = (c, dp) =>
				K.place(
					c
						.extrude(dp + 0.5)
						.rotate([90, 0, 0])
						.translate(0, -o + dp, z),
					'f',
					0,
				);
			addB.push(pl);
			if (inlay.name) {
				// the name is its own little plate, printed face down and glued into a pocket. The pocket's roof is a 45 degree slope so it needs no support
				const pw = W - 2.4,
					ph = Hh - 2.4,
					dp = 1.6,
					g = 0.18,
					z0 = z - ph / 2,
					z1 = z + ph / 2;
				L.engrave = [
					...(L.engrave || []),
					K.wall(
						cw([
							[o - dp, z0],
							[o + 0.6, z0],
							[o + 0.6, z1 + 0.6],
							[o - dp, z1 - dp],
						]),
						'f',
						0,
						pw,
					),
				];
				const x = pw / 2 - g,
					y = ph / 2 - g,
					t = dp - 0.1,
					b = Manifold.hull([box(-x, x, -y, y, 0, 0.01), box(-x, x, -y, y - t, t - 0.01, t)]),
					word = now(front.mirror([1, 0]).extrude(0.6).intersect(b));
				L.badge = { plate: now(b.subtract(word)), word, z, o };
				return;
			}
			const f = K.rr(W - 1.6, Hh - 1.6, 1.6).subtract(K.rr(W - 3, Hh - 3, 1));
			L.engrave = [...(L.engrave || []), face(f, 0.5), face(front, 0.8)];
		};
		// lid art is cut in, so the lid still prints face down on the plate
		const ln = (x0, x1, y0, y1, z = 1) => box(x0, x1, y0, y1, -1, z),
			oct = (W, Dd, g, z = 1) => {
				const o = (q) => {
					const X = W / 2 - q,
						Y = Dd / 2 - q,
						c = 8 - q * 0.5858;
					return new CrossSection(
						[
							[
								[X - c, -Y],
								[X, -Y + c],
								[X, Y - c],
								[X - c, Y],
								[-X + c, Y],
								[-X, Y - c],
								[-X, -Y + c],
								[-X + c, -Y],
							],
						],
						'Positive',
					);
				};
				return o(0)
					.subtract(o(g))
					.extrude(z + 1)
					.translate(0, 0, -1);
			};
		const keepers = L.pens ? penLidRibs(L) : 'cards' === L.set ? cardRibs(L) : L.ribs ? vialRibs(L) : [];
		inD.push(...keepers);
		// stiffening ribs inside the lid; a photo's frame does that job on its own
		if (!plain && !o.photo) {
			const n = Math.max(2, Math.round(L.IW / 38)),
				y = L.ID / 2 + 0.3,
				room = insideArea(L),
				words = art && art.inside && art.inside.length ? box((room.x || 0) - room.w / 2 - 2, (room.x || 0) + room.w / 2 + 2, room.y - room.h / 2 - 2, room.y + room.h / 2 + 2, S.top, S.top + 9) : null;
			for (let i = 1; i < n + 1; i++) {
				const x = (i / (n + 1) - 0.5) * L.IW;
				inD.push(
					box(x - 1.3, x + 1.3, -y, y, S.top - 0.5, S.top + 1.4).intersect(
						K.fr([
							[-C.wall + 0.3, 0],
							[-C.wall + 0.3, LH],
						]),
					),
				);
				if (words) inD.push(inD.pop().subtract(words)); // Nothing behind the message.
			}
		}
		const sides = (gap) => {
			const n = Math.floor((d / 2 - 26) / gap),
				o = [];
			for (let i = -n; i <= n; i++) o.push(i * gap);
			return d / 2 > 30 ? o : [];
		};
		if (style === 'field') {
			[
				[addB, RIM],
				[addD, LH],
			].forEach(([a, h]) => a.push(corner(h, 3.4, 20)));
			if (flat > 54) lx.forEach((x) => [-1, 1].forEach((q) => addB.push(post('f', x + q * 14.4, 5, RIM, 3.4, 4))));
			['l', 'r'].forEach((s) =>
				sides(18).forEach((c) => {
					addB.push(post(s, c, 8, RIM, 2.4));
					addD.push(post(s, c, 8, LH, 2.4));
				}),
			);
			if (!plain) {
				badge(17.5);
				cutD.push(oct(w - 15, d - 15, 1.8));
				if (!lidArt) {
					const x = w / 2 - 24;
					[-1, 1].forEach((q) => [0, 6.5].forEach((k) => cutD.push(ln(q * (x - k) - 0.9, q * (x - k) + 0.9, -d / 2 + 15, d / 2 - 15))));
				}
			}
		}
		if (style === 'carry') {
			[
				[addB, RIM],
				[addD, LH],
			].forEach(([a, h]) => a.push(corner(h, 3.4, 17)));
			// straps: over the lid, down the back and beside the latches
			const sx = lx.length > 1 ? lx : [-flat + 9, flat - 9];
			if (flat > 54) lx.forEach((x) => [-1, 1].forEach((q) => addB.push(post('f', x + q * 14.4, 5, RIM, 3.4, 2))));
			if (!plain) {
				sx.forEach((x) => {
					[-7, 7].forEach((k) => cutD.push(ln(x + k - 1, x + k + 1, -d / 2 - 1, d / 2 + 1, 1.2)));
				});
				[-1, 1].forEach((q) => cutD.push(ln(Math.min(...sx) + 8, Math.max(...sx) - 8, q * d * 0.24 - 0.8, q * d * 0.24 + 0.8, 1)));
				[
					[-1, -1],
					[-1, 1],
					[1, -1],
					[1, 1],
				].forEach(([a, b]) =>
					cutD.push(
						box(-20, 20, -0.9, 0.9, -1, 1)
							.rotate([0, 0, -45 * a * b])
							.translate(a * (w / 2 - 14), b * (d / 2 - 14), 0),
					),
				);
			}
			['l', 'r'].forEach((s) =>
				[-1, 1].forEach((q) => {
					if (d / 2 > 34) {
						addB.push(post(s, q * (d / 2 - 27), 8, RIM, 3));
						addD.push(post(s, q * (d / 2 - 27), 8, LH, 3));
					}
				}),
			);
			if (!plain) {
				badge(20.5);
			}
			// carry handle
			const z = 17.4,
				o = 8.6,
				hw = Math.min(Math.max(66, w * 0.5), 104),
				drop = 15;
			{
				const p = cw(hull2([...circ(o, z, 4.2), [-1, z + 4.2], [-1, z - o - 1 - 4.2 * Math.SQRT2]])),
					I = hw / 2 - 7 - 0.3;
				[-1, 1].forEach((q) => {
					addB.push(
						K.wall(p, 'f', q * (I - 3), 6)
							.intersect(box(-999, 999, -999, 999, 0, 999))
							.subtract(bore(K, 'f', o, z, q * (I - 7), q * (I + 1), C.tap)),
					);
					L.screws.push({ side: 'f', x: (q * hw) / 2, q, o, z, len: 12, out: true });
				});
			}
			L.handle = { z, o };
			const c = K.rr(hw, drop + 7, 4.5)
				.translate(0, -(drop + 7) / 2 + 3.4)
				.subtract(
					K.rr(hw - 14, drop - 1, 2.5)
						.translate(0, -(drop - 1) / 2 + 3.4)
						.add(CrossSection.square([hw - 14, 12], true).translate(0, 3)),
				);
			let m = c.extrude(6.4);
			const gy = -drop + 0.4,
				gl = hw - 20;
			const grip = Manifold.hull(
				[
					[0.8, 0],
					[0, 0.8],
					[0, 6.6],
					[1.2, 8],
				].flatMap(([k, zz]) =>
					[-1, 1].flatMap((q) => [
						[(q * gl) / 2, gy - 4.4 + k, zz],
						[(q * gl) / 2, gy + 3.6 - k, zz],
					]),
				),
			);
			m = m.add(grip);
			const n = Math.floor(gl / 5.5);
			for (let i = 0; i <= n; i++) {
				const x = (i / n - 0.5) * (gl - 5);
				m = m.subtract(U([box(x - 0.6, x + 0.6, -99, 99, 7.2, 9), box(x - 0.6, x + 0.6, -99, gy - 3.6, -1, 9)]));
			}
			m = m.subtract(
				Manifold.cylinder(hw + 4, C.loose / 2, C.loose / 2, 24)
					.translate(0, 0, -hw / 2 - 2)
					.rotate([0, 90, 0])
					.translate(0, 0, 3.2),
			);
			parts.push(['Handle', m, { handle: 3.2 }]);
		}
		if (stack) {
			[
				[addB, RIM],
				[addD, LH],
			].forEach(([a, h]) => a.push(corner(h, P_ + 1.1, 19)));
			// corner sockets top and bottom; separate feet lock one case onto the next
			const px = w / 2 - 12.6,
				py = d / 2 - 12.6;
			[
				[-1, -1],
				[-1, 1],
				[1, -1],
				[1, 1],
			].forEach(([a, b]) => {
				const sk = (g, h) => box(a * px - g / 2, a * px + g / 2, b * py - g / 2, b * py + g / 2, -1, h);
				cutD.push(sk(7.6, 3));
				cutB.push(sk(7.15, 2.8));
			});
			// grip pockets
			const frame = (side, c, W, h) => {
				const z0 = h / 2 - 10.5,
					z1 = h / 2 + 4.5;
				const f = K.wall(
					cw([
						[-1, z0 - 4.4],
						[3.4, z0],
						[3.4, z1],
						[-1, z1],
					]),
					side,
					c,
					W,
				);
				const p = K.wall(
					cw([
						[0, z0 + 2.6],
						[5, z0 + 2.6],
						[5, z1 - 1.6 + 1.6],
						[3.4, z1 - 1.2],
						[0, z1 - 4.6],
					]),
					side,
					c,
					W - 5,
				);
				return [f, p];
			};
			const pk = [];
			const fw = Math.min(34, flat - frontPlate(L).w / 2 - 5.5);
			if (fw > 14) [-1, 1].forEach((q) => pk.push(frame('f', q * (flat - 6 - fw / 2), fw, RIM)));
			if (d > 60) ['l', 'r'].forEach((s) => pk.push(frame(s, 0, Math.min(d - 42, 52), RIM)));
			pk.forEach(([f, p]) => {
				addB.push(f);
				cutB.push(p);
			});
			if (!plain) badge(RIM / 2 - 3);
			// no latches: a bead on the lid's tongue clicks into a groove in the base
			// each one sits on a springy finger that hangs inside the lid's front wall and bends inward as the lid closes.
			// C.snapD = how far the bead reaches into the base wall (mm); bigger = harder to open
			const bw = Math.min(16, flat * 0.4),
				dl = C.snapD;
			[-1, 1].forEach((q) => {
				const c = q * flat * 0.55,
					W = C.wall,
					wl = (p, ww) => K.wall(cw(p), 'b', c, ww),
					gap = wl(
						[
							[-W - 9, LH - 8],
							[-W - 0.001, LH - 8],
							[-W - 0.001, LH + 9],
							[-W - 9, LH + 9],
						],
						bw + 1.6,
					);
				inD[0] = inD[0].subtract(gap);
				inD[1] = inD[1].subtract(
					wl(
						[
							[-W - 9, LH - 8],
							[-W + 0.35, LH - 8],
							[-W + 0.35, LH - 0.6],
							[-W - 9, LH - 0.6],
						],
						bw + 1.6,
					),
				);
				inD.push(
					wl(
						[
							[-W + 0.3, LH - 17.2],
							[-W - 2, LH - 14.9],
							[-W - 2, LH + 3.3],
							[-W - 1.6, LH + 3.7],
							[-W - 0.4, LH + 3.7],
							[-W + dl, LH + 2.1],
							[-W + dl, LH + 1.7],
							[-W - 0.4, LH + 0.6],
							[-W - 0.4, LH - 12],
							[-W + 0.3, LH - 12],
						],
						bw,
					),
				);
				cutB.push(
					K.wall(
						cw([
							[-W - 0.5, RIM - 4.1],
							[-W, RIM - 3.45],
							[-W + dl + 0.15, RIM - 2.25],
							[-W + dl + 0.15, RIM - 1.55],
							[-W, RIM - 0.75],
							[-W - 0.5, RIM - 0.75],
						]),
						'f',
						c,
						bw + 1.2,
					),
				);
			});
			cutB.push(
				K.wall(
					cw([
						[1.2, RIM - 3],
						[6, RIM - 6],
						[6, RIM + 1],
						[1.2, RIM + 1],
					]),
					'f',
					0,
					24,
				),
			);
			if (!plain) {
				cutD.push(oct(w - 36, d - 15, 1.8));
				const n = Math.max(2, Math.round((w - 36) / 45));
				for (let i = 1; i < n; i++) {
					const x = (i / n - 0.5) * (w - 36);
					if (!lidArt)
						cutD.push(ln(x - 3.4, x - 1.8, -d / 2 + 9, d / 2 - 9), ln(x + 1.8, x + 3.4, -d / 2 + 9, d / 2 - 9));
				}
			}
			for (let i = 0; i < 4; i++)
				parts.push([
					'Foot',
					Manifold.hull([box(-2.9, 2.9, -2.9, 2.9, 0, 0.1), box(-3.5, 3.5, -3.5, 3.5, 0.7, 4.7), box(-3.1, 3.1, -3.1, 3.1, 5.2, 5.3)]),
					{
						foot: [
							[-1, -1],
							[-1, 1],
							[1, -1],
							[1, 1],
						][i].map((q, k) => q * [px, py][k]),
					},
				]);
		}
		B = B.add(U(addB)).subtract(U([...cutB, ...(L.engrave || [])]));
		D = now(D.add(U(addD)).subtract(cavL).add(U(inD)));
		// lid details: cut in, or filled flush with their own color
		const slab = box(-w, w, -d, d, -0.001, ART),
			lines = now(U(cutD).intersect(slab).intersect(D)),
			extra = [];
		// Outlines come with holes running the other way round; turned over for the face-down lid, they have to be reversed too.
		const flat2 = (c) => {
				return flatShape(c.map((p) => p.map(([x, y]) => [x, -y]).reverse()));
			},
			up = (c, from = D) =>
				now(
					c
						.extrude(ART + 0.001)
						.translate(0, 0, -0.001)
						.intersect(from),
				);
		const area = artArea(L),
			frame = CrossSection.square([area.w, area.h], true);
		let text = null,
			image = null;
		if (art && art.text && art.text.length) text = up(flat2(art.text).intersect(frame));
		if (art && art.image && art.image.length) {
			image = up(flat2(art.image).intersect(frame));
			if (text) image = now(image.subtract(text));
		}
		// A logo in several filaments: one piece each, never two in the same spot.
		const images = [];
		if (art && art.images)
			art.images.forEach(({ key, loops }) => {
				let m = up(flat2(loops).intersect(frame));
				if (text) m = m.subtract(text);
				images.forEach(([, q]) => (m = m.subtract(q)));
				m = now(m);
				if (m.volume() > 0.05) images.push(['image:' + key, m, { lid: 1 }]);
			});
		D = now(D.subtract(U([lines, text, image, ...images.map(([, m]) => m)])));
		if (o.photo) {
			const framed = photoLid(L, D, keepers);
			D = framed.lid;
			extra.push(['photoback', framed.back, { lid: 1 }]);
		}
		if (inlay.lid) extra.push(['lettering', lines, { lid: 1 }]);
		if (text && text.volume() > 0.01) extra.push(['text', text, { lid: 1 }]);
		if (image && image.volume() > 0.01) extra.push(['image', image, { lid: 1 }]);
		extra.push(...images);
		L.ring = { s: null, l: null };
		let I = L.box && !L.set ? null : insert(L);
		const upright = 'bins' === L.set;
		const rings = [];
		[
			['ring3', 's'],
			['ring10', 'l'],
			['ring30', 'x'],
		].forEach(([k, t]) => {
			if (inlay[k] && L.ring[t]) {
				const m = now(L.ring[t].intersect(I));
				I = now(I.subtract(L.ring[t]));
				rings.push([k, m, { ins: 1 }]);
			}
		});
		// a special design's tray picture: whatever the slots and their rings leave of it
		if (art && art.tray && I && !upright)
			art.tray.forEach(({ key, loops }) => {
				const m = now(up(flat2(loops), I));
				if (m.volume() < 0.05) return;
				I = now(I.subtract(m));
				rings.push(['tray:' + key, m, { ins: 1 }]);
			});
		if (art && art.inside && art.inside.length)
			extra.push(['inside', now(flatShape(art.inside).translate(insideArea(L).x || 0, insideArea(L).y).extrude(0.6).translate(0, 0, S.top)), { lid: 1 }]);
		// the band around the top of the base: one color change at a layer line
		const band = Math.floor((RIM - 6.1) / 0.2) * 0.2,
			rim = [];
		if (inlay.rim) {
			rim.push(['rim', now(B.intersect(box(-w, w, -d, d, band, RIM + 9))), {}]);
			B = now(B.intersect(box(-w, w, -d, d, -9, band)));
		}
		if (L.badge) extra.push(['nameplate', L.badge.plate, { badge: L.badge }], ['name', L.badge.word, { badge: L.badge }]);
		parts.unshift(['base', B, {}], ...rim, ...(I ? [['insert', I, { ins: 1, upright }]] : []), ...rings, ['lid', D, { lid: 1 }], ...extra);
		lx.forEach((x) => parts.push(['latch', springLatch(lw, snap), { latch: x, W: lw }]));
		return { style, L, parts };
	}
	/* ---- where each part sits in the closed case (assembled z up) ---- */
	function assembled(o) {
		const { L } = o;
		return o.parts.map(([n, m, p]) => {
			let q = m;
			if (p.ins) q = p.upright ? m.translate(0, 0, L.S.floor + 0.2) : m.rotate([180, 0, 0]).translate(0, 0, L.S.floor + 0.2 + L.ins);
			if (p.lid) q = m.rotate([180, 0, 0]).translate(0, 0, L.H);
			// latch profile is (out, up), extruded along the front edge
			if (p.badge)
				q = m
					.rotate([90, 0, 0])
					.rotate([0, 0, 180])
					.translate(0, -L.d / 2 - p.badge.o + 0.1, p.badge.z);
			if (p.latch !== undefined)
				q = m
					.translate(0, 0, -p.W / 2)
					.rotate([90, 0, -90])
					.translate(p.latch, -L.d / 2, L.RIM);
			if (p.foot) q = m.translate(p.foot[0], p.foot[1], -2.55);
			if (p.handle) q = m.rotate([90, 0, 0]).translate(0, -L.d / 2 - L.handle.o + p.handle, L.handle.z);
			return { name: n, m: q, lid: !!p.lid || p.latch !== undefined };
		});
	}
	function screwSolids(o) {
		const { L } = o;
		return L.screws.map((s) => {
			const h0 = s.out ? 0 : -C.headH + 0.1;
			let m = Manifold.cylinder(3, 2.75, 2.75, 32)
				.subtract(Manifold.cylinder(2, 1.45, 1.45, 6).translate(0, 0, 1.4))
				.add(Manifold.cylinder(s.len, 1.45, 1.45, 20).translate(0, 0, -s.len))
				.translate(0, 0, h0);
			m = m.rotate([0, s.q * 90, 0]).translate(s.x, 0, 0);
			const y = (s.side === 'b' ? 1 : -1) * (L.d / 2 + s.o);
			let z = s.z;
			if (s.lid) {
				return { name: 'Screw', lid: true, len: s.len, m: m.translate(0, -(L.d / 2 + s.o), L.H - s.z) };
			}
			return { name: 'Screw', lid: false, len: s.len, m: m.translate(0, y, z) };
		});
	}
	return { N, T, GEAR, CADDY, C, ART, layout, insert, springLatch, build, assembled, screwSolids, artArea, frontArea, trayArea, insideArea, PHOTO, photoArea };
}
