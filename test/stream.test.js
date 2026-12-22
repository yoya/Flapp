// SWF を届いた分ずつ読む readSWF（src/swf/stream.js）のテスト。結果が、一括で読む parseSWF と同じになることを確かめる。
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { constants, createDeflate, deflateSync } from 'node:zlib';
import { Movie } from '../src/player/movie.js';
import { parseSWF } from '../src/swf/parse.js';
import { SWFError } from '../src/swf/reader.js';
import { readSWF } from '../src/swf/stream.js';
import { End, ShowFrame, fixtures, swf, tag, u16, u32 } from '../tools/mkfixtures.js';
import { realTrace } from './helpers.js';

const dir = new URL('fixtures/', import.meta.url);
const files = [
  ...readdirSync(dir).filter((f) => f.endsWith('.swf')).map((f) => [f, new Uint8Array(readFileSync(new URL(f, dir)))]),
  ...Object.entries(fixtures),
];

// size() バイトずつに切る。
function* cut(bytes, size) {
  for (let at = 0; at < bytes.length;) {
    const n = size();
    yield bytes.slice(at, at + n);
    at += n;
  }
}

// 読み終わるまで読んで、parseSWF と同じ形にまとめる。
async function readAll(source, options) {
  const out = { tags: [], warnings: [] };
  for await (const part of readSWF(source, options)) {
    const { type, tags, warnings, ...rest } = part;
    out.warnings.push(...warnings);
    if (type === 'header') Object.assign(out, rest);
    else if (type === 'tags') out.tags.push(...tags);
    else out.end = rest;
  }
  return out;
}

const plainBody = (tags) => tags.map((t) => ({ ...t, body: Buffer.from(t.body).toString('hex'), ...(t.tags ? { tags: plainBody(t.tags) } : {}) }));

async function same(bytes, size, label) {
  const whole = await parseSWF(bytes);
  const { end, tags, warnings, ...header } = await readAll(cut(bytes, size));
  const { tags: wholeTags, warnings: wholeWarnings, fileSize, ...wholeHeader } = whole;
  assert.deepEqual(header, wholeHeader, label);
  assert.deepEqual(plainBody(tags), plainBody(wholeTags), label);
  assert.deepEqual(warnings.sort(), wholeWarnings.sort(), label); // 見つかる順は違ってよい
  assert.equal(end.received, fileSize, label);
  assert.equal(end.error, null, label);
}

// 決まった種から作る乱数（失敗を再現できるように）。
function random(seed) {
  let s = seed;
  return () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) / 0x1000000; };
}

test('全部の SWF が、どこで切って渡しても、一括で読んだときと同じになる', async () => {
  const rnd = random(1);
  for (const [name, bytes] of files) {
    await same(bytes, () => bytes.length, `${name}（1 つ）`);
    await same(bytes, () => 1 + Math.floor(rnd() * (rnd() < 0.5 ? 10 : bytes.length / 3)), `${name}（乱数）`);
    if (bytes.length < 3000) await same(bytes, () => 1, `${name}（1 バイトずつ）`);
  }
});

test('壊れたタグ列でも、一括で読んだときと同じ範囲と警告になる', async () => {
  const long = (length, ...rest) => [...u16((9 << 6) | 0x3f), ...u32(length), ...rest];
  const setLength = (bytes, length) => { const copy = bytes.slice(); new DataView(copy.buffer).setUint32(4, length, true); return copy; };
  const make = (...tags) => swf({ version: 8, tags });
  for (const [label, bytes] of [
    ['長さが残りを超える', make(tag(1), long(1000, 1, 2, 3))],
    ['長さ 0xFFFFFFFF', make(long(0xffffffff))],
    ['End が無い', make(tag(1))],
    ['長いタグヘッダの途中', make([...u16((9 << 6) | 0x3f), 1, 2])],
    ['End の後ろにデータ', make(End(), ShowFrame())],
    ['短すぎる DefineSprite', make(tag(39, [1, 0]), End())],
    ['FileLength より短い', fixtures['trace-hello'].subarray(0, 30)],
    ['FileLength より後ろに余り', Uint8Array.from([...fixtures['trace-hello'], 1, 2, 3])],
    ['展開すると FileLength を超える', setLength(fixtures['cws-hello'], 28)],
  ]) {
    for (const n of [1, 3, 1000]) await same(bytes, () => n, `${label}（${n} バイトずつ）`);
  }
});

