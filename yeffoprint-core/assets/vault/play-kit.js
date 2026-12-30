/**
 * YeffoPlay: small desk things people add to an order. Used by the live preview
 * and the print file (yeffovault-worker.js), with the shapes in kit-tools.js.
 * The piece comes in the same way as in market-kit.js, and texts() and build()
 * work the same.
 *
 * Every color is a piece of its own that presses or glues in, so nothing spends
 * its print time changing colors. Eyes, name plates and signs print lying on
 * their faces, so what's drawn on them is flush. Finished pose: x right, y back,
 * z up, standing on 0. mm.
 */
// A keyboard switch (MX footprint): its hole, its spacing, and the cross it holds a key by.
export const KEY = { pitch: 19.05, hole: 14, deep: 9.4, floor: 1.6, clip: 1.5, wide: 24, h: 9, base: 17.6, top: 13, wall: 1.5, post: 5.6, cross: [4.15, 1.3], rise: 6.4 };
const GEAR = { sun: 15, planet: 9, ring: 33, tooth: 1.7, play: 0.22, rim: 13.5, back: 1.8, front: 2, air: 0.4 };
const FLEX = { n: 10, step: 12, gap: 1.6, air: 0.36, swing: 12, knob: 3.2, neck: 1.25, in: 4.9 };
const BUDDY = { r: 28, up: 24, sign: { w: 74, h: 19, t: 4 } };
const EGG = { r: 31, tall: 40, wall: 2.2, split: 36, floor: 9, dino: 0.9, foot: 14, plate: { w: 40, h: 15 } };
const SEAT = 0.18; // room around anything that presses into a pocket

export const letters = (name) => [...String(name || '').toUpperCase()].filter((c) => /[^\s]/.test(c)).slice(0, 8);
const spinnerSize = (made) => ({ small: 1.7, large: 2.1 }[made.size]);

export function texts(s) {
	const out = [];
	const w = s.words || {};
	const add = (key, text, tw, h, font = s.font || 'bold', lines = 1) => text && out.push({ key, text, x: 0, y: 0, w: tw, h, font, lines });
	if ('clicker' === s.kind) letters(w.name).forEach((c, i) => add('key' + i, c, KEY.top - 3.4, KEY.top - 4.2));
	if ('spinner' === s.kind) {
		const r = (GEAR.ring * spinnerSize(s.made)) / 2 + GEAR.rim / 2 + 1;
		add('name', w.name, r * 1.75, 7.4);
	}
	if ('buddy' === s.kind) {
		if ('grumpy' !== s.made.mood) add('happy', w.happy, BUDDY.sign.w - 9, BUDDY.sign.h - 8.5);
		if ('happy' !== s.made.mood) add('grumpy', w.grumpy, BUDDY.sign.w - 9, BUDDY.sign.h - 8.5);
	}
	if ('egg' === s.kind) add('name', w.name, EGG.plate.w - 8, EGG.plate.h - 6);
	return out;
}

