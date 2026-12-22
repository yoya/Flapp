// 表示領域とステージの配置、全画面。期待値は、画面が 1728x1117（1 px が装置の 2 画素）の実機で測った。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Movie } from '../src/player/movie.js';
import { placeStage } from '../src/player/view.js';
import { deviceStroke, tieBreak, upright } from '../src/render/canvas.js';
import { realTrace } from './helpers.js';

const SCREEN = { width: 1728, height: 1117, ratio: 2 };
const round = (line) => line.replace(/\d+\.\d{5,}/g, (n) => String(Number(Number(n).toFixed(3)))); // 実機の行列は単精度
const fixture = (name) => readFileSync(new URL(`fixtures/${name}.swf`, import.meta.url));

test('scaleMode と align ごとの、ステージの配置が実機と一致する', () => {
  const place = (scaleMode, align, region = null) => placeStage({ width: 240, height: 160 }, SCREEN, { scaleMode, align, region });
  assert.deepEqual(place('noScale', ''), { a: 1, d: 1, tx: 744, ty: 478.5 });
  assert.deepEqual(place('noScale', 'TL'), { a: 1, d: 1, tx: 0, ty: 0 });
  assert.deepEqual(place('noScale', 'BR'), { a: 1, d: 1, tx: 1488, ty: 957 });
  assert.deepEqual(place('showAll', ''), { a: 6.98125, d: 6.98125, tx: 26, ty: 0 });
  assert.deepEqual(place('showAll', 'TL'), { a: 6.98125, d: 6.98125, tx: 0, ty: 0 });
  assert.deepEqual(place('noBorder', ''), { a: 7.2, d: 7.2, tx: 0, ty: -17.5 });
  assert.deepEqual(place('noBorder', 'TL'), { a: 7.2, d: 7.2, tx: 0, ty: 0 });
  assert.deepEqual(place('exactFit', ''), { a: 7.2, d: 6.98125, tx: 0, ty: 0 });
  assert.deepEqual(placeStage({ width: 240, height: 160 }, null, { scaleMode: 'noScale', align: 'BR', region: null }), { a: 1, d: 1, tx: 0, ty: 0 });
  // fullScreenSourceRect: 指定した範囲だけを、比率を保って画面いっぱいに収める（実機の細かな値は確かめていない）
  const { a, tx, ty } = place('noScale', 'TL', { x: 20, y: 20, width: 100, height: 50 });
  assert.deepEqual([a, tx, ty], [17.28, -345.6, 126.5 - 20 * 17.28]);
});

for (const name of ['as3x-fullscreen', 'asx-fullscreen']) {
  test(`${name}: 全画面の出入りと scaleMode で、Stage の値とイベントの順序が実機と一致する`, async () => {
    const movie = await Movie.load(fixture(name), { fullscreen: { allowed: () => true, screen: () => SCREEN, enter: () => SCREEN, exit() {} } });
    for (let i = 0; i < 34; i++) movie.advance();
    // 単体のプレイヤーは 'fullScreen' を代入しても 'fullScreenInteractive' になる。ブラウザのプラグインに合わせて、代入した値のままにしている
    const expected = realTrace(readFileSync(new URL(`expected/${name}.trace.txt`, import.meta.url))).map((line) => round(line.replaceAll('fullScreenInteractive', 'fullScreen')));
    assert.deepEqual(movie.traces.map(round), expected);
    assert.deepEqual(movie.warnings, []);
  });
}

test('マウスの位置は、置き方に合わせてステージの座標になる', async () => {
  const movie = await Movie.load(fixture('asx-fullscreen'));
  assert.deepEqual(movie.toStage(10, 20), { x: 200, y: 400 });
  movie.setFullscreen(true, SCREEN);
  assert.deepEqual(movie.toStage(26, 0), { x: 0, y: 0 });
  assert.deepEqual(movie.toStage(26 + 240 * 6.98125, 1117), { x: 4800, y: 3200 });
  movie.setScaleMode('noScale');
  assert.deepEqual(movie.toStage(744, 478.5), { x: 0, y: 0 });
  assert.deepEqual(movie.toStage(0, 0), { x: -14880, y: -9570 });
});

test('全画面が許されなければ、AS3 では SecurityError #2152、AS2 では何も起きない', async () => {
  const fullscreen = { allowed: () => false, screen: () => SCREEN, enter: () => null, exit() {} };
  const as3 = await Movie.load(fixture('as3x-fullscreen'), { fullscreen });
  const as2 = await Movie.load(fixture('asx-fullscreen'), { fullscreen });
  for (let i = 0; i < 34; i++) { as3.advance(); as2.advance(); }
  assert.ok(as3.traces.includes('  error 2152 SecurityError'));
  assert.ok(!as3.traces.some((line) => line.includes('fullScreen true')) && as3.displayState === 'normal');
  assert.ok(!as2.traces.some((line) => line.includes('onFullScreen true')) && as2.displayState === 'normal');
});

