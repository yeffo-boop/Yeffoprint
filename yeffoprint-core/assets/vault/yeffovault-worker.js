/**
 * YeffoVault background worker: runs the solid modeller off the main thread.
 *
 * In : { id, kind: 'preview' | 'print', order }
 *      order = { style, n3, n10, n30, colors: { part: '#rrggbb' or filament id }, art: what art() in yeffovault-art.js returned }
 *      photo: true = the lid is a frame for a photo tile (class-vault-photo.php).
 *      The pen case sends pens: { pens, needles, pads } in place of n3 and n10,
 *      the storage box { box: 's' | 'm' | 'l', set: 'bins' | 'batteries' | 'cards' | '' } as box,
 *      the YeffoCaddy { n3, n10, n30, wide, narrow } as caddy,
 *      the pen station what it holds as station (plan() in yeffovault-station.js).
 *      A detail in the same color as the part it sits on is cut in instead of
 *      set in, so colors decide the shape too (see inlays()).
 *      kind 'binArea' | 'bin' | 'binPrint' is a stacking bin (stacking-bin.js):
 *      { bin: { w, d, h (inches), look, pattern }, count, name: outlines from art() or null, colors }
 *      kind 'scan' | 'scanPrint' is a YeffoScan stand (scan-stand.js):
 *      { scan: the stand, words: outlines from words() in yeffovault-art.js, colors }
 *      kind 'kit' | 'kitPrint' is a piece from a customizable line (market-kit.js):
 *      { line: a key of KITS, kit: the piece, words: outlines from kitWords(), colors, titles }
 * Out: { id, ok, ... } or { id, error }
 *
 * Preview pieces are in the closed case's pose, in three.js axes (y up, front +z), mm.
 */
const ver = self.location.search;
const url = (file) => new URL(file + ver, self.location.href).href;

let loaded = null;
let vault = null;
let bins = null;
let station = null;
let scans = null;
let kits = null;
/** line => its model file and what makes it. */
const KITS = { market: ['market-kit.js', 'createMarket'], play: ['play-kit.js', 'createPlay'] };
let uses = 0;

async function engine() {
	if (!loaded) {
		const [mod, model, stand, file, wasmFile] = await Promise.all([
			import(url('manifold/manifold.js')),
			import(url('yeffovault-model.js')),
			import(url('yeffovault-station.js')),
			import(url('yeffovault-3mf.js')),
			fetch(url('manifold/manifold.wasm')).then((r) => r.arrayBuffer()),
		]);
		loaded = { mod: mod.default, model, stand, file, wasmFile };
	}
	// The modeller never gives memory back, so start a clean one now and then.
	if (!vault || uses >= 6) {
		const wasm = await loaded.mod({ wasmBinary: loaded.wasmFile, locateFile: (f) => url('manifold/' + f) });
		wasm.setup();
		vault = loaded.model.createVault(wasm);
		station = loaded.stand.createStation(wasm);
		bins = (await import(url('stacking-bin.js'))).createBins(wasm);
		scans = (await import(url('scan-stand.js'))).createScan(wasm);
		kits = { wasm };
		uses = 0;
	}
	uses++;
	return vault;
}

/** Which details are their own color. */
export function inlays(colors) {
	const own = (part, on) => !!colors[part] && !!colors[on] && colors[part] !== colors[on];
	return { lid: own('lettering', 'lid'), name: own('name', 'base'), ring3: own('ring3', 'insert'), ring10: own('ring10', 'insert'), ring30: own('ring30', 'insert'), rim: own('rim', 'base'), ring: own('ring', 'base'), ink: own('ink', 'plate') };
}

/** What the case holds, the way layout() and build() take it. */
const holds = (o) => [o.caddy ? { caddy: o.caddy } : o.box || o.pens || o.n3, o.n10, o.n30 || 0];

/** A solid's points and normals in three.js axes. */
function triangles(m) {
	const g = m.calculateNormals(0, 40).getMesh();
	const n = g.numProp;
	const count = g.vertProperties.length / n;
	const pos = new Float32Array(count * 3);
	const nrm = new Float32Array(count * 3);
	for (let i = 0; i < count; i++) {
		const p = i * n;
		const a = g.vertProperties;
		pos.set([a[p], a[p + 2], -a[p + 1]], i * 3);
		nrm.set([a[p + 3], a[p + 5], -a[p + 4]], i * 3);
	}
	return { pos, nrm, tri: g.triVerts };
}

