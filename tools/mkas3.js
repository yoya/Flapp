// test/as3/*.as（ActionScript 3 のソース）をコンパイルして、test/fixtures/as3-*.swf を作る。
//
//   node tools/mkas3.js [名前 ...]      名前を省くと全部
//
// tools/mkas.js と同じく、コンパイルには FFDec の取り込み機能を使う（Java と FFDec が要る）。
// 生成した SWF はコミットしてあるので、テストを走らせるだけなら FFDec は不要。
//
// 土台の SWF は、文書クラス Main（flash.display.MovieClip の派生）だけを持つ ABC をここで手組みしたもの。
// FFDec がその Main を、テストのソースで置き換える。
//
// ソースの書き方: ファイルの中身が、そのまま Main のコンストラクタの本体になる。
//   「//// class」で始まる行より後ろは、補助のクラスやインターフェースの宣言（行頭から class / interface で始める。
//    それぞれ公開のクラスになる。継承元や型として使うクラスは、使う側より前に書く）。
//   「//// members」で始まる行より後ろ（「//// class」まで）は、Main のメンバー（メソッドやフィールド）の宣言。
//   「// frames: N」という行があれば、メインタイムラインを N フレームにする（省略すると 1）。
//   「// size: 560x460」は、ステージの大きさ（px。省略すると 240x160）。
//   「// document: 名前」は、文書クラスの名前（省略すると Main）。ほかのムービーに読み込まれるムービーで、名前を分けるのに使う。
//   「// sprite: クラス名 frames=N defined=F」は、そのクラスに結び付いたスプライト（40×40 px の四角形を持つ、N フレームのクリップ）を作る。
//    defined があれば、クラスへの結び付け（SymbolClass）を、メインタイムラインの F フレーム目に置く。
//   「// code: 名前 frame=F」は、作ってある test/fixtures/as3-名前.swf のコード（DoABC）を、メインタイムラインの F フレーム目に加える。
//   「// place: クラス名 in=置き先のクラス名 frame=F name=名前 x=X y=Y until=G」は、そのスプライトを置き先（省略すると
//    メインタイムライン）の F フレーム目に置き、G フレーム目で取り除く（どれも省略可）。置き先は、置くものより後に書く。
//    クラス名を Square にすると、スプライトではなく四角形の図形そのものを置く。
//   「// field: name=名前 text=文字列 x=X y=Y」は、メインタイムラインの 1 フレーム目に、その名前のテキストフィールド
//    （100×20 px、文字列は空白を含められない）を置く。
//   「// sound: クラス名 seconds=秒」は、そのクラスに結び付いたサウンド（小さな音量の 440 Hz の音）を作る。
//   「// stream: 1-24」は、メインタイムラインの 1〜24 フレーム目に、ストリーム音（小さな音量の 440 Hz）のデータを置く。
//   「// scene: 名前 frame=F」「// label: 名前 frame=F」は、メインタイムラインのシーン（F フレーム目から始まる）とフレームラベルを、
//    DefineSceneAndFrameLabelData に書く（FrameLabel タグは書かない）。シーンの指定が無ければ、全体を「Scene 1」にする。
//   「// framelabel: 名前 frame=F」は、メインタイムラインの F フレーム目に FrameLabel タグを書く。
//   「// binary: クラス名 text=文字列」は、そのクラスに結び付いたバイナリデータ（DefineBinaryData。中身は文字列の UTF-8、空白は含められない）を作る。
//   「// network」は、FileAttributes の UseNetwork を立てる（ローカルの SWF からネットワークへ送れるようにする）。
//   「// zlib」は、SWF を zlib で圧縮する。
//   「// unverified: 理由」は、実機と照合できないテスト。SWF の名前が as3x-*.swf になる（期待値は test/avm2.test.js に書く）。
// スクリプトは有限回の trace で終わるように書く。
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DefineSound, DefineSprite, End, PlaceObject2, RemoveObject2, STREAM_TONE_SAMPLES, ShowFrame, SoundStreamHead, pcmBytes, square, streamToneBlock, swf, tag, tone, u16, u32 } from './mkfixtures.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const srcDir = join(root, 'test/as3');
const outDir = join(root, 'test/fixtures');
const workDir = join(root, 'tmp/as3-build');
const ffdec = process.env.FFDEC_CLI ?? join(homedir(), 'Applications/FFDec.app/Contents/Resources/ffdec-cli.jar');