test('全画面では、restrictKeys に従って文字のキーが届かない。離したことも、文字の入力も届かない', async () => {
  const seen = async (restrictKeys, enter) => {
    const movie = await Movie.load(fixture('asx-fullscreen'), { fullscreen: { allowed: () => true, screen: () => SCREEN, enter: () => SCREEN, exit() {}, restrictKeys: () => restrictKeys } });
    movie.keyDown(66); // 入る前から押しているキー
    enter(movie);
    const keys = [];
    const { keyEvent } = movie.avm;
    movie.avm.keyEvent = (code, ascii, down) => { keys.push(down ? code : -code); return keyEvent.call(movie.avm, code, ascii, down); };
    movie.keyUp(66);
    for (const [code, ascii] of [[65], [49, 49], [49, 33], [51, 35], [186, 42], [97, 49], [37], [32], [13, 13], [9], [16], [112], [8]]) { movie.keyDown(code, ascii); movie.keyUp(code); }
    return keys;
  };
  const both = (codes) => [-66, ...codes.flatMap((code) => [code, -code])]; // 押したことを伝えたキーは、離したことも伝える
  const all = both([65, 49, 49, 51, 186, 97, 37, 32, 13, 9, 16, 112, 8]);
  const web = both([37, 32, 9, 16]);
  const script = (state) => (m) => m.requestDisplayState(state);
  assert.deepEqual(await seen(false, script('fullScreen')), all);
  assert.deepEqual(await seen(true, script('fullScreen')), web);
  assert.deepEqual(await seen(true, (m) => m.setFullscreen(true, SCREEN)), web); // ページから入ったとき
  assert.deepEqual(await seen('lite', script('fullScreen')), both([49, 51, 186, 97, 37, 32, 13, 9, 16])); // 0〜9・*・# と Enter
  assert.deepEqual(await seen(true, script('fullScreenInteractive')), web); // 許可の前
  assert.deepEqual(await seen(true, (m) => { script('fullScreenInteractive')(m); m.acceptInteractive(); }), all);
  assert.deepEqual(await seen(true, (m) => { script('fullScreen')(m); m.acceptInteractive(); }), web);
  assert.deepEqual(await seen(true, (m) => { script('fullScreen')(m); m.setFullscreen(false); }), all);
});

test('fullScreenInteractive で、利用者が許すと fullScreenInteractiveAccepted が 1 度だけ届く', async () => {
  const movie = await Movie.load(fixture('as3x-fullscreen'), { fullscreen: { allowed: () => true, screen: () => SCREEN, enter: () => SCREEN, exit() {}, restrictKeys: () => true } });
  const { display } = movie.avm2;
  let accepted = 0;
  const { interactiveAccepted } = display;
  display.interactiveAccepted = () => { accepted++; interactiveAccepted(); };
  movie.acceptInteractive();
  movie.requestDisplayState('fullScreenInteractive');
  assert.equal(accepted, 0);
  movie.acceptInteractive();
  movie.requestDisplayState('fullScreenInteractive'); // もう入っている
  movie.acceptInteractive();
  assert.equal(accepted, 1);
  assert.deepEqual(movie.warnings, []);
});

test('fscommand("fullscreen") は、次のフレームで全画面に出入りする', async () => {
  const calls = [];
  const movie = await Movie.load(fixture('asx-fullscreen'), { fullscreen: { allowed: () => true, screen: () => SCREEN, enter: () => { calls.push('enter'); return SCREEN; }, exit: () => calls.push('exit') } });
  const command = (target) => movie.request({ kind: 'getURL', url: 'FSCommand:fullscreen', target, method: '' });
  command('true');
  assert.equal(movie.displayState, 'normal');
  movie.advance();
  assert.equal(movie.displayState, 'fullScreen');
  command('false');
  movie.advance();
  assert.deepEqual([movie.displayState, calls], ['normal', ['enter', 'exit']]);
});

test('ホストが合わせ方を決めると、全画面の間だけ、scaleMode と align より優先する', async () => {
  const movie = await Movie.load(fixture('asx-fullscreen'));
  movie.setScaleMode('noScale');
  movie.align = 'TL';
  movie.setFullscreenFit('showAll');
  assert.deepEqual(movie.view(), { a: 1, d: 1, tx: 0, ty: 0 }); // 全画面でなければ、変わらない
  movie.setFullscreen(true, SCREEN);
  assert.deepEqual(movie.view(), { a: 6.98125, d: 6.98125, tx: 26, ty: 0 }); // 内接
  assert.deepEqual([movie.stageSize(), movie.scaleMode], [{ width: 240, height: 160 }, 'noScale']);
  movie.setFullscreenFit('noBorder'); // 外接
  assert.deepEqual(movie.view(), { a: 7.2, d: 7.2, tx: 0, ty: -17.5 });
  movie.setFullscreenFit('exactFit'); // 比率を無視
  assert.deepEqual(movie.view(), { a: 7.2, d: 6.98125, tx: 0, ty: 0 });
  assert.deepEqual(movie.toStage(1728, 1117), { x: 4800, y: 3200 });
  movie.traces.length = 0;
  movie.setFullscreenFit(null); // スクリプトに任せると、noScale の大きさになって、resize が届く
  assert.deepEqual(movie.view(), { a: 1, d: 1, tx: 0, ty: 0 });
  assert.match(movie.traces.join(), /onResize .* stage=1728x1117/);
  movie.setFullscreenFit('showAll');
  movie.traces.length = 0;
  movie.setFullscreen(false); // 大きさは元のステージのままだったので、抜けても resize は届かない
  assert.match(movie.traces.join(), /onFullScreen .*stage=240x160/);
  assert.doesNotMatch(movie.traces.join(), /onResize/);
});

