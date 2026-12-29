/**
 * Writes a YeffoVault or YeffoCaddy as a Bambu Studio project: laid out on
 * plates, every piece on its own filament slot, supports off.
 *
 * It is made for the P1S whenever every plate fits it, and for the H3C when a
 * piece is bigger or a plate has more colors than the P1S loads. p1s-settings.json
 * and h3c-settings.json are Jeff's own project settings, each saved for one
 * filament; their `perFilament` keys are repeated once per color used. A file
 * without them opens as loose shapes: no plates, one color. The H3C's walls,
 * layers and infill are set to the P1S file's, so a case is as strong and
 * weighs the same from either.
 */
const EDGE = 5; // keep this far from the plate's edge
// step = how far apart Bambu Studio places plates (the plate plus a fifth), corner = where it can't print, tower = where the color change tower stands
const PRINTERS = {
	P1S: { w: 256, d: 256, colors: 4, corner: { x: 19, y: 29 }, tower: { x: 110, y: 216, front: 208 } },
	// Nine tools, eight of them for ordinary 1.75 mm filament. Its tower is wider.
	H3C: { w: 330, d: 320, colors: 8, corner: { x: 0, y: 0 }, tower: { x: 135, y: 255, front: 247 } },
};
const STEP = 1.2;
const APP = '02.09.02.62';
const NS =
	'xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:BambuStudio="http://schemas.bambulab.com/package/2021" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" requiredextensions="p"';
const XML = '<?xml version="1.0" encoding="UTF-8"?>\n';
const num = (v) => +v.toFixed(5);
const esc = (s) => String(s).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]);
const uuid = () =>
	'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));

const TITLES = {
	lid: 'Lid',
	lettering: 'Lid lettering',
	text: 'Lid text',
	image: 'Lid image',
	inside: 'Message inside the lid',
	photoback: 'Photo back (clicks in behind the photo)',
	base: 'Base',
	rim: 'Base rim',
	insert: 'Vial insert',
	tray: 'Insert picture',
	ring3: '3 mL rings',
	ring10: '10 mL rings',
	ring30: '30 mL rings',
	latch: 'Latch',
	Handle: 'Handle',
	Foot: 'Foot (glue into the base)',
	nameplate: 'Front text plate (glue into the front)',
	name: 'Front text',
	ring: 'Slot rings',
	plate: 'Name plate (glue into the front)',
	ink: 'Name',
};
const PEN_TITLES = { insert: 'Pen insert', ring3: 'Slot outlines' };
const BOX_TITLES = { insert: 'Insert', ring3: 'Slot outlines' };

/** The color a piece prints in; the nameplate's back is the base's color, a photo's back the lid's, the Carry's handle and the Stack's feet the latches'. */
const colorKey = (part) => ({ nameplate: 'base', photoback: 'lid', Handle: 'latch', Foot: 'latch' })[part] || part;
const colorOf = (colors, part) => (part.includes(':') ? part.split(':')[1] : colors[colorKey(part)]);
const titleOf = (part, L) => (L.ps && 'base' === part && 'Station') || (L.pens && PEN_TITLES[part]) || (L.box && BOX_TITLES[part]) || TITLES[part.split(':')[0]];

export function bounds(solids) {
	const all = solids.map((s) => s.boundingBox());
	const min = [0, 1, 2].map((i) => Math.min(...all.map((b) => b.min[i])));
	const max = [0, 1, 2].map((i) => Math.max(...all.map((b) => b.max[i])));
	return { w: max[0] - min[0], d: max[1] - min[1], h: max[2] - min[2], c: [0, 1, 2].map((i) => (min[i] + max[i]) / 2) };
}

/**
 * Pieces that print as one object, grouped onto plates of at most `maxColors`
 * colors. PLA and PETG never share a plate: they need different temperatures
 * and don't stick to each other. materials = { color key: 'PLA' | 'PETG' | … }.
 */
