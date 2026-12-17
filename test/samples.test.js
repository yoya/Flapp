// 再生ページ（web/index.html）のサンプル選択。web/samples/ の一覧と SWF が揃い、読めることを確認する。
// サンプルは、テスト用 SWF のコピーか、tools/mksamples.js が作ったもの。元とずれていないことも見る。
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Movie } from '../src/player/movie.js';
import { samples } from '../tools/mksamples.js';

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
  test(`サンプル ${file}: 元の SWF と同じで、警告なしで読んで進められる`, async () => {
    const original = new URL(`../test/fixtures/${file}`, import.meta.url);
    const bytes = readFileSync(new URL(file, dir));
    // テスト用 SWF のコピーか、tools/mksamples.js の出力のどちらか（どちらでもなければ失敗）。
    const expected = existsSync(original) ? new Uint8Array(readFileSync(original)) : samples[file.replace(/\.swf$/, '')];
    assert.ok(expected, 'test/fixtures にも tools/mksamples.js にも元が無い');
    assert.deepEqual(new Uint8Array(bytes), expected, 'node tools/mksamples.js で作り直す');
    const movie = await Movie.load(bytes, { now: () => 0 });
    movie.advance();
    assert.deepEqual(movie.warnings, []);
  });
}
