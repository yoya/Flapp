// 埋め込み（web/flapp.js）の、信用する SWF の通信と保存の決まり。ブラウザの代わりに、必要なものだけを用意して確かめる。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseSWF } from '../src/swf/parse.js';

globalThis.HTMLElement ??= class {};
globalThis.customElements ??= { define() {} };
const { trustedHttp, trustedStorage } = await import('../web/flapp.js');

const setup = () => {
  const log = { fetched: [], assigned: [], opened: [], traces: [] };
  globalThis.location = { href: 'https://page.example/index.html', assign: (u) => log.assigned.push(u) };
  globalThis.window = { open: (u, w) => log.opened.push([u, w]) };
  globalThis.fetch = async (url, init) => { log.fetched.push({ url: String(url), init }); return { ok: true, arrayBuffer: async () => new ArrayBuffer(3) }; };
  return log;
};

test('読み込み: 許されたオリジンだけ、実機が許さないヘッダを除き、credentials を渡す', async () => {
  const log = setup();
  const { network } = trustedHttp('https://swf.example/a.swf', (s) => log.traces.push(s), { origins: ['https://swf.example'], credentials: 'omit' });
  assert.ok(await network.load({ url: 'data.txt', method: 'GET', data: null, contentType: null, headers: { 'X-Custom': '1', Cookie: 'a=1', Referer: 'x', 'Sec-Fetch-Mode': 'cors' } }));
  assert.equal(log.fetched[0].url, 'https://swf.example/data.txt');
  assert.deepEqual(log.fetched[0].init.headers, { 'X-Custom': '1' });
  assert.equal(log.fetched[0].init.credentials, 'omit');
  assert.equal(await network.load({ url: 'https://other.example/x', method: 'GET' }), null);
  assert.equal(await network.load({ url: 'javascript:alert(1)', method: 'GET' }), null);
  assert.equal(log.fetched.length, 1);
});

test('allow-networking: internal は読み込みだけ、none はどちらもしない', async () => {
  const log = setup();
  const internal = trustedHttp('https://swf.example/a.swf', (s) => log.traces.push(s), { networking: 'internal', navigation: 'always' });
  internal.network.navigate({ url: 'https://swf.example/next', target: '', method: '' });
  assert.deepEqual(log.assigned, []);
  assert.ok(await internal.network.load({ url: 'x', method: 'GET' }));
  const none = trustedHttp('https://swf.example/a.swf', (s) => log.traces.push(s), { networking: 'none' });
  assert.equal(await none.network.load({ url: 'x', method: 'GET' }), null);
  assert.equal(await none.media('v.flv'), null);
});

test('このページの移動は、利用者の操作の直後だけ（新しいタブは、ブラウザの決まりに任せる）', () => {
  const log = setup();
  let last = -Infinity;
  const { network } = trustedHttp('https://swf.example/a.swf', (s) => log.traces.push(s), { lastInput: () => last });
  network.navigate({ url: 'https://swf.example/next', target: '_self', method: '' });
  assert.deepEqual(log.assigned, []);
  last = performance.now();
  network.navigate({ url: 'https://swf.example/next', target: '_top', method: '' });
  assert.deepEqual(log.assigned, ['https://swf.example/next']);
  network.navigate({ url: 'https://swf.example/w', target: 'win', method: '' });
  assert.deepEqual(log.opened, [['https://swf.example/w', 'win']]);
});

test('保存: SWF ごとの総量の上限（100KB）を超えると、保存できない', () => {
  const store = new Map();
  globalThis.localStorage = {
    get length() { return store.size; }, key: (i) => [...store.keys()][i] ?? null,
    getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k),
  };
  const s = trustedStorage('movie', 100);
  assert.equal(s.save('a', 'x'.repeat(60)), true);
  assert.equal(s.save('b', 'x'.repeat(50)), false); // 60 + 50 > 100
  assert.equal(s.save('a', 'x'.repeat(90)), true); // 同じ名前の書き直しは、前の分を数えない
  assert.equal(s.load('a').length, 90);
  assert.equal(trustedStorage('other', 100).save('b', 'x'.repeat(50)), true); // ほかの SWF とは別
});