export function plan(o, colors, maxColors, materials = {}, printer = PRINTERS.P1S) {
	const objects = [];
	const add = (name, parts, brim) => {
		const pieces = parts.flatMap((part) => o.parts.filter(([n]) => n === part).slice(0, 1));
		if (pieces.length) objects.push(object(name, pieces, brim));
	};
	const object = (name, pieces, brim) => ({
		name,
		brim,
		pieces: pieces.map(([part, m]) => ({ part, m, title: titleOf(part, o.L), color: String(colorOf(colors, part)) })),
		box: bounds(pieces.map(([, m]) => m)),
	});
	if (o.station) {
		// The pen station: the body, then the name plate on its own plate, face down.
		add('Station', ['base', 'ring']);
		add('Name plate', ['plate', 'ink']);
		return settle(
			objects.map((x, i) => ({ name: i + 1 + ' ' + x.name, objects: [x] })),
			materials,
			printer
		);
	}
	const own = (kind) => o.parts.map(([n]) => n).filter((n) => n.startsWith(kind)); // 'image:12' = the piece in filament 12
	if (o.L.caddy) {
		add('YeffoCaddy', ['base']);
		const plates = [{ name: '1 YeffoCaddy', objects, colors: [objects[0].pieces[0].color] }];
		plates[0].at = place(plates[0], printer);
		return plates;
	}
	add('Lid', ['lid', 'lettering', 'text', 'image', ...own('image:'), 'inside']);
	add('Base', ['base', 'rim']);
	add(titleOf('insert', o.L), ['insert', 'ring3', 'ring10', 'ring30', ...own('tray:')]);
	const small = [];
	o.parts.filter(([n]) => 'latch' === n).forEach((p, i) => small.push(object('Latch ' + (i + 1), [p], true)));
	o.parts.filter(([n]) => 'Handle' === n).forEach((p) => small.push(object('Handle', [p], false)));
	o.parts.filter(([n]) => 'Foot' === n).forEach((p, i) => small.push(object('Foot ' + (i + 1), [p], false)));
	const badge = o.parts.filter(([n]) => 'nameplate' === n || 'name' === n);
	if (badge.length) small.push(object('Front text plate', badge, false));

	const [lid, base, insert] = objects; // An empty storage box has no insert.
	const plates = [
		{ name: '1 Lid', objects: [lid] },
		{ name: '2 Base', objects: [base] },
	];
	const material = materialIn(materials);
	const groups = new Map(); // The insert and small parts, by material.
	(insert ? [insert, ...small] : small).forEach((x) => {
		const kind = material(x.pieces[0].color);
		groups.set(kind, [...(groups.get(kind) || []), x]);
	});
	groups.forEach((group, name) => {
		const say = (what) => plates.length + 1 + ' ' + what + (groups.size > 1 ? ' (' + name + ')' : '');
		const tray = group.includes(insert);
		const shared = place({ objects: group }, printer);
		if (!tray || 1 === group.length || (used(group).size <= maxColors && shared && shared.tower)) {
			plates.push({ name: say(!tray ? 'Small parts' : 1 === group.length ? 'Insert' : 'Insert and small parts'), objects: group });
		} else {
			plates.push({ name: say('Insert'), objects: [insert] });
			plates.push({ name: say('Small parts'), objects: group.filter((x) => x !== insert) });
		}
	});
	// As big as the lid's window, so it gets a plate of its own. The photo itself comes from HueForge.
	const back = o.parts.find(([n]) => 'photoback' === n);
	if (back) plates.push({ name: plates.length + 1 + ' Photo back', objects: [object('Photo back', [back], false)] });
	return settle(plates, materials, printer);
}

const used = (list) => new Set(list.flatMap((x) => x.pieces.map((p) => p.color)));
const materialIn = (materials) => (key) => materials[key] || 'PLA';