test('ヘッダが不正なら SWFError', async () => {
  const good = fixtures['trace-hello'];
  const patched = (i, v) => { const c = good.slice(); c[i] = v; return c; };
  for (const bytes of [good.subarray(0, 0), good.subarray(0, 7), good.subarray(0, 12), patched(0, 0x58), patched(2, 0x58), patched(4, 7), fixtures['cws-hello'].subarray(0, 12)]) {
    await assert.rejects(readAll(cut(bytes, () => 5)), SWFError);
  }
  await assert.rejects(readAll([good], { maxLength: 48 }), /exceeds the limit/);
});

// 1 フレームずつの SWF（無圧縮か、フレームの境目までが必ず出力される zlib）を、フレームごとに切ったもの。
async function framesOf(zlib) {
  const frames = [[...tag(9, [1, 2, 3]), ...ShowFrame()], [...tag(77, new Array(300).fill(7)), ...ShowFrame()], [...ShowFrame(), ...End()]];
  const bytes = swf({ version: 8, frames: 3, tags: frames });
  const ends = [21 + 5 + 2 - 1, 0, 0]; // 先頭（8 バイトと、RECT から後ろの 12 バイト）と 1 フレーム目
  ends[1] = ends[0] + 306 + 2;
  ends[2] = bytes.length;
  const parts = ends.map((end, i) => bytes.slice(i ? ends[i - 1] : 0, end));
  if (!zlib) return parts;
  const z = createDeflate();
  const out = [];
  z.on('data', (d) => out.push(d));
  const result = [];
  for (const [i, part] of parts.entries()) {
    await new Promise((resolve) => { z.write(i ? part : part.subarray(8), () => z.flush(constants.Z_SYNC_FLUSH, resolve)); });
    result.push(Uint8Array.from(Buffer.concat(out.splice(0))));
  }
  result[0] = Uint8Array.from([0x43, ...parts[0].subarray(1, 8), ...result[0]]);
  await new Promise((resolve) => { z.on('end', resolve); z.end(); });
  result[2] = Uint8Array.from(Buffer.concat([result[2], ...out]));
  return result;
}

for (const zlib of [false, true]) {
  const kind = zlib ? 'zlib' : '無圧縮';
  test(`${kind}: 届いた分のタグは、続きを待たずに返る`, async () => {
    const parts = await framesOf(zlib);
    let give;
    const source = new ReadableStream({ start: (c) => { give = c; } });
    const events = readSWF(source);
    // n 個目の ShowFrame が出るまで読む。続きはまだ渡していないので、待ってしまえばテストが終わらない。
    const seen = [];
    let shown = 0, last;
    const until = async (n) => { while (shown < n) { last = (await events.next()).value; seen.push(...(last.tags ?? [])); shown = seen.filter((t) => t.code === 1).length; } };
    let sent = 0;
    for (const [i, part] of parts.entries()) {
      sent += part.length;
      give.enqueue(part);
      await until(i + 1);
      assert.equal(last.received, sent);
    }
    give.close();
    for (;;) { const { value } = await events.next(); if (value.type === 'end') { last = value; break; } }
    assert.equal(last.complete, true);
    assert.deepEqual(last.warnings, []);
  });

  test(`${kind}: 途中で切れたら、届いた分を返して、最後に理由を知らせる`, async () => {
    const parts = await framesOf(zlib);
    async function* broken() { yield parts[0]; yield parts[1]; throw new TypeError('network error'); }
    const got = await readAll(broken());
    assert.deepEqual(got.tags.map((t) => t.code), [9, 1, 77, 1]);
    assert.equal(got.end.complete, false);
    assert.equal(got.end.error.message, 'network error');
    assert.ok(!got.warnings.some((w) => /damaged/.test(w)));
    // ヘッダより前なら、理由をそのまま投げる。
    async function* early() { yield parts[0].subarray(0, 5); throw new TypeError('network error'); }
    await assert.rejects(readAll(early()), /network error/);
  });

  test(`${kind}: 途中でやめると、受信も止まる`, async () => {
    const parts = await framesOf(zlib);
    let cancelled = false;
    const source = new ReadableStream({ start: (c) => c.enqueue(parts[0]), cancel: () => { cancelled = true; } });
    for await (const part of readSWF(source)) if (part.type === 'tags') break;
    assert.equal(cancelled, true);
  });
}

