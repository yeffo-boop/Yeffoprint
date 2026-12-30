/**
 * Works out what every size of a customizable 3D print weighs, by slicing it,
 * and writes yeffoprint-core/includes/data/print-kit-weights.php. Run it after
 * changing a model in assets/vault/*-kit.js or an option in class-print-kit.php:
 *
 *   node tools/print-kit-weights.mjs        (needs php and prusa-slicer)
 *
 * Jeff's settings: 3 walls, 8 top and bottom layers, 15% infill, PLA at 1.32 g/cc.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, execFile } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const VAULT = HERE + '/../yeffoprint-core/assets/vault/';
const OUT = HERE + '/../yeffoprint-core/includes/data/print-kit-weights.php';
const CACHE = os.tmpdir() + '/yeffo-kit-slices/';
const DENSITY = 1.32;
fs.mkdirSync(CACHE, { recursive: true });

/** What it measures packed, mm: signs lie on their bases, steps stand inside and on top of each other. */
const PACKED = {
	sign: (m, size) => [size.w, size.h - 6, 24],
	price: (m) => [175, 150, { 3: 20, 5: 38, 10: 75 }[m.count]],
	card: (m, size) => [size.w, size.d, size.h - ('wide' === m.way ? 6 : 16)],
	riser: (m) => [m.width * 25.4, (m.steps > 3 ? 3 : 2) * m.depth * 25.4, m.steps * 38],
	earring: (m, size) => [size.w, size.h - 4, 30],
	clip: (m) => [122, 66, { 3: 45, 6: 70, 12: 130 }[m.count]],
	clicker: (m, size) => [size.w + 6, size.d, size.h],
	spinner: (m, size) => [size.w, size.d, size.h],
	flexi: (m, size) => [size.w + 6, size.d, size.h + 4],
	buddy: (m, size) => [size.w, size.d + 4, size.h + 10],
	cable: (m, size) => [size.w, size.d, size.h],
	egg: () => [64, 70, 78], // closed
};

const temp = fs.mkdtempSync(os.tmpdir() + '/kit-');
for (const [from, to] of [['kit-tools.js', 'tools.mjs'], ['market-kit.js', 'market.mjs'], ['play-kit.js', 'play.mjs'], ['manifold/manifold.js', 'manifold.mjs'], ['manifold/manifold.wasm', 'manifold.wasm']]) fs.copyFileSync(VAULT + from, temp + '/' + to);
const load = (name) => import(pathToFileURL(temp + '/' + name).href);
const wasm = await (await load('manifold.mjs')).default();
wasm.setup();
const tools = (await load('tools.mjs')).createTools(wasm);
const makers = { market: (await load('market.mjs')).createMarket(wasm, tools), play: (await load('play.mjs')).createPlay(wasm, tools) };
fs.rmSync(temp, { recursive: true });

const kinds = JSON.parse(execFileSync('php', ['-r', "define('ABSPATH',1); require $argv[1]; echo json_encode(YeffoPrint_Print_Kit::KINDS);", HERE + '/../yeffoprint-core/includes/woocommerce/class-print-kit.php'], { encoding: 'utf8' }));

function stl(list) {
	const chunks = list.map((m) => {
		const g = m.getMesh();
		const n = g.triVerts.length / 3;
		const b = Buffer.alloc(n * 50);
		for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) for (let a = 0; a < 3; a++) b.writeFloatLE(g.vertProperties[g.triVerts[t * 3 + k] * g.numProp + a], t * 50 + 12 + k * 12 + a * 4);
		return b;
	});
	const head = Buffer.alloc(84);
	head.writeUInt32LE(chunks.reduce((q, c) => q + c.length / 50, 0), 80);
	return Buffer.concat([head, ...chunks]);
}

/** Sliced grams for one printed object, remembered by its shape. */
const asked = {};
function slice(solid) {
	const file = stl([solid]);
	const key = CACHE + crypto.createHash('md5').update(file).digest('hex');
	return (asked[key] = asked[key] || run(key, file));
}