/** Checks every plate is one material and finds each object's spot on it. */
function settle(plates, materials, printer) {
	const material = materialIn(materials);
	plates.forEach((plate) => {
		const kinds = new Set([...used(plate.objects)].map(material));
		if (kinds.size > 1) throw new Error(plate.name + ' mixes ' + [...kinds].join(' and ') + ', which don’t stick to each other');
	});
	plates.forEach((plate) => {
		plate.colors = [...used(plate.objects)];
		plate.at = place(plate, printer);
	});
	return plates;
}

/** Centers for a plate's objects: the big one behind, small ones in a row in front. Null when they don't fit. */
export function place(plate, { w: bedW, d: bedD, corner, tower } = PRINTERS.P1S) {
	const multi = new Set(plate.objects.flatMap((x) => x.pieces.map((p) => p.color))).size > 1;
	const [big, ...rest] = plate.objects.map((x) => x.box);
	const rowW = rest.reduce((s, b) => s + b.w, 0) + Math.max(0, rest.length - 1) * 14;
	const rowD = rest.length ? Math.max(...rest.map((b) => b.d)) + 16 : 0;
	const w = Math.max(big.w, rowW);
	const d = big.d + rowD;
	const tries = [];
	// Room for the tower behind when more than one color prints; otherwise the middle of the plate.
	const back = multi ? tower.front : bedD - EDGE;
	const mid = (lo, hi, size) => (lo + hi - size) / 2;
	tries.push([mid(0, bedW, w), mid(EDGE, back, d), back]);
	tries.push([mid(0, bedW, w), Math.max(corner.y, mid(EDGE, back, d)), back]);
	tries.push([Math.max(corner.x, mid(0, bedW, w)), mid(EDGE, back, d), back]);
	tries.push([mid(0, bedW, w), Math.max(corner.y, mid(EDGE, bedD - EDGE, d)), bedD - EDGE]);
	tries.push([Math.max(corner.x, mid(0, bedW, w)), mid(EDGE, bedD - EDGE, d), bedD - EDGE]);
	for (const [x0, y0, limit] of tries) {
		if (x0 < EDGE - 0.01 || y0 < EDGE - 0.01 || x0 + w > bedW - EDGE + 0.01 || y0 + d > limit + 0.01) continue;
		const at = [[x0 + w / 2, y0 + rowD + big.d / 2]];
		let x = x0 + (w - rowW) / 2;
		rest.forEach((b) => {
			at.push([x + b.w / 2, y0 + b.d / 2]);
			x += b.w + 14;
		});
		const clear = plate.objects.every((q, i) => at[i][0] - q.box.w / 2 >= corner.x - 0.01 || at[i][1] - q.box.d / 2 >= corner.y - 0.01);
		if (clear) return { at, tower: !multi || limit === tower.front };
	}
	return null;
}

/** Purge between two colors: more when going from a dark filament to a light one. */
function flush(from, to) {
	const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
	const lum = (c) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
	const a = rgb(from);
	const b = rgb(to);
	const far = Math.hypot(...a.map((v, i) => v - b[i]));
	return Math.round(Math.min(700, 160 + 420 * Math.max(0, lum(b) - lum(a)) + 90 * far));
}

/**
 * What a PETG slot changes from the PLA profile: the middle of the ranges
 * Bambu Lab prints on its PETG Basic spools (nozzle 230 to 260, plate 65 to
 * 75), a gentle fan and a slower flow. A safe start; picking the spool's own
 * preset in Bambu Studio replaces it.
 */
const PETG = {
	filament_type: 'PETG',
	filament_ids: '',
	filament_settings_id: 'YeffoDesign PETG',
	nozzle_temperature: '250',
	nozzle_temperature_initial_layer: '250',
	nozzle_temperature_range_low: '230',
	nozzle_temperature_range_high: '260',
	hot_plate_temp: '70',
	hot_plate_temp_initial_layer: '70',
	textured_plate_temp: '70',
	textured_plate_temp_initial_layer: '70',
	eng_plate_temp: '70',
	eng_plate_temp_initial_layer: '70',
	effect_plate_temp: '70',
	effect_plate_temp_initial_layer: '70',
	filament_density: '1.25',
	filament_flow_ratio: '0.95',
	filament_max_volumetric_speed: '10',
	fan_min_speed: '20',
	fan_max_speed: '50',
	additional_cooling_fan_speed: '0',
	slow_down_layer_time: '10',
	temperature_vitrification: '65',
	filament_dev_ams_drying_temperature: '65',
	filament_dev_ams_drying_time: '8',
};