test('zlib: 壊れているところまでの中身は、どこで切って渡しても同じだけ読める', async () => {
  const noise = random(7);
  const tags = Array.from({ length: 40 }, () => tag(77, Array.from({ length: 200 }, () => Math.floor(noise() * 64))));
  const good = swf({ version: 8, zlib: true, tags: [...tags, ShowFrame(), End()] });
  const whole = await parseSWF(good);
  // 前の半分を圧縮して、ブロックの境目で区切り、その後ろを無効なブロック（種類 3）にする。
  const plain = swf({ version: 8, tags: [...tags, ShowFrame(), End()] });
  const half = plain.length >> 1;
  const bad = Uint8Array.from([0x43, ...plain.subarray(1, 8), ...deflateSync(plain.subarray(8, half), { finishFlush: constants.Z_SYNC_FLUSH }), ...new Array(1000).fill(0xff)]);
  const counts = [];
  for (const n of [1, 7, 500, bad.length]) {
    const got = await readAll(cut(bad, () => n));
    counts.push(got.end.decoded);
    assert.match(got.warnings.join('\n'), /zlib data is damaged/);
    assert.equal(got.end.received, bad.length);
    assert.deepEqual(plainBody(got.tags.slice(0, 10)), plainBody(whole.tags.slice(0, 10)));
  }
  assert.deepEqual(counts, [half, half, half, half]);
  // 末尾の検査だけの誤りと、後ろの余りでは、全部読める。
  const checksum = good.slice();
  checksum[good.length - 1] ^= 0xff;
  for (const bytes of [checksum, Uint8Array.from([...good, 1, 2, 3, 4])]) {
    for (const n of [1, 500, bytes.length]) {
      const got = await readAll(cut(bytes, () => n));
      assert.equal(got.tags.length, whole.tags.length);
      assert.equal(got.end.complete, true);
      assert.equal(got.end.received, bytes.length);
    }
  }
});

test('LZMA: 届いた分から読める。壊れているところまでと、途中で切れたところまでの中身は使う', async () => {
  const bytes = files.find(([file]) => file === 'zws-hello.swf')[1];
  const whole = await parseSWF(bytes);
  const seen = [];
  let sent = 0;
  async function* slowly(end = bytes.length, error) {
    for (; sent < end; sent += 100) yield bytes.slice(sent, Math.min(sent + 100, end));
    if (error) throw error;
  }
  for await (const part of readSWF(slowly())) if (part.type === 'header') seen.push(sent);
  assert.ok(seen[0] < 300 && bytes.length > 1000, `ヘッダが出たのは ${seen[0]} バイト目`);
  // 途中から壊れているもの: どこで切って渡しても、同じだけ読める。
  const bad = bytes.slice();
  bad.fill(0xff, bytes.length >> 1);
  const counts = [];
  for (const n of [1, 7, 500, bad.length]) {
    const got = await readAll(cut(bad, () => n));
    assert.equal(got.version, whole.version);
    counts.push(got.end.decoded);
  }
  assert.ok(counts[0] > 500);
  assert.equal(new Set(counts).size, 1);
  sent = 0;
  const cutOff = await readAll(slowly(1000, new TypeError('network error')));
  assert.equal(cutOff.end.error.message, 'network error');
  assert.ok(cutOff.end.decoded > 500 && cutOff.end.decoded < whole.fileLength);
});

test('zlib: 小さなデータが大きく展開されても、FileLength で止まる', async () => {
  const body = deflateSync(Buffer.alloc(64 * 1024 * 1024));
  const bytes = Uint8Array.from([0x43, 0x57, 0x53, 8, ...u32(1000), ...body]);
  const got = await readAll(cut(bytes, () => 4096));
  assert.equal(got.end.decoded, 1000);
  assert.equal(got.end.received, bytes.length);
});

