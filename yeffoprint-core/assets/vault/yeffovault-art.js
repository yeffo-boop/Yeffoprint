/**
 * A customer's lid text and picture as outlines in mm, for yeffovault-model.js.
 * The product page and the order's print file both call art(), so the lid a
 * customer sees is the lid that prints.
 *
 * Outlines: arrays of [ x, y ] loops, lid center = 0,0, +y = toward the hinge,
 * filled with the even-odd rule.
 */
const FONT = 'YeffoVault Lid';
const DETAIL = 8; // pixels per mm
const FRONT_DETAIL = 20; // the front text is a lot smaller
const TALLEST = 22; // mm, so one short word doesn't fill a huge lid
let fontReady = null;

function loadFont(url) {
	if (!fontReady) {
		fontReady = new FontFace(FONT, 'url("' + url + '")', { weight: '800' })
			.load()
			.then((face) => document.fonts.add(face))
			.catch(() => null);
	}
	return fontReady;
}

function canvas(w, h) {
	const c = document.createElement('canvas');
	c.width = Math.max(1, Math.round(w));
	c.height = Math.max(1, Math.round(h));
	return c;
}

/** Splits words over n lines so the widest line is as short as possible. */
function wrap(words, n, width) {
	if (n <= 1) return [words.join(' ')];
	let best = null;
	for (let i = 1; i <= words.length - n + 1; i++) {
		const lines = [words.slice(0, i).join(' '), ...wrap(words.slice(i), n - 1, width)];
		const widest = Math.max(...lines.map(width));
		if (!best || widest < best.widest) best = { lines, widest };
	}
	return best.lines;
}

function drawText(g, text, box, most = 4) {
	const font = (px) => '800 ' + px + 'px "' + FONT + '", "Arial Black", Arial, sans-serif';
	g.font = font(100);
	const width = (line) => g.measureText(line).width;
	const words = text.split(/\s+/).filter(Boolean);
	let best = null;
	for (let n = 1; n <= Math.min(most, words.length); n++) {
		const lines = wrap(words, n, width);
		const px = Math.min((box.w / Math.max(...lines.map(width))) * 100, box.h / (0.86 + (n - 1) * 1.12), TALLEST * DETAIL * 1.4);
		if (!best || px > best.px * 1.08) best = { px, lines };
	}
	g.font = font(best.px);
	g.fillStyle = '#000';
	g.textAlign = 'center';
	g.textBaseline = 'alphabetic';
	const first = box.y + box.h / 2 - ((best.lines.length - 1) * 1.12 * best.px) / 2 + best.px * 0.355;
	best.lines.forEach((line, i) => g.fillText(line, box.x + box.w / 2, first + i * 1.12 * best.px));
}

/**
 * The picture as one solid shape, cropped to what prints: the shape of a
 * see-through file, else its dark parts (or light parts on a dark background).
 */
function shape(img) {
	const iw = img.naturalWidth || 600;
	const ih = img.naturalHeight || 600;
	const s = Math.min(1200 / iw, 1200 / ih);
	const c = canvas(iw * s, ih * s);
	const { width: w, height: h } = c;
	const g = c.getContext('2d', { willReadFrequently: true });
	g.drawImage(img, 0, 0, w, h);
	const data = g.getImageData(0, 0, w, h);
	const px = data.data;
	let clear = 0;
	for (let i = 3; i < px.length; i += 4) if (px[i] < 200) clear++;
	const seeThrough = clear > w * h * 0.05;
	const ink = (i) => (seeThrough ? px[i + 3] : px[i + 3] * Math.min(1, Math.max(0, (0.6 - (px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114) / 255) / 0.1)));
	const corners = [0, w - 1, (h - 1) * w, h * w - 1].filter((p) => ink(p * 4) > 128).length;
	const flip = !seeThrough && corners >= 3;
	const box = [w, h, -1, -1];
	for (let y = 0; y < h; y++)
		for (let x = 0; x < w; x++) {
			const i = (y * w + x) * 4;
			const a = flip ? 255 - ink(i) : ink(i);
			px[i] = px[i + 1] = px[i + 2] = 0;
			px[i + 3] = a;
			if (a > 128) {
				box[0] = Math.min(box[0], x);
				box[1] = Math.min(box[1], y);
				box[2] = Math.max(box[2], x);
				box[3] = Math.max(box[3], y);
			}
		}
	if (box[2] < 0) return null;
	g.putImageData(data, 0, 0);
	return { c, x: box[0], y: box[1], w: box[2] - box[0] + 1, h: box[3] - box[1] + 1 };
}

