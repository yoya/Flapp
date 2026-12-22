// SWF を、届いた分ずつ読む。結果は、全部揃ってから読む parseSWF（parse.js）と同じになる。
import { inflateStream, joinBytes } from './inflate.js';
import { LZMADecoder } from './lzma.js';
import { TAG_END, readMovieHeader, readSignature, readTag, readTags } from './parse.js';
import { Reader, SWFError } from './reader.js';

const TAG_SHOW_FRAME = 1;
// readFrames の最初の 1 つに、続けて届く分をどこまで含めるか: この時間（ミリ秒）途切れるまで、長くても FIRST_WAIT まで。
const FIRST_QUIET = 10;
const FIRST_WAIT = 100;

/**
 * SWF を少しずつ読んで、揃ったところまでを順に返す。返すもの（どれも warnings に、前回から後に見つかった問題が入る）:
 *   { type: 'header', signature, version, fileLength, frameSize, frameRate, frameCount }  最初に 1 回
 *   { type: 'tags', tags, received, decoded }  データが届くたび（タグが揃わなければ tags は空）。tags の形は parseSWF と同じ
 *   { type: 'end', received, decoded, complete, error }  最後に 1 回
 * received は受け取ったバイト数（圧縮されたまま）、decoded は展開後のバイト数（どちらも先頭の 8 バイトを含む）。
 * complete は End タグまで届いたか。error は、source が途中で失敗したときの理由（それまでに届いた分は、普通に返す）。
 * ヘッダが読めなければ SWFError を、ヘッダより前に source が失敗したらその理由を投げる。
 * 途中でやめる（for await を抜ける）と、source も止める。
 * @param {ReadableStream<Uint8Array> | AsyncIterable<Uint8Array> | Iterable<Uint8Array>} source
 *   渡したバイト列は写さずに使うので、後から書き換えないこと
 * @param {{ maxLength?: number }} [options] maxLength: 受け付ける FileLength（展開後サイズ）と、受け取るバイト数の上限
 */
export async function* readSWF(source, { maxLength = 256 * 1024 * 1024 } = {}) {
  const input = openSource(source);
  let received = 0;
  let error = null;
  // 次に届いたバイト列。終わりか失敗（error に残す）なら null。
  const pull = async () => {
    if (error || received > maxLength) return null;
    try {
      const chunk = await input.next();
      received += chunk?.length ?? 0;
      return chunk;
    } catch (e) {
      error = e;
      return null;
    }
  };
  try {
    const first = [];
    while (received < 8) {
      const chunk = await pull();
      if (!chunk) break;
      first.push(chunk);
    }
    if (error) throw error;
    const file = joinBytes(first);
    const { compression, signature, version, fileLength } = readSignature(file, maxLength);
    const bodyLength = fileLength - 8;
    let rest = file.subarray(8);
    const next = async () => {
      if (!rest) return pull();
      const chunk = rest;
      rest = null;
      return chunk;
    };

    const warnings = [];
    const status = {};
    const parser = new TagStream(warnings);
    let started = false;
    const parts = compression === 'none' ? plain(next, bodyLength)
      : compression === 'zlib' ? inflateStream(next, bodyLength, status)
        : lzmaStream(next, bodyLength, status, warnings, () => error);
    for await (const part of parts) {
      const tags = parser.push(part);
      if (!parser.header) continue;
      if (!started) yield { type: 'header', signature, version, fileLength, ...parser.header, warnings: warnings.splice(0) };
      started = true;
      yield { type: 'tags', tags, received, decoded: 8 + parser.size, warnings: warnings.splice(0) };
    }
    // 展開が先に終わっても（圧縮データの後ろに余りがある、壊れている、上限を超えた）、残りは受け取る。大きさ（received）が決まる。
    while (started && await pull()) yield { type: 'tags', tags: [], received, decoded: 8 + parser.size, warnings: [] };

    // 途中で切れたときの展開の誤りは、切れたことの結果なので、別には知らせない。
    if (status.damaged && !error) warnings.push(`${compression} data is damaged (${status.damaged}); the decoded part is used`);
    else if (status.truncated) warnings.push('decompressed data exceeds FileLength; the rest is ignored');
    if (parser.size < bodyLength) warnings.push(`data is ${bodyLength - parser.size} bytes shorter than FileLength`);
    if (!started && error) throw error;
    parser.finish();
    yield { type: 'end', received, decoded: 8 + parser.size, complete: parser.ended, error, warnings: warnings.splice(0) };
  } finally {
    input.cancel();
  }
}