test('redirect: 読み込みの宛先を localhost の /x/<元のホスト>/<パス> に切り替える。元の宛先への許可は、切り替えの前に従う', async () => {
  const log = setup();
  const { network } = trustedHttp('https://swf.example/a.swf', (s) => log.traces.push(s), { origins: ['https://swf.example'], redirect: 'http://127.0.0.1:18124' });
  assert.ok(await network.load({ url: 'data.txt?k=1', method: 'GET' }));
  assert.equal(log.fetched[0].url, 'http://127.0.0.1:18124/x/swf.example/data.txt?k=1');
  assert.equal(await network.load({ url: 'https://other.example/x', method: 'GET' }), null); // 許されない元の宛先は、切り替えても送らない
  assert.equal(log.fetched.length, 1);
});

test('redirect: 切り替え先が localhost でなければ、何も送らない', async () => {
  for (const bad of ['https://evil.example', 'http://192.168.0.5:18124', 'not a url']) {
    const log = setup();
    const { network, media } = trustedHttp('https://swf.example/a.swf', (s) => log.traces.push(s), { redirect: bad });
    assert.equal(await network.load({ url: 'data.txt', method: 'GET' }), null, bad);
    assert.equal(await media('movie.flv'), null, bad);
    assert.equal(log.fetched.length, 0, bad);
  }
});

test('redirect: 移動は、ページを動かさず、同じメソッドと中身を切り替え先へ送る', async () => {
  const log = setup();
  const { network } = trustedHttp('https://swf.example/a.swf', (s) => log.traces.push(s), { redirect: 'http://localhost:18124' });
  network.navigate({ url: 'https://example.com/form', target: '_blank', method: 'POST', data: 'score=12&user=yo%20ya' });
  network.navigate({ url: 'http://example.com/page', target: '_self', method: 'GET', data: 'form=a%20b&count=3' });
  assert.deepEqual(log.assigned, []); // ページは動かない
  assert.deepEqual(log.opened, []); // 新しいタブも開かない
  assert.equal(log.fetched[0].url, 'http://localhost:18124/x/example.com/form');
  assert.equal(log.fetched[0].init.method, 'POST');
  assert.equal(log.fetched[0].init.body, 'score=12&user=yo+ya'); // フォームと同じ符号化（URLSearchParams）
  assert.equal(log.fetched[0].init.mode, 'no-cors');
  assert.equal(log.fetched[1].url, 'http://localhost:18124/x/example.com/page?form=a+b&count=3');
  assert.equal(log.fetched[1].init.method, undefined);
});

test('redirect: networking が none なら、切り替えても何も送らない', async () => {
  const log = setup();
  const { network } = trustedHttp('https://swf.example/a.swf', (s) => log.traces.push(s), { networking: 'none', redirect: 'http://127.0.0.1:18124' });
  network.navigate({ url: 'https://example.com/form', target: '_blank', method: 'GET', data: '' });
  assert.equal(await network.load({ url: 'data.txt' }), null);
  assert.equal(log.fetched.length, 0);
});

// --- 入力（attachInput）。ブラウザの要素の代わりに、イベントを受けるだけの物を使う ---
const { attachInput } = await import('../web/flapp.js');
const inputSetup = () => {
  const log = [];
  const element = () => Object.assign(new EventTarget(), {
    style: {}, setAttribute() {}, after() {}, offsetLeft: 0, offsetTop: 0,
    focus() { log.push('focus'); }, blur() { log.push('blur'); },
  });
  globalThis.document = { createElement: element };
  const movie = {
    focus: null,
    textInput: (t) => log.push(`text ${t}`), keyDown: (code, ascii) => log.push(`down ${code} ${ascii}`), keyUp: (code) => log.push(`up ${code}`),
  };
  const canvas = element();
  const area = attachInput(canvas, () => movie);
  const fire = (target, type, props = {}) => { const e = Object.assign(new Event(type, { cancelable: true }), props); target.dispatchEvent(e); return e; };
  return { log, movie, canvas, area, fire };
};

test('タッチ: 入力フィールドを選んだときだけ、キーボードを出す（textarea へ移す）。マウスでは、いつも移す', () => {
  const { log, movie, canvas, fire } = inputSetup();
  fire(canvas, 'pointerdown', { pointerType: 'touch' });
  fire(canvas, 'click');
  assert.deepEqual(log, ['blur']); // 入力フィールドでない所のタップ: キーボードを出さない
  log.length = 0;
  movie.focus = { type: 'input' };
  fire(canvas, 'pointerdown', { pointerType: 'touch' });
  fire(canvas, 'click');
  assert.deepEqual(log, ['focus']);
  log.length = 0;
  movie.focus = { type: 'dynamic' }; // 選べるだけのテキスト
  fire(canvas, 'pointerdown', { pointerType: 'touch' });
  fire(canvas, 'click');
  assert.deepEqual(log, ['blur']);
  log.length = 0;
  movie.focus = null;
  fire(canvas, 'pointerdown', { pointerType: 'mouse' });
  fire(canvas, 'click');
  assert.deepEqual(log, ['focus']);
});