function drawImage(g, s, box, scale, rotate) {
	const k = Math.min(box.w / s.w, box.h / s.h) * scale;
	g.save();
	g.translate(box.x + box.w / 2, box.y + box.h / 2);
	g.rotate((rotate * Math.PI) / 180);
	g.imageSmoothingQuality = 'high';
	g.drawImage(s.c, s.x, s.y, s.w, s.h, (-s.w * k) / 2, (-s.h * k) / 2, s.w * k, s.h * k);
	g.restore();
}

/* ---------- Logos in several colors ---------- */

function lab([r, g, b]) {
	const [R, G, B] = [r, g, b].map((v) => ((v /= 255) > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92));
	const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
	const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047);
	const y = f(0.2126 * R + 0.7152 * G + 0.0722 * B);
	const z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
	return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const cutouts = new WeakMap();

/** The picture in its own colors, without the plain background a JPG or flat PNG comes on. */
function cutout(img) {
	if (cutouts.has(img)) return cutouts.get(img);
	const iw = img.naturalWidth || 600;
	const ih = img.naturalHeight || 600;
	const fit = Math.min(1200 / iw, 1200 / ih);
	const s = img.ypVector ? fit : Math.min(1, fit);
	const c = canvas(iw * s, ih * s);
	const { width: w, height: h } = c;
	const g = c.getContext('2d', { willReadFrequently: true });
	g.drawImage(img, 0, 0, w, h);
	const data = g.getImageData(0, 0, w, h);
	const px = data.data;
	let clear = 0;
	for (let i = 3; i < px.length; i += 4) if (px[i] < 200) clear++;
	if (clear <= w * h * 0.05) {
		const at = (p) => [px[p * 4], px[p * 4 + 1], px[p * 4 + 2]];
		const corners = [0, w - 1, (h - 1) * w, h * w - 1].map((p) => lab(at(p)));
		const ground = corners.find((a) => corners.filter((b) => apart(a, b) < 8).length >= 3);
		if (ground) {
			// Only what touches the edge goes, so white inside a badge stays white.
			const seen = new Uint8Array(w * h);
			const stack = [];
			const visit = (p) => {
				if (seen[p]) return;
				seen[p] = 1;
				if (apart(lab(at(p)), ground) < 14) stack.push(p);
			};
			for (let x = 0; x < w; x++) visit(x), visit((h - 1) * w + x);
			for (let y = 0; y < h; y++) visit(y * w), visit(y * w + w - 1);
			while (stack.length) {
				const p = stack.pop();
				const x = p % w;
				px[p * 4 + 3] = 0;
				if (x > 0) visit(p - 1);
				if (x < w - 1) visit(p + 1);
				if (p >= w) visit(p - w);
				if (p < w * (h - 1)) visit(p + w);
			}
		}
	}
	const box = [w, h, -1, -1];
	for (let y = 0; y < h; y++)
		for (let x = 0; x < w; x++)
			if (px[(y * w + x) * 4 + 3] > 127) {
				box[0] = Math.min(box[0], x);
				box[1] = Math.min(box[1], y);
				box[2] = Math.max(box[2], x);
				box[3] = Math.max(box[3], y);
			}
	const out = box[2] < 0 ? null : { px, W: w, H: h, x: box[0], y: box[1], w: box[2] - box[0] + 1, h: box[3] - box[1] + 1 };
	cutouts.set(img, out);
	return out;
}

