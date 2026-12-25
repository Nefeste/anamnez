// Сверка исходных отзывов. По умолчанию проверяется серия до PR #247.
// node tools/e2e/verify-evidence.mjs [--dec25] --check [--build]
// Для нового отчёта вывести результат без --check в отдельный файл, сверить и перенести в evidence.json.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { verifyExports } from './verify-exports.mjs';
import { fileURLToPath } from 'node:url';

const game = fileURLToPath(new URL('../../', import.meta.url));
const docs = join(game, 'docs/reports/critic');
const resumedCycle = process.argv.includes('--dec25');
const prefix = resumedCycle ? 'dec25-c' : 'sound-c';
const seriesRoot = resumedCycle ? join(docs, 'dec25') : join(game, 'docs/reports/1.1.16');
const sessions = readdirSync(docs).filter(k => k.startsWith(prefix) && /^[1-9]\d*$/.test(k.slice(prefix.length)))
  .sort((a, b) => Number(a.slice(prefix.length)) - Number(b.slice(prefix.length)));
assert(sessions.length > 0);
const hash = data => createHash('sha256').update(data).digest('hex');
// Старые баллы не переносим и одну сборку не оцениваем повторно.
const past = resumedCycle ? JSON.parse(readFileSync(join(game, 'docs/reports/1.1.16/evidence.json'), 'utf8')) : [];
const builds = new Set(past.map(row => row.js));
const priorPackage = JSON.parse(readFileSync(join(game, 'docs/reports/1.1.16/build.json'), 'utf8'));
const results = sessions.map((name, index) => {
  assert.equal(name, prefix + (index + 1));
  const folder = join(docs, name);
  const photos = join(game, 'docs/specs/img', name);
  const data = JSON.parse(readFileSync(join(folder, 'evidence.json'), 'utf8'));
  assert(!builds.has(data.js), 'повторно оценена та же сборка');
  assert.match(data.js, /^[a-f0-9]{64}$/);
  builds.add(data.js);
  assert.match(data.date, /^\d{4}-\d{2}-\d{2}$/);
  const position = past.length + index + 2;
  assert.equal(data.series, 4 + Math.floor(position / 3));
  assert.equal(data.stage, 1 + position % 3);
  if (resumedCycle && !index) {
    assert.equal(data.js, priorPackage.web);
    assert.equal(data.version, priorPackage.version);
  }
  const version = resumedCycle ? data.version : '1.1.16';
  assert.match(version, /^\d+\.\d+\.\d+$/);
  const report = data.date + '-' + version + '-s' + data.series + '-r' + data.stage + '.md';
  const text = readFileSync(join(docs, report), 'utf8').replaceAll('\r\n', '\n');
  const header = '</details>\n\n---\n\n';
  const begin = text.indexOf(header);
  const end = text.indexOf('\n\n---\n\n## Ответ разработчика', begin + header.length);
  assert(begin >= 0 && end > begin, report);
  const raw = text.slice(begin + header.length, end);
  assert.equal(hash(raw), data.reportSha256, report);
  assert(text.includes(data.js));
  const ids = Object.keys(data.files);
  assert.deepEqual([...ids].sort(), Object.keys(data.shots).sort());
  assert(ids.length > 0 && ids.includes('P0'));
  const actions = readFileSync(join(folder, 'actions.log'));
  const recorded = [...actions.toString('utf8').matchAll(/^\d+ (P\d+) saved$/gm)].map(m => m[1]);
  const ordered = ids.filter(s => /^P\d+$/.test(s));
  assert.deepEqual(ordered, ['P0', ...recorded], name + ' · пропущен шаг');
  ordered.forEach((key, i) => assert.equal(key, 'P' + i));
  const unique = new Set();
  for (const [key, file] of Object.entries(data.files)) {
    assert.match(key, /^P\d+[abcd]?$/);
    assert.match(file, /^P\d+[abcd]?$/);
    assert(text.includes('[' + key + '](../../specs/img/' + name + '/' + file + '.png)'), key);
    const png = readFileSync(join(photos, file + '.png'));
    assert.equal(hash(png), data.shots[key], name + '/' + key);
    unique.add(file);
  }
  const resumed = {};
  for (const f of readdirSync(photos).filter(f => f.endsWith('.png'))) {
    if (unique.has(f.slice(0, -4))) continue;
    assert.match(f, /^replay\d+\.png$/);
    assert(text.includes('](../../specs/img/' + name + '/' + f + ')'));
    resumed[f] = hash(readFileSync(join(photos, f)));
  }
  for (const key of raw.match(/\bP\d+[abcd]?\b/g) ?? []) assert(data.files[key], key);
  const audio = new Map();
  let until = 0;
  for (const clip of data.audio) {
    assert(data.files[clip.frame] && !audio.has(clip.frame));
    assert(clip.end >= clip.start && clip.start === until);
    until = clip.end;
    audio.set(clip.frame, clip.sha256);
  }
  const wavs = readdirSync(folder).filter(f => f.endsWith('.wav'));
  for (const f of wavs) {
    assert.match(f, /^P\d+\.wav$/);
    assert.equal(hash(readFileSync(join(folder, f))), audio.get(f.slice(0, -4)), name + '/' + f);
    assert(text.includes('(' + name + '/' + f + ')'));
  }
  const playback = readFileSync(join(folder, 'playback.mp3'));
  assert(wavs.length > 0 && playback.length > 0 && until > 0);
  return {
    report, js: data.js, actions: recorded.length, index: hash(readFileSync(join(folder, 'evidence.json'))), raw: data.reportSha256, frames: ids.length, unique: unique.size, resumed,
    clips: audio.size, seconds: until, wavs: wavs.length, mp3: hash(playback),
    commands: hash(actions), events: data.errors.length,
  };
});
if (process.argv.includes('--build')) {
  const output = join(game, 'dist-web/_expo/static/js/web');
  const files = readdirSync(output).filter(s => /^index-.*\.js$/.test(s));
  assert.equal(files.length, 1);
  // У промежуточной версии после #247 отпечаток отличался от последнего
  // оценённого пакета. В новой серии отдельно сверяем чистый экспорт.
  const build = JSON.parse(readFileSync(join(seriesRoot, 'build.json'), 'utf8'));
  if (resumedCycle) {
    const app = JSON.parse(readFileSync(join(game, 'app.json'), 'utf8')).expo;
    assert.equal(build.version, app.version);
    assert.equal(build.versionCode, app.android.versionCode);
    assert(results.at(-1).report.includes('-' + build.version + '-s'));
    assert.equal(build.web, build.lastAssessed);
    assert.equal(build.base, priorPackage.base);
    assert.deepEqual(build.films, priorPackage.films);
    const pair = JSON.parse(readFileSync(join(seriesRoot, 'exports.json'), 'utf8'));
    verifyExports(join(game, 'dist-web'), pair, build.lastAssessed, app);
  } else {
    assert.equal(hash(readFileSync(join(output, files[0]))), build.web);
  }
  assert.equal(build.lastAssessed, results.at(-1).js);
  for (const [name, sha] of Object.entries(build.films)) {
    assert.match(name, /^v1-[0-9a-f]{8}\.png$/);
    assert.equal(hash(readFileSync(join(game, 'dist-web/briefing', name))), sha);
  }
  const assets = join(game, 'dist-web/assets');
  const audio = readdirSync(assets, { recursive: true }).filter(f => /\.(mp3|wav)$/.test(f));
  const exported = new Set(audio.map(f => hash(readFileSync(join(assets, f)))));
  const expected = JSON.parse(readFileSync(join(game, 'tools/audio/outputs.json'), 'utf8'));
  assert.equal(audio.length, Object.keys(expected).length);
  for (const [name, sha] of Object.entries(expected)) {
    assert.match(name, /^[a-z0-9-]+\.(mp3|wav)$/);
    assert.equal(hash(readFileSync(join(game, 'assets/audio', name))), sha, name);
    assert(exported.has(sha), 'запись отсутствует в экспорте ' + name);
  }
}
if (process.argv.includes('--check')) {
  const ref = join(seriesRoot, 'evidence.json');
  assert.deepEqual(results, JSON.parse(readFileSync(ref, 'utf8')), 'отличие от записанного результата');
}
console.log(JSON.stringify(results, null, 2));
