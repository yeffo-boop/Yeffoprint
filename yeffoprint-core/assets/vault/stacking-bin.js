/**
 * Stacking bins (Jeff, 2026-12-28: "offering stacking bins ... customize the
 * pattern on the sides", 2026-12-29: "width [and] depth of the bins are
 * customizable too"): the shape of every bin the shop sells, drawn from its
 * inside-out numbers. The page's live preview and the order's print file both
 * come from here. Sizes, prices and names are in class-print-bins.php;
 * tools/stacking-bins-test.php keeps LIMITS the same in both.
 *
 * mm. x = width, y = depth (the open front is -y), z = up.
 *
 * Two looks: 'swell' is one piece with the pattern cut through its walls.
 * 'swap' is a frame with three panels that drop in from the top, in a second
 * color, and the side panels can carry a name.
 *
 * A bin stacks on another one of the same width and depth: a ridge on the rim
 * fits a groove under the floor, closed at the front so it can't slide out.
 * K.clear is that fit and SWAP.cl the panels', both still to be confirmed by a
 * printed test.
 */
export const LIMITS = { w: [3, 9], d: [4, 9.5], h: [3, 6], step: 0.25 }; // inches, outside
export const NAME_ROOM = { side: 24, up: 28 }; // what a name leaves free on its panel
const K = { wall: 2.4, floor: 2.4, rim: 5.4, lip: 29, tc: 2.7, tw: 2.2, th: 2.2, clear: 0.3 };
const SWAP = { post: 11, out: 1.5, pan: 2.4, cl: 0.25, dep: 4, ink: 0.8 };
const IN = 25.4;

export function createBins({ Manifold: M, CrossSection: CS }) {
const rnd = (s) => () => (s = (s * 16807) % 2147483647) / 2147483647;
const poly = (p) => new CS([p], 'NonZero');
const rot = (p, a) => p.map(([x, y]) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)]);
const mv = (p, x, y) => p.map((q) => [q[0] + x, q[1] + y]);
const ngon = (n, r, a = 0) => Array.from({ length: n }, (_, i) => [r * Math.cos(a + i * 2 * Math.PI / n), r * Math.sin(a + i * 2 * Math.PI / n)]);