/** The logo's own colors, biggest first: [ { hex, share } ], at most 8. */
export function palette(img) {
	const cut = cutout(img);
	if (!cut) return [];
	const { px, W, H } = cut;
	const near = (i, j) => px[j + 3] > 200 && Math.abs(px[i] - px[j]) + Math.abs(px[i + 1] - px[j + 1]) + Math.abs(px[i + 2] - px[j + 2]) < 24;
	const count = (flat) => {
		const buckets = new Map();
		let total = 0;
		for (let y = 1; y < H - 1; y++)
			for (let x = 1; x < W - 1; x++) {
				const i = (y * W + x) * 4;
				// Soft edges between two colors aren't a color of their own.
				if (px[i + 3] < 200 || (flat && !(near(i, i + 4) && near(i, i - 4) && near(i, i + W * 4) && near(i, i - W * 4)))) continue;
				const key = ((px[i] >> 4) << 8) | ((px[i + 1] >> 4) << 4) | (px[i + 2] >> 4);
				let b = buckets.get(key);
				if (!b) buckets.set(key, (b = [0, 0, 0, 0]));
				b[0]++;
				b[1] += px[i];
				b[2] += px[i + 1];
				b[3] += px[i + 2];
				total++;
			}
		return { list: [...buckets.values()].sort((a, b) => b[0] - a[0]), total };
	};
	let { list, total } = count(true);
	if (total < 40) ({ list, total } = count(false));
	const found = [];
	list.forEach((b) => {
		const mean = [b[1] / b[0], b[2] / b[0], b[3] / b[0]];
		const l = lab(mean);
		const same = found.find((f) => apart(f.l, l) < 16);
		if (same) same.n += b[0];
		else found.push({ l, n: b[0], mean });
	});
	return found
		.sort((a, b) => b.n - a.n)
		.filter((f) => f.n > total * 0.006)
		.slice(0, 8)
		.map((f) => ({ hex: '#' + f.mean.map((v) => Math.round(v).toString(16).padStart(2, '0')).join(''), share: f.n / total }));
}

/**
 * The closest filament for each logo color, using at most `max` spools on the
 * lid. `used` are the ones already on it; `fixed` are the customer's own picks
 * ({ index: filament id, or '' to leave that color out }).
 * options = [ { id, hex, finish } ]. Returns one id per color.
 */
export function matchFilaments({ colors, options, used, max, fixed = {} }) {
	const from = colors.map((c) => ({ l: lab(rgb(c.hex)), weight: Math.sqrt(c.share) }));
	const spools = options.map((o) => ({ id: o.id, l: lab(rgb(o.hex)), extra: { silk: 6, specialty: 30 }[o.finish] || 0 }));
	const cost = (i, o) => apart(from[i].l, o.l) + o.extra;
	const best = (i, list) => list.reduce((a, o) => (!a || cost(i, o) < cost(i, a) ? o : a), null);
	const ids = from.map((_, i) => (i in fixed ? fixed[i] : (best(i, spools) || { id: '' }).id));
	const kept = new Set([...used, ...Object.values(fixed)].filter(Boolean));
	for (;;) {
		const all = new Set([...kept, ...ids].filter(Boolean));
		if (all.size <= max) return ids;
		let pick = null;
		all.forEach((id) => {
			if (kept.has(id)) return;
			const rest = spools.filter((o) => all.has(o.id) && o.id !== id);
			if (!rest.length) return;
			const moves = ids.flatMap((v, i) => (v === id ? [[i, best(i, rest)]] : []));
			const loss = moves.reduce((sum, [i, o]) => sum + from[i].weight * (cost(i, o) - cost(i, spools.find((q) => q.id === id))), 0);
			if (!pick || loss < pick.loss) pick = { loss, moves };
		});
		if (!pick) return ids; // Only the customer's own picks are left: the page asks them to change one.
		pick.moves.forEach(([i, o]) => (ids[i] = o.id));
	}
}