test('画面のキーボード: beforeinput の文字・削除・改行を、ムービーへ伝える。変換中のものは伝えない', () => {
  const { log, area, fire } = inputSetup();
  assert.equal(fire(area, 'beforeinput', { inputType: 'insertText', data: 'あ' }).defaultPrevented, true);
  fire(area, 'beforeinput', { inputType: 'deleteContentBackward' });
  fire(area, 'beforeinput', { inputType: 'insertLineBreak' });
  assert.deepEqual(log, ['text あ', 'down 8 0', 'up 8', 'down 13 13', 'up 13']);
  log.length = 0;
  assert.equal(fire(area, 'beforeinput', { inputType: 'insertCompositionText', data: 'か', isComposing: true }).defaultPrevented, false);
  assert.equal(fire(area, 'beforeinput', { inputType: 'insertFromPaste', data: 'x' }).defaultPrevented, false); // 貼り付けは paste のイベントで受ける
  assert.deepEqual(log, []);
});

// --- <flapp-player>。ブラウザの代わりに、描いても何も起きない canvas と、手で進めるタイマーを使う ---
const { FlappPlayer } = await import('../web/flapp.js');
const settle = () => new Promise((resolve) => { setImmediate(() => setTimeout(resolve, 20)); });
const PROGRESS = readFileSync(new URL('fixtures/as-streamprogress.swf', import.meta.url));

// 要素を 1 つ作る。fetch は、requests に { url, signal, give, close } を積んで、give したバイト列を本文として返す。
async function playerSetup(t, headers = {}) {
  const saved = Object.fromEntries(['document', 'window', 'location', 'fetch', 'AudioContext', 'OffscreenCanvas', 'addEventListener', 'getComputedStyle'].map((k) => [k, globalThis[k]]));
  t.after(() => Object.assign(globalThis, saved));
  const anything = () => new Proxy(() => {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => 0 : key === 'then' ? undefined : anything()), apply: () => anything(), set: () => true });
  let canvas = null;
  const elements = [];
  const element = (name) => {
    const made = Object.assign(new EventTarget(), { style: {}, setAttribute() {}, append() {}, after() {}, focus() {}, blur() {}, getContext: anything, getBoundingClientRect: () => ({ left: 0, top: 0 }), clientLeft: 0, clientTop: 0, clientWidth: 240 });
    if (name === 'canvas') canvas ??= made;
    elements.push(made);
    return made;
  };
  globalThis.document = { createElement: element, querySelectorAll: () => [] };
  globalThis.window = new EventTarget();
  globalThis.addEventListener = () => {};
  globalThis.getComputedStyle = () => ({ paddingLeft: '0px', paddingRight: '0px', paddingTop: '0px', paddingBottom: '0px' });
  globalThis.location = new URL('https://page.example/index.html');
  globalThis.AudioContext = class { state = 'running'; createAnalyser() { return { connect() {} }; } };
  globalThis.OffscreenCanvas = class { getContext() { return anything(); } };
  const requests = [];
  globalThis.fetch = async (url, { signal } = {}) => {
    let body;
    const stream = new ReadableStream({ start: (c) => { body = c; } });
    signal?.addEventListener('abort', () => body.error(signal.reason));
    requests.push({ url: String(url), signal, give: (b) => body.enqueue(new Uint8Array(b)), close: () => body.close() });
    return new Response(stream, { headers });
  };
  const events = [];
  const attributes = new Map();
  // 要素の土台（HTMLElement）は、このファイルの先頭で空のクラスにしてあるので、使う分だけを足す。
  const target = new EventTarget();
  const base = {
    isConnected: true, matches: () => false, getClientRects: () => [{}], attachShadow: () => ({ append() {} }),
    addEventListener: (...args) => target.addEventListener(...args),
    dispatchEvent: (e) => { events.push([e.type, e.detail]); return target.dispatchEvent(e); },
    hasAttribute: (name) => attributes.has(name), getAttribute: (name) => attributes.get(name) ?? null,
    setAttribute(name, value) { const old = attributes.get(name) ?? null; attributes.set(name, value); if (FlappPlayer.observedAttributes.includes(name)) this.attributeChangedCallback(name, old, value); },
  };
  const before = Object.getOwnPropertyDescriptors(HTMLElement.prototype);
  Object.assign(HTMLElement.prototype, base);
  t.after(() => { for (const key of Object.keys(base)) if (before[key]) Object.defineProperty(HTMLElement.prototype, key, before[key]); else delete HTMLElement.prototype[key]; });
  const el = new FlappPlayer();
  t.after(() => el.stop());
  // 要素自身に届いたイベントとして扱う（target が要素になるようにする）
  const fire = (type) => { const e = new Event(type); Object.defineProperty(e, 'target', { value: el }); target.dispatchEvent(e); };
  return { el, canvas, elements, fire, requests, events, of: (type) => events.filter(([k]) => k === type) };
}
const firstFrame = (await parseSWF(PROGRESS)).tags.find((tag) => tag.code === 1).offset + 2;