/** Cells (outlines) of one pattern over a box. */
function cells(name, x0, y0, x1, y1, k) {
	const out = [], W = x1 - x0, H = y1 - y0, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
	const grid = (dx, dy, f) => { const n = Math.ceil(W / dx / 2) + 1, m = Math.ceil(H / dy / 2) + 1; for (let j = -m; j <= m; j++) for (let i = -n; i <= n; i++) out.push(mv(f(i, j), cx + (i + (j & 1 ? .5 : 0)) * dx, cy + j * dy)); };
	if (name === 'honeycomb') { const r = 5.4 * k, p = r * Math.sqrt(3) + 2.2; grid(p, p * Math.sqrt(3) / 2, () => ngon(6, r, Math.PI / 6)); }
	if (name === 'diamonds') { const a = 5.4 * k, b = 8.6 * k; grid(2 * a + 3.4, b + 2.3, () => [[a, 0], [0, b], [-a, 0], [0, -b]]); }
	if (name === 'slats') { const p = 9 * k, w = 4.6 * k, l = H * .44, n = Math.ceil(W / p); for (const j of [-1, 1]) for (let i = -n; i <= n; i++) out.push(mv(rot([[-w / 2, -l / 2], [w / 2, -l / 2], [w / 2, l / 2], [-w / 2, l / 2]], -.42 * j), cx + i * p, cy + j * (l / 2 * .93 + 1.6))); }
	if (name === 'waves') { // upright, so no edge hangs down into the opening
		const p = 9.4 * k, h = 4.6 * k, L = 30 * k, g = 3.4, f = (y) => 2.6 * k * Math.sin(y * 2 * Math.PI / (30 * k));
		for (let n = Math.ceil(W / p / 2) + 1, j = -n; j <= n; j++) for (let i = -6; i <= 6; i++) {
			const a = cy + (i + (j & 1 ? .5 : 0)) * (L + g) - L / 2, t = [], b = [];
			for (let q = 0; q <= 20; q++) { const y = a + L * q / 20, e = h / 2 * Math.sqrt(Math.max(0, 1 - Math.pow(Math.abs(q / 10 - 1), 4))); t.push([cx + j * p + f(y) + e, y]); b.unshift([cx + j * p + f(y) - e, y]); }
			out.push(t.concat(b.slice(1, -1)));
		}
	}
	if (name === 'triangles') { const s = 17 * k, h = s * Math.sqrt(3) / 2, r = s / Math.sqrt(3) - 2.5; for (let j = -12; j <= 12; j++) for (let n = Math.ceil(W / s) + 2, i = -n; i <= n; i++) { const up = (i + j) & 1; out.push(mv(ngon(3, r, up ? Math.PI / 2 : -Math.PI / 2), cx + i * s / 2, cy + j * h + (up ? -h / 6 : h / 6))); } }
	if (name === 'bubbles') { const R = rnd(77), b = [], tries = Math.ceil(Math.max(900, W * H / 12)); for (const r0 of [9, 7, 5, 3.6, 2.5]) for (let q = 0; q < tries; q++) { const r = r0 * k, x = x0 + r + R() * (W - 2 * r), y = y0 + r + R() * (H - 2 * r); if (b.every((c) => Math.hypot(c[0] - x, c[1] - y) > c[2] + r + 1.9)) b.push([x, y, r]); } b.forEach((c) => out.push(mv(ngon(36, c[2]), c[0], c[1]))); }
	if (name === 'stars') { const r = 8.2 * k; grid(17 * k, 14.6 * k, (i, j) => rot(Array.from({ length: 10 }, (_, q) => { const e = q & 1 ? r * .46 : r; return [e * Math.sin(-q * Math.PI / 5), e * Math.cos(q * Math.PI / 5)]; }), ((i * 3 + j * 5) % 4) * .16)); }
	if (name === 'leaves') {
		const l = 10 * k, w = 4.3 * k, leaf = [], wd = (t) => w * Math.sin(Math.PI * Math.pow(t, .8));
		for (let q = 0; q <= 14; q++) leaf.push([wd(q / 14), l * (q / 7 - 1)]);
		for (let q = 13; q > 0; q--) leaf.push([-wd(q / 14), l * (q / 7 - 1)]);
		const dx = 25 * k, dy = 15 * k;
		for (let i = -12; i <= 12; i++) for (let j = -14; j <= 14; j++) for (const s of [-1, 1]) out.push(mv(rot(leaf, -s * .85), cx + i * dx + s * (7.6 * k + 1.8), cy + j * dy + (i & 1 ? dy / 2 : 0)));
	}
	if (name === 'shards') {
		const R = rnd(4242), P = [], d = 15 * k;
		for (let j = -1; j <= H / d + 1; j++) for (let i = -1; i <= W / d + 1; i++) P.push([x0 + (i + .5 + (R() - .5) * .9) * d, y0 + (j + .5 + (R() - .5) * .9) * d]);
		P.forEach((c, a) => {
			let g = [[c[0] - 60, c[1] - 60], [c[0] + 60, c[1] - 60], [c[0] + 60, c[1] + 60], [c[0] - 60, c[1] + 60]];
			P.forEach((o, b) => {
				if (a === b || Math.hypot(o[0] - c[0], o[1] - c[1]) > 70) return;
				const n = [o[0] - c[0], o[1] - c[1]], l = Math.hypot(...n), m = (n[0] * (o[0] + c[0]) / 2 + n[1] * (o[1] + c[1]) / 2) / l - 1.15, v = (q) => (q[0] * n[0] + q[1] * n[1]) / l - m, r = [];
				g.forEach((p, i) => { const q = g[(i + 1) % g.length], s = v(p), t = v(q); if (s <= 0) r.push(p); if (s * t < 0) { const u = s / (s - t); r.push([p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u]); } });
				g = r;
			});
			if (g.length > 2) out.push(g);
		});
	}
	return out;
}
const area = (p) => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;
const WHOLE = ['stars', 'leaves', 'bubbles'], LONG = ['slats', 'waves'];
/** Every opening of a pattern inside a region; slivers at the edge are left out. */
function holes(name, region, k = 1) {
	if (!name || name === 'solid') return null;
	const b = region.bounds(), keep = [];
	for (const c of cells(name, b.min[0], b.min[1], b.max[0], b.max[1], k)) {
		const i = poly(c).intersect(region);
		if (i.area() > area(c) * (LONG.includes(name) ? .22 : WHOLE.includes(name) ? .985 : .42)) keep.push(i);
	}
	const u = CS.union(keep), r = name === 'bubbles' ? 0 : .7;
	return r ? u.offset(-r, 'Round', 2, 24).offset(r, 'Round', 2, 24) : u;
}