/** Which logo color each pixel is: 0 = none, else index + 1. Soft edges go to the color beside them. */
function sortPixels({ px, W, H }, colors) {
	const labs = colors.map((hex) => lab(rgb(hex)));
	const known = new Map();
	const nearest = new Uint8Array(W * H);
	for (let p = 0, i = 0; p < nearest.length; p++, i += 4) {
		if (px[i + 3] < 128) continue;
		const key = (px[i] << 16) | (px[i + 1] << 8) | px[i + 2];
		let k = known.get(key);
		if (!k) {
			const l = lab([px[i], px[i + 1], px[i + 2]]);
			let far = Infinity;
			labs.forEach((q, n) => {
				const d = apart(l, q);
				if (d < far) {
					far = d;
					k = n + 1;
				}
			});
			known.set(key, k);
		}
		nearest[p] = k;
	}
	const out = new Uint8Array(W * H);
	let edge = [];
	const around = (p) => {
		const x = p % W;
		return [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, p - W, p + W < W * H ? p + W : -1];
	};
	for (let p = 0; p < out.length; p++)
		if (nearest[p] && around(p).every((q) => q < 0 || !nearest[q] || nearest[q] === nearest[p])) {
			out[p] = nearest[p];
			edge.push(p);
		}
	while (edge.length) {
		const next = [];
		edge.forEach((p) =>
			around(p).forEach((q) => {
				if (q >= 0 && nearest[q] && !out[q]) {
					out[q] = out[p];
					next.push(q);
				}
			})
		);
		edge = next;
	}
	for (let p = 0; p < out.length; p++) if (!out[p]) out[p] = nearest[p];
	return out;
}

/** One set of outlines per filament: [ { key, loops } ]. match = [ { from: '#rrggbb', key } ], key '' = the lid shows. */
function colorShapes(img, match, w, h, box, scale, rotate) {
	const cut = cutout(img);
	if (!cut) return [];
	const which = sortPixels(cut, match.map((m) => m.from));
	return [...new Set(match.map((m) => m.key).filter(Boolean))]
		.map((key) => {
			const mask = canvas(cut.W, cut.H);
			const mg = mask.getContext('2d');
			const data = mg.createImageData(cut.W, cut.H);
			for (let p = 0; p < which.length; p++) if (which[p] && match[which[p] - 1].key === key) data.data[p * 4 + 3] = 255;
			mg.putImageData(data, 0, 0);
			const c = canvas(w, h);
			drawImage(c.getContext('2d'), { c: mask, x: cut.x, y: cut.y, w: cut.w, h: cut.h }, box, scale, rotate);
			return { key, loops: trace(c, DETAIL) };
		})
		.filter((s) => s.loops.length);
}

/** Drops points that sit within `eps` of a straight line. */
function simplify(points, eps) {
	const keep = new Uint8Array(points.length);
	const stack = [[0, points.length - 1]];
	keep[0] = keep[points.length - 1] = 1;
	while (stack.length) {
		const [a, b] = stack.pop();
		const [ax, ay] = points[a];
		const dx = points[b][0] - ax;
		const dy = points[b][1] - ay;
		const len = Math.hypot(dx, dy);
		let far = eps;
		let at = -1;
		for (let i = a + 1; i < b; i++) {
			const [px, py] = points[i];
			const d = len ? Math.abs((px - ax) * dy - (py - ay) * dx) / len : Math.hypot(px - ax, py - ay);
			if (d > far) {
				far = d;
				at = i;
			}
		}
		if (at > 0) {
			keep[at] = 1;
			stack.push([a, at], [at, b]);
		}
	}
	return points.filter((_, i) => keep[i]);
}