const utf8 = (s) => [...new TextEncoder().encode(s)];
// ABC の可変長整数（u30）
const u30 = (v) => {
  const out = [];
  do {
    out.push((v & 0x7f) | (v > 0x7f ? 0x80 : 0));
    v >>>= 7;
  } while (v);
  return out;
};

// 文書クラス Main と、空の補助クラス・インターフェース（extras: { name, isInterface }。クラスはどれも Object の派生）を持つ ABC。
// FFDec は既にあるクラスしか置き換えられないので、テストが使うクラスは空のものを先に用意しておく。
function baseABC(extras, doc = 'Main') {
  const strings = [doc, '', 'flash.display', 'MovieClip', 'Object', 'flash.events', 'EventDispatcher', 'DisplayObject', 'InteractiveObject', 'DisplayObjectContainer', 'Sprite', ...extras.map((e) => e.name)];
  const S = (s) => strings.indexOf(s) + 1;
  const namespaces = [[0x16, S('')], [0x16, S('flash.display')], [0x18, S(doc)], [0x16, S('flash.events')]]; // 1: 公開、2: flash.display、3: Main の protected、4: flash.events
  const qnames = [
    [1, doc], [2, 'MovieClip'], [1, 'Object'], [4, 'EventDispatcher'], [2, 'DisplayObject'], [2, 'InteractiveObject'], [2, 'DisplayObjectContainer'], [2, 'Sprite'],
    ...extras.map((e) => [1, e.name]),
  ];
  const Q = (name) => qnames.findIndex((q) => q[1] === name) + 1;
  const body = (method, maxStack, scopeDepth, code) => [
    ...u30(method), ...u30(maxStack), ...u30(1), ...u30(scopeDepth), ...u30(scopeDepth + 9), ...u30(code.length), ...code, 0, 0, // 例外なし、trait なし
  ];
  // スクリプトの初期化: 継承元のクラスをスコープに積んでから newclass でクラスを作り、大域の同名のプロパティに入れる。
  // インターフェースには継承元が無い（null を渡して作る）。
  const scriptInit = (name, index, chain) => [
    0xd0, 0x30, 0x65, 0x00, // getlocal_0; pushscope; getscopeobject 0
    ...chain.slice(0, -1).flatMap((base) => [0x60, ...u30(Q(base)), 0x30]), // getlex X; pushscope
    ...(chain.length ? [0x60, ...u30(Q(chain[chain.length - 1])), 0x2a, 0x30] : [0x20]), // getlex 継承元; dup; pushscope ／ pushnull
    0x58, ...u30(index), // newclass
    ...new Array(chain.length).fill(0x1d), // popscope
    0x68, ...u30(Q(name)), 0x47, // initproperty 名前; returnvoid
  ];
  // クラスの並び: 補助クラス、最後に Main。クラス i のメソッドは 3i（コンストラクタ）、3i+1（クラスの初期化）、3i+2（スクリプトの初期化）。
  const classes = [...extras.map((e) => ({ name: e.name, chain: e.isInterface ? [] : ['Object'], flags: [e.isInterface ? 0x05 : 0x01] })), {
    name: doc, chain: ['Object', 'EventDispatcher', 'DisplayObject', 'InteractiveObject', 'DisplayObjectContainer', 'Sprite', 'MovieClip'], flags: [0x09, 3], // sealed + protected 名前空間
  }];
  return [
    16, 0, 46, 0, // minor 16, major 46
    1, 1, 1, // int / uint / double なし
    ...u30(strings.length + 1), ...strings.flatMap((s) => [...u30(utf8(s).length), ...utf8(s)]),
    ...u30(namespaces.length + 1), ...namespaces.flatMap(([kind, name]) => [kind, ...u30(name)]),
    1, // 名前空間の組なし
    ...u30(qnames.length + 1), ...qnames.flatMap(([ns, name]) => [0x07, ...u30(ns), ...u30(S(name))]),
    ...u30(classes.length * 3), ...new Array(classes.length * 3).fill([0, 0, 0, 0]).flat(), // メソッド（引数なし、型なし、名前なし、フラグなし）
    0, // メタデータなし
    ...u30(classes.length),
    ...classes.flatMap((cls, i) => [...u30(Q(cls.name)), ...u30(cls.chain.length ? Q(cls.chain[cls.chain.length - 1]) : 0), ...cls.flags, 0, ...u30(i * 3), 0]), // instance: インターフェースなし、trait なし
    ...classes.flatMap((cls, i) => [...u30(i * 3 + 1), 0]), // class: trait なし
    ...u30(classes.length),
    ...classes.flatMap((cls, i) => [...u30(i * 3 + 2), 1, ...u30(Q(cls.name)), 0x04, 1, ...u30(i)]), // スクリプト: trait は「クラス（スロット 1）」
    ...u30(classes.length * 3),
    ...classes.flatMap((cls, i) => [
      ...body(i * 3, 1, cls.chain.length + 2, cls.chain.length ? [0xd0, 0x30, 0xd0, 0x49, 0x00, 0x47] : [0x47]), // getlocal_0; pushscope; getlocal_0; constructsuper 0; returnvoid
      ...body(i * 3 + 1, 1, cls.chain.length + 1, [0xd0, 0x30, 0x47]),
      ...body(i * 3 + 2, 3, 1, scriptInit(cls.name, i, cls.chain)),
    ]),
  ];
}