test('<flapp-player streaming>: 全部届く前に再生を始めて、残りを届いた分から足す', async (t) => {
  const { el, requests, of } = await playerSetup(t, { 'Content-Length': String(PROGRESS.length) });
  el.setAttribute('streaming', '');
  el.setAttribute('src', 'movie.swf');
  await settle();
  assert.equal(requests[0].url, 'https://page.example/movie.swf');
  assert.equal(of('loaded').length, 0);
  requests[0].give(PROGRESS.subarray(0, firstFrame));
  await settle();
  assert.equal(of('loaded').length, 1);
  const { movie } = el;
  assert.deepEqual([movie.loading, movie.loadedSize, movie.fileSize], [true, firstFrame, PROGRESS.length]);
  requests[0].give(PROGRESS.subarray(firstFrame));
  requests[0].close();
  await movie.received;
  movie.advance();
  assert.deepEqual([movie.loading, movie.loadedSize], [false, PROGRESS.length]);
  assert.equal(of('error').length, 0);
});

test('<flapp-player>: streaming が無ければ、全部届いてから再生を始める', async (t) => {
  const { el, requests, of } = await playerSetup(t);
  el.setAttribute('src', 'movie.swf');
  await settle();
  requests[0].give(PROGRESS.subarray(0, firstFrame));
  await settle();
  assert.deepEqual([el.movie, of('loaded').length, requests[0].signal], [null, 0, undefined]);
  requests[0].give(PROGRESS.subarray(firstFrame));
  requests[0].close();
  await settle();
  assert.deepEqual([of('loaded').length, el.movie.loading], [1, false]);
});

test('<flapp-player streaming>: 止めるか読み直すと、受け取りも止める。止めたことは、エラーにしない', async (t) => {
  const { el, requests, of } = await playerSetup(t);
  el.setAttribute('streaming', '');
  el.setAttribute('src', 'a.swf');
  await settle();
  el.stop(); // 最初のフレームが届く前
  await settle();
  assert.deepEqual([requests[0].signal.aborted, el.movie], [true, null]);
  el.setAttribute('src', 'b.swf');
  await settle();
  requests[1].give(PROGRESS.subarray(0, firstFrame));
  await settle();
  const first = el.movie;
  assert.ok(first);
  el.setAttribute('trust', ''); // 属性を変えると、取り直す
  await settle();
  assert.deepEqual(requests.map((r) => r.url.split('/').pop()), ['a.swf', 'b.swf', 'b.swf']);
  requests[2].give(PROGRESS);
  requests[2].close();
  await settle();
  assert.equal(requests[1].signal.aborted, true);
  assert.ok(el.movie && el.movie !== first);
  el.stop();
  assert.equal(of('error').length, 0);
});

test('<flapp-player streaming>: HTTP の圧縮があれば、Content-Length を SWF の大きさとして使わない', async (t) => {
  const { el, requests } = await playerSetup(t, { 'Content-Length': '100', 'Content-Encoding': 'gzip' });
  el.setAttribute('streaming', '');
  el.setAttribute('src', 'movie.swf');
  await settle();
  requests[0].give(PROGRESS.subarray(0, firstFrame));
  await settle();
  assert.equal(el.movie.fileSize, 0);
});