/** Outline of the floor. */
const corner = (W, look) => (look === 'swell' ? Math.min(26, W * .17) : 8);
const foot = (W, D, look) => {
	const c = corner(W, look);
	return CS.square([W - 2 * c, D - 2 * c], true).offset(c, 'Round', 2, 96);
};
/** Side view, front at -D/2: flat for stacking at the back, falling to the lip. */
function profile(W, D, H, look) {
	const f = -D / 2, b = D / 2, L = Math.min(K.lip, H * .36), flat = f + D * (look === 'swell' ? .36 : .29);
	const p = [[f - 1, -1], [b + 1, -1], [b + 1, H], [flat, H]];
	if (look === 'swell') { const e = f + D * .05; for (let q = 1; q <= 30; q++) { const t = q / 30; p.push([flat + (e - flat) * t, H + (L - H) * t * t * (3 - 2 * t)]); } p.push([f - 1, L]); }
	else p.push([f + D * .1, L], [f - 1, L]);
	return { p: poly(p), flat, L };
}
const side = (cs, w) => cs.extrude(w, 0, 0, [1, 1], true).rotate([90, 0, 90]);
const back = (cs, t) => cs.extrude(t).rotate([90, 0, 0]);
const box = (x0, x1, y0, y1, z0, z1) => M.cube([x1 - x0, y1 - y0, z1 - z0]).translate([x0, y0, z0]);
const eased = (reg, r) => reg.offset(-r, 'Round', 2, 48).offset(r, 'Round', 2, 48);

/** The bin's numbers in mm: b = { w, d, h (inches), look }. */
function layout(b) {
	const ok = ['w', 'd', 'h'].every((k) => b[k] >= LIMITS[k][0] && b[k] <= LIMITS[k][1]);
	if (!ok) return null;
	const [W, D, H] = [b.w * IN, b.d * IN, b.h * IN], look = 'swap' === b.look ? 'swap' : 'swell';
	const flat = -D / 2 + D * ('swell' === look ? 0.36 : 0.29), L = Math.min(K.lip, H * 0.36);
	const y0 = flat + SWAP.post, y1 = D / 2 - SWAP.post; // the side window
	return { W, D, H, L, flat, look, y0, y1, xb: W / 2 - SWAP.post, k: Math.min(1.2, Math.max(0.76, H / 100)), panelH: H - L + 3 };
}

/** How much room the name has on a side panel, for art(). */
const nameArea = (l) => ({ w: l.y1 - l.y0 - NAME_ROOM.side, h: l.panelH - NAME_ROOM.up });