/** The same for a color lying on a face: only its face, because the hair-thin edges flicker on screen. */
function facets(m) {
	const g = m.getMesh();
	const all = [];
	for (let i = 0; i < g.triVerts.length; i += 3) {
		const p = [0, 1, 2].map((k) => {
			const q = g.triVerts[i + k] * g.numProp;
			return [g.vertProperties[q], g.vertProperties[q + 2], -g.vertProperties[q + 1]];
		});
		const [a, b] = [1, 2].map((k) => p[k].map((v, j) => v - p[0][j]));
		const c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
		const size = Math.hypot(...c);
		if (size > 1e-6) all.push({ p, size, n: c.map((v) => v / size) });
	}
	const way = all.reduce((best, t) => (t.size > best.size ? t : best), { size: 0, n: [0, 0, 1] }).n;
	const keep = all.filter((t) => Math.abs(t.n[0] * way[0] + t.n[1] * way[1] + t.n[2] * way[2]) > 0.9);
	const pos = new Float32Array(keep.flatMap((t) => t.p.flat()));
	const nrm = new Float32Array(keep.flatMap((t) => [...t.n, ...t.n, ...t.n]));
	return { pos, nrm, tri: Array.from({ length: keep.length * 3 }, (_, i) => i) };
}

/** One piece as triangles for three.js, smooth where faces nearly meet, plate faces first. */
function mesh(v, piece, L) {
	const { pos, nrm, tri } = triangles(piece.m);
	// The faces that print on the plate take its texture: the lid's outside, the base's bottom, the nameplate's front.
	const lidFace = piece.lid && 'latch' !== piece.name;
	const badge = ['nameplate', 'name', 'plate', 'ink'].includes(piece.name);
	let front = -Infinity;
	if (badge) for (let i = 2; i < pos.length; i += 3) front = Math.max(front, pos[i]);
	const plate = [];
	const rest = [];
	for (let t = 0; t < tri.length; t += 3) {
		const [a, b, c] = [tri[t], tri[t + 1], tri[t + 2]];
		const at = (axis, value) => [a, b, c].every((i) => Math.abs(pos[i * 3 + axis] - value) < 0.02);
		const on = lidFace ? at(1, L.H) : badge ? at(2, front) : 'base' === piece.name && at(1, 0);
		(on ? plate : rest).push(a, b, c);
	}
	return {
		part: piece.name,
		lid: !!piece.lid,
		up: 'latch' === piece.name ? 0 : badge ? 2 : 1,
		pos,
		nrm,
		index: new Uint32Array(plate.concat(rest)),
		plate: plate.length,
	};
}

/** Where something standing in a slot touches down: the bottom of a vial, needle or pad slot, the V under a pen. */
function rest(v, L, { type, dep }) {
	if (L.caddy) return L.S.floor;
	const face = L.S.floor + 0.2 + L.ins;
	if (L.box) return dep ? face - dep : L.S.floor;
	if ('pen' === type) return face - v.N.straight - v.N.r;
	if ('pad' === type) return L.S.floor;
	return face - ('ndl' === type ? v.N.ndep : v.T[type].dep);
}

/** The pen station: one body, open on top, so there's no lid to hinge. */
function stationPreview(v, order) {
	const o = station.build(order.station, { inlay: inlays(order.colors), art: order.art });
	if (!o) return { ok: false, tooBig: true };
	return {
		ok: true,
		stand: true,
		parts: o.parts.map(([name, m]) => mesh(v, { name, m }, o.L)),
		size: station.size(o.L),
		area: null,
		photo: null,
		hinge: { y: o.L.H, z: 0 },
		slots: o.slots,
	};
}

async function preview(order) {
	const v = await engine();
	if (order.station) return stationPreview(v, order);
	const o = v.build(order.style, ...holds(order), { inlay: inlays(order.colors), art: order.art, photo: !!order.photo });
	if (!o) return { ok: false, tooBig: true };
	const L = o.L;
	const parts = v
		.assembled(o)
		.concat(v.screwSolids(o).map((s) => ({ name: 'screw', lid: s.lid, m: s.m })))
		.map((p) => mesh(v, p, L));
	const size = { w: L.w, d: L.d, h: L.H };
	const slots = L.slots.map((s) => ({ type: s.type, x: s.x, y: rest(v, L, s), z: -s.y, w: s.w, d: s.d }));
	if (L.caddy) return { ok: true, parts, size, slots, area: null, photo: null, hinge: { y: L.H, z: 0 } };
	const area = v.artArea(L);
	const tile = order.photo ? v.photoArea(L) : null;
	return {
		ok: true,
		parts,
		size,
		area,
		// Where the photo tile's face ends up, for the page to draw it.
		photo: tile ? { w: tile.tw, h: tile.th, top: L.H - v.PHOTO.lip } : null,
		hinge: { y: L.RIM, z: -(L.d / 2 + v.C.hingeOut) },
		slots,
	};
}

