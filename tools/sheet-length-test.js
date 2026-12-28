/*
 * Print sheets never run past "Max sheet length" (label-print.js
 * splitSheets()), and nothing is lost or counted twice when an order is
 * split over several files. node tools/sheet-length-test.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const file = path.join(__dirname, '../yeffoprint-core/assets/admin-app/next/label-print.js');
const context = { window: {}, document: { createElement: () => ({}) }, console };
context.window.window = context.window;
vm.runInNewContext(fs.readFileSync(file, 'utf8'), context);
const P = context.window.YPLabelPrint;

const group = (id) => ({ key: String(id), label: 'Order #' + id + ' · Test', code: 'P' + id + ':WHITEM' });
const item = (key, order, w, h, quantity, extra) => Object.assign({ labelKey: key, group: group(order), width_in: w, height_in: h, shape: 'rectangle', quantity, values: {}, copies: null }, extra);
const range = (n) => Array.from({ length: n }, (_, i) => ({ batch: String(i + 1) }));

const cases = {
  'YP-1323: 3 x 100 at 3.5 x 1.5"': [item('a1', 1, 3.5, 1.5, 100), item('a2', 1, 3.5, 1.5, 100), item('a3', 1, 3.5, 1.5, 100)],
  'one design, 450': [item('b', 2, 3.5, 1.5, 450)],
  'counting batch numbers': [item('c', 3, 3, 2, 170, { copies: range(170) })],
  'many small orders': Array.from({ length: 24 }, (_, i) => item('d' + i, 100 + i, 1.5, 0.75, 10 + i * 5)),
  'mixed sizes': [item('e1', 5, 5, 7.5, 9), item('e2', 6, 1, 0.5, 190), item('e3', 7, 2.36, 0.87, 120)],
  'too big for a panel next to small ones': [item('f1', 8, 9, 6, 12), item('f2', 9, 1.5, 0.75, 180)],
  'taller than the max': [item('g', 10, 6, 40, 3)],
  'small order': [item('h', 11, 1.5, 0.75, 25)],
};

for (const panels of [true, false]) {
  for (const max of [36, 20, 0]) {
    const opts = { sheetWidthIn: 17.75, marginIn: 0.25, gapIn: 3.2 / 25.4, maxLengthIn: max, panels, jobName: 'x' };
    for (const [name, items] of Object.entries(cases)) {
      const what = name + (panels ? ', panels' : ', plain') + ', max ' + max;
      const parts = P.splitSheets(items, 200, opts);
      const numbers = P.sheetNumbers(parts, opts);
      const lengths = [];
      const codes = {};
      parts.forEach((part, j) => {
        const out = P._layout(part, Object.assign({}, opts, { sheetNumbers: numbers[j] }));
        if (max) {
          assert.strictEqual(out.pages.length, 1, what + ': more than one page in a file');
          const tallest = Math.max(...part.map((it) => it.height_in));
          assert(out.length <= Math.max(max, tallest + 1.1) + 1e-6, what + ': ' + out.length + '" long');
        }
        const drawn = out.pages.reduce((a, p) => a + p.draws.length, 0);
        assert.strictEqual(drawn, part.reduce((a, it) => a + it.quantity, 0), what + ': labels drawn');
        lengths.push(out.length.toFixed(1));
        Object.entries(out.counts).forEach(([base, n]) => { codes[base] = (codes[base] || 0) + n; });
      });
      Object.entries(codes).forEach(([base, n]) => {
        assert(numbers.every((x) => !x[base] || x[base].total === n), what + ': sheet numbers of ' + base);
      });
      items.forEach((it) => {
        const mine = parts.flat().filter((p) => p.labelKey === it.labelKey);
        assert.strictEqual(mine.reduce((a, p) => a + p.quantity, 0), it.quantity, what + ': quantity of ' + it.labelKey);
        assert.strictEqual(mine.filter((p) => p.lastPart !== false).length, 1, what + ': ' + it.labelKey + ' finishes once');
        assert(mine[mine.length - 1].lastPart !== false, what + ': ' + it.labelKey + ' finishes last');
        if (it.copies) {
          assert.deepStrictEqual(JSON.stringify(mine.flatMap((p) => p.copies)), JSON.stringify(it.copies), what + ': copies in order');
        }
      });
      if (process.argv.includes('-v')) console.log(what + ': ' + lengths.join(', '));
    }
  }
}
console.log('Sheet length checks passed.');