/** b = { w, d, h, look, pattern }, name = outlines from art() or null. Returns { l, parts: [ [ part, solid, layer axis, side ] ] }. */
function build(b, name) {
	const l = layout(b);
	if (!l) return null;
	const { W, D, H, L, flat, look, k, y0, y1, xb } = l, pattern = b.pattern;
	const F = foot(W, D, look), { p: P } = profile(W, D, H, look), cr = corner(W, look);
	const inn = (t) => F.offset(-t, 'Round', 2, 96), ring = (a, z) => (a ? inn(a) : F).subtract(inn(z));
	const inP = side(P, W + 10), swap = look === 'swap', wt = swap ? K.rim : K.wall;
	const add = [F.extrude(K.floor), ring(0, wt).extrude(H).intersect(inP)];
	// The stacking ridge and its groove.
	const a = K.tc - K.tw / 2, z = K.tc + K.tw / 2, lock = flat + (swap ? 2.5 : 4);
	const tongue = ring(a, z).extrude(K.th + 1).translate([0, 0, H - 1]).intersect(box(-W, W, lock, D, 0, H + 9));
	const groove = ring(a - K.clear, z + K.clear).extrude(K.th + 0.4 + 1).translate([0, 0, -1]).intersect(box(-W, W, lock - K.clear, D, -9, H));
	// A thick foot that holds the groove, and a rim that thickens at 45 degrees.
	for (let i = 0; i < 8; i++) add.push(ring(0, K.rim - (K.rim - K.wall) * i / 8).extrude(5.4 + i * 0.45).intersect(inP));
	if (!swap) for (let i = 0; i < 9; i++) { const d = 3.2 + i * 0.42; add.push(ring(0, K.rim - (K.rim - K.wall) * i / 9).extrude(H).intersect(side(P.subtract(P.offset(-d, 'Round', 2, 32)), W + 10))); }
	const body = M.union(add.concat([tongue])).subtract(groove);
	if (!swap) {
		const m = 9.5, bw = W - 2 * cr - 6;
		const flank = holes(pattern, eased(P.offset(-m, 'Miter', 2).intersect(CS.square([D - 2 * cr - 4, H * 2], true)).intersect(CS.square([D * 2, H]).translate([-D, 10])), 3), k);
		const rear = holes(pattern, eased(CS.square([bw, H - 10 - m]).translate([-bw / 2, 10]), 3), k);
		const cut = [flank && side(flank, W + 20), rear && back(rear, 30).translate([0, D / 2 + 15, 0])].filter(Boolean);
		return { l, parts: [['bin', cut.length ? body.subtract(M.union(cut)) : body, 1, '']] };
	}
	const { out: o, pan: c, cl, dep } = SWAP;
	const wins = M.union([box(-W, W, y0, y1, L, H + 9), box(-xb, xb, D / 2 - 20, D, L, H + 9)]);
	const slots = M.union([-1, 1].map((s) => { const x = s * (W / 2 - o - c / 2); return box(x - c / 2 - cl, x + c / 2 + cl, y0 - dep - cl, y1 + dep + cl, L - 3 - cl, H + 9); }).concat([box(-xb - dep - cl, xb + dep + cl, D / 2 - o - c - cl, D / 2 - o + cl, L - 3 - cl, H + 9)]));
	const parts = [['bin', body.subtract(wins).subtract(slots), 1, '']];
	const panel = (w, loops) => {
		const h = l.panelH, plate = CS.square([w + 2 * dep, h]).translate([-(w + 2 * dep) / 2, 0]).add(CS.square([w + 2 * dep - 1, K.th + 0.5]).translate([-(w + 2 * dep - 1) / 2, h - 0.5]));
		const ink = loops && loops.length ? new CS(loops, 'EvenOdd').translate([0, 8 + (h - 14) / 2]) : null;
		let room = eased(CS.square([w - 10, h - 14]).translate([-(w - 10) / 2, 8]), 3);
		if (ink) room = room.subtract(ink.offset(4.5, 'Round', 2, 48));
		const cut = holes(pattern, room, k);
		return { plate: cut ? plate.subtract(cut) : plate, ink };
	};
	const S = panel(y1 - y0, name), B = panel(2 * xb, null), cy = (y0 + y1) / 2;
	for (const s of [-1, 1]) {
		const at = (cs, t) => side(s > 0 ? cs : cs.mirror([1, 0]), t).translate([s * (W / 2 - o - t / 2), cy, L - 3]);
		const where = s > 0 ? 'Right' : 'Left', ink = S.ink && at(S.ink, SWAP.ink), m = at(S.plate, c);
		parts.push(['panel', ink ? m.subtract(ink) : m, 0, where]);
		if (ink) parts.push(['panelname', ink, 0, where]);
	}
	parts.push(['panel', back(B.plate, c).translate([0, D / 2 - o, L - 3]), 2, 'Back']);
	return { l, parts };
}