/**
 * SWF を少しずつ読んで、データが届くたびに、ルートのフレームが揃ったところ（ShowFrame）までのタグを返す:
 * { header, tags, received, decoded, warnings, end }。最初の 1 つには、必ず 1 フレーム以上が入る（End だけが届いた場合を除く）。
 * その後は、フレームが揃わなくても、大きさ（received と decoded。readSWF と同じ）を伝えるために、tags が空のものを返す。
 * end は、最後の 1 つだけ { complete, error, received }（readSWF の end と同じ）で、ほかは null。
 * 最初の 1 つは、続けて届いてくる分も含める。実機は、1 フレーム目のスクリプトを動かす前に、もう届いている分を全部読むので、
 * すぐ全部届く SWF では、1 フレーム目から後ろのラベルへも移れる（実機で確認）。
 * early が真なら、1 フレーム目が揃うまでの間も、大きさを伝える（header は、まだ null のことがある）。
 */
export async function* readFrames(source, { early = false, ...options } = {}) {
  const input = openSource(source);
  const parts = readSWF({
    [Symbol.asyncIterator]: () => ({
      next: async () => { const value = await input.next(); return { done: value === null, value }; },
      return: () => input.cancel(),
    }),
  }, options);
  let header = null, tags = [], warnings = [];
  let ready = 0; // tags のうち、最後の ShowFrame までの数
  let size = null; // まだ返していない { received, decoded }
  let deadline = 0; // 最初の 1 つを返すまでの期限。返した後は Infinity
  try {
    for (;;) {
      const next = parts.next();
      if (ready && deadline !== Infinity) {
        deadline ||= performance.now() + FIRST_WAIT;
        if (performance.now() >= deadline || !await settles(next, FIRST_QUIET)) deadline = Infinity;
      }
      if (size && (deadline === Infinity || (early && !ready))) {
        yield { header, tags: tags.splice(0, ready), ...size, warnings: warnings.splice(0), end: null };
        ready = 0;
        size = null;
      }
      const part = (await next).value;
      const { received, decoded } = part;
      warnings.push(...part.warnings);
      if (part.type === 'header') {
        header = part;
      } else if (part.type === 'end') {
        yield { header, tags, received, decoded, warnings, end: part };
        return;
      } else {
        size = { received, decoded };
        for (const tag of part.tags) {
          tags.push(tag);
          if (tag.code === TAG_SHOW_FRAME) ready = tags.length;
        }
      }
    }
  } finally {
    input.cancel();
  }
}

// promise が ms ミリ秒のうちに決まるか（失敗でもよい）。
async function settles(promise, ms) {
  let timer;
  const late = new Promise((resolve) => { timer = setTimeout(resolve, ms, false); });
  const result = await Promise.race([promise.then(() => true, () => true), late]);
  clearTimeout(timer);
  return result;
}

/** source から順に取り出す: { next(): Promise<次のバイト列 | null>, cancel() }。cancel は、待っている途中でも呼べる。 */
export function openSource(source) {
  if (typeof source.getReader === 'function') {
    const reader = source.getReader();
    return {
      next: async () => { const { done, value } = await reader.read(); return done ? null : value; },
      cancel: () => { reader.cancel().catch(() => {}); },
    };
  }
  const iterator = source[Symbol.asyncIterator]?.() ?? source[Symbol.iterator]();
  return {
    next: async () => { const { done, value } = await iterator.next(); return done ? null : value; },
    cancel: () => { Promise.resolve(iterator.return?.()).catch(() => {}); },
  };
}

// 無圧縮の本体。FileLength より後ろは捨てる（届いたことは伝える）。
async function* plain(next, limit) {
  let total = 0;
  for (let chunk; (chunk = await next());) {
    const part = chunk.subarray(0, limit - total);
    total += part.length;
    yield part;
  }
}