/** Outlines of everything drawn on a canvas (marching squares on its alpha). */
function trace(c, unit, speck = 0.3) {
	const { width: w, height: h } = c;
	const px = c.getContext('2d').getImageData(0, 0, w, h).data;
	const W = w + 2;
	const H = h + 2;
	const at = (x, y) => (x < 1 || y < 1 || x > w || y > h ? 0 : px[((y - 1) * w + x - 1) * 4 + 3]);
	// Sides of a cell: 0 top, 1 right, 2 bottom, 3 left. Pairs per corner pattern (top left 1, top right 2, bottom right 4, bottom left 8).
	const table = [[], [3, 0], [0, 1], [3, 1], [1, 2], [3, 0, 1, 2], [0, 2], [3, 2], [2, 3], [2, 0], [0, 1, 2, 3], [2, 1], [1, 3], [1, 0], [0, 3], []];
	const next = new Map();
	const edge = (x, y, side) => 2 * ((y + (side === 2 ? 1 : 0)) * W + x + (side === 1 ? 1 : 0)) + (side === 1 || side === 3 ? 1 : 0);
	for (let y = 0; y < H - 1; y++)
		for (let x = 0; x < W - 1; x++) {
			const k = (at(x, y) > 127 ? 1 : 0) | (at(x + 1, y) > 127 ? 2 : 0) | (at(x + 1, y + 1) > 127 ? 4 : 0) | (at(x, y + 1) > 127 ? 8 : 0);
			const t = table[k];
			for (let i = 0; i < t.length; i += 2) next.set(edge(x, y, t[i]), edge(x, y, t[i + 1]));
		}
	const point = (e) => {
		const down = e & 1;
		const p = e >> 1;
		const x = p % W;
		const y = (p - x) / W;
		const a = at(x, y);
		const b = down ? at(x, y + 1) : at(x + 1, y);
		const f = (127.5 - a) / (b - a);
		return [((x + (down ? 0 : f) - 0.5 - w / 2) / unit), -((y + (down ? f : 0) - 0.5 - h / 2) / unit)];
	};
	const loops = [];
	while (next.size) {
		const start = next.keys().next().value;
		const loop = [];
		let e = start;
		do {
			loop.push(point(e));
			const n = next.get(e);
			next.delete(e);
			e = n;
		} while (e !== undefined && e !== start);
		let size = 0;
		for (let i = 0; i < loop.length; i++) {
			const [ax, ay] = loop[i];
			const [bx, by] = loop[(i + 1) % loop.length];
			size += (ax * by - bx * ay) / 2;
		}
		// Specks smaller than the nozzle can lay down are left out.
		if (Math.abs(size) < speck) continue;
		const half = loop.length >> 1;
		const a = simplify(loop.slice(0, half + 1), 0.03);
		const b = simplify(loop.slice(half).concat([loop[0]]), 0.03);
		loops.push(a.slice(0, -1).concat(b.slice(0, -1)));
	}
	return loops;
}

/**
 * o = { text, image: loaded <img> or null, scale: %, rotate: degrees, area: { w, h } mm, font: url }
 * o.match prints the picture in several filaments: see colorShapes().
 * o.front = the text on the front, o.frontArea = its room in mm.
 * Special designs also send o.inside = the message inside the lid (o.insideArea) and
 * o.tray = { image, match, scale }, a picture across the whole tray (o.trayArea).
 * Returns { text, image, images, front, inside, tray } outlines, or null when the case has none.
 */