function projectSettings(profile, printer, slots, tower, plates) {
	const hexes = slots.map((c) => c.hex);
	const n = hexes.length;
	const s = JSON.parse(JSON.stringify(profile.settings));
	profile.perFilament.forEach((k) => {
		const petg = (c) => 'PETG' === c.material && k in PETG;
		s[k] = slots.flatMap((c) => (petg(c) ? profile.settings[k].map(() => PETG[k]) : profile.settings[k]));
	});
	s.filament_colour = hexes.map((h) => h.toUpperCase());
	s.filament_self_index = hexes.flatMap((_, i) => [String(i + 1), String(i + 1)]);
	if ('H3C' === printer) {
		s.filament_multi_colour = s.filament_colour;
		// "name:values of filament 1,values of filament 2,…"
		s.filament_dev_value_count = s.filament_dev_value_count.map((row) => row + (',' + row.split(':')[1]).repeat(n - 1));
	}
	s.flush_volumes_matrix = hexes.flatMap((a, i) => hexes.map((b, j) => (i === j ? '0' : String(flush(a, b)))));
	s.inherits_group = Array(n + 2).fill('');
	s.different_settings_to_system = [profile.settings.different_settings_to_system[0], ...Array(n + 1).fill('')];
	s.enable_prime_tower = tower ? '1' : '0';
	s.wipe_tower_x = plates.map(() => String(PRINTERS[printer].tower.x));
	s.wipe_tower_y = plates.map(() => String(PRINTERS[printer].tower.y));
	return JSON.stringify(s, null, 4);
}

/** A stacking bin's plates are laid out for the P1S. A bigger plate takes them as they are, moved to its middle. */
const centered = (plates, { w, d }) => plates.map((p) => ({ ...p, at: { ...p.at, at: p.at.at.map(([x, y]) => [x + (w - PRINTERS.P1S.w) / 2, y + (d - PRINTERS.P1S.d) / 2]) } }));

/**
 * o        what model build() returned. A stacking bin brings its own o.plates, laid out by stacking-bin.js
 * order    { title, colors: { part: key }, palette: { key: { hex, name, material } } }
 * profiles { P1S, H3C } p1s-settings.json and h3c-settings.json
 * settings { maxColors, printer } how many spools the printer can load at once, and 'P1S' or 'H3C' when staff picked one
 * Returns { blob, plates: [ { name, colors: [ key ] } ], tower, printer: 'P1S' | 'H3C' }
 */