// LZMA の本体（圧縮データの長さ、LZMA のプロパティ、LZMA のデータ）を、届いた分ずつ展開する。途中で壊れていたら、そこまでを使う
// （何も展開できていなければ SWFError を投げる）。failure は、受信が途中で切れた理由。
async function* lzmaStream(next, limit, status, warnings, failure) {
  let head = new Uint8Array(0);
  while (head.length < 9) {
    const chunk = await next();
    if (!chunk) {
      if (failure()) throw failure();
      throw new SWFError('ZWS header is truncated');
    }
    head = joinBytes([head, chunk]);
  }
  const compressedLength = new DataView(head.buffer, head.byteOffset).getUint32(0, true);
  const decoder = new LZMADecoder(head.subarray(4, 9), limit);
  let read = 0; // 受け取った、LZMA のデータの長さ
  let total = 0;
  const decode = (chunk, last) => {
    const part = decoder.push(chunk, last);
    total += part.length;
    if (decoder.error && !total) throw decoder.error;
    if (decoder.error) status.damaged = decoder.error.message;
    return part;
  };
  for (let chunk = head.subarray(9); chunk && !decoder.done && !decoder.error; chunk = await next()) {
    const part = decode(chunk.subarray(0, compressedLength - read), read + chunk.length >= compressedLength);
    read = Math.min(read + chunk.length, compressedLength);
    yield part;
  }
  if (!decoder.done && !decoder.error && !failure()) {
    if (read < compressedLength) warnings.push(`ZWS compressed length ${compressedLength} exceeds the file (${read} bytes left)`);
    yield decode(new Uint8Array(0), true);
  }
}

// 展開した本体を受け取って、揃ったタグを返す。
class TagStream {
  header = null; // ステージの大きさ・フレームレート・フレーム数。揃うまでは null
  ended = false; // End タグまで読んだ
  size = 0; // 受け取ったバイト数
  #held = []; // まだタグになっていないバイト列
  #heldSize = 0;
  #start = 8; // #held の先頭が、（展開後の）ファイルの何バイト目か
  #need = 1; // 次に進むのに要るバイト数。揃うまでつながない（大きなタグが細切れで届いても、写す量が増えないように）
  #end = null; // End タグの { offset, 直後の位置 }

  constructor(warnings) {
    this.warnings = warnings;
  }

  push(chunk) {
    this.size += chunk.length;
    if (this.ended || !chunk.length) return [];
    this.#held.push(chunk);
    this.#heldSize += chunk.length;
    if (this.#heldSize < this.#need) return [];
    const bytes = joinBytes(this.#held);
    const r = new Reader(bytes);
    const tags = [];
    if (!this.header) {
      this.#need = Math.ceil((5 + (bytes[0] >> 3) * 4) / 8) + 4; // RECT、フレームレート、フレーム数
      if (bytes.length >= this.#need) this.header = readMovieHeader(r);
    }
    while (this.header && !this.ended) {
      this.#need = tagSize(bytes, r.pos);
      if (r.remaining < this.#need) break;
      const tag = readTag(r, this.#start, this.warnings, false);
      tags.push(tag);
      if (tag.code === TAG_END) {
        this.ended = true;
        this.#end = { offset: tag.offset, next: this.#start + r.pos };
      }
    }
    this.#start += r.pos;
    this.#held = this.ended ? [] : [bytes.subarray(r.pos)];
    this.#heldSize = bytes.length - r.pos;
    return tags;
  }

  /** データが終わった。足りないものや余りを、parseSWF と同じ警告にする。ヘッダが揃っていなければ SWFError を投げる。 */
  finish() {
    if (this.ended) {
      const extra = 8 + this.size - this.#end.next;
      if (extra > 0) this.warnings.push(`${extra} bytes follow the End tag at offset ${this.#end.offset}`);
      return;
    }
    const r = new Reader(joinBytes(this.#held));
    if (!this.header) readMovieHeader(r); // 足りないので、必ず投げる
    readTags(r, this.#start, this.warnings, false); // 揃っていないタグだけが残っているので、警告だけが出る
  }
}

// at から始まるタグを読むのに要るバイト数。長さがまだ分からなければ、それが分かるまでのバイト数。
function tagSize(bytes, at) {
  if (bytes.length - at < 2) return 2;
  const length = bytes[at] & 0x3f;
  if (length !== 0x3f) return 2 + length;
  if (bytes.length - at < 6) return 6;
  return 6 + new DataView(bytes.buffer, bytes.byteOffset + at + 2, 4).getUint32(0, true);
}