test('大きなタグが細切れで届いても、写す量が増えない', async () => {
  const size = 32 * 1024 * 1024;
  const bytes = new Uint8Array(20 + 6 + size + 4);
  bytes.set(swf({ version: 8, tags: [] }));
  bytes.set(u32(bytes.length), 4);
  bytes.set([...u16((77 << 6) | 0x3f), ...u32(size)], 20);
  bytes.set([...ShowFrame(), ...End()], 26 + size);
  const started = performance.now();
  const got = await readAll(cut(bytes, () => 4096)); // 8,192 個。届くたびに全部つなぐと、合わせて 100 GB を超える
  assert.deepEqual(got.tags.map((t) => t.length), [size, 0, 0]);
  assert.ok(performance.now() - started < 10000);
});

// --- 受信しながらの再生（Movie.stream） ---

const TICKS = 4; // フレームが 1 つ届く間に進めるフレーム数（実機では 0.3 秒おきに送った。12 fps で 3.6 フレーム）
const settle = () => new Promise((resolve) => { setTimeout(resolve, 5); });

// ルートの ShowFrame ごとに切る（最後は、End とその後ろ）。
async function byFrame(bytes) {
  const ends = (await parseSWF(bytes)).tags.filter((t) => t.code === 1).map((t) => t.offset + 2);
  return [...ends, bytes.length].map((end, i) => bytes.slice(i ? ends[i - 1] : 0, end)).filter((b) => b.length);
}

// parts を、TICKS フレームおきに 1 つずつ届けながら再生する。failure があれば、最後にその理由で切る。
async function play(parts, { failure, after = 20, ...options } = {}) {
  let give;
  const source = new ReadableStream({ start: (c) => { give = c; } });
  let time = 0;
  give.enqueue(parts[0]);
  const size = parts.reduce((n, part) => n + part.length, 0);
  const movie = await Movie.stream(source, { now: () => time, random: () => 0.5, size, ...options });
  const advance = (n) => { for (let i = 0; i < n; i++) { time += 1000 / movie.frameRate; movie.advance(); } };
  for (const part of parts.slice(1)) {
    advance(TICKS);
    give.enqueue(part);
    await settle();
  }
  if (failure) { advance(TICKS); give.error(failure); } else give.close();
  await settle();
  advance(after);
  return movie;
}

// 期待値は、実機（デバッガ版）に、localhost のサーバから、ルートの ShowFrame ごとに 0.3 秒止まりながら（AS3 は 0.5 秒）SWF を送って取った trace。
for (const [name, bytes] of files.filter(([f]) => /^as3?-stream.*\.swf$/.test(f))) {
  test(`${name}: 少しずつ届くときの trace が実機と一致する`, async () => {
    const movie = await play(await byFrame(bytes));
    assert.deepEqual(movie.traces, realTrace(readFileSync(new URL(`expected/${name.slice(0, -4)}.drip.txt`, import.meta.url))));
    assert.deepEqual(movie.warnings, []);
    assert.equal(movie.loading, false);
  });
}