export async function art(o) {
	const text = (o.text || '').trim();
	const match = o.match && o.match.length ? o.match : null;
	const picture = o.image ? (match ? cutout(o.image) : shape(o.image)) : null;
	const front = (o.front || '').trim();
	const inside = (o.inside || '').trim();
	const tray = o.tray && o.tray.image && o.tray.match ? o.tray : null;
	if (!text && !picture && !front && !inside && !tray) return null;
	if (text || front || inside) await loadFont(o.font);
	const w = Math.round(o.area.w * DETAIL);
	const h = Math.round(o.area.h * DETAIL);
	const all = { x: 0, y: 0, w, h };
	let imageBox = all;
	let textBox = all;
	if (text && picture) {
		const gap = 3 * DETAIL;
		if (w > h * 1.9) {
			// A wide lid: picture on the left, text beside it.
			const side = Math.min(h, w * 0.4);
			imageBox = { x: 0, y: 0, w: side, h };
			textBox = { x: side + gap, y: 0, w: w - side - gap, h };
		} else {
			const top = h * 0.62;
			imageBox = { x: 0, y: 0, w, h: top };
			textBox = { x: 0, y: top + gap, w, h: h - top - gap };
		}
	}
	const out = { text: null, image: null, images: [], front: null, inside: null, tray: null };
	if (inside) {
		const c = canvas(o.insideArea.w * DETAIL, o.insideArea.h * DETAIL);
		drawText(c.getContext('2d'), inside, { x: 0, y: 0, w: c.width, h: c.height });
		out.inside = trace(c, DETAIL);
	}
	if (tray) {
		const box = { x: 0, y: 0, w: Math.round(o.trayArea.w * DETAIL), h: Math.round(o.trayArea.h * DETAIL) };
		out.tray = colorShapes(tray.image, tray.match, box.w, box.h, box, (tray.scale || 100) / 100, 0);
	}
	if (front) {
		const box = { x: 0, y: 0, w: Math.round(o.frontArea.w * FRONT_DETAIL), h: Math.round(o.frontArea.h * FRONT_DETAIL) };
		const c = canvas(box.w, box.h);
		drawText(c.getContext('2d'), front, box);
		out.front = trace(c, FRONT_DETAIL, 0.1);
	}
	if (text) {
		const c = canvas(w, h);
		drawText(c.getContext('2d'), text, textBox);
		out.text = trace(c, DETAIL);
	}
	if (picture && match) {
		out.images = colorShapes(o.image, match, w, h, imageBox, (o.scale || 100) / 100, o.rotate || 0);
	} else if (picture) {
		const c = canvas(w, h);
		drawImage(c.getContext('2d'), picture, imageBox, (o.scale || 100) / 100, o.rotate || 0);
		out.image = trace(c, DETAIL);
	}
	return out;
}

/**
 * The words on a YeffoScan stand: list = texts() in scan-stand.js, answer =
 * { key: outlines }, each centered on 0,0 in its own room.
 */
export async function words(list, font) {
	if (list.length) await loadFont(font);
	return Object.fromEntries(
		list.map((t) => {
			const box = { x: 0, y: 0, w: Math.round(t.w * FRONT_DETAIL), h: Math.round(t.h * FRONT_DETAIL) };
			const c = canvas(box.w, box.h);
			drawText(c.getContext('2d'), t.text, box, t.lines || 1);
			return [t.key, trace(c, FRONT_DETAIL, 0.1)];
		})
	);
}

/** The lettering styles a kit offers (market-kit.js): each its own file, loaded when it's used. */
const kitFonts = {};
function kitFont(name, url) {
	kitFonts[name] =
		kitFonts[name] ||
		new FontFace('YeffoKit ' + name, 'url("' + url + '")')
			.load()
			.then((face) => document.fonts.add(face))
			.catch(() => {
				delete kitFonts[name]; // The connection dropped: try again next time.
				throw new Error('The lettering could not load');
			});
	return kitFonts[name];
}

/**
 * The words on a kit: list = texts() in market-kit.js, fonts = { style: address }.
 * Answers { key: outlines }, each as big as its room allows and centered on 0,0
 * by its ink, because a script's tails reach further than capitals do.
 */
