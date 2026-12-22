// 図形と線の輪郭（render/outline.js）。Path2D は、呼ばれた命令を記録するもので代える。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fillOutline, strokeOutline } from '../src/render/outline.js';

const M = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
function record(t, make) {
  const saved = globalThis.Path2D;
  t.after(() => { globalThis.Path2D = saved; });
  globalThis.Path2D = class {
    loops = [];
    moveTo(x, y) { this.loops.push([[x, y]]); }
    lineTo(x, y) { this.loops.at(-1).push([x, y]); }
    closePath() {}
  };
  return make().loops;
}
const shape = (...points) => [['M', ...points[0]], ...points.slice(1).map((p) => ['L', ...p]), ['Z']];
const area = (p) => p.reduce((s, [x, y], i) => { const [u, v] = p[(i + 1) % p.length]; return s + (x * v - u * y) / 2; }, 0);
const box = (loops) => { const p = loops.flat(), x = p.map((q) => q[0]), y = p.map((q) => q[1]); return [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)].map((v) => Math.round(v * 4) / 4); }; // 斜めの辺を動かした分は、丸めて除く

test('塗りの輪郭: 縦横の辺は 1/4 画素に丸める', (t) => {
  const loops = record(t, () => fillOutline(shape([1.1, 2.1], [5.4, 2.1], [5.4, 6.9], [1.1, 6.9]), M));
  assert.deepEqual([loops.length, box(loops)], [1, [1, 2, 5.5, 7]]);
});

test('塗りの輪郭: 斜めの辺は、行の上端の位置が行の中央に来るように、横へ動かす。閉じていない形も閉じる', (t) => {
  const triangle = [[0, 0], [8, 8], [0, 8]];
  const loops = record(t, () => fillOutline(shape(...triangle).slice(0, -1), M));
  assert.deepEqual(loops, [[[-0.125, 0], [7.875, 8], [0, 8], [0, 0]]]);
});

test('塗りの輪郭: 寝た辺は、行ごとの階段にする。1 行にも届かない形は消える', (t) => {
  const [loop] = record(t, () => fillOutline(shape([0, 0], [10, 0.5], [0, 0.5]), M));
  assert.deepEqual(loop, [[0, 0], [0, 0.25], [5, 0.25], [5, 0.5], [0, 0.5], [0, 0]]);
  assert.deepEqual(record(t, () => fillOutline(shape([0, 0.1], [10, 0.1], [10, 0.12], [0, 0.12]), M)), []);
});

const plain = { width: 4, snap: (v) => v };
const style = { startCap: 'butt', endCap: 'butt', join: 'miter', miterLimit: 3 };
test('線の輪郭: 端の形と角の形。どの部分も向きが同じ', (t) => {
  const line = [['M', 10, 10], ['L', 20, 10]];
  const of = (path, extra) => { const loops = record(t, () => strokeOutline(path, M, plain, { ...style, ...extra })); assert.ok(loops.every((l) => area(l) > 0)); return box(loops); };
  assert.deepEqual(of(line, {}), [10, 8, 20, 12]);
  assert.deepEqual(of(line, { startCap: 'square' }), [8, 8, 20, 12]);
  assert.deepEqual(of(line, { endCap: 'round' }), [10, 8, 22, 12]);
  const corner = [['M', 10, 10], ['L', 20, 10], ['L', 20, 20]];
  for (const join of ['miter', 'round', 'bevel']) assert.deepEqual(of(corner, { join }), [10, 8, 22, 20], join);
  const total = (join) => record(t, () => strokeOutline(corner, M, plain, { ...style, join })).slice(2).reduce((s, l) => s + area(l), 0);
  assert.ok(total('bevel') < total('round') && total('round') < total('miter'));
  assert.equal(total('miter'), 4);
  assert.equal(record(t, () => strokeOutline(corner, M, plain, { ...style, miterLimit: 1 })).length, 3); // 尖りの上限を超えると、斜めに切る
});

test('線の輪郭: 細い線の寄せは、縦横の辺だけに効く。点だけの線は、丸い端のときだけ描く', (t) => {
  const thin = { width: 1, snap: (v) => Math.floor(v) + 0.5 };
  assert.deepEqual(box(record(t, () => strokeOutline([['M', 1, 5.25], ['L', 9, 5.25]], M, thin, style))), [1, 5, 9, 6]);
  const [slanted] = record(t, () => strokeOutline([['M', 0, 0], ['L', 8, 8]], M, thin, style));
  assert.ok(Math.abs(slanted.reduce((s, p) => s + p[1], 0) / slanted.length - 4) < 0.3);
  const dot = [['M', 5, 5], ['L', 5, 5]];
  assert.deepEqual(record(t, () => strokeOutline(dot, M, plain, style)), []);
  assert.deepEqual(box(record(t, () => strokeOutline(dot, M, plain, { ...style, startCap: 'round', endCap: 'round' }))), [3, 3, 7, 7]);
});

test('線の輪郭: 滑らかな曲線は、1 本の帯になる', (t) => {
  const loops = record(t, () => strokeOutline([['M', 0, 0], ['Q', 50, 0, 100, 50]], M, plain, { ...style, join: 'round' }));
  assert.equal(loops.length, 1);
});
