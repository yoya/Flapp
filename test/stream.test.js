// SWF を届いた分ずつ読む readSWF（src/swf/stream.js）のテスト。結果が、一括で読む parseSWF と同じになることを確かめる。
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { constants, createDeflate, deflateSync } from 'node:zlib';
import { parseSWF } from '../src/swf/parse.js';
import { SWFError } from '../src/swf/reader.js';
import { readSWF } from '../src/swf/stream.js';
import { End, ShowFrame, fixtures, swf, tag, u16, u32 } from '../tools/mkfixtures.js';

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