test('<flapp-player streaming>: SWF でなければ、error のイベント', async (t) => {
  const { el, requests, of } = await playerSetup(t);
  el.setAttribute('streaming', '');
  el.setAttribute('src', 'movie.swf');
  await settle();
  requests[0].give(Buffer.from('<!doctype html><p>not found</p>'));
  requests[0].close();
  await settle();
  assert.deepEqual([of('error').length, of('loaded').length, el.movie], [1, 0, null]);
});

// 全画面の API を持つブラウザ（native が真）か、持たないもの（iPhone など）を用意する。
async function fullscreenSetup(t, native) {
  const all = await playerSetup(t);
  const { el, requests } = all;
  const state = { full: false, answer: null };
  Object.assign(window, { screen: { width: 1000, height: 600 }, devicePixelRatio: 2 });
  Object.defineProperties(el, { clientWidth: { value: 990 }, clientHeight: { value: 590 } });
  el.matches = () => state.full;
  el.removeAttribute = () => {};
  document.exitFullscreen = async () => { state.full = false; state.change(); };
  if (native) el.requestFullscreen = () => new Promise((resolve, reject) => { state.answer = (ok) => { if (ok) { state.full = true; state.change(); resolve(); } else reject(new Error('no')); }; });
  state.change = () => all.fire('fullscreenchange');
  el.setAttribute('src', 'movie.swf');
  await settle();
  requests[0].give(PROGRESS);
  requests[0].close();
  await settle();
  return { ...all, state, press: () => all.fire('pointerdown') };
}

test('全画面: 許可の属性が無ければ、スクリプトは入れない。あっても、利用者の操作の直後だけ', async (t) => {
  const { el, press } = await fullscreenSetup(t, true);
  const { movie } = el;
  press();
  assert.deepEqual([movie.fullscreen.allowed(), movie.requestDisplayState('fullScreen')], [false, false]);
  el.setAttribute('allowfullscreen', 'true');
  assert.deepEqual([movie.fullscreen.allowedInteractive(), movie.requestDisplayState('fullScreenInteractive')], [false, false]); // interactive は、別に許す
  el.setAttribute('allowfullscreeninteractive', 'True');
  assert.deepEqual([movie.fullscreen.allowedInteractive(), movie.requestDisplayState('fullScreenInteractive')], [true, true]);
  el.exitFullscreen();
  for (const value of ['', 'false', '1']) { // Flash のタグと同じく、"true" だけが許す
    el.setAttribute('allowfullscreen', value);
    press();
    assert.deepEqual([movie.fullscreen.allowed(), movie.fullscreen.allowedInteractive(), movie.requestDisplayState('fullScreen')], [false, false, false]);
  }
  el.setAttribute('allowfullscreen', 'TRUE');
  const { now } = performance;
  t.after(() => { performance.now = now; });
  performance.now = () => now.call(performance) + 5000;
  assert.equal(movie.requestDisplayState('fullScreen'), false); // 操作から時間がたった
  press();
  assert.equal(movie.requestDisplayState('fullScreen'), true);
  el.exitFullscreen(); // 待っている要求を取り消す
});

test('全画面: スクリプトから入ると、実際の大きさが決まってから伝え直し、断られると元に戻す', async (t) => {
  const { el, press, state, of } = await fullscreenSetup(t, true);
  const { movie } = el;
  el.setAttribute('allowfullscreen', 'true');
  press();
  movie.requestDisplayState('fullScreen');
  assert.deepEqual([movie.displayState, movie.viewport.width], ['fullScreen', 1000]); // まだ画面の大きさ
  state.answer(true);
  await settle();
  assert.deepEqual([movie.displayState, movie.viewport.width, of('fullscreen')], ['fullScreen', 990, [['fullscreen', true]]]);
  document.exitFullscreen(); // 利用者が Esc で抜けた
  await settle();
  assert.deepEqual([movie.displayState, movie.viewport, of('fullscreen').length], ['normal', null, 2]);
  press();
  movie.requestDisplayState('fullScreen');
  state.answer(false);
  await settle();
  assert.deepEqual([movie.displayState, movie.viewport, of('warning').length], ['normal', null, 1]);
  press();
  movie.requestDisplayState('fullScreen');
  movie.requestDisplayState('normal'); // 入るのを待つ間に取り消した
  state.answer(true);
  await settle();
  assert.deepEqual([state.full, movie.displayState], [false, 'normal']);
});

