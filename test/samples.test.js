// 再生ページ（web/index.html）のサンプル選択。web/samples/ の一覧と SWF が揃い、読めることを確認する。
// サンプルは、テスト用 SWF（tools/mkfixtures.js などが作ったもの）のコピーなので、元とずれていないことも見る。
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Movie } from '../src/player/movie.js';

const dir = new URL('../web/samples/', import.meta.url);
const list = JSON.parse(readFileSync(new URL('samples.json', dir), 'utf8'));

test('サンプルの一覧: どの項目も file・title・note があり、重複せず、一覧に無い SWF も置いていない', () => {
  assert.ok(list.length > 0);
  for (const s of list) {
    for (const key of ['file', 'title', 'note']) assert.equal(typeof s[key], 'string', `${s.file}: ${key}`);
    assert.match(s.file, /^[\w-]+\.swf$/);
  }
  assert.equal(new Set(list.map((s) => s.file)).size, list.length, 'file の重複');
  assert.equal(new Set(list.map((s) => s.title)).size, list.length, 'title の重複');
  assert.deepEqual(readdirSync(dir).filter((f) => f.endsWith('.swf')).sort(), list.map((s) => s.file).sort());
});

for (const { file } of list) {
  test(`サンプル ${file}: テスト用 SWF と同じで、警告なしで読んで進められる`, async () => {
    const original = new URL(`../test/fixtures/${file}`, import.meta.url);
    assert.ok(existsSync(original), 'test/fixtures に元のファイルが無い');
    const bytes = readFileSync(new URL(file, dir));
    assert.deepEqual(new Uint8Array(bytes), new Uint8Array(readFileSync(original)));
    const movie = await Movie.load(bytes, { now: () => 0 });
    movie.advance();
    assert.deepEqual(movie.warnings, []);
  });
}