/** One piece as triangles for three.js (y up, front +z), lifted this far. The faces that print on the plate come first. */
function mesh([part, m, up, where], l, lift) {
	const g = m.calculateNormals(0, 35).getMesh(), n = g.numProp, a = g.vertProperties, count = a.length / n;
	const pos = new Float32Array(count * 3), nrm = new Float32Array(count * 3);
	for (let i = 0; i < count; i++) {
		const p = i * n;
		pos.set([a[p], a[p + 2] + lift, -a[p + 1]], i * 3);
		nrm.set([a[p + 3], a[p + 5], -a[p + 4]], i * 3);
	}
	const [axis, face] = { Left: [0, -l.W / 2 + SWAP.out], Right: [0, l.W / 2 - SWAP.out], Back: [2, -l.D / 2 + SWAP.out] }[where] || [1, lift];
	const plate = [], rest = [];
	for (let t = 0; t < g.triVerts.length; t += 3) {
		const tri = [g.triVerts[t], g.triVerts[t + 1], g.triVerts[t + 2]];
		(tri.every((i) => Math.abs(pos[i * 3 + axis] - face) < 0.02) ? plate : rest).push(...tri);
	}
	return { part, lid: false, up, pos, nrm, index: new Uint32Array(plate.concat(rest)), plate: plate.length };
}

/** What the page draws: one bin, or `count` of them stacked. */
function preview(b, name, count) {
	const o = build(b, name);
	if (!o) return null;
	const { l } = o, parts = [], slots = [];
	for (let i = 0; i < count; i++) {
		o.parts.forEach((p) => parts.push(mesh(p, l, i * l.H)));
		slots.push({ type: 'bin', x: 0, y: i * l.H + K.floor, z: -l.D * 0.05, w: l.W - 34, d: l.D * 0.66 });
	}
	const high = count * l.H + K.th;
	return { parts, slots, open: true, size: { w: l.W, d: l.D, h: high }, hinge: { y: high, z: 0 } };
}

const BED = 256, EDGE = 5, CORNER = 19, FRONT_OF_TOWER = 208, GAP = 12;

/**
 * One bin laid out for project() in yeffovault-3mf.js: the bin on its own
 * plate, the panels on their outside faces so the name prints flat and flush.
 * colors = { bin, panel, panelname } as palette keys, bounds = the helper there.
 */
function plates({ l, parts }, colors, bounds) {
	const object = (name, pieces) => ({ name, brim: false, pieces: pieces.map(([title, part, m]) => ({ part, m, title, color: String(colors[part]) })), box: bounds(pieces.map((p) => p[2])) });
	const swap = 'swap' === l.look;
	const at = (list) => ({ at: list, tower: true });
	const body = object(swap ? 'Frame' : 'Bin', [[swap ? 'Frame' : 'Bin', 'bin', parts[0][1]]]);
	// Off the printer's front left corner, which it can't reach.
	const out = [{ name: '1 ' + body.name, objects: [body], at: at([[Math.max(CORNER + body.box.w / 2, BED / 2), BED / 2]]) }];
	if (swap) {
		const flat = { Left: [0, -90, 0], Right: [0, 90, 0], Back: [-90, 0, 0] };
		const lay = (where, turn) => object(where + ' panel', parts.filter((p) => p[3] === where).map(([part, m]) => [where + ('panel' === part ? ' panel' : ' name'), part, m.rotate(flat[where]).rotate([0, 0, turn])]));
		const deep = (parts.some((p) => 'panelname' === p[0]) ? FRONT_OF_TOWER : BED) - EDGE;
		const rear = lay('Back', 0);
		let shared = null;
		for (const turn of [0, 90]) {
			const pair = [lay('Left', turn), lay('Right', turn)], s = pair[0].box;
			const w = Math.max(2 * s.w + GAP, rear.box.w), d = s.d + GAP + rear.box.d;
			const y = Math.max(30, (deep + EDGE - d) / 2);
			if (!shared && w <= BED - 2 * EDGE && y + d <= deep) {
				const x = (s.w + GAP) / 2;
				shared = { name: '2 Panels', objects: [...pair, rear], at: at([[BED / 2 - x, y + s.d / 2], [BED / 2 + x, y + s.d / 2], [BED / 2, y + s.d + GAP + rear.box.d / 2]]) };
			}
		}
		if (shared) out.push(shared);
		else ['Left', 'Right', 'Back'].forEach((where) => out.push({ name: out.length + 1 + ' ' + where + ' panel', objects: [lay(where, 0)], at: at([[BED / 2, (EDGE + deep) / 2]]) }));
	}
	out.forEach((p) => (p.colors = [...new Set(p.objects.flatMap((x) => x.pieces.map((q) => q.color)))]));
	return out;
}

return { layout, nameArea, build, preview, plates };
}