export function createPlay(wasm, T) {
	const { Manifold, CrossSection } = wasm;
	const { now, none, U2, U, rect, round, circle, ellipse, poly, box, flat, face, item, solid, leaning } = T;
	const ball = (r, x, y, z, s = [1, 1, 1], n = 48) => Manifold.sphere(r, n).scale(s).translate(x, y, z);
	const rod = (a, b, r, r2 = r, n = 32) => Manifold.hull([ball(r, ...a, [1, 1, 1], n), ball(r2, ...b, [1, 1, 1], n)]);
	const grounded = (m) => now(m.intersect(box(-300, 300, -300, 300, 0, 400)));
	const unit = (v) => {
		const l = Math.hypot(...v);
		return v.map((q) => q / l);
	};

	/** Where a flat face goes: its middle at p, looking along n. */
	const at = (p, n, up = [0, 0, 1]) => {
		const f = unit(n);
		const d = f[0] * up[0] + f[1] * up[1] + f[2] * up[2];
		const u = unit(up.map((q, i) => q - d * f[i]));
		const r = [u[1] * f[2] - u[2] * f[1], u[2] * f[0] - u[0] * f[2], u[0] * f[1] - u[1] * f[0]];
		return [-r[0], -r[1], -r[2], 0, ...u, 0, -f[0], -f[1], -f[2], 0, ...p, 1];
	};
	/** The point of an egg-shaped surface (half sizes a, middle c) in direction v, and which way it looks. */
	const spot = (a, c, v) => {
		const k = 1 / Math.hypot(...v.map((q, i) => q / a[i]));
		return { p: v.map((q, i) => c[i] + q * k), n: unit(v.map((q, i) => (q * k) / a[i] ** 2)) };
	};

	/**
	 * A flat piece set into a curved body: { cut (take it off the body), item }. It shows
	 * `out` mm in front of the surface point and goes `t` deep.
	 */
	function inset(name, part, outline, t, layers, s, out, screen, more = {}) {
		const m = at(s.p.map((q, i) => q + s.n[i] * out), s.n, s.up);
		return {
			cut: now(outline.offset(SEAT, 'Round', 2, 32).mirror([1, 0]).extrude(t + 30).translate(0, 0, -30).transform(m)),
			item: item(name, face({ body: part, outline, thick: t, layers }, screen), m, more),
		};
	}

	/** An eye: a small dome that glues into a round pocket. */
	function dot(name, r, s, more = {}) {
		const cap = now(ball(r * 1.25, 0, 0, -r * 0.75).intersect(box(-20, 20, -20, 20, 0, 20)).add(Manifold.cylinder(1.2, r * 0.98, r * 0.98, 40).translate(0, 0, -1.2)).translate(0, 0, 1.2));
		const m = at(s.p, s.n);
		const turn = (q) => now(q.mirror([0, 0, 1]).translate(0, 0, 1.2).transform(m));
		return { cut: now(Manifold.cylinder(31, r + SEAT, r + SEAT, 40).translate(0, 0, -30).transform(at(s.p.map((q, i) => q - s.n[i] * 1.2), s.n))), item: { name, flat: { ink: cap }, seen: [['ink', turn(cap), false]], ...more } };
	}

	/** For the picture only: turn everything by `deg` and stand its middle in the middle. */
	function posed(objects, deg = 0) {
		objects.forEach((o) => (o.seen = o.seen.map(([p, q, f]) => [p, now(q.rotate([0, 0, deg])), f])));
		const b = U(objects.flatMap((o) => o.seen.map((q) => q[1]))).boundingBox();
		const [x, y] = [0, 1].map((i) => (b.min[i] + b.max[i]) / 2);
		objects.forEach((o) => (o.seen = o.seen.map(([p, q, f]) => [p, now(q.translate(-x, -y, 0)), f])));
		return { objects, size: { w: b.max[0] - b.min[0], d: b.max[1] - b.min[1], h: b.max[2] } };
	}

	/* ---------- Name clicker ---------- */

	function clicker(s, words, screen) {
		const list = letters(s.words.name);
		const n = Math.max(1, list.length);
		const K = KEY;
		const W = n * K.pitch + 5;
		const H = K.floor + K.deep;
		const plan = round(W, K.wide, 4);
		const loopX = W / 2 + 3.6;
		const x = (i) => (i - (n - 1) / 2) * K.pitch;
		const cuts = list.flatMap((_, i) => [
			box(x(i) - K.hole / 2, x(i) + K.hole / 2, -K.hole / 2, K.hole / 2, K.floor, H + 1),
			// The switch's clips open under 1.5 mm of case, on whichever side they are.
			box(x(i) - K.hole / 2 - 0.9, x(i) + K.hole / 2 + 0.9, -2.8, 2.8, H - K.clip - 2.6, H - K.clip),
			box(x(i) - 2.8, x(i) + 2.8, -K.hole / 2 - 0.9, K.hole / 2 + 0.9, H - K.clip - 2.6, H - K.clip),
		]);
		const loop = circle(6.2, loopX, 0).add(rect(8, 9, loopX - 5, 0));
		let body = T.block(plan, H, 1.2).add(loop.extrude(5)).subtract(circle(3, loopX + 0.4, 0).extrude(12).translate(0, 0, -2));
		body = now(body.subtract(U(cuts)));
		const objects = [solid('Case', 'frame', body)];
		// A key prints on its top, so the letter is crisp and nothing hangs over.
		const wall = K.wall;
		const shell = (o) => Manifold.hull([round(K.top - 2 * o, K.top - 2 * o, Math.max(0.6, 2.4 - o)).extrude(0.01).translate(0, 0, o ? 2 : 0), round(K.base - 2 * o, K.base - 2 * o, Math.max(0.6, 2 - o)).extrude(0.01).translate(0, 0, K.h)]);
		const [cl, cw] = K.cross;
		const post = circle(K.post / 2).subtract(rect(cl, cw).add(rect(cw, cl)));
		const inside = now(shell(wall).subtract(Manifold.union([post.extrude(K.h - 1.4), rect(0.9, 40).add(rect(40, 0.9)).subtract(circle(K.post / 2)).extrude(4)])));
		list.forEach((c, i) => {
			const part = ['front', 'accent', 'key3', 'key4'][i % 4];
			const made = face({ body: part, outline: round(K.top, K.top, 2.4), thick: 1, layers: [['ink', flat(words['key' + i]), 0.8]], cut: [] }, screen);
			const top = now(shell(0).subtract(inside));
			made.body[part] = screen ? top : now(top.subtract(U(Object.values(made.faces).concat(box(40, 41, 0, 1, 0, 1)))));
			const z = H + K.rise + K.h - 4;
			objects.push(item('Key ' + c, made, [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, x(i), 0, z, 1], { kind: 'Keys' }));
			objects.push({ name: '', seen: [['dark', now(box(x(i) - 6.9, x(i) + 6.9, -6.9, 6.9, H, H + 5)), false]] });
		});
		const wire = CrossSection.circle(1, 16).translate([11.5, 0]).revolve(64);
		objects.push({ name: '', seen: [['metal', now(wire.translate(loopX + 13.5, 0, 1).rotate([0, 0, -4])), false]] });
		return screen ? posed(objects) : { objects, size: { w: W + 10, d: K.wide, h: H + K.rise + K.h - 4 } };
	}

	/* ---------- Gear spinner ---------- */

	/** Tooth shapes, each cut by rolling the small gear along it, so they always mesh. */
	const cutGears = {};
	function gears(m) {
		if (cutGears[m]) return cutGears[m];
		const G = GEAR;
		const k = m / 2.1;
		const wave = (N, r, h) => poly(Array.from({ length: N * 24 }, (_, i) => {
			const a = (i * 2 * Math.PI) / (N * 24);
			const q = r + h * Math.max(-1, Math.min(1, 1.9 * Math.cos(N * a)));
			return [q * Math.cos(a), q * Math.sin(a)];
		}));
		const h = G.tooth * k;
		const planet = wave(G.planet, (G.planet * m) / 2, h);
		const fat = planet.offset(G.play, 'Round', 2, 16);
		const far = ((G.sun + G.planet) * m) / 2;
		const roll = (teeth, sign) => {
			const steps = 26;
			const one = [];
			// One tooth's worth either side, then copies all the way round.
			for (let i = -steps; i <= steps; i++) {
				const t = ((i / steps) * 1.5 * 2 * Math.PI) / teeth;
				const spin = Math.PI + t + (sign > 0 ? (t * G.sun) / G.planet : -(t * G.ring) / G.planet);
				one.push(fat.rotate((spin * 180) / Math.PI).translate([far * Math.cos(t), far * Math.sin(t)]));
			}
			const swept = U2(one);
			return U2(Array.from({ length: teeth }, (_, i) => swept.rotate((i * 360) / teeth)));
		};
		const sun = circle((G.sun * m) / 2 + h - 0.2, 0, 0, 200).subtract(roll(G.sun, 1));
		const hollow = circle((G.ring * m) / 2 - h + 0.2, 0, 0, 240).add(roll(G.ring, -1));
		return (cutGears[m] = { planet, sun, hollow, far, h });
	}

	/** `turned`: the middle has turned this many degrees, seen from the small gears (tools/print-kit-test.php checks that nothing jams). */
	function spinner(s, words, screen, turned = 0) {
		const G = GEAR;
		const m = spinnerSize(s.made);
		const { planet, sun, hollow, far, h } = gears(m);
		const t = 8;
		const out = (G.ring * m) / 2 + G.rim;
		const gap = (G.ring * m) / 2 - h - 3.2; // the lips that keep the small gears in
		const zg = G.back + G.air;
		const top = zg + t + G.air;
		const objects = [];
		const ring = now(circle(out, 0, 0, 240).subtract(circle(gap, 0, 0, 200)).extrude(G.back).add(circle(out, 0, 0, 240).subtract(hollow).extrude(top - G.back + 0.001).translate(0, 0, G.back - 0.001)));
		objects.push(solid('Ring', 'frame', now(ring.rotate([0, 0, (-turned * G.sun) / G.ring])), ring));
		// The name goes around twice, so it reads from either side.
		const mid = (G.ring * m) / 2 + G.rim / 2 + 1;
		const bent = flat((words.name || []).map((loop) => loop.map(([x, y]) => [(mid + y) * Math.sin(x / mid), (mid + y) * Math.cos(x / mid)])));
		const lid = face({ body: 'frame', outline: circle(out, 0, 0, 240).subtract(circle(gap, 0, 0, 200)), thick: G.front, layers: [['front', bent.add(bent.rotate(180)), 0.8]] }, screen);
		objects.push(item('Name ring, glue on', lid, [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, top + G.front, 1]));
		const lift = (q, a, x = 0, y = 0) => now(q.rotate([0, 0, a]).translate(x, y, zg));
		const hub = (G.sun * m) / 2 - h - 1.6;
		const reach = (G.sun * m) / 2 + h + 2; // over the small gears, so the middle stays in
		// Its back plate prints with it; the front one glues onto the square.
		const core = sun.extrude(t + 0.8).add(circle(reach, 0, 0, 160).extrude(G.back - 0.4).translate(0, 0, -G.back)).add(circle(reach - 3, 0, 0, 120).extrude(0.41).translate(0, 0, -0.4));
		const square = (q) => rect(q, q);
		const middle = now(core.add(square(hub).extrude(3).translate(0, 0, t + 0.7)));
		const cap = now(circle(reach, 0, 0, 160).extrude(G.front).add(circle(hub * 0.95, 0, 0, 80).extrude(6)).subtract(square(hub + 0.3).extrude(3.4).translate(0, 0, -0.01)));
		// The hollow for the square closes at 45 degrees, so it prints without help.
		const roof = now(Manifold.hull([square(hub + 0.3).extrude(0.01).translate(0, 0, 3.38), square(1).extrude(0.01).translate(0, 0, Math.min(5.2, 3.38 + hub / 2))]));
		objects.push(solid('Middle gear', 'accent', lift(middle, turned), now(middle.translate(0, 0, G.back))));
		objects.push(solid('Middle knob, glue on', 'accent', lift(now(cap.subtract(roof).translate(0, 0, t + 0.8)), turned), now(cap.subtract(roof))));
		const small = now(planet.subtract(circle(2.6 * (m / 2.1))).extrude(t));
		const seen = Array.from({ length: 6 }, (_, k) => {
			const a = (k * 2 * Math.PI) / 6;
			// Lined up with the middle gear's tooth gap where they meet.
			const spin = 180 + (k * 60 * (G.planet + G.sun)) / G.planet - (turned * G.sun) / G.planet;
			return [k % 2 ? 'ink' : 'front', lift(small, spin, far * Math.cos(a), far * Math.sin(a)), false];
		});
		objects.push({ name: 'Small gear', flat: { front: small }, seen: seen.filter((q) => 'front' === q[0]), times: 3, kind: 'Small gears' });
		objects.push({ name: 'Small gear', flat: { ink: small }, seen: seen.filter((q) => 'ink' === q[0]), times: 3, kind: 'Small gears' });
		return { objects, size: { w: 2 * out, d: 2 * out, h: top + G.front + 6 } };
	}

	/* ---------- Flexi axolotl ---------- */

	function flexi(s, words, screen) {
		const F = FLEX;
		const k = 'large' === s.made.size ? 1.35 : 1;
		const L = F.step * k;
		const len = L - F.gap;
		const inn = F.in * k;
		const seg = Array.from({ length: F.n }, (_, i) => ({ w: (i < 4 ? 21 : 21 - (i - 3) * 1.6) * k, h: (i < 4 ? 13 : 13 - (i - 3) * 0.7) * k }));
		// The knob is widest halfway up, so the pocket around it holds it from above and below.
		const R = F.knob * k;
		const small = R - 1.5;
		const knob = (more) => {
			const ring = (r, z0, z1, r2 = r) => Manifold.cylinder(z1 - z0, r + more, r2 + more, 40).translate(0, 0, z0);
			const m = 3 * k;
			return U([ring(small, -0.01, m - 1.5 + 0.01), ring(small, m - 1.5, m, R), ring(R, m - 0.01, m + 1), ring(R, m + 0.99, m + 2.5 + more, small)]);
		};
		const high = 3.4 * k; // the neck
		const tail = (front) => now(U([box(-F.neck * k, F.neck * k, front - 1.5, front + F.gap + inn, 0, high), knob(0).translate(0, front + F.gap + inn, 0)]));
		const pocket = (y) => {
			const t = Math.tan((F.swing * Math.PI) / 180);
			const half = F.neck * k + F.air;
			const far = inn + 3;
			return U([knob(F.air).translate(0, y + inn, 0), poly([[-half, inn], [half, inn], [half + far * t, inn - far], [-half - far * t, inn - far]]).extrude(high + F.air + 1).translate(0, y, -1)]);
		};
		const plan = (w, l) => poly([[-w / 2, -l * 0.22], [-w / 2, l * 0.22], [-w * 0.38, l / 2], [w * 0.38, l / 2], [w / 2, l * 0.22], [w / 2, -l * 0.22], [w * 0.38, -l / 2], [-w * 0.38, -l / 2]]);
		const slab = (w, h) => Manifold.hull([plan(w - 1, len - 0.4).extrude(0.01), plan(w, len).extrude(h * 0.55).translate(0, 0, 0.5), plan(w * 0.62, len * 0.8).extrude(0.01).translate(0, 0, h)]);
		const parts = seg.map((q, i) => {
			const y = i * L; // its front edge
			let m = slab(q.w, q.h).translate(0, y + len / 2, 0);
			if (1 === i || 5 === i)
				[-1, 1].forEach((d) => {
					const foot = [d * (q.w / 2 + 7.5 * k), y + len / 2 + 3 * k, 2 * k];
					m = m.add(grounded(U([rod([d * (q.w / 2 - 2), y + len / 2, 3.2 * k], foot, 3 * k, 2.4 * k), ...[-1, 0, 1].map((t) => rod(foot, [foot[0] + d * 3.2 * k, foot[1] + t * 2.6 * k, 1.4 * k], 1.4 * k))])));
				});
			m = m.subtract(pocket(y));
			if (i < F.n - 1) m = m.add(tail(y + len));
			return m;
		});
		const back = -F.gap;
		const corner = 7.5 * k;
		const hw = 32 * k;
		const hl = 27 * k;
		const hh = 17 * k;
		let head = grounded(Manifold.hull([-1, 1].flatMap((dx) => [ball(corner, dx * (hw / 2 - corner), back - corner + 1, corner, [1, 1, 1]), ball(corner, dx * (hw / 2 - corner), back - corner + 1, hh - corner), ball(corner, dx * (hw / 2 - corner - 2 * k), back - hl + corner, corner), ball(corner, dx * (hw / 2 - corner - 2 * k), back - hl + corner, hh - corner - 1.5 * k)])));
		head = head.intersect(box(-60, 60, -80, back, 0, 60)).add(tail(back));
		const objects = [];
		// Gills: a flat fan on a tab that presses into the side of the head.
		const tab = 5 * k;
		const thin = 2.4;
		const fan = U2([rect(tab + 3, 7 * k, -(tab - 3) / 2, 0), ...[[-4, -1], [22, 0], [50, 1]].map(([a, i]) => U2([round(15 * k, 3.6 * k, 1.6 * k, 7 * k, 0), circle(2.3 * k, 14 * k, 0, 32)]).rotate(a).translate([1.5, i * 1.6 * k]))]);
		const gy = back - 8 * k;
		const gz = hh * 0.55;
		const frond = now(fan.extrude(thin));
		const cuts = [];
		[-1, 1].forEach((d) => {
			const edge = d * (hw / 2 - 0.6);
			cuts.push(box(Math.min(edge + d * 4, edge - d * (tab + 0.3)), Math.max(edge + d * 4, edge - d * (tab + 0.3)), gy - thin / 2 - 0.15, gy + thin / 2 + 0.15, gz - 3.5 * k - 0.15, gz + 3.5 * k + 0.15));
			const stood = frond.rotate([90, 0, 0]).translate(0, thin / 2, 0);
			objects.push({ name: 'Gills', flat: { accent: d > 0 ? frond : now(frond.mirror([1, 0, 0])) }, seen: [['accent', now((d > 0 ? stood : stood.mirror([1, 0, 0])).translate(edge, gy, gz)), false]] });
			const e = dot('Eye', 2.9 * k, { p: [d * hw * 0.31, back - hl * 0.74, hh - 0.9 * k], n: [d * 0.35, -0.45, 1] });
			cuts.push(e.cut);
			objects.push(e.item);
		});
		const lip = back - hl;
		const smile = [-5, -2.5, 0, 2.5, 5].map((q) => [q * k, lip + 0.2, (6.2 + (q * q) / 14) * k]);
		smile.slice(1).forEach((q, i) => cuts.push(rod(smile[i], q, 0.8 * k, 0.8 * k, 12)));
		head = head.subtract(U(cuts));
		const body = grounded(U([head, ...parts]));
		objects.unshift(solid('Axolotl', 'frame', body, now(body.rotate([0, 0, 45])), { moving: F.n + 1 }));
		if (screen) {
			// Its tail swings round in the picture, each joint less than it can really turn.
			const bend = [4, 8, 11, 11, 11, 11, 11, 11, 10, 10];
			objects[0].seen = [head, ...parts].map((q, i) => {
				for (let j = i - 1; j >= 0; j--) q = q.translate(0, -(j * L + inn), 0).rotate([0, 0, bend[j]]).translate(0, j * L + inn, 0);
				return ['frame', now(q), false];
			});
			return posed(objects, 12);
		}
		return { objects, size: { w: 62 * k, d: F.n * L + hl + F.gap, h: gz + 16 * k } };
	}

	/* ---------- Mood buddies ---------- */

	function mood(happy, s, words, screen, dx) {
		const B = BUDDY;
		const skin = happy ? 'frame' : 'key3';
		const a = [B.r * 1.05, B.r * 0.95, B.r];
		const c = [0, 0, B.up];
		const objects = [];
		const cuts = [];
		const put = (q) => {
			cuts.push(q.cut);
			objects.push(q.item);
		};
		const main = Manifold.hull([Manifold.cylinder(2, 23, 24, 96), Manifold.sphere(1, 120).scale(a).translate(...c)]).intersect(box(-99, 99, -99, 99, 0, 99));
		const limbs = [-1, 1].flatMap((d) =>
			happy
				? [rod([d * 24, 0, 27], [d * 37, -2, 43], 5, 4.6), rod([d * 37, -2, 43], [d * 41, -3, 54], 4.6, 5)]
				: [rod([d * 24, -3, 29], [d * 33.5, -5, 19], 5, 4.6), rod([d * 33.5, -5, 19], [d * 22, -10, 5.5], 4.6, 4.8)]
		);
		const stalk = rod([3, 0, 50], [5, 0, 59], 2.2, 1.9);
		const S = B.sign;
		const lean = 12;
		const foot = T.block(round(58, 17, 3, 0, -B.r - 2), 9, 1.2);
		const m = leaning(lean, -B.r - 6.6, 2.4);
		cuts.push(rect(S.w + 2, S.h + 20, 0, (S.h + 20) / 2 - 0.2).mirror([1, 0]).extrude(S.t + 0.3).translate(0, 0, -0.15).transform(m));
		[-1, 1].forEach((d) => {
			const v = spot(a, c, [d * 0.4, -0.82, 0.42]);
			const pupil = circle(3.7, -d * 1.2, happy ? 0 : -1.4).subtract(circle(1.1, -d * 1.2 - 1.2, happy ? 1.5 : 0));
			const lid = happy ? none() : rect(30, 12, 0, 0).rotate(d * 20).translate([0, 9.2]).intersect(circle(6.6));
			put(inset(happy ? 'Eye' : (d > 0 ? 'Right' : 'Left') + ' eye', 'front', circle(6.6), 2.2, [[skin, lid, 0.8], ['ink', pupil, 0.8]], v, 0.3, screen, { kind: 'Faces' }));
		});
		const v = spot(a, c, [0, -1, happy ? 0.13 : 0.16]);
		if (happy) put(inset('Mouth', 'ink', circle(8, 0, 3).intersect(rect(30, 20, 0, -7)).offset(-0.8, 'Round', 2, 24).offset(0.8, 'Round', 2, 24), 2, [['accent', ellipse(3.8, 2.4, 0, -4.4), 0.8]], v, 0.3, screen, { kind: 'Faces' }));
		else put(inset('Mouth', 'ink', circle(9, 0, -6).subtract(circle(6.4, 0, -6)).intersect(poly([[0, -6], [-14, 8], [14, 8]])).offset(-0.4, 'Round', 2, 24).offset(0.4, 'Round', 2, 24), 2, [], v, 0.3, screen, { kind: 'Faces' }));
		const tip = [5.2, 0, 60.5];
		const bead = now(ball(4.6, 0, 0, 3.4).intersect(box(-9, 9, -9, 9, 0, 12)));
		const beadCut = now(bead.subtract(Manifold.cylinder(4.4, 2.05, 2.05, 32).translate(0, 0, -0.1)));
		objects.push({ name: 'Antenna tip', flat: { accent: beadCut }, seen: [['accent', now(beadCut.translate(tip[0], tip[1], tip[2] - 3.6)), false]], kind: 'Antenna tips' });
		const post = Manifold.cylinder(4.2, 1.9, 1.9, 32).translate(tip[0], tip[1], tip[2] - 4);
		const key = happy ? 'happy' : 'grumpy';
		const sign = face({ body: 'front', outline: round(S.w, S.h, 3.4, 0, S.h / 2), thick: S.t, layers: [['ink', flat(words[key]).translate([0, S.h / 2 + 1.6]), 0.8]] }, screen);
		objects.push(item((happy ? 'Happy' : 'Grumpy') + ' sign', sign, m, { kind: 'Signs' }));
		const body = now(U([main, ...limbs, stalk, post, foot]).intersect(box(-99, 99, -99, 99, 0, 99)).subtract(U(cuts)));
		objects.unshift(solid(happy ? 'Happy buddy' : 'Grumpy buddy', skin, body));
		return objects.map((o) => ({ ...o, seen: o.seen.map(([p, q, f]) => [p, now(q.translate(dx, 0, 0)), f]) }));
	}

	function buddy(s, words, screen) {
		const both = 'both' === s.made.mood;
		const objects = [...('grumpy' === s.made.mood ? [] : mood(true, s, words, screen, both ? -48 : 0)), ...('happy' === s.made.mood ? [] : mood(false, s, words, screen, both ? 48 : 0))];
		return { objects, size: { w: both ? 184 : 92, d: 68, h: 66 } };
	}

	/* ---------- Cable huggers ---------- */

	function animal(cat, screen, dx) {
		const skin = cat ? 'frame' : 'key3';
		const objects = [];
		const cuts = [];
		const put = (q) => {
			cuts.push(q.cut);
			objects.push(q.item);
		};
		const head = { a: [17.5, 15, 14.5], c: [0, -0.5, 40] };
		const list = [
			Manifold.hull([Manifold.cylinder(1, 14.5, 15, 72), ball(16.5, 0, 0, 17, [1, 0.95, 1], 96)]),
			// A neck wide enough that the head's underside prints without help.
			Manifold.cylinder(13, 15.5, 12, 72).translate(0, 0, 21),
			Manifold.sphere(1, 96).scale(head.a).translate(...head.c),
		];
		[-1, 1].forEach((d) => {
			if (cat) list.push(Manifold.hull([ball(6, d * 9.5, 0, 48, [1, 0.6, 1], 32), ball(1.2, d * 14, 0, 61, [1, 1, 1], 24)]));
			else list.push(Manifold.hull([ball(6.2, d * 12.5, 0, 52, [1, 0.62, 1]), ball(4, d * 9, 0, 46, [1, 0.62, 1])]));
			// Feet, then arms that reach around to the front. Their undersides run down into the belly at 45 degrees.
			list.push(grounded(ball(6, d * 9.5, -14, 3.6, [0.95, 1.35, 1])));
			const path = [[d * 15, -4, 22], [d * 14, -14, 18], [d * 5, -20.5, 16.5], [0, -21, 16.5]];
			path.slice(1).forEach((q, i) => list.push(Manifold.hull([ball(4.7, ...path[i]), ball(4.7, ...q), ball(3, path[i][0] * 0.7, path[i][1] + 9, path[i][2] - 9), ball(3, q[0] * 0.7, q[1] + 11, q[2] - 11)])));
		});
		// The cable lies in the crook of the arms and presses in from the top: up to 4.5 mm thick.
		const cy = -20.5;
		const cz = 16.8;
		cuts.push(Manifold.cylinder(80, 2.4, 2.4, 40, true).rotate([0, 90, 0]).translate(0, cy, cz));
		cuts.push(Manifold.hull([box(-40, 40, cy - 1.55, cy + 1.55, cz, cz + 3.5), box(-40, 40, cy - 3.4, cy + 3.4, cz + 6, cz + 6.1)]));
		const nose = spot(head.a, head.c, [0, -1, -0.16]);
		const snout = ellipse(8, 5.6);
		put(inset('Snout', 'front', snout, 3.4, [['ink', ellipse(2.7, 1.9, 0, 2.3).add(rect(0.9, 3.4, 0, -0.4)).add(circle(2.6, -2.1, -1.4).add(circle(2.6, 2.1, -1.4)).subtract(circle(1.7, -2.1, -1.4).add(circle(1.7, 2.1, -1.4))).intersect(rect(12, 4, 0, -3.3))), 0.8]], nose, 1.6, screen, { kind: 'Snouts' }));
		[-1, 1].forEach((d) => put(dot('Eye', 2.1, spot(head.a, head.c, [d * 0.5, -0.82, 0.3]), { kind: 'Eyes' })));
		const whole = now(U(list).intersect(box(-60, 60, -60, 60, 0, 90)).subtract(U(cuts)));
		objects.unshift(solid(cat ? 'Cat' : 'Bear', skin, whole));
		return objects.map((o) => ({ ...o, seen: o.seen.map(([p, q, f]) => [p, now(q.translate(dx, 0, 0)), f]) }));
	}

	function cable(s, words, screen) {
		const both = 'both' === s.made.animal;
		const objects = [...('bear' === s.made.animal ? [] : animal(true, screen, both ? -28 : 0)), ...('cat' === s.made.animal ? [] : animal(false, screen, both ? 28 : 0))];
		const wide = both ? 105 : 78;
		const path = [[-wide, -40, 2.2], [-wide * 0.75, -34, 3.5], [both ? -42 : -14, -20.5, 16.8], [both ? -14 : 14, -20.5, 16.8], ...(both ? [[0, -24, 13], [14, -20.5, 16.8], [42, -20.5, 16.8]] : []), [wide * 0.75, -32, 3.5], [wide, -30, 2.2]];
		objects.push({ name: '', seen: [['paper', U(path.slice(1).map((q, i) => rod(path[i], q, 2, 2, 20))), false]] });
		return { objects, size: { w: both ? 95 : 42, d: 45, h: 62 } };
	}

	/* ---------- Hatchling ---------- */

	function egg(s, words, screen) {
		const E = EGG;
		const rows = 60;
		const side = (inset) => {
			const list = [];
			for (let i = 0; i <= rows; i++) {
				const t = -Math.PI / 2 + (Math.PI * i) / rows;
				list.push([Math.max(0, (E.r - inset) * Math.cos(t) * (1 - 0.13 * Math.sin(t))), E.tall + (E.tall - inset) * Math.sin(t)]);
			}
			return poly(list);
		};
		const spin = (cs) => cs.intersect(rect(200, 400, 100, 0)).revolve(144);
		const outer = spin(side(0));
		const inner = spin(side(E.wall));
		const shell = outer.subtract(inner);
		const low = 4; // sits on a flat foot
		const over = box(-60, 60, -60, 60, E.split, 120);
		const under = box(-60, 60, -60, 60, low, E.split);
		// A zigzag crack around it, just above where it opens.
		const zig = 9;
		const at36 = (z) => {
			const t = Math.asin((z - E.tall) / E.tall);
			return E.r * Math.cos(t) * (1 - 0.13 * Math.sin(t));
		};
		const crack = [];
		for (let i = 0; i < zig * 2; i++) {
			const p = (j) => {
				const an = (j * Math.PI) / zig + Math.PI / 18;
				const z = E.split + 6 + (j % 2 ? 3.4 : -3.4);
				const r = at36(z) + 0.15;
				return [r * Math.cos(an), r * Math.sin(an), z];
			};
			crack.push(rod(p(i), p(i + 1), 0.75, 0.75, 10));
		}
		const cuts = [];
		const objects = [];
		const surface = (an, z) => {
			const r = at36(z);
			const slope = (at36(z + 0.1) - r) / 0.1;
			return { p: [r * Math.cos(an), r * Math.sin(an), z], n: unit([Math.cos(an), Math.sin(an), -slope]) };
		};
		const deg = Math.PI / 180;
		// Pockets need something behind them.
		const pads = [];
		const patch = (q, o, t) => pads.push(now(o.offset(1.6, 'Round', 2, 24).mirror([1, 0]).extrude(t + 1.6).transform(at(q.p, q.n))));
		[[-128, 60, 5.2], [-62, 66, 4.2], [-20, 56, 5.8], [70, 60, 5.5], [160, 62, 5]].forEach(([an, z, r]) => {
			const q = surface(an * deg, z);
			patch(q, circle(r), 1.6);
			const one = inset('Spot', 'accent', circle(r), 1.6, [], q, 0.4, screen, { kind: 'Spots' });
			cuts.push(one.cut);
			objects.push(one.item);
		});
		const front = surface(-90 * deg, 22);
		const plate = round(E.plate.w, E.plate.h, 5);
		patch(front, plate, 2);
		const name = inset('Name plate', 'accent', plate, 3.4, [['ink', flat(words.name), 0.8]], front, 3, screen);
		cuts.push(name.cut);
		objects.push(name.item);
		const solidShell = shell.add(U(pads).intersect(outer).subtract(box(-60, 60, -60, 60, E.split - 6.8, E.split + 6.8))).add(outer.intersect(box(-60, 60, -60, 60, low, low + E.floor)));
		const top = now(solidShell.intersect(over).subtract(U([...cuts, ...crack])));
		const bottom = now(solidShell.intersect(under).subtract(U(cuts)));
		// The ring glues into the bottom half; the top half presses over it.
		const low2 = E.r - E.wall - 0.4; // where it glues in
		const ringOut = E.r - E.wall - 0.15;
		const bump = [0, 1, 2].map((i) => Manifold.cylinder(2.4, 0.5, 0.5, 12).translate((ringOut - 0.2) * Math.cos(i * 120 * deg), (ringOut - 0.2) * Math.sin(i * 120 * deg), 8.6));
		const collar = now(circle(low2, 0, 0, 144).extrude(6).add(circle(ringOut, 0, 0, 144).extrude(6).translate(0, 0, 6)).add(U(bump)).subtract(circle(low2 - 2, 0, 0, 144).extrude(20).translate(0, 0, -4)));
		objects.unshift(
			solid('Egg top', 'frame', now(top.rotate([0, 28, 0]).rotate([0, 0, -30]).translate(54, 16, -22)), now(top.translate(0, 0, -E.split))),
			solid('Egg bottom', 'frame', now(bottom.translate(0, 0, -low)), now(bottom.rotate([180, 0, 0]).translate(0, 0, E.split))),
			solid('Ring, glue in', 'accent', now(collar.translate(0, 0, E.split - low - 6)), collar)
		);
		objects.slice(3).forEach((o) => {
			const lid = 'Spot' === o.name;
			o.seen = o.seen.map(([p, q, f]) => [p, now(lid ? q.rotate([0, 28, 0]).rotate([0, 0, -30]).translate(54, 16, -22) : q.translate(0, 0, -low)), f]);
		});
		dino(objects, E);
		return screen ? posed(objects, 0) : { objects, size: { w: 130, d: 70, h: 76 } };
	}

	function dino(objects, E) {
		const head = { a: [13.5, 12.5, 12], c: [0, -1, 33] };
		const list = [
			Manifold.hull([Manifold.cylinder(1, 13, 13.4, 64), ball(14, 0, 0, 13, [1, 1, 1], 72)]),
			Manifold.cylinder(11, 13, 9.8, 64).translate(0, 0, 17),
			Manifold.sphere(1, 80).scale(head.a).translate(...head.c),
			Manifold.hull([ball(6, -3, -10.5, 30.5, [1, 1, 0.85]), ball(6, 3, -10.5, 30.5, [1, 1, 0.85]), ball(5, 0, -3, 23)]),
			// Spikes down the back, flat under the chin of each other so they print.
			...[[2, 46, 3.4], [9.5, 41, 3.8], [13, 33, 3.6], [13.5, 24, 3.6]].map(([y, z, r]) => Manifold.hull([ball(r * 0.9, 0, y - 3, z - 5, [0.6, 1, 1], 20), ball(0.7, 0, y + 3, z + 1.5, [1, 1, 1], 12), ball(1, 0, y - 6, z, [1, 1, 1], 12)])),
			...[-1, 1].flatMap((d) => [grounded(ball(5, d * 8, -9.5, 2.8, [1, 1.3, 1])), Manifold.hull([ball(2.8, d * 11.5, -5, 19), ball(2.4, d * 13.4, -11, 18), ball(2, d * 9, -4, 11)])]),
		];
		const cuts = [];
		const z0 = E.floor; // on the egg's floor, so the head looks out
		[-1, 1].forEach((d) => {
			const e = dot('Eye', 2, spot(head.a, head.c, [d * 0.62, -0.72, 0.32]), { kind: 'Eyes' });
			cuts.push(e.cut);
			objects.push({ ...e.item, flat: { ink: now(e.item.flat.ink.scale(EGG.dino)) }, seen: e.item.seen.map(([p, q, f]) => [p, now(q.scale(EGG.dino).translate(0, 0, z0)), f]) });
			cuts.push(ball(0.8, d * 2.2, -16.3, 32.6, [1, 1, 1], 12));
		});
		const body = now(U(list).intersect(box(-60, 60, -60, 60, 0, 90)).subtract(U(cuts)).scale(EGG.dino));
		objects.push(solid('Baby dino', 'front', now(body.translate(0, 0, z0)), body));
	}

	const makers = { clicker, spinner, flexi, buddy, cable, egg };
	return { build: (s, words, screen) => makers[s.kind](s, words, screen), texts, spinner };
}