export async function project(o, order, profiles, { maxColors = 3, printer: picked = '' } = {}) {
	const materials = Object.fromEntries(Object.entries(order.palette).map(([key, c]) => [key, c.material]));
	const planFor = (name) => plan(o, order.colors, Math.min(maxColors, PRINTERS[name].colors), materials, PRINTERS[name]);
	const crowded = (p) => p.colors.length > PRINTERS[printer].colors;
	let printer = PRINTERS[picked] ? picked : 'P1S';
	let plates = o.plates ? centered(o.plates, PRINTERS[printer]) : planFor(printer);
	if (!picked && !o.plates && plates.some((p) => !p.at || crowded(p))) plates = planFor((printer = 'H3C'));
	const lost = plates.find((p) => !p.at);
	if (lost) throw new Error(lost.name + ' does not fit on the ' + printer + ' plate');
	const many = picked && plates.find(crowded);
	if (many) throw new Error(many.name + ' needs ' + many.colors.length + ' colors and the ' + printer + ' loads ' + PRINTERS[printer].colors);
	const keys = [...new Set(plates.flatMap((p) => p.colors))];
	const slot = (key) => keys.indexOf(key) + 1;
	const tower = plates.every((p) => p.at.tower);
	const files = [];
	const cols = Math.ceil(Math.sqrt(plates.length));
	let id = 0;
	let nth = 0;
	let resources = '';
	let items = '';
	let rels = '';
	let config = '';
	let plateXml = '';

	plates.forEach((plate, pi) => {
		const ox = (pi % cols) * PRINTERS[printer].w * STEP;
		const oy = -Math.floor(pi / cols) * PRINTERS[printer].d * STEP;
		let instances = '';
		plate.objects.forEach((obj, oi) => {
			const [px, py] = plate.at.at[oi];
			const { c, h } = obj.box;
			nth++;
			let meshes = '';
			let components = '';
			let parts = '';
			let faces = 0;
			obj.pieces.forEach((piece) => {
				const mid = ++id;
				const g = piece.m.translate(-c[0], -c[1], -c[2]).getMesh();
				const v = [];
				const t = [];
				for (let i = 0; i < g.vertProperties.length; i += g.numProp)
					v.push(`<vertex x="${num(g.vertProperties[i])}" y="${num(g.vertProperties[i + 1])}" z="${num(g.vertProperties[i + 2])}"/>`);
				for (let i = 0; i < g.triVerts.length; i += 3)
					t.push(`<triangle v1="${g.triVerts[i]}" v2="${g.triVerts[i + 1]}" v3="${g.triVerts[i + 2]}"/>`);
				faces += t.length;
				meshes += `  <object id="${mid}" p:UUID="${uuid()}" type="model">\n   <mesh>\n    <vertices>\n${v.join('\n')}\n    </vertices>\n    <triangles>\n${t.join('\n')}\n    </triangles>\n   </mesh>\n  </object>\n`;
				components += `    <component p:path="/3D/Objects/object_${nth}.model" objectid="${mid}" p:UUID="${uuid()}" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>\n`;
				parts += `    <part id="${mid}" subtype="normal_part">\n      <metadata key="name" value="${esc(piece.title)}"/>\n      <metadata key="matrix" value="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1"/>\n      <metadata key="extruder" value="${slot(piece.color)}"/>\n      <mesh_stat face_count="${t.length}" edges_fixed="0" degenerate_facets="0" facets_removed="0" facets_reversed="0" backwards_edges="0"/>\n    </part>\n`;
			});
			const oid = ++id;
			files.push([
				`3D/Objects/object_${nth}.model`,
				`${XML}<model unit="millimeter" xml:lang="en-US" ${NS}>\n <metadata name="BambuStudio:3mfVersion">1</metadata>\n <resources>\n${meshes} </resources>\n <build/>\n</model>\n`,
			]);
			rels += ` <Relationship Target="/3D/Objects/object_${nth}.model" Id="rel-${nth}" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>\n`;
			resources += `  <object id="${oid}" p:UUID="${uuid()}" type="model">\n   <components>\n${components}   </components>\n  </object>\n`;
			items += `  <item objectid="${oid}" p:UUID="${uuid()}" transform="1 0 0 0 1 0 0 0 1 ${num(px + ox)} ${num(py + oy)} ${num(h / 2)}" printable="1"/>\n`;
			const brim = obj.brim ? '    <metadata key="brim_type" value="outer_only"/>\n    <metadata key="brim_width" value="5"/>\n' : '';
			config += `  <object id="${oid}">\n    <metadata key="name" value="${esc(obj.name)}"/>\n${brim}    <metadata key="extruder" value="${slot(obj.pieces[0].color)}"/>\n    <metadata face_count="${faces}"/>\n${parts}  </object>\n`;
			instances += `    <model_instance>\n      <metadata key="object_id" value="${oid}"/>\n      <metadata key="instance_id" value="0"/>\n      <metadata key="identify_id" value="${80 + nth}"/>\n    </model_instance>\n`;
		});
		plateXml += `  <plate>\n    <metadata key="plater_id" value="${pi + 1}"/>\n    <metadata key="plater_name" value="${esc(plate.name)}"/>\n    <metadata key="locked" value="false"/>\n    <metadata key="filament_map_mode" value="Auto For Flush"/>\n${instances}  </plate>\n`;
	});

	const day = new Date().toISOString().slice(0, 10);
	const relsHead = '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n';
	files.unshift(
		[
			'[Content_Types].xml',
			`${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\n <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>\n <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>\n <Default Extension="png" ContentType="image/png"/>\n <Default Extension="gcode" ContentType="text/x.gcode"/>\n</Types>\n`,
		],
		[
			'_rels/.rels',
			`${XML}${relsHead} <Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>\n</Relationships>\n`,
		],
		[
			'3D/3dmodel.model',
			`${XML}<model unit="millimeter" xml:lang="en-US" ${NS}>\n <metadata name="Application">BambuStudio-${APP}</metadata>\n <metadata name="BambuStudio:3mfVersion">1</metadata>\n <metadata name="CreationDate">${day}</metadata>\n <metadata name="Designer">YeffoDesign</metadata>\n <metadata name="ModificationDate">${day}</metadata>\n <metadata name="Title">${esc(order.title)}</metadata>\n <resources>\n${resources} </resources>\n <build p:UUID="${uuid()}">\n${items} </build>\n</model>\n`,
		],
		['3D/_rels/3dmodel.model.rels', `${XML}${relsHead}${rels}</Relationships>\n`]
	);
	files.push(
		['Metadata/model_settings.config', `${XML}<config>\n${config}${plateXml}  <assemble>\n  </assemble>\n</config>\n`],
		['Metadata/project_settings.config', projectSettings(profiles[printer], printer, keys.map((k) => order.palette[k]), tower, plates)],
		[
			'Metadata/slice_info.config',
			`${XML}<config>\n  <header>\n    <header_item key="X-BBL-Client-Type" value="slicer"/>\n    <header_item key="X-BBL-Client-Version" value="${APP}"/>\n  </header>\n</config>\n`,
		]
	);
	return { blob: await zip(files), tower, printer, plates: plates.map((p) => ({ name: p.name, colors: p.colors })), slots: keys };
}