// 読み込む SWF が少しずつ届くとき（実機には、同じ SWF を、localhost のサーバから、ShowFrame ごとに 0.3 秒止まりながら送った）。
for (const [name, child] of [['asx-loadstream', 'as-loadkid'], ['as3x-loadstream', 'as3-loadkid']]) {
  const bytesOf = (f) => files.find(([file]) => file === `${f}.swf`)[1];
  const start = async (options) => {
    let give, cancelled = false;
    const requests = [];
    const parts = await byFrame(bytesOf(child));
    const size = bytesOf(child).length;
    const load = (request) => {
      requests.push(request);
      return { body: new ReadableStream({ start: (c) => { give = c; }, cancel: () => { cancelled = true; } }), size, status: 200 };
    };
    let time = 0;
    const movie = await Movie.load(bytesOf(name), { now: () => time, network: { load }, ...options });
    const advance = (n) => { for (let i = 0; i < n; i++) { time += 1000 / movie.frameRate; movie.advance(); } };
    // 1 フレーム目が揃った後は、続けてすぐ届く分をまとめるための間（FIRST_QUIET）がある。
    const send = async (part) => { give.enqueue(part); await (part === parts[0] ? new Promise((resolve) => { setTimeout(resolve, 200); }) : settle()); advance(TICKS); };
    advance(1);
    return { movie, requests, parts, give: (part) => give.enqueue(part), send, end: async (error) => { if (error) give.error(error); else give.close(); await settle(); advance(TICKS); }, cancelled: () => cancelled };
  };

  test(`${name}: 読み込む SWF が少しずつ届くときの trace が実機と一致する`, async () => {
    const { movie, requests, parts, give, send, end } = await start();
    assert.equal(requests[0].stream, true);
    for (const part of parts.slice(0, -1)) await send(part);
    give(parts.at(-1)); // 実機では、最後の部分と接続の終わりが、同じフレームのうちに届いている
    await end();
    assert.deepEqual(movie.traces, realTrace(readFileSync(new URL(`expected/${name}.drip.txt`, import.meta.url))));
    assert.deepEqual(movie.warnings, []);
  });

  test(`${name}: 途中で切れると、届いたところまでが残る。ムービーを捨てると、受信も止まる`, async () => {
    const { movie, parts, send, end } = await start();
    for (const part of parts.slice(0, 2)) await send(part);
    await end(new TypeError('network error'));
    assert.match(movie.traces.at(-1), name === 'asx-loadstream' ? /^error LoadNeverCompleted 200 cur=2 / : /^ioError .* cur=2 loaded=2$/);
    assert.ok(movie.warnings.some((w) => /network error/.test(w)));
    if (name === 'as3x-loadstream') {
      const unloaded = await start();
      await unloaded.send(unloaded.parts[0]);
      const { avm2, root } = unloaded.movie;
      const loader = root.sortedChildren().find((d) => d.sortedChildren?.().some((c) => c.loadedInfo));
      avm2.callProperty(loader.as3, avm2.keyName('unload'), []);
      assert.equal(unloaded.cancelled(), true);
      assert.match(unloaded.movie.traces.at(-1), /^unload bytes=0\/0 null$/);
    }
    const other = await start();
    await other.send(other.parts[0]);
    other.movie.stopLoading();
    assert.equal(other.cancelled(), true);
  });
}

const definitions = (movie) => [...movie.dictionary.values()].map((d) => [d.id, d.type, d.width, d.height]).sort((a, b) => a[0] - b[0]);
const options = () => { let time = 0; return { now: () => time, random: () => 0.5, tick: (movie) => { time += 1000 / (movie.frameRate || 12); movie.advance(); } }; };

test('すぐ全部届く SWF は、一括で読んだときと同じに動く', async () => {
  for (const [name, bytes] of files) {
    const results = [];
    for (const load of [Movie.load, (b, o) => Movie.stream([b], o)]) {
      const o = options();
      const movie = await load(bytes, o);
      for (let i = 0; i < 8; i++) o.tick(movie);
      results.push([movie.traces, movie.warnings, definitions(movie), movie.fileSize, movie.loading]);
    }
    assert.deepEqual(results[1], results[0], name);
  }
});

test('フレームごとに届いても、定義・フレーム・警告は一括で読んだときと揃う', async () => {
  for (const [name, bytes] of files) {
    if (bytes[0] !== 0x46 || (await parseSWF(bytes)).tags.filter((t) => t.code === 1).length < 2) continue;
    const parts = await byFrame(bytes);
    const o = options();
    const movie = await Movie.stream((async function* () { yield parts[0]; await settle(); await settle(); await settle(); yield* parts.slice(1); })(), o);
    await movie.received;
    movie.avm = movie.avm2 = null; // スクリプトの結果は、届き方で変わる。ここでは読み込みだけを見る
    o.tick(movie);
    const whole = await Movie.load(bytes, options());
    assert.deepEqual(definitions(movie), definitions(whole), name);
    assert.equal(movie.rootTimeline.length, whole.rootTimeline.length, name);
    assert.deepEqual([...movie.rootTimeline.labels], [...whole.rootTimeline.labels], name);
    assert.equal(!!movie.rootTimeline.stream, !!whole.rootTimeline.stream, name);
    assert.equal(movie.loading, false, name);
  }
});

