// Offline checks for the custom site. Run from any directory with Node 20+.
const { spawnSync } = require('node:child_process');
const { readFileSync, existsSync } = require('node:fs');
const { join } = require('node:path');
process.chdir(join(__dirname, '..'));
// Homebrew versioned PHP is keg-only. Prefer the caller's PHP if available.
if (spawnSync('php', ['-v']).error?.code === 'ENOENT') {
  for (const dir of ['/opt/homebrew/opt/php@8.3/bin', '/usr/local/opt/php@8.3/bin']) {
    if (existsSync(join(dir, 'php'))) {
      process.env.PATH = dir + ':' + process.env.PATH;
      break;
    }
  }
}
const roots = ['yeffoprint', 'yeffoprint-core'];
const list = spawnSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...roots], {encoding:'utf8'});
if (list.status !== 0) throw list.error || Error(list.stderr);
const files = list.stdout.split('\0').filter(f => f && existsSync(f));
let errors = 0;
const hasPHP = spawnSync('php', ['-v']).status === 0;
function check(cmd, args) {
  const result = spawnSync(cmd, args, {stdio:'inherit'});
  if (result.error) console.error(result.error.message);
  if (result.status !== 0) {
    console.error('Failed', cmd, ...args);
    errors++;
  }
}
check('git', ['diff', '--check']);
check('git', ['diff', '--cached', '--check']);
for (const ext of ['json', 'js', 'php']) {
  const group = files.filter(f => f.endsWith('.' + ext));
  if (!group.length) throw Error('Missing site files for ' + ext);
  if (ext === 'php' && !hasPHP) {
    console.warn('SKIPPED PHP lint for', group.length, 'files. Install PHP CLI to complete coverage.');
    if (process.argv.includes('--require-php')) errors++;
    continue;
  }
  console.log('Checking', group.length, ext, 'files');
  for (const f of group) {
    if (ext === 'json') {
      try { JSON.parse(readFileSync(f, 'utf8')); }
      catch (e) { console.error(f, e.message); errors++; }
    } else if (ext === 'js') check(process.execPath, ['--check', f]);
    else {
      // WC_DateTime::date() formats local time but labels it +00:00, so
      // browsers read it 7-8 hours early ("paid 8h ago" on a new order).
      const src = readFileSync(f, 'utf8');
      if (/->date\(\s*(?:'c'|"c"|DATE_ATOM|DATE_ISO8601|'U')\s*\)/.test(src)) {
        console.error(f, "uses WC_DateTime->date() for an ISO/Unix time; use ->format( 'c' ) or ->getTimestamp()");
        errors++;
      }
      const lint = spawnSync('php', ['-l', f], {encoding:'utf8'});
      if (lint.status !== 0 || lint.stderr || !lint.stdout.startsWith('No syntax errors')) {
        console.error(f, lint.error || lint.stderr, lint.stdout);
        errors++;
      }
    }
  }
}
if (hasPHP) check('php', ['tools/cart-pricing-test.php']);
if (hasPHP) check('php', ['tools/restock-test.php']);
if (hasPHP) check('php', ['tools/gallery-sort-test.php']);
if (hasPHP) check('php', ['tools/template-change-test.php']);
if (hasPHP) check('php', ['tools/vial-strength-test.php']);
if (hasPHP) check('php', ['tools/phone-number-test.php']);
if (hasPHP) check('php', ['tools/yeffovault-test.php']);
if (hasPHP) check('php', ['tools/stacking-bins-test.php']);
if (hasPHP) check('php', ['tools/scan-stand-test.php']);
if (hasPHP) check('php', ['tools/print-kit-test.php']);
if (hasPHP) check('php', ['tools/print-parcel-test.php']);
if (hasPHP) check('php', ['tools/print-materials-test.php']);
if (hasPHP) check('php', ['tools/filament-test.php']);
if (hasPHP) check('php', ['tools/decal-print-width-test.php']);
check(process.execPath, ['tools/sheet-length-test.js']);
for (const suite of ['barcode', 'cycle', 'import']) {
  const result = spawnSync(process.execPath, ['tools/tracker-' + suite + '-test.js'], {encoding:'utf8'});
  process.stdout.write(result.stdout || '');
  process.stderr.write(result.stderr || '');
  if (result.status !== 0 || (hasPHP && result.stdout.includes('skipped the PHP check'))) {
    console.error('Failed tracker suite:', suite, result.error || '');
    errors++;
  }
}
console.log('Failures in executed checks:', errors);
process.exitCode = errors ? 1 : 0;