export async function kitWords(list, fonts) {
	await Promise.all([...new Set(list.map((t) => t.font))].map((f) => kitFont(f, fonts[f])));
	return Object.fromEntries(
		list.map((t) => {
			const detail = t.h > 14 || t.w > 110 ? 9 : 18;
			const pad = 4;
			const c = canvas(t.w * detail + 2 * pad, t.h * detail + 2 * pad);
			const g = c.getContext('2d');
			const face = (px) => px + 'px "YeffoKit ' + t.font + '", "Arial Black", Arial, sans-serif';
			g.font = face(100);
			const read = (line) => g.measureText(line);
			const words = t.text.split(/\s+/).filter(Boolean);
			const gap = 'script' === t.font ? 1.3 : 1.12;
			let best = null;
			for (let n = 1; n <= Math.min(t.lines || 1, words.length); n++) {
				const lines = wrap(words, n, (line) => read(line).width);
				const all = lines.map(read);
				const wide = Math.max(...all.map((m) => m.actualBoundingBoxLeft + m.actualBoundingBoxRight));
				const up = all[0].actualBoundingBoxAscent;
				const down = all[n - 1].actualBoundingBoxDescent;
				const tall = up + (n - 1) * gap * 100 + down;
				const px = 100 * Math.min((t.w * detail) / wide, (t.h * detail) / tall);
				if (!best || px > best.px * 1.15) best = { px, lines, up, tall };
			}
			if (t.cap) {
				// Number tiles: every one the same size, on the same line.
				const px = t.cap / 0.71;
				best = { px: px * detail, lines: [t.text], up: 71, tall: 71 };
			}
			g.font = face(best.px);
			g.fillStyle = '#000';
			g.textBaseline = 'alphabetic';
			const k = best.px / 100;
			best.lines.forEach((line, i) => {
				const m = read(line);
				g.fillText(line, c.width / 2 + (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2, c.height / 2 + (best.up - best.tall / 2 + i * gap * 100) * k);
			});
			return [t.key, trace(c, detail, 0.1)];
		})
	);
}

/**
 * The art() options for a special design (class-vault-designs.php): d = { parts:
 * { part: filament id }, lid, tray: { scale, rotate, matches: [ { from, filament_id } ] }
 * or null, inside }, pictures = { lid, tray } as loaded images, room = the worker's `area` answer.
 */
export function designArt(d, pictures, room) {
	// A color that matches the piece it sits on needs no piece of its own.
	const match = (picture, on) => picture.matches.map((m) => ({ from: m.from, key: m.filament_id && String(m.filament_id) !== String(d.parts[on]) ? String(m.filament_id) : '' }));
	return {
		image: (d.lid && pictures.lid) || null,
		match: d.lid ? match(d.lid, 'lid') : null,
		scale: d.lid ? d.lid.scale : 100,
		rotate: d.lid ? d.lid.rotate : 0,
		area: room.area,
		inside: d.inside,
		insideArea: room.inside,
		tray: d.tray && pictures.tray ? { image: pictures.tray, match: match(d.tray, 'insert'), scale: d.tray.scale } : null,
		trayArea: room.tray,
	};
}

/** type = the file's MIME type, when the address doesn't end in .svg. */
export function loadImage(url, type) {
	return new Promise((resolve, reject) => {
		const img = new Image();
		img.ypVector = /svg/.test(type || '') || /\.svg(\?|$)/i.test(url);
		img.onload = () => resolve(img);
		img.onerror = () => reject(new Error('The picture could not be opened'));
		img.src = url;
	});
}

/** Runs the worker: ask( kind, order, settings ) resolves with its answer. */
export function builder(url) {
	const worker = new Worker(url, { type: 'module' });
	const waiting = {};
	let n = 0;
	worker.onmessage = (event) => {
		const { id, error } = event.data;
		const w = waiting[id];
		delete waiting[id];
		if (w) error ? w[1](new Error(error)) : w[0](event.data);
	};
	worker.onerror = (event) => {
		Object.keys(waiting).forEach((id) => waiting[id][1](new Error(event.message || 'The case builder did not start')));
		Object.keys(waiting).forEach((id) => delete waiting[id]);
	};
	return {
		ask: (kind, order, settings) =>
			new Promise((resolve, reject) => {
				waiting[++n] = [resolve, reject];
				worker.postMessage({ id: n, kind, order, settings });
			}),
		stop: () => worker.terminate(),
	};
}