async function area(order) {
	const v = await engine();
	if (order.station) {
		const S = station.plan(order.station);
		if (!S) return { ok: false, tooBig: true };
		const front = station.frontArea(S);
		return { ok: true, area: front, front, photo: null };
	}
	const L = v.layout(order.style, ...holds(order));
	if (L && L.caddy) return { ok: true }; // Nothing to decorate.
	return L ? { ok: true, area: v.artArea(L), front: v.frontArea(L), tray: v.trayArea(L), inside: v.insideArea(L), photo: v.photoArea(L) } : { ok: false, tooBig: true };
}

/** What each printer's file carries: [ P1S, H3C ]. */
const profiles = () => Promise.all(['p1s-settings.json', 'h3c-settings.json'].map((file) => fetch(url(file)).then((r) => r.json())));

async function print(order, settings) {
	const v = await engine();
	const stand = order.station ? station.build(order.station, { inlay: inlays(order.colors), art: order.art }) : null;
	if (stand) stand.parts = station.printed(stand);
	const o = order.station ? stand : v.build(order.style, ...holds(order), { inlay: inlays(order.colors), art: order.art, photo: !!order.photo });
	if (!o) return { ok: false, tooBig: true };
	const [P1S, H3C] = await profiles();
	const out = await loaded.file.project(o, order, { P1S, H3C }, settings || {});
	return Object.assign({ ok: true, screws: order.station ? [] : v.screwSolids(o).map((s) => s.len) }, out);
}

async function binArea({ bin }) {
	await engine();
	const l = bins.layout(bin);
	return l ? { ok: true, area: bins.nameArea(l) } : { ok: false };
}

async function bin(order) {
	await engine();
	const out = bins.preview(order.bin, order.name, order.count || 1);
	return out ? Object.assign({ ok: true }, out) : { ok: false };
}

async function binPrint(order, settings) {
	await engine();
	const o = bins.build(order.bin, order.name);
	if (!o) return { ok: false };
	const [P1S, H3C] = await profiles();
	o.plates = bins.plates(o, order.colors, loaded.file.bounds);
	return Object.assign({ ok: true }, await loaded.file.project(o, order, { P1S, H3C }, settings || {}));
}

async function scan(order) {
	await engine();
	const o = scans.build(order.scan, order.words || {}, true);
	const parts = scans.pieces(o).map(([part, m, flat]) => {
		const { pos, nrm, tri } = flat ? facets(m) : triangles(m);
		return { part, lid: false, up: 1, pos, nrm, index: new Uint32Array(tri), plate: 0 };
	});
	return { ok: true, parts, slots: [], sign: true, size: o.size, hinge: { y: o.size.h, z: 0 } };
}

async function scanPrint(order, settings) {
	await engine();
	const o = scans.build(order.scan, order.words || {});
	const [P1S, H3C] = await profiles();
	o.plates = scans.plates(o, order.colors, loaded.file.bounds);
	return Object.assign({ ok: true }, await loaded.file.project(o, order, { P1S, H3C }, settings || {}));
}

/** A line's models, loaded the first time one is asked for. */
async function maker(line) {
	await engine();
	const [file, make] = KITS[line];
	kits.tools = kits.tools || (await import(url('kit-tools.js'))).createTools(kits.wasm);
	kits[line] = kits[line] || (await import(url(file)))[make](kits.wasm, kits.tools);
	return kits;
}

async function kit(order) {
	const o = (await maker(order.line))[order.line].build(order.kit, order.words || {}, true);
	const parts = o.objects.flatMap((x) => x.seen).map(([part, m, flat]) => {
		const { pos, nrm, tri } = flat ? facets(m) : triangles(m);
		return { part, lid: false, up: 1, pos, nrm, index: new Uint32Array(tri), plate: 0 };
	});
	return { ok: true, parts, slots: [], sign: true, size: o.size, hinge: { y: o.size.h, z: 0 } };
}

async function kitPrint(order, settings) {
	const made = await maker(order.line);
	const o = made[order.line].build(order.kit, order.words || {});
	const [P1S, H3C] = await profiles();
	o.plates = made.tools.plates(o.objects, order.colors, order.titles || {}, loaded.file.bounds);
	return Object.assign({ ok: true }, await loaded.file.project(o, order, { P1S, H3C }, settings || {}));
}

self.onmessage = async (event) => {
	const { id, kind, order, settings } = event.data;
	try {
		const out = await { preview, area, print, binArea, bin, binPrint, scan, scanPrint, kit, kitPrint }[kind](order, settings);
		const move = [];
		(out.parts || []).forEach((p) => p.pos && move.push(p.pos.buffer, p.nrm.buffer, p.index.buffer));
		self.postMessage(Object.assign({ id }, out), move);
	} catch (error) {
		vault = null; // A crashed modeller can't be reused.
		self.postMessage({ id, error: String((error && error.message) || error) });
	}
};
