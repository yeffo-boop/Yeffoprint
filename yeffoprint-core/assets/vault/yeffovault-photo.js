/**
 * The photo on a YeffoVault's lid (class-vault-photo.php), shared by the
 * product page and the order page so both show the same part of the picture.
 *
 * view = { zoom: 100-300, x: 0-100, y: 0-100 }: how far in, and which part of
 * what doesn't fit is shown (0 = left or top edge, 100 = right or bottom).
 * area = { w, h }: the window in the lid, mm.
 */

/** How far the frame covers the tile, all around. PHOTO.over in yeffovault-model.js. */
const OVERLAP = 2;

/** The photo runs this far under the frame, so its white edge never shows at an angle. */
const UNDER = 0.8;

let vault = null;

/** The window of a case, or null when its lid is too small. Plain arithmetic, so the modeller isn't started. */
export async function area(style, pick) {
	if (!vault) {
		const model = await import(new URL('yeffovault-model.js' + new URL(import.meta.url).search, import.meta.url).href);
		vault = model.createVault({});
	}
	const L = vault.layout(style, pick.box || pick.pens || pick.n3, pick.n10, pick.n30);
	const a = L && vault.photoArea(L);
	return a ? { w: a.w, h: a.h } : null;
}

/** The part of the picture that prints, in its own pixels, and how many of them make a mm. */
export function crop(img, area, view) {
	const iw = img.naturalWidth || img.width;
	const ih = img.naturalHeight || img.height;
	const across = area.w + 2 * UNDER;
	const down = area.h + 2 * UNDER;
	const perMm = Math.min(iw / across, ih / down) / (view.zoom / 100);
	const w = across * perMm;
	const h = down * perMm;
	return { x: ((iw - w) * view.x) / 100, y: ((ih - h) * view.y) / 100, w, h, perMm };
}

/** Fills a canvas with what shows in the window. See-through pictures get a white background. */
export function draw(canvas, img, area, view) {
	const c = crop(img, area, view);
	const g = canvas.getContext('2d');
	const cut = UNDER * c.perMm;
	g.fillStyle = '#fff';
	g.fillRect(0, 0, canvas.width, canvas.height);
	g.imageSmoothingQuality = 'high';
	g.drawImage(img, c.x + cut, c.y + cut, c.w - 2 * cut, c.h - 2 * cut, 0, 0, canvas.width, canvas.height);
}

/**
 * The whole tile as a picture, ready for HueForge. Its edge, hidden under the
 * frame, is white, HueForge's full height, so the tile sits flat against it.
 */
export function tilePicture(img, area, view, perMm) {
	const c = document.createElement('canvas');
	const s = Math.min(perMm, 4096 / (Math.max(area.w, area.h) + 2 * OVERLAP));
	c.width = Math.round((area.w + 2 * OVERLAP) * s);
	c.height = Math.round((area.h + 2 * OVERLAP) * s);
	const g = c.getContext('2d');
	g.fillStyle = '#fff';
	g.fillRect(0, 0, c.width, c.height);
	const p = crop(img, area, view);
	const edge = (OVERLAP - UNDER) * s;
	g.imageSmoothingQuality = 'high';
	g.drawImage(img, p.x, p.y, p.w, p.h, edge, edge, c.width - 2 * edge, c.height - 2 * edge);
	return c;
}

const STEPS = 22;

/**
 * About how the print will look: every spot is one of 22 heights, and a height
 * can only be so many colors, so each leans to the usual color of its height.
 * Returns { picture: canvas, heights: Uint8Array (0-21), nx, ny }.
 */
export function likeness(img, area, view) {
	const c = tilePicture(img, area, view, Math.min(5, 700 / Math.max(area.w, area.h)));
	const g = c.getContext('2d', { willReadFrequently: true });
	const px = g.getImageData(0, 0, c.width, c.height);
	const d = px.data;
	const heights = new Uint8Array(c.width * c.height);
	const mean = Array.from({ length: STEPS }, () => [0, 0, 0, 0]);
	for (let i = 0; i < heights.length; i++) {
		const p = i * 4;
		const h = (heights[i] = Math.round(((d[p] * 0.299 + d[p + 1] * 0.587 + d[p + 2] * 0.114) / 255) * (STEPS - 1)));
		const m = mean[h];
		m[0] += d[p];
		m[1] += d[p + 1];
		m[2] += d[p + 2];
		m[3]++;
	}
	for (let i = 0; i < heights.length; i++) {
		const m = mean[heights[i]];
		for (let k = 0; k < 3; k++) d[i * 4 + k] = 0.65 * (m[k] / m[3]) + 0.35 * d[i * 4 + k];
	}
	g.putImageData(px, 0, 0);
	return { picture: c, heights, nx: c.width, ny: c.height };
}
