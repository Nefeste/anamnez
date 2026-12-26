// Проверка двух реальных экспортов 1.1.17. Не меняет файлы и не
// принимает произвольную разницу в метаданных. Сначала сверяем обе
// записанные суммы, затем контекст единственного байта и обе версии HTML.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const manifest = version => Buffer.from(JSON.stringify(JSON.stringify({
  slug: 'anamnez', scheme: 'anamnez', version, orientation: 'portrait',
})).slice(2, -2));

export function verifyExports(root, recorded, assessed, app) {
  const { reviewed, clean, otherFiles, byteOffset, bytes, changedBytes } = recorded;
  assert.equal(reviewed.sha256, assessed);
  assert.equal(reviewed.manifestVersion, '1.1.16');
  assert.equal(clean.manifestVersion, '1.1.17');
  assert.equal(app.version, clean.manifestVersion);
  assert.equal(changedBytes, 1);
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  const cleanBuild = digest(html) === clean.html;
  const [current, other] = cleanBuild ? [clean, reviewed] : [reviewed, clean];
  assert.equal(digest(html), current.html, 'неизвестная HTML-страница');
  for (const ref of [current, other]) assert.match(ref.script, /^_expo\/static\/js\/web\/index-[a-f0-9]{32}\.js$/);
  assert.equal(html.split(current.script).length, 2);
  assert.equal(digest(html.replace(current.script, other.script)), other.html);

  const script = readFileSync(join(root, current.script));
  assert.equal(script.length, bytes);
  assert.equal(digest(script), current.sha256, 'неизвестный файл JavaScript');
  const from = manifest(current.manifestVersion);
  const to = manifest(other.manifestVersion);
  const begin = script.indexOf(from);
  assert(begin > 0 && begin === script.lastIndexOf(from));
  assert(script.subarray(begin - 128, begin).includes('get manifest(){return'));
  assert.equal(from.length, to.length);
  assert.deepEqual([...from.keys()].filter(i => from[i] !== to[i]), [byteOffset - begin]);
  // Контрольная сумма второго файла выводится только с заменой одного
  // байта в строке версии. Исходный пакет остаётся нетронутым.
  const alternate = createHash('sha256').update(script.subarray(0, byteOffset))
    .update(to.subarray(byteOffset - begin, byteOffset - begin + 1)).update(script.subarray(byteOffset + 1));
  assert.equal(alternate.digest('hex'), other.sha256);
  const files = readdirSync(root, { recursive: true }).filter(f => statSync(join(root, f)).isFile());
  assert.deepEqual(files.sort(), [...Object.keys(otherFiles), current.script, 'index.html'].sort());
  for (const [file, sha] of Object.entries(otherFiles)) {
    assert.equal(digest(readFileSync(join(root, file))), sha, file);
  }
}