test('途中で切れたら、届いた最後のフレームで止まり、先頭へは戻らない', async () => {
  const parts = await byFrame(files.find(([f]) => f === 'as-streamloop.swf')[1]);
  const movie = await play(parts.slice(0, 3), { failure: new Error('connection lost') });
  assert.equal(movie.root.currentFrame, 3);
  assert.equal(movie.root.totalFrames, 6);
  assert.equal(movie.loading, false);
  assert.ok(movie.warnings.some((w) => w.includes('connection lost')));
});

test('最初のフレームより前に失敗したら、Movie.stream がその理由で失敗し、source も止まる', async () => {
  await assert.rejects(Movie.stream(new ReadableStream({ start: (c) => c.error(new Error('no route')) })), /no route/);
  let cancelled = false;
  await assert.rejects(Movie.stream(new ReadableStream({ start: (c) => c.enqueue(new Uint8Array(16)), cancel: () => { cancelled = true; } })), /signature|SWF/i);
  assert.equal(cancelled, true);
});

test('AS3 の進捗: 切れたら complete の代わりに ioError、長さが分からなければ bytesTotal は 0', async () => {
  const bytes = files.find(([f]) => f === 'as3-streamprogress.swf')[1];
  const parts = await byFrame(bytes);
  const [a, b] = [parts[0].length, parts[0].length + parts[1].length];
  const cut = await play(parts.slice(0, 2), { size: bytes.length, failure: new Error('connection lost') });
  // 実機（2 フレーム目まで送って切ったとき）と同じ
  assert.deepEqual(cut.traces.slice(2), [
    `init false false cur=1 loaded=1 bytes=${a}/1960`, `progress ${a}/1960 false false cur=1 loaded=1 bytes=${a}/1960`, `enterFrame cur=1 loaded=1 bytes=${a}/1960`,
    `progress ${b}/1960 false false cur=1 loaded=2 bytes=${b}/1960`, `enterFrame cur=2 loaded=2 bytes=${b}/1960`, `script 2 cur=2 loaded=2 bytes=${b}/1960`,
    `ioError #2036 false false cur=2 loaded=2 bytes=${b}/1960`,
  ]);
  const unknown = await play(parts, { size: undefined });
  assert.ok(unknown.traces.includes(`progress ${b}/0 false false cur=1 loaded=2 bytes=${b}/0`));
  assert.match(unknown.traces.at(-1), /^complete /);
});

test('フレームが揃わなくても、届いた大きさは進む', async () => {
  const pad = tag(777, new Array(1000).fill(0));
  const bytes = swf({ version: 8, frames: 2, tags: [ShowFrame(), pad, pad, ShowFrame(), End()] });
  const head = bytes.length - 2 * (1000 + 6) - 4;
  const movie = await play([bytes.slice(0, head), bytes.slice(head, head + 1500), bytes.slice(head + 1500)], { after: 0 });
  assert.equal(movie.loadedLength, head + 1500);
  assert.equal(movie.rootTimeline.length, 1);
  movie.advance();
  assert.deepEqual([movie.loadedLength, movie.loadedSize, movie.rootTimeline.length], [bytes.length, bytes.length, 2]);
});

test('WaitForFrame: フレームが届いていなければ、後に続く命令を指定の数だけ飛ばす', async () => {
  const say = (s) => [0x96, s.length + 2, 0, 0, ...Buffer.from(s), 0, 0x26]; // Push と Trace の 2 命令
  const wait = (frame) => [0x8a, 3, 0, frame, 0, 2]; // 飛ばすのは 2 命令
  const script = tag(12, [...wait(0), ...say('one'), ...wait(1), ...say('two'), ...say('end'), 0]);
  const bytes = swf({ version: 8, frames: 2, tags: [script, ShowFrame(), ShowFrame(), End()] });
  assert.deepEqual((await play([bytes.slice(0, -4), bytes.slice(-4)], { after: 0 })).traces, ['one', 'end']);
  assert.deepEqual((await Movie.load(bytes)).traces, ['one', 'two', 'end']);
});