test('全画面: API が無ければ、ページの表示領域いっぱいに広げる。ページの側からは、属性が無くても入れる', async (t) => {
  const { el, of } = await fullscreenSetup(t, false);
  const { movie } = el;
  el.enterFullscreen();
  assert.deepEqual([movie.displayState, movie.viewport.width, el.hasAttribute('fills-window')], ['fullScreen', 990, true]);
  el.exitFullscreen();
  assert.deepEqual([movie.displayState, movie.viewport, of('fullscreen')], ['normal', null, [['fullscreen', true], ['fullscreen', false]]]);
});

test('全画面の合わせ方: fullscreen-fit は、読み直さずにその場で効く。知らない値なら、SWF に任せる', async (t) => {
  const { el, requests } = await fullscreenSetup(t, false);
  const { movie } = el;
  el.setAttribute('fullscreen-fit', 'cover');
  el.enterFullscreen();
  assert.equal(movie.fullscreenFit, 'noBorder');
  el.setAttribute('fullscreen-fit', 'fill');
  assert.equal(movie.fullscreenFit, 'exactFit');
  el.setAttribute('fullscreen-fit', 'contain');
  assert.equal(movie.fullscreenFit, 'showAll');
  el.setAttribute('fullscreen-fit', 'xx');
  assert.equal(movie.fullscreenFit, null);
  assert.deepEqual([el.movie === movie, requests.length], [true, 1]);
  el.exitFullscreen();
});

test('全画面: 利用者が抜けた直後は、スクリプトがすぐに入り直せない', async (t) => {
  const { el, press } = await fullscreenSetup(t, false);
  const { movie } = el;
  el.setAttribute('allowfullscreen', 'true');
  press();
  assert.equal(movie.requestDisplayState('fullScreen'), true);
  press(); // 閉じるボタンを押した
  el.exitFullscreen();
  assert.equal(movie.requestDisplayState('fullScreen'), false);
  press();
  assert.equal(movie.requestDisplayState('fullScreen'), true);
  el.exitFullscreen();
});

test('マウス: 絵の上で押したときだけ、離したことを伝える', async (t) => {
  const { el, canvas } = await fullscreenSetup(t, false);
  const log = [];
  el.movie.mouseDown = () => log.push('down');
  el.movie.mouseUp = () => log.push('up');
  const fire = (target, type) => target.dispatchEvent(Object.assign(new Event(type), { isPrimary: true, clientX: 1, clientY: 1 }));
  fire(window, 'pointerup'); // ページのほかの所で押して離した
  fire(canvas, 'pointerdown');
  fire(window, 'pointerup');
  fire(window, 'pointerup');
  assert.deepEqual(log, ['down', 'up']);
});

test('<flapp-player>: 止めると、鳴っている音も止める。信用しない SWF の要求は、送り方と宛先も trace で知らせる', async (t) => {
  const { el, of } = await fullscreenSetup(t, false);
  const { movie } = el;
  let stopped = 0;
  movie.sounds.stop = () => { stopped++; };
  movie.request({ kind: 'navigate', url: 'https://a.example/', target: '_blank', method: 'POST' });
  movie.request({ kind: 'play', url: 'a.flv' });
  assert.deepEqual(of('trace').slice(-2).map(([, text]) => text), [
    '[navigate POST] https://a.example/ → _blank（信用していないので、開きも読みもしません）',
    '[play] a.flv（同じサーバにあれば読みます）',
  ]);
  el.stop();
  assert.deepEqual([stopped, el.movie], [1, null]);
});

test('fullScreenInteractive: 「許可」をマウスかタッチで押すまでは、文字のキーが届かない', async (t) => {
  const { el, elements, press } = await fullscreenSetup(t, false);
  const { movie } = el;
  const ask = elements.find((e) => e.className === 'ask'), allow = elements.find((e) => e.className === 'allow');
  const click = (detail) => { const e = new Event('click'); Object.defineProperty(e, 'detail', { value: detail }); allow.dispatchEvent(e); };
  let accepted = 0;
  const accept = movie.acceptInteractive;
  movie.acceptInteractive = () => { accepted++; accept.call(movie); };
  el.setAttribute('allowfullscreen', 'true');
  el.setAttribute('allowfullscreeninteractive', 'true');
  press();
  assert.equal(ask.className, 'ask');
  movie.requestDisplayState('fullScreenInteractive');
  assert.equal(ask.className, 'ask shown');
  click(1); // 出た直後は、連打の続きかもしれないので効かない
  const { now } = performance;
  t.after(() => { performance.now = now; });
  performance.now = () => now.call(performance) + 600;
  click(0); // キーで押した
  assert.deepEqual([accepted, ask.className], [0, 'ask shown']);
  click(1);
  assert.deepEqual([accepted, ask.className], [1, 'ask']);
  el.exitFullscreen();
  press();
  movie.requestDisplayState('fullScreenInteractive'); // 入り直すと、また確かめる
  assert.equal(ask.className, 'ask shown');
  el.exitFullscreen();
  assert.equal(ask.className, 'ask');
});