// 無圧縮の SWF の、ルートのタグの位置 { code, offset, end }。
function parseTags(bytes) {
  const tags = [];
  for (let at = 8 + Math.ceil((5 + (bytes[8] >> 3) * 4) / 8) + 4; at < bytes.length;) {
    const head = bytes.readUInt16LE(at);
    const long = (head & 0x3f) === 0x3f;
    const end = at + (long ? 6 + bytes.readUInt32LE(at + 2) : 2 + (head & 0x3f));
    tags.push({ code: head >> 6, offset: at, end });
    at = end;
  }
  return { bytes, tags };
}

function build(name) {
  const source = readFileSync(join(srcDir, `${name}.as`), 'utf8');
  const lines = source.split('\n');
  const classAt = lines.findIndex((l) => l.startsWith('//// class'));
  const membersAt = lines.findIndex((l) => l.startsWith('//// members'));
  const bodyEnd = membersAt >= 0 ? membersAt : classAt >= 0 ? classAt : lines.length;
  const members = membersAt >= 0 ? lines.slice(membersAt + 1, classAt >= 0 ? classAt : lines.length).join('\n') : '';
  // 補助のクラスとインターフェースは、宣言ごとに 1 ファイルの公開クラスにする（宣言の順に取り込む）。
  const outer = [];
  for (const line of classAt >= 0 ? lines.slice(classAt + 1) : []) {
    const head = /^(?:dynamic |final )*(class|interface) (\w+)/.exec(line);
    if (head) outer.push({ name: head[2], isInterface: head[1] === 'interface', lines: [] });
    if (!outer.length) throw new Error(`${name}: 「//// class」の後ろは、class か interface の宣言で始める`);
    outer[outer.length - 1].lines.push(line);
  }
  const frames = Number(/^\/\/ frames: (\d+)/m.exec(source)?.[1] ?? 1); // メインタイムラインのフレーム数
  const stageSize = /^\/\/ size: (\d+)x(\d+)/m.exec(source);
  const doc = /^\/\/ document: (\w+)/m.exec(source)?.[1] ?? 'Main'; // 文書クラスの名前（読み込まれる側のムービーで、読み込む側の Main と分けるため）
  // スプライトと、その配置。キャラクタ ID は 1 が四角形、2 以降がスプライト。深度は 1 が四角形、2 以降が置いた順。
  const sprites = [...source.matchAll(/^\/\/ sprite: (\w+)(?: frames=(\d+))?(?: defined=(\d+))?/gm)].map((m, i) => ({ cls: m[1], frames: Number(m[2] ?? 1), defined: Number(m[3] ?? 0), id: i + 2 }));
  const places = [...source.matchAll(/^\/\/ place: (\w+)(.*)$/gm)].map((m) => ({ cls: m[1], ...Object.fromEntries(m[2].trim().split(/\s+/).filter(Boolean).map((kv) => kv.split('='))) }));
  // テキストフィールド (DefineEditText)。キャラクタ ID は 100 以降、深度は 50 以降。
  const fields = [...source.matchAll(/^\/\/ field: (.*)$/gm)].map((m, i) => ({ id: 100 + i, depth: 50 + i, ...Object.fromEntries(m[1].trim().split(/\s+/).map((kv) => kv.split('='))) }));
  const editText = (field) => {
    // 枠は (0, 0)-(2000, 400) twips。RECT は 5 ビットの桁数と、その桁数の 4 つの値（xmin, xmax, ymin, ymax）。
    const bits = `01100${[0, 2000, 0, 400].map((v) => v.toString(2).padStart(12, '0')).join('')}`.padEnd(56, '0');
    const rect = bits.match(/.{8}/g).map((byte) => parseInt(byte, 2));
    return tag(37, [...u16(field.id), ...rect, 0x80, 0x00, 0, ...utf8(field.text ?? ''), 0]); // フラグは「初期の文字列あり」だけ。変数名は空
  };
  // サウンド（22050 Hz、16 ビットの PCM）。キャラクタ ID は 200 以降。
  const sounds = [...source.matchAll(/^\/\/ sound: (\w+)(?: seconds=([\d.]+))?/gm)].map((m, i) => ({ cls: m[1], seconds: Number(m[2] ?? 0.3), id: 200 + i }));
  // メインタイムラインのストリーム音（最初と最後のフレーム）。
  const stream = /^\/\/ stream: (\d+)-(\d+)/m.exec(source)?.slice(1).map(Number);
  // バイナリデータ。キャラクタ ID は 300 以降。
  const binaries = [...source.matchAll(/^\/\/ binary: (\w+) text=(\S+)/gm)].map((m, i) => ({ cls: m[1], text: m[2], id: 300 + i }));
  // シーンとフレームラベル（DefineSceneAndFrameLabelData。フレーム番号は 0 始まりで書く）。
  const sceneLines = [...source.matchAll(/^\/\/ scene: (\S+) frame=(\d+)/gm)].map((m) => [Number(m[2]) - 1, m[1]]);
  const labelLines = [...source.matchAll(/^\/\/ label: (\S+) frame=(\d+)/gm)].map((m) => [Number(m[2]) - 1, m[1]]);
  const frameLabels = [...source.matchAll(/^\/\/ framelabel: (\S+) frame=(\d+)/gm)].map((m) => [Number(m[2]), m[1]]);
  const sceneTag = () => {
    const scenes = sceneLines.length ? sceneLines : [[0, 'Scene 1']];
    return tag(86, [u30(scenes.length), ...scenes.flatMap(([at, s]) => [...u30(at), ...utf8(s), 0]), u30(labelLines.length), ...labelLines.flatMap(([at, s]) => [...u30(at), ...utf8(s), 0])].flat());
  };
  const symbolClass = (list) => tag(76, [...u16(list.length), ...list.flatMap((symbol) => [...u16(symbol.id), ...utf8(symbol.cls), 0])]);
  const timeline = (owner, count, shape) => {
    const mine = places.filter((p) => (p.in ?? doc) === owner);
    const tags = [];
    if (owner === doc && stream) tags.push(SoundStreamHead(1, 5512, STREAM_TONE_SAMPLES));
    for (let f = 1; f <= count; f++) {
      if (owner === doc) for (const sprite of sprites) if (sprite.defined === f) tags.push(symbolClass([sprite]));
      if (owner === doc && stream && f >= stream[0] && f <= stream[1]) tags.push(streamToneBlock(f));
      if (f === 1 && shape) tags.push(PlaceObject2({ depth: 1, id: 1 }));
      if (f === 1 && owner === doc) for (const field of fields) tags.push(PlaceObject2({ depth: field.depth, id: field.id, name: field.name, matrix: { tx: Number(field.x ?? 0) * 20, ty: Number(field.y ?? 0) * 20 } }));
      mine.forEach((p, i) => {
        const sprite = p.cls === 'Square' ? { id: 1 } : sprites.find((sp) => sp.cls === p.cls); // Square は四角形そのもの
        if (!sprite) throw new Error(`${name}: place の ${p.cls} に sprite の宣言が無い`);
        if (Number(p.frame ?? 1) === f) tags.push(PlaceObject2({ depth: i + 2, id: sprite.id, name: p.name, matrix: { tx: Number(p.x ?? 0) * 20, ty: Number(p.y ?? 0) * 20 } }));
        if (Number(p.until ?? 0) === f) tags.push(RemoveObject2(i + 2));
      });
      if (owner === doc) for (const [at, label] of frameLabels) if (at === f) tags.push(tag(43, [...utf8(label), 0]));
      tags.push(ShowFrame());
    }
    return tags;
  };
  const pack = (declaration) => `package
{
   import flash.accessibility.*;
   import flash.desktop.*;
   import flash.display.*;
   import flash.errors.*;
   import flash.events.*;
   import flash.external.*;
   import flash.filters.*;
   import flash.geom.*;
   import flash.media.*;
   import flash.net.*;
   import flash.system.*;
   import flash.text.*;
   import flash.printing.*;
   import flash.ui.*;
   import flash.utils.*;
   import flash.utils.flash_proxy;
   import flash.xml.*;

${declaration}
}
`;
  const dir = join(workDir, name);
  rmSync(dir, { recursive: true, force: true });
  const units = [...outer.map((unit) => ({ name: unit.name, text: pack(`public ${unit.lines.join('\n')}`) })), {
    name: doc,
    text: pack(`   public class ${doc} extends MovieClip
   {
      public function ${doc}()
      {
         super();
${lines.slice(0, bodyEnd).join('\n')}
      }
${members}
   }`),
  }];
  const abc = baseABC(outer, doc);
  mkdirSync(dir, { recursive: true });
  const base = join(dir, 'base.swf');
  writeFileSync(base, swf({
    version: 15,
    zlib: /^\/\/ zlib\b/m.test(source),
    ...(stageSize ? { width: Number(stageSize[1]), height: Number(stageSize[2]) } : {}),
    frames,
    tags: [
      tag(69, [/^\/\/ network\b/m.test(source) ? 0x09 : 0x08, 0, 0, 0]), // FileAttributes: ActionScript3（と UseNetwork）
      tag(9, [255, 255, 255]),
      ...(sprites.length || places.length ? [square(1, 800, [0x33, 0x66, 0x99])] : []),
      ...sprites.map((sprite) => DefineSprite(sprite.id, sprite.frames, [...timeline(sprite.cls, sprite.frames, true), End()])),
      ...fields.map(editText),
      ...sounds.map((sound) => DefineSound(sound.id, 3, 22050, Math.round(22050 * sound.seconds), pcmBytes(tone(22050, sound.seconds)))),
      ...(sceneLines.length || labelLines.length ? [sceneTag()] : []),
      ...binaries.map((binary) => tag(87, [...u16(binary.id), ...u32(0), ...utf8(binary.text)])),
      tag(82, [...u32(1), ...utf8('frame1'), 0, ...abc], true), // DoABC（遅延初期化）
      symbolClass([...sprites.filter((sprite) => !sprite.defined), ...sounds, ...binaries, { id: 0, cls: doc }]), // SymbolClass: スプライト、サウンド、バイナリデータ、メインタイムライン
      ...timeline(doc, frames, false), End(),
    ],
  }));
  // 実機と照合できないテスト（「// unverified:」の行がある）は as3x- にして、実機の出力と比べるテストの対象から外す。
  const out = join(outDir, `${/^\/\/ unverified:/m.test(source) ? 'as3x' : 'as3'}-${name}.swf`);
  // 1 クラスずつ取り込む（後のクラスが、先に取り込んだクラスのメンバーを参照できるように）。
  let from = base;
  units.forEach((unit, i) => {
    const scripts = join(dir, `scripts${i}`);
    mkdirSync(scripts, { recursive: true });
    writeFileSync(join(scripts, `${unit.name}.as`), unit.text);
    const to = i === units.length - 1 ? out : join(dir, `step${i}.swf`);
    let log;
    try {
      log = execFileSync('java', ['-jar', ffdec, '-importScript', from, to, scripts], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) {
      throw new Error(`${name}: FFDec が失敗 (${unit.name}): ${e.stderr || e.message}`);
    }
    if (/SEVERE|Exception|error/i.test(log)) throw new Error(`${name}: FFDec の出力に誤りがある (${unit.name}):\n${log}`);
    from = to;
  });
  // ほかの SWF のコードは、FFDec がクラスを探し間違えないように、取り込みが済んでから加える。
  const added = [...source.matchAll(/^\/\/ code: (\w+) frame=(\d+)/gm)];
  if (added.length) {
    const bytes = readFileSync(out);
    const { tags } = parseTags(bytes);
    const shows = tags.filter((t) => t.code === 1);
    for (const [, from, frame] of added.reverse()) {
      const code = parseTags(readFileSync(join(outDir, `as3-${from}.swf`)));
      const abc = code.tags.find((t) => t.code === 82);
      const at = shows[Number(frame) - 1].offset;
      const joined = Buffer.concat([readFileSync(out).subarray(0, at), code.bytes.subarray(abc.offset, abc.end), readFileSync(out).subarray(at)]);
      joined.writeUInt32LE(joined.length, 4);
      writeFileSync(out, joined);
    }
  }
  console.log(out.slice(outDir.length + 1));
}

const names = process.argv.length > 2 ? process.argv.slice(2) : readdirSync(srcDir).filter((f) => f.endsWith('.as')).map((f) => f.slice(0, -3)).sort();
for (const name of names) build(name);
