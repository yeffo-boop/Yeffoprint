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

function drawText(g, text, box) {
	const font = (px) => '800 ' + px + 'px "' + FONT + '", "Arial Black", Arial, sans-serif';
	g.font = font(100);
	const width = (line) => g.measureText(line).width;
	const words = text.split(/\s+/).filter(Boolean);
	let best = null;
	for (let n = 1; n <= Math.min(4, words.length); n++) {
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
function trace(c, unit) {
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
		if (Math.abs(size) < 0.3) continue;
		const half = loop.length >> 1;
		const a = simplify(loop.slice(0, half + 1), 0.03);
		const b = simplify(loop.slice(half).concat([loop[0]]), 0.03);
		loops.push(a.slice(0, -1).concat(b.slice(0, -1)));
	}
	return loops;
}

/**
 * o = { text, image: loaded <img> or null, scale: %, rotate: degrees, area: { w, h } mm, font: url }
 * Returns { text, image } outlines, or null when the lid has neither.
 */
export async function art(o) {
	const text = (o.text || '').trim();
	const picture = o.image ? shape(o.image) : null;
	if (!text && !picture) return null;
	if (text) await loadFont(o.font);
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
	const out = { text: null, image: null };
	if (text) {
		const c = canvas(w, h);
		drawText(c.getContext('2d'), text, textBox);
		out.text = trace(c, DETAIL);
	}
	if (picture) {
		const c = canvas(w, h);
		drawImage(c.getContext('2d'), picture, imageBox, (o.scale || 100) / 100, o.rotate || 0);
		out.image = trace(c, DETAIL);
	}
	return out;
}

export function loadImage(url) {
	return new Promise((resolve, reject) => {
		const img = new Image();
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