async function run(key, file) {
	if (!fs.existsSync(key)) {
		fs.writeFileSync(key + '.stl', file);
		await new Promise((done, fail) =>
			execFile('prusa-slicer', ['--export-gcode', '--layer-height', '0.2', '--perimeters', '3', '--top-solid-layers', '8', '--bottom-solid-layers', '8', '--fill-density', '15%', '--nozzle-diameter', '0.4', '--filament-diameter', '1.75', '--filament-density', String(DENSITY), '--bed-shape', '0x0,256x0,256x256,0x256', '--skirts', '0', '-o', key + '.gcode', key + '.stl'], (error, out, err) => (error ? fail(new Error(err || out)) : done()))
		);
		const grams = +/filament used \[cm3\]\s*=\s*([\d.]+)/.exec(fs.readFileSync(key + '.gcode', 'utf8'))[1] * DENSITY;
		fs.rmSync(key + '.stl');
		fs.rmSync(key + '.gcode');
		fs.writeFileSync(key, String(grams));
	}
	return +fs.readFileSync(key, 'utf8');
}

const jobs = [];
for (const [kind, piece] of Object.entries(kinds)) {
	const sizes = Object.entries(piece.options).reduce((list, [key, [, choices]]) => list.flatMap((m) => choices.map(([value, , text]) => ({ made: { ...m.made, [key]: value }, text: [...m.text, text] }))), [{ made: {}, text: [] }]);
	for (const { made, text } of sizes) {
		const maker = makers[piece.line];
		const rows = Array.from({ length: +made.count || 0 }, () => ({ name: 'SOAP BARS', price: 'price' === kind ? '18' : '$4 / LB' }));
		const s = { kind, made, words: { name: made.keys ? 'A'.repeat(+made.keys) : 'Juniper & Fern', line: 'HANDMADE SOAP', happy: 'COME ON IN', grumpy: 'NOT NOW' }, rows, font: 'script', icon: null === piece.icon ? '' : 'sprig' };
		// Bars where the words go, about as much ink as lettering.
		const words = Object.fromEntries(maker.texts(s).map((t) => [t.key, [[[-t.w / 3, -t.h / 5], [t.w / 3, -t.h / 5], [t.w / 3, t.h / 5], [-t.w / 3, t.h / 5]]]]));
		const o = maker.build(s, words);
		jobs.push({ kind, text: text.join(', '), made, size: o.size, objects: o.objects.filter((x) => x.flat).map((x) => ({ times: x.times || 1, parts: Object.fromEntries(Object.entries(x.flat).map(([p, m]) => [p, m.volume()])), whole: tools.U(Object.values(x.flat)) })) });
	}
}

const table = {};
const queue = jobs.flatMap((j) => j.objects);
await Promise.all(
	Array.from({ length: os.cpus().length }, async () => {
		for (let o = queue.shift(); o; o = queue.shift()) o.grams = await slice(o.whole);
	})
);
for (const j of jobs) {
	const grams = {};
	for (const o of j.objects) {
		// Face colors print solid; the biggest part carries the infill.
		const main = Object.keys(o.parts).sort((a, b) => o.parts[b] - o.parts[a])[0];
		let left = o.grams;
		for (const [p, v] of Object.entries(o.parts)) {
			if (p === main) continue;
			const g = (v / 1000) * DENSITY;
			left -= g;
			grams[p] = (grams[p] || 0) + g * o.times;
		}
		grams[main] = (grams[main] || 0) + left * o.times;
	}
	(table[j.kind] = table[j.kind] || {})[j.text] = [Object.fromEntries(Object.entries(grams).map(([p, g]) => [p, Math.max(0.5, Math.round(g * 2) / 2)])), PACKED[j.kind](j.made, j.size).map(Math.ceil)];
}

const php = (v) => (Array.isArray(v) ? '[ ' + v.map(php).join(', ') + ' ]' : 'object' === typeof v ? '[ ' + Object.entries(v).map(([k, x]) => `'${k}' => ${php(x)}`).join(', ') + ' ]' : String(v));
fs.writeFileSync(OUT, `<?php
/**
 * Grams per color and packed size (mm) of every customizable 3D print, by its
 * size text. Written by tools/print-kit-weights.mjs from sliced files: don't edit.
 */

defined( 'ABSPATH' ) || exit;

return [
${Object.entries(table).map(([kind, rows]) => `\t'${kind}' => [\n${Object.entries(rows).map(([text, row]) => `\t\t'${text}' => ${php(row)},`).join('\n')}\n\t],`).join('\n')}
];
`);
for (const [kind, rows] of Object.entries(table)) for (const [text, [g]] of Object.entries(rows)) console.log(kind, '|', text, '|', Object.values(g).reduce((a, b) => a + b, 0), 'g', JSON.stringify(g));