/* ---------- A small zip writer ---------- */

const CRC = Array.from({ length: 256 }, (_, n) => {
	let c = n;
	for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
	return c >>> 0;
});

function crc32(bytes) {
	let c = 0xffffffff;
	for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
}

async function deflate(bytes) {
	if ('undefined' === typeof CompressionStream) return null;
	const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
	return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function zip(files) {
	const out = [];
	const index = [];
	let offset = 0;
	const enc = new TextEncoder();
	for (const [name, text] of files) {
		const path = enc.encode(name);
		const raw = enc.encode(text);
		const small = await deflate(raw);
		const data = small || raw;
		const head = (sig, extra) => {
			const b = new DataView(new ArrayBuffer(extra ? 46 : 30));
			b.setUint32(0, sig, true);
			let p = 4;
			if (extra) b.setUint16((p += 2) - 2, 20, true);
			[20, 0x0800, small ? 8 : 0, 0, 0x21].forEach((v) => b.setUint16((p += 2) - 2, v, true));
			[crc32(raw), data.length, raw.length].forEach((v) => b.setUint32((p += 4) - 4, v, true));
			b.setUint16(p, path.length, true);
			if (extra) b.setUint32(42, offset, true);
			return new Uint8Array(b.buffer);
		};
		index.push(head(0x02014b50, true), path);
		const local = head(0x04034b50, false);
		out.push(local, path, data);
		offset += local.length + path.length + data.length;
	}
	const size = index.reduce((s, b) => s + b.length, 0);
	const end = new DataView(new ArrayBuffer(22));
	end.setUint32(0, 0x06054b50, true);
	end.setUint16(8, files.length, true);
	end.setUint16(10, files.length, true);
	end.setUint32(12, size, true);
	end.setUint32(16, offset, true);
	return new Blob([...out, ...index, new Uint8Array(end.buffer)], { type: 'model/3mf' });
}
