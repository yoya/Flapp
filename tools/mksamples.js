// 再生ページ（web/index.html）のサンプルのうち、テスト用 SWF のコピーではないものを作って web/samples/ に書き出す。
//   node tools/mksamples.js
// 部品は tools/mkfixtures.js のものを使う。生成物はコミットしてあり、test/samples.test.js が、ここの出力と一致することを確かめる。
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseFLV } from '../src/video/flv.js';
import {
  DefineEditText, DefineSound, DefineVideoStream, End, PlaceObject2, SetBackgroundColor, ShowFrame, StartSound, VideoFrame, adpcmBytes, square, swf,
} from './mkfixtures.js';

// 音階: 8 つの四角が、ドレミファソラシドの音に合わせて順に光る。3 秒ほどで繰り返す（ブラウザは最初の操作まで音を出さないので、
// 繰り返しのたびに鳴らす）。音は 22050 Hz、小さめの音量。ADPCM（4 ビット）で小さくしている。
const NOTES = [261.63, 293.66, 329.63, 349.23, 392.0, 440.0, 493.88, 523.25];
const COLORS = [[230, 50, 50], [240, 130, 30], [240, 200, 30], [90, 190, 60], [40, 180, 190], [50, 100, 230], [120, 70, 210], [200, 70, 170]];
const STEP = 4; // 音の間隔（フレーム数。12 fps なので 1/3 秒）

function note(hz) {
  const rate = 22050, n = Math.round(rate * 0.3);
  return Int16Array.from({ length: n }, (_, i) => Math.round(Math.sin((2 * Math.PI * hz * i) / rate) * 6000 * Math.min(1, i / 200, (n - i) / 400)));
}

function scale() {
  const frames = NOTES.length * STEP;
  const gap = 1100, left = 400, top = 1200; // twips
  const at = (k) => ({ tx: left + k * gap, ty: top });
  return swf({
    version: 8, width: 480, height: 160, frames, zlib: true,
    tags: [
      SetBackgroundColor(0xee, 0xee, 0xee),
      ...NOTES.map((hz, k) => DefineSound(k + 1, 1, 22050, 6615, adpcmBytes(note(hz), 4))),
      square(20, 900, [200, 200, 200]), // 消えている四角
      ...COLORS.map((color, k) => square(21 + k, 900, color)), // 光っている四角
      ...Array.from({ length: frames }, (_, f) => {
        const k = Math.floor(f / STEP);
        const tags = [];
        if (f === 0) NOTES.forEach((_, i) => tags.push(PlaceObject2({ depth: 1 + i, id: 20, matrix: at(i) })));
        if (f % STEP === 0) tags.push(PlaceObject2({ depth: 1 + k, id: 21 + k, move: true }), StartSound(k + 1)); // 光らせて鳴らす
        if (f % STEP === 2) tags.push(PlaceObject2({ depth: 1 + k, id: 20, move: true })); // 消す
        tags.push(ShowFrame());
        return tags;
      }).flat(),
      End(),
    ],
  });
}

// 日本語: UTF-8 の文字列（SWF 6 以降）を、機器のフォントで表示する。
function japanese() {
  const text = [
    '<font size="32"><b>日本語の表示</b></font>',
    ...[
      'ひらがな: あいうえお かきくけこ',
      'カタカナ: アイウエオ カキクケコ',
      '漢字: 東京・京都・大阪、春夏秋冬',
      '記号: 「かぎ括弧」『二重』（丸括弧）！？',
      'English と日本語が混ざった文です。',
    ].map((line) => `<font size="20">${line}</font>`),
  ].join('<br>');
  return swf({
    version: 8, width: 480, height: 240,
    tags: [
      SetBackgroundColor(0xff, 0xff, 0xff),
      DefineEditText({ id: 1, bounds: [0, 8800, 0, 4400], height: 0, color: [0, 0, 0, 255], text, multiline: true, wordWrap: true, html: true }),
      PlaceObject2({ depth: 1, id: 1, matrix: { tx: 400, ty: 200 } }),
      ShowFrame(), End(),
    ],
  });
}

// 絵文字: UTF-16 で 2 単位になる文字・国旗（2 文字の組）・ZWJ でつないだ組・肌の色の修飾を、HTML の書式つきで並べる。
function emoji() {
  const text = [
    '<font size="32"><b>絵文字の表示</b></font>',
    ...[
      '顔: 😀 😂 😍 🤔 😭',
      '食べ物: 🍣 🍜 🍙 🍰 ☕',
      '国旗: 🇯🇵 🇺🇸 🇬🇧 🇫🇷',
      '組み合わせ: 👨‍👩‍👧 👍🏽 ❤️ 🎉',
      '<font color="#cc0000">色つきの文字</font>と絵文字🌸が混ざった文です。',
    ].map((line) => `<font size="20">${line}</font>`),
  ].join('<br>');
  return swf({
    version: 8, width: 480, height: 240,
    tags: [
      SetBackgroundColor(0xff, 0xff, 0xff),
      DefineEditText({ id: 1, bounds: [0, 8800, 0, 4400], height: 0, color: [0, 0, 0, 255], text, multiline: true, wordWrap: true, html: true }),
      PlaceObject2({ depth: 1, id: 1, matrix: { tx: 400, ty: 200 } }),
      ShowFrame(), End(),
    ],
  });
}

// ビデオ: 流れる床の上で、回るボールが弾む（240×180 px、16 fps、48 フレーム。2 倍に拡大）。3 秒で、継ぎ目なく繰り返す。
// 素材（Sorenson H.263）は、絵の式 tools/assets/video-ball.filter から ffmpeg で作る:
//   ffmpeg -f lavfi -i "$(tr -d '\n' < video-ball.filter)" -frames:v 48 -c:v flv -g 48 -q:v 9 -an -fflags +bitexact -flags +bitexact video-ball.flv
function video() {
  const packets = parseFLV(readFileSync(new URL('assets/video-ball.flv', import.meta.url))).video.map((t) => [...t.data]);
  return swf({
    version: 8, width: 480, height: 360, fps: 16, frames: packets.length,
    tags: [
      SetBackgroundColor(0, 0, 0),
      DefineVideoStream(1, packets.length, 240, 180, 2, true),
      ...packets.flatMap((data, n) => [
        VideoFrame(1, n, data),
        n === 0 ? PlaceObject2({ depth: 1, id: 1, ratio: 0, matrix: { a: 2, d: 2 } }) : PlaceObject2({ depth: 1, move: true, ratio: n }),
        ShowFrame(),
      ]),
      End(),
    ],
  });
}

export const samples = { 'video-ball': video(), 'sound-scale': scale(), 'text-japanese': japanese(), 'text-emoji': emoji() };

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [name, bytes] of Object.entries(samples)) {
    writeFileSync(new URL(`../web/samples/${name}.swf`, import.meta.url), bytes);
    console.log(`${name}.swf ${bytes.length} bytes`);
  }
}