// 最初のフレームで FSCommand2("FullScreen", value) を呼んで、結果を trace する SWF
const liteMovie = (value) => {
  const str = (s) => [0x96, s.length + 2, 0, 0, ...Buffer.from(s), 0];
  const actions = [...str(value), ...str('FullScreen'), ...str('2'), 0x2d, 0x26, 0];
  const tag = (code, body) => [(code << 6 | body.length) & 0xff, code >> 2, ...body];
  const body = [0, 0, 12, 1, 0, ...tag(12, actions), ...tag(1, []), ...tag(0, [])]; // 大きさ 0、12 fps、1 フレーム
  const length = 8 + body.length;
  return new Uint8Array([0x46, 0x57, 0x53, 4, length & 0xff, length >> 8, 0, 0, ...body]);
};

test('flash-lite: FSCommand2 の FullScreen は、次の操作で全画面にする。利用者が抜けたら、もう従わない', async (t) => {
  const { el, fire, of } = await fullscreenSetup(t, false);
  el.setAttribute('allowfullscreen', 'true');
  el.setAttribute('flash-lite', '');
  await el.load(liteMovie('true'));
  assert.deepEqual([of('trace').at(-1)[1], el.movie.displayState, el.movie.fullscreen.restrictKeys()], ['0', 'normal', 'lite']);
  fire('pointerdown');
  assert.equal(el.movie.displayState, 'normal'); // 押しただけでは、ブラウザが許さないことがある
  fire('pointerup');
  assert.equal(el.movie.displayState, 'fullScreen');
  el.exitFullscreen();
  const again = () => el.movie.avm.fscommand2('fullscreen', ['1'], {});
  assert.equal(again(), -1);
  fire('pointerdown'); fire('pointerup');
  assert.equal(el.movie.displayState, 'normal');
  await el.load(liteMovie('true')); // 読み直せば、また従う
  assert.equal(el.movie.avm.fscommand2('FullScreen', ['false'], {}), 0); // 待つのをやめる
  fire('pointerdown'); fire('pointerup');
  assert.equal(el.movie.displayState, 'normal');
  assert.equal(again(), 0); // 操作の直後なら、すぐに入る
  assert.equal(el.movie.displayState, 'fullScreen');
  assert.equal(el.movie.avm.fscommand2('FullScreen', ['false'], {}), 0);
  assert.equal(el.movie.displayState, 'normal');
});

test('flash-lite: 許していないか、ページが処理した FullScreen には、手を出さない', async (t) => {
  const { el, fire, of } = await fullscreenSetup(t, false);
  el.setAttribute('flash-lite', '');
  await el.load(liteMovie('true'));
  assert.equal(of('trace').at(-1)[1], '-1');
  el.setAttribute('allowfullscreen', 'true');
  let handle = (e) => { e.detail.result = 7; };
  el.addEventListener('fscommand2', (e) => handle(e));
  const run = async () => { await el.load(liteMovie('true')); fire('pointerdown'); fire('pointerup'); return [of('trace').at(-1)[1], el.movie.displayState]; };
  assert.deepEqual(await run(), ['7', 'normal']);
  handle = (e) => e.preventDefault();
  assert.deepEqual(await run(), ['-1', 'normal']);
});