test('枠の大きさと置き方を渡すと、最初のフレームのスクリプトから見える。全画面でなくても resize が届き、全画面から出ると枠に戻る', async () => {
  const FRAME = { width: 400, height: 300, ratio: 1 };
  const movie = await Movie.load(fixture('asx-fullscreen'), { viewport: FRAME, scaleMode: 'noScale', align: 'tl' });
  assert.match(movie.traces[0] ?? '', /400x300/);
  assert.deepEqual([movie.view(), movie.align], [{ a: 1, d: 1, tx: 0, ty: 0 }, 'LT']);
  movie.setScaleMode('noScale');
  movie.traces.length = 0;
  movie.setViewport({ ...FRAME, width: 500 });
  assert.match(movie.traces.join(), /onResize .*stage=500x300/);
  assert.doesNotMatch(movie.traces.join(), /onFullScreen/);
  movie.setFullscreenFit('noBorder'); // 全画面だけの指定なので、枠では効かない
  assert.deepEqual(movie.view(), { a: 1, d: 1, tx: 0, ty: 0 });
  movie.setFullscreen(true, SCREEN);
  movie.setFullscreen(false);
  assert.deepEqual([movie.displayState, movie.viewport], ['normal', { ...FRAME, width: 500 }]);
  // 枠の合わせ方（fit）は、スクリプトの scaleMode より優先し、全画面では効かない
  movie.setFullscreenFit(null);
  movie.setViewport({ width: 480, height: 480, ratio: 1, fit: 'showAll' });
  assert.deepEqual([movie.view(), movie.stageSize()], [{ a: 2, d: 2, tx: 0, ty: 80 }, { width: 240, height: 160 }]);
  movie.setFullscreen(true, SCREEN);
  assert.equal(movie.view().a, 1);
  movie.setFullscreen(false);
  assert.equal(movie.view().a, 2);
});

test('線の太さ: 大きさを変えた実機と同じ刻みで、装置の画素に合わせる', () => {
  // [倍率を掛けた太さ, 実機の太さ]
  for (const [raw, width] of [[0, 1], [0.7, 1], [1.3, 1], [1.4, 1.5], [2.1, 2], [2.6, 2.5], [2.8, 2.5], [3.25, 3], [3.4, 3.5], [3.9, 4], [5, 5], [6.8, 6.5], [10.4, 10.5], [14.3, 14], [16.9, 17]]) {
    assert.equal(deviceStroke(raw).width, width, String(raw));
  }
  for (const [raw, width] of [[1.4, 1], [2.6, 2], [2.8, 2], [5.2, 5], [15.6, 15]]) assert.equal(deviceStroke(raw, true).width, width, `pixelHinting ${raw}`);
  // 点の寄せ方: 極細線と、ちょうど 1〜3 画素の線だけ
  assert.deepEqual([[0, 20.8], [1, 16], [2, 36.6], [2, 177.3], [3, 57.3]].map(([raw, v]) => deviceStroke(raw).snap(v)), [20.5, 16.5, 37, 177, 57.5]);
  assert.deepEqual([1.3, 2.6, 4, 5].map((raw) => deviceStroke(raw).snap(46.8)), [46.8, 46.8, 46.8, 46.8]);
  assert.deepEqual([deviceStroke(2.6, true).snap(72.8), deviceStroke(5.2, true).snap(150.8)], [73, 150.5]);
});

test('matchPlayer: 端末のフォントの文字欄が、実機で映る向き', () => {
  const at = (a, b, c, d) => upright({ a: a / 10, b: b / 10, c: c / 10, d: d / 10, tx: 0, ty: 0 }); // 2 倍解像度
  assert.deepEqual([at(1, 0, 0, 1), at(1, 0.002, 0, 1), at(1, 0, 0.002, 1), at(2, 0, 0, 0.5)], [true, true, true, true]);
  assert.deepEqual([at(1, 0.0025, 0, 1), at(1, 0, 0.0025, 1), at(-1, 0, 0, 1), at(1, 0, 0, -1), at(-1, 0, 0, -1), at(0, 1, -1, 0)], [false, false, false, false, false, false]);
});

test('旧版の補間なしのビットマップ: 境目の点が倒れる向きは、拡大率の逆数の丸めで決まる', () => {
  const after = [1, 2, 4, 6, 8, 10, 18, 1.25], before = [3, 5, 12, 15, 2.5, 7.5]; // 実機の画面で測った拡大率
  assert.ok(after.every((z) => tieBreak(z, false) < 0) && before.every((z) => tieBreak(z, false) > 0));
  assert.ok(tieBreak(2, true) > 0);
});
