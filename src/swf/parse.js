// SWF のヘッダとタグ列の切り出し（仕様 2 章）。タグの中身は解釈せず、バイト列のビューとして返す。
import { inflate } from './inflate.js';
import { lzmaDecode } from './lzma.js';
import { Reader, SWFError } from './reader.js';
import { tagNames } from './tagnames.js';

export const TAG_END = 0;
const TAG_DEFINE_SPRITE = 39;

/**
 * @param {Uint8Array | ArrayBuffer} input
 * @param {{ maxLength?: number }} [options] maxLength: 受け付ける FileLength（展開後サイズ）の上限
 * @returns fileLength はヘッダの値（展開後の大きさ）、fileSize は渡されたバイト列の大きさ（圧縮されたまま）。
 *          タグ列が途中で壊れていても読めた範囲を返し、問題は warnings に積む。
 *          ヘッダが読めない、または展開できない場合は SWFError を投げる。
 */
export async function parseSWF(input, { maxLength = 256 * 1024 * 1024 } = {}) {
  const file = input instanceof Uint8Array ? input : new Uint8Array(input);
  const { compression, signature, version, fileLength } = readSignature(file, maxLength);

  const warnings = [];
  const bodyLength = fileLength - 8; // 先頭 8 バイトを除いた、展開後の長さ
  let body;
  if (compression === 'none') {
    body = file.subarray(8, fileLength);
  } else if (compression === 'zlib') {
    const { bytes, truncated, damaged } = await inflate(file.subarray(8), bodyLength, { partial: true });
    if (damaged) warnings.push(`zlib data is damaged (${damaged}); the decoded part is used`);
    else if (truncated) warnings.push('decompressed data exceeds FileLength; the rest is ignored');
    body = bytes;
  } else {
    body = lzmaBody(file, bodyLength, warnings);
  }
  if (body.length < bodyLength) {
    warnings.push(`data is ${bodyLength - body.length} bytes shorter than FileLength`);
  }

  const r = new Reader(body);
  const header = readMovieHeader(r);
  const tags = readTags(r, 8, warnings, false);
  return { signature, version, fileLength, fileSize: file.length, ...header, tags, warnings };
}

// 以下は、分割して読むとき（stream.js）と共通の部分。

/** 先頭の 8 バイト（圧縮の種類、版、FileLength）。 */
export function readSignature(file, maxLength) {
  if (file.length < 8) throw new SWFError('file is shorter than the 8-byte header');
  const compression = { 0x46: 'none', 0x43: 'zlib', 0x5a: 'lzma' }[file[0]];
  if (!compression || file[1] !== 0x57 || file[2] !== 0x53) throw new SWFError('not a SWF file (bad signature)');
  const head = new Reader(file);
  const signature = String.fromCharCode(...head.bytesView(3));
  const version = head.u8();
  const fileLength = head.u32();
  if (fileLength < 8) throw new SWFError(`FileLength ${fileLength} is smaller than the header`);
  if (fileLength > maxLength) throw new SWFError(`FileLength ${fileLength} exceeds the limit ${maxLength}`);
  return { compression, signature, version, fileLength };
}

/** ZWS のファイル全体から、展開した本体を返す。先頭 8 バイトの後に、圧縮データ長 (UI32)、LZMA プロパティ 5 バイト、LZMA データが続く。 */
export function lzmaBody(file, bodyLength, warnings) {
  if (file.length < 17) throw new SWFError('ZWS header is truncated');
  const r = new Reader(file);
  r.bytesView(8);
  const compressedLength = r.u32();
  const props = r.bytesView(5);
  if (compressedLength > r.remaining) {
    warnings.push(`ZWS compressed length ${compressedLength} exceeds the file (${r.remaining} bytes left)`);
  }
  return lzmaDecode(props, r.bytesView(Math.min(compressedLength, r.remaining)), bodyLength);
}

/** 展開した本体の先頭にある、ステージの大きさ・フレームレート・フレーム数。 */
export function readMovieHeader(r) {
  return { frameSize: r.rect(), frameRate: r.u16() / 256, frameCount: r.u16() };
}

/** r の現在位置から End タグまで読む。base は r の先頭が（展開後の）ファイルの何バイト目かを表す。 */
export function readTags(r, base, warnings, inSprite) {
  const tags = [];
  for (;;) {
    const tag = readTag(r, base, warnings, inSprite);
    if (!tag) break;
    tags.push(tag);
    if (tag.code === TAG_END) {
      if (r.remaining > 0) warnings.push(`${r.remaining} bytes follow the End tag at offset ${tag.offset}`);
      break;
    }
  }
  return tags;
}

/** タグを 1 つ読む。途中で終わっていれば、警告を残して null を返す。 */
export function readTag(r, base, warnings, inSprite) {
  const offset = base + r.pos;
  if (r.remaining < 2) {
    warnings.push(`End tag is missing (data ends at offset ${offset})`);
    return null;
  }
  const codeAndLength = r.u16();
  const code = codeAndLength >> 6;
  let length = codeAndLength & 0x3f;
  if (length === 0x3f) {
    if (r.remaining < 4) {
      warnings.push(`tag header at offset ${offset} is truncated`);
      return null;
    }
    length = r.u32();
  }
  if (length > r.remaining) {
    warnings.push(`tag ${code} at offset ${offset} has length ${length} but only ${r.remaining} bytes remain`);
    return null;
  }
  const bodyOffset = base + r.pos;
  const body = r.bytesView(length);
  const tag = { code, name: tagNames[code] ?? null, offset, length, body };

  if (code === TAG_DEFINE_SPRITE) {
    // スプライトの中にスプライト定義は置けない（仕様 13 章）。入れ子は展開しないので再帰は 1 段で止まる。
    if (inSprite) {
      warnings.push(`DefineSprite inside a sprite at offset ${offset} is not expanded`);
    } else if (length < 4) {
      warnings.push(`DefineSprite at offset ${offset} is too short`);
    } else {
      const sr = new Reader(body);
      tag.spriteId = sr.u16();
      tag.frameCount = sr.u16();
      tag.tags = readTags(sr, bodyOffset, warnings, true);
    }
  }
  return tag;
}