// ページが決めた枠の大きさ。probe（createElement('div') の 1 つ目）の高さが、決まった高さを表す。
function frameOf(el, elements, first) {
  const box = { width: first?.width ?? 0, height: first?.height ?? 0 };
  const probe = elements.find((e) => e.className === 'probe');
  Object.defineProperty(probe, 'offsetHeight', { get: () => box.height, configurable: true });
  Object.defineProperties(el, { clientWidth: { get: () => box.width, configurable: true }, clientHeight: { get: () => box.height, configurable: true } });
  return (width, height) => { Object.assign(box, { width, height }); window.dispatchEvent(new Event('resize')); };
}
async function framed(t, attributes, first) {
  const all = await playerSetup(t);
  const resize = frameOf(all.el, all.elements, first);
  for (const [name, value] of Object.entries(attributes)) all.el.setAttribute(name, value);
  all.el.setAttribute('src', 'movie.swf');
  await settle();
  all.requests[0].give(readFileSync(new URL('fixtures/asx-fullscreen.swf', import.meta.url)));
  all.requests[0].close();
  await settle();
  return { ...all, resize };
}

test('枠: ページが縦と横を決めると、scale と salign に従って置く。全画面にはならない', async (t) => {
  const { el, canvas, resize } = await framed(t, { scale: 'NoScale', salign: 'tl' }, { width: 400, height: 300 });
  const { movie } = el;
  assert.deepEqual([movie.stageSize(), movie.scaleMode, movie.align, movie.displayState], [{ width: 400, height: 300 }, 'noScale', 'LT', 'normal']);
  assert.deepEqual([canvas.style.position, canvas.style.width, canvas.style.height], ['absolute', '400px', '300px']);
  movie.traces.length = 0;
  resize(500, 300);
  assert.deepEqual(movie.stageSize(), { width: 500, height: 300 });
  resize(0, 0); // 大きさの指定が無くなった
  assert.deepEqual([movie.viewport, movie.stageSize(), canvas.style.position], [null, { width: 240, height: 160 }, '']);
});

test('枠: 片方しか決まっていなければ、ステージの大きさのまま。知らない scale は showAll', async (t) => {
  const { el, canvas } = await framed(t, { scale: 'xx' }, { width: 400, height: 0 });
  assert.deepEqual([el.movie.viewport, el.movie.scaleMode, canvas.style.position], [null, 'showAll', '']);
});

test('枠の合わせ方: box-fit は、読み直さずにその場で効き、SWF の scaleMode より優先する', async (t) => {
  const { el, requests } = await framed(t, { scale: 'noscale', 'box-fit': 'cover' }, { width: 480, height: 480 });
  const { movie } = el;
  assert.deepEqual([movie.view().a, movie.stageSize()], [3, { width: 240, height: 160 }]);
  el.setAttribute('box-fit', 'contain');
  assert.deepEqual(movie.view(), { a: 2, d: 2, tx: 0, ty: 80 });
  el.setAttribute('box-fit', 'xx'); // SWF に任せる
  assert.deepEqual([movie.view().a, movie.stageSize()], [1, { width: 480, height: 480 }]);
  assert.deepEqual([el.movie === movie, requests.length, movie.displayState], [true, 1, 'normal']);
});

test('ページの幅に収めて縮むときは、見える大きさの細かさで描く', async (t) => {
  let shown = '120px';
  const { el, canvas, resize } = await framed(t, {}, { width: 0, height: 0 });
  globalThis.getComputedStyle = () => ({ paddingLeft: '0px', paddingRight: '0px', paddingTop: '0px', paddingBottom: '0px', width: shown });
  const size = () => { resize(0, 0); return [canvas.width, canvas.height, canvas.style.width]; };
  assert.deepEqual(size(), [120, 80, '240px']);
  shown = '60px';
  assert.deepEqual(size(), [60, 40, '240px']);
  shown = 'auto'; // 表示されていない
  assert.deepEqual(size(), [240, 160, '240px']);
  assert.equal(el.movie.stageSize().width, 240); // スクリプトから見える大きさは変わらない
});

test('枠: 全画面から出ると、枠の大きさに戻る。隠れている間は、大きさを変えない', async (t) => {
  const { el, resize } = await framed(t, {}, { width: 400, height: 300 });
  const { movie } = el;
  el.removeAttribute = () => {};
  Object.assign(window, { screen: { width: 1000, height: 600 } });
  el.enterFullscreen();
  assert.equal(movie.displayState, 'fullScreen');
  el.exitFullscreen();
  assert.deepEqual([movie.displayState, movie.viewport.width, movie.viewport.height], ['normal', 400, 300]);
  el.getClientRects = () => [];
  resize(0, 0);
  assert.equal(movie.viewport.width, 400);
});
