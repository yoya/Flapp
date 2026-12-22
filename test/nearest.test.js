// 補間しないビットマップの、画素ごとの色の引き方（render/nearest.js。パターンの補間なしの指定を無視する Safari で使う）
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sampleNearest } from '../src/render/nearest.js';

const image = { data: Uint32Array.of(1, 2, 3, 4), width: 2, height: 2 }; // 1 2 / 3 4
const rows = (out, w) => Array.from({ length: out.length / w }, (_, j) => [...out.subarray(j * w, (j + 1) * w)].join(''));

test('拡大: 画素の中心で色を引く。範囲の外は、縁の画素の色か、繰り返し', () => {
  const to = { a: 0.5, b: 0, c: 0, d: 0.5, e: 0, f: 0 }; // 2 倍に拡大
  const box = { x: -1, y: 0, width: 6, height: 5 };
  assert.deepEqual(rows(sampleNearest(image, to, box, false), 6), ['111222', '111222', '333444', '333444', '333444']);
  assert.deepEqual(rows(sampleNearest(image, to, box, true), 6), ['211221', '211221', '433443', '433443', '211221']);
});

test('回転・裏返し: 回転があるときも同じ決まりで引く', () => {
  const box = { x: 0, y: 0, width: 2, height: 2 };
  assert.deepEqual(rows(sampleNearest(image, { a: -1, b: 0, c: 0, d: 1, e: 2, f: 0 }, box, false), 2), ['21', '43']);
  assert.deepEqual(rows(sampleNearest(image, { a: 0, b: -1, c: 1, d: 0, e: 0, f: 2 }, box, false), 2), ['31', '42']); // 90 度
  // 回転を別々に求める道と、画素ごとに求める道が、同じ結果になる
  const to = { a: 0.37, b: 0, c: 0, d: 0.61, e: 0.2, f: -0.7 }, wide = { x: 3, y: 5, width: 9, height: 7 };
  for (const repeat of [false, true]) assert.deepEqual(sampleNearest(image, to, wide, repeat), sampleNearest(image, { ...to, b: 1e-15 }, wide, repeat));
});
