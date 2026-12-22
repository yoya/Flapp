// 表示領域とステージの配置、全画面。期待値は、画面が 1728x1117（1 px が装置の 2 画素）の実機で測った。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Movie } from '../src/player/movie.js';
import { placeStage } from '../src/player/view.js';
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

test('スクリプトが fullScreen で入ったとき、restrictKeys が偽なら文字のキーが届き、真なら届かない。ページから入ったときと fullScreenInteractive は届く', async () => {
  const seen = async (enter, restrictKeys) => {
    const movie = await Movie.load(fixture('asx-fullscreen'), { fullscreen: { allowed: () => true, screen: () => SCREEN, enter: () => SCREEN, exit() {}, restrictKeys: () => restrictKeys } });
    enter(movie);
    const keys = [];
    const { keyEvent } = movie.avm;
    movie.avm.keyEvent = function (code, ...rest) { keys.push(code); return keyEvent.call(this, code, ...rest); };
    for (const code of [65, 49, 37, 32, 13, 9, 112, 96, 189]) movie.keyDown(code);
    return keys;
  };
  const all = [65, 49, 37, 32, 13, 9, 112, 96, 189];
  const limited = [37, 32, 13, 9, 112];
  assert.deepEqual(await seen((m) => m.requestDisplayState('fullScreen'), false), all);
  assert.deepEqual(await seen((m) => m.requestDisplayState('fullScreen'), true), limited);
  assert.deepEqual(await seen((m) => m.requestDisplayState('fullScreenInteractive'), true), all);
  assert.deepEqual(await seen((m) => m.setFullscreen(true, SCREEN), true), all);
  assert.deepEqual(await seen((m) => { m.requestDisplayState('fullScreen'); m.setFullscreen(false); }, true), all);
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
