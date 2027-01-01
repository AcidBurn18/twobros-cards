// Checks a build before release. No packages needed: node scripts/check.mjs [v1.4.0]
// With a tag, it also checks that the tag, the version and a dated changelog entry agree.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url)), tag = process.argv[2];
const read = f => readFileSync(join(root, f), 'utf8');
const problems = [], need = (ok, text) => ok || problems.push(text);

execFileSync(process.execPath, ['--check', join(root, 'dist/twobros-cards.js')], { stdio: 'inherit' });
const js = read('dist/twobros-cards.js'), readme = read('README.md'), log = read('CHANGELOG.md');
const version = js.match(/const VERSION = '(\d+\.\d+\.\d+)'/)?.[1];
need(version, 'no VERSION in dist/twobros-cards.js');
need(readme.includes(`twobros-cards.js?v=${version}`), `README: the "by hand" URL does not say ?v=${version}`);
const entry = log.match(/^## \[(.+?)\] - (.+)$/m);
need(entry?.[1] === version, `CHANGELOG: the newest entry is ${entry?.[1]}, expected ${version}`);
for (const [, id] of js.matchAll(/\['(twobros-[a-z-]+)', [A-Z]/g)) need(readme.includes(`custom:${id}`) && read('examples/cards.yaml').includes(`custom:${id}`), `${id} is missing in the README or examples`);
if (tag) {
  need(tag === `v${version}`, `tag ${tag} does not match version ${version}`);
  need(/^\d{4}-\d\d-\d\d$/.test(entry?.[2] || ''), 'CHANGELOG: the entry still has no release date');
}

const chrome = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(p => p && existsSync(p));
if (!chrome) problems.push('Chrome not found: set CHROME, or open test/test.html in a browser');
else {
  const html = execFileSync(chrome, ['--headless', '--disable-gpu', '--no-first-run', `--user-data-dir=${mkdtempSync(join(tmpdir(), 'twobros-'))}`, '--virtual-time-budget=60000', '--dump-dom', new URL('../test/test.html', import.meta.url).href], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 120000 });
  const out = html.match(/<pre id="out"[^>]*>([\s\S]*?)<\/pre>/)?.[1].replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&') || 'no output';
  console.log(out);
  need(out.includes('ALL TESTS PASSED'), 'browser tests failed');
}
if (problems.length) { console.error('\nNot ready:\n- ' + problems.join('\n- ')); process.exit(1); }
console.log(`\nReady: ${version}${tag ? '' : ` (${entry[2]})`}`);
