// 鳴っている音の管理。
//
// 実際に音を出すのは「出力」（Movie.load の audio オプション。ブラウザでは audio/webaudio.js）で、ここは DOM に依らない。
// 出力が無くても、どの音がいつまで鳴っているかはここで追う（スクリプトから見える再生位置や、鳴り終わりの通知のため）。
//
// 出力のインターフェース:
//   prepare(sounds): Promise          再生前の準備（復号など）。sounds はこのムービーの全サウンド
//   play(sound, options): handle      鳴らし始める。options = { offset, inPoint, outPoint, loops, envelope, volume }
//                                       offset / inPoint / outPoint は秒（outPoint が無ければ最後まで）。envelope は
//                                       [{ time: 秒, left, right }]（0〜1）。volume は { ll, lr, rl, rr }（0〜1 を基準とする倍率）
//   stop(handle)                      止める
//   setVolume(handle, volume)         音量を変える
//   append(handle, sound, options)    （省略できる）続きの音を、途切れないようにつなぐ。受け取りながら再生する間のストリーム音に使う。
//                                       options = { time, inPoint }: play の offset と同じ数え方で time 秒の位置から、sound の
//                                       inPoint 秒から後を鳴らす（inPoint より前には、つなぎ目の手前の音が入っている）。つなぐ handle は、play の options に open: true を付けて作る
import { scanMP3 } from '../audio/decode.js';

// 受け取りながら再生する間のストリーム音:
const QUEUE_AHEAD = 2; // 鳴らす分の残りがこの秒数を切ったら、それまでに届いた分をつなぐ（細切れにつながないように、切るまでは待つ）
const JOIN_LEAD = 0.01; // つなぐ音の前に付ける分（秒）。出力が、つなぎ目を滑らかにするのに使う
const MP3_LEAD = 0.3; // MP3 では、もっと前から付ける。MP3 のフレームの復号は、前のフレームのデータと波形に依る

const UNITY = { ll: 1, lr: 0, rl: 0, rr: 1 };

/**
 * 読み込んだ MP3 ファイルを、鳴らせるサウンドにする（Sound.loadSound / Sound.load 用）。MP3 でなければ null。
 * 先頭の ID3v2 タグは読み飛ばす。復号は、鳴らすときに出力（ブラウザでは decodeAudioData）が行う。
 */
export function loadedMP3(bytes) {
  let start = 0;
  if (bytes.length >= 10 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) { // "ID3"
    // 大きさは、各バイトの下位 7 ビットを並べた 28 ビット。フッタがあれば、さらに 10 バイト。
    start = 10 + ((bytes[6] & 0x7f) << 21 | (bytes[7] & 0x7f) << 14 | (bytes[8] & 0x7f) << 7 | (bytes[9] & 0x7f)) + (bytes[5] & 0x10 ? 10 : 0);
  }
  const data = bytes.subarray(Math.min(start, bytes.length));
  const scan = scanMP3(data);
  if (!scan.frames) return null;
  return { id: -1, format: 'mp3', rate: scan.rate, bits: 16, channels: scan.channels, sampleCount: scan.samples, seekSamples: 0, data };
}

/** サウンドの長さ（秒）。 */
export function soundSeconds(sound) {
  return sound.sampleCount / sound.rate;
}

export class SoundMixer {
  /** @param {{ now: () => number }} movie  @param {object | null} output */
  constructor(movie, output = null) {
    this.movie = movie;
    this.output = output;
    this.playing = []; // { sound, owner, handle, startedAt, seconds, stream, onComplete }
    this.volumes = new Map(); // クリップ（null は全体）→ { ll, lr, rl, rr }。Sound オブジェクトが設定する
  }

  // owner（音を鳴らしたクリップ）にかかる音量。全体の音量と、そのクリップから上の各クリップの音量の積。
  // gain は、その音だけにかかる倍率（AS3 の SoundChannel の音量）。
  #volume(owner, gain = null) {
    const all = this.volumes.get(null) ?? UNITY;
    let v = gain ? { ll: gain.ll * all.ll + gain.lr * all.rl, lr: gain.ll * all.lr + gain.lr * all.rr, rl: gain.rl * all.ll + gain.rr * all.rl, rr: gain.rl * all.lr + gain.rr * all.rr } : all;
    for (let clip = owner; clip; clip = clip.parent) {
      const w = this.volumes.get(clip);
      if (w) v = { ll: v.ll * w.ll + v.lr * w.rl, lr: v.ll * w.lr + v.lr * w.rr, rl: v.rl * w.ll + v.rr * w.rl, rr: v.rl * w.lr + v.rr * w.rr };
    }
    return v;
  }

  /**
   * イベント音を鳴らす（StartSound、ボタンの音、Sound.start）。
   * @param {object} sound  parseDefineSound の結果
   * @param {object} info   parseSoundInfo の結果（位置は 44100 Hz 換算のサンプル数）
   * @param {object | null} owner  音を鳴らしたクリップ
   * @param {(() => void) | null} onComplete  鳴り終わったときに呼ぶ
   * @param {object | null} gain  この音だけにかける倍率 { ll, lr, rl, rr }
   * @returns {object | null} 鳴らし始めた音（鳴らさなかったら null）
   */
  start(sound, info, owner = null, onComplete = null, gain = null) {
    if (info.stop) {
      this.stop((p) => p.sound === sound);
      return null;
    }
    if (info.noMultiple && this.playing.some((p) => p.sound === sound)) return null;
    const total = soundSeconds(sound);
    const inPoint = Math.min((info.inPoint ?? 0) / 44100, total);
    const outPoint = info.outPoint === undefined ? total : Math.max(inPoint, Math.min(info.outPoint / 44100, total));
    const loops = Math.max(1, info.loops ?? 1);
    const envelope = info.envelope?.map((e) => ({ time: e.position / 44100, left: e.left / 32768, right: e.right / 32768 }));
    const entry = {
      sound, owner, onComplete, gain, stream: false, startedAt: this.movie.now(), seconds: (outPoint - inPoint) * loops, inPoint,
      handle: this.output?.play(sound, { offset: 0, inPoint, outPoint, loops, envelope, volume: this.#volume(owner, gain) }) ?? null,
    };
    if (this.playing.length < 64) this.playing.push(entry); // 同時に鳴らす数の上限
    else this.output?.stop(entry.handle);
    return entry;
  }

  /** 条件に合う音を止める（鳴り終わりの通知はしない）。 */
  stop(match = () => true) {
    for (const p of this.playing.filter(match)) this.output?.stop(p.handle);
    this.playing = this.playing.filter((p) => !match(p));
  }

  /**
   * タイムラインに沿って流れる音（ストリーム）を、クリップの今のフレームに合わせる。フレームごとに呼ぶ。
   * クリップが再生中で、そのフレームに音のデータがあれば鳴らし続ける。前のフレームからの続きでなければ、その位置から鳴らし直す。
   */
  syncStream(clip) {
    const stream = clip.frames.stream;
    if (!stream) return;
    const current = this.playing.find((p) => p.stream && p.owner === clip);
    const offset = clip.playing && !clip.removed && !clip.waiting ? stream.offsets.get(clip.currentFrame) : undefined;
    if (offset === undefined) {
      if (current) this.stop((p) => p === current);
      return;
    }
    // 受け取りながら再生するときは、鳴り始めるまでに続きが途切れるなら、まだ鳴らさない（鳴らしてすぐ止めることになる）。
    if (!current && clip.soundWaits()) return;
    if (current && current.nextFrame === clip.currentFrame) {
      current.nextFrame = clip.currentFrame + 1;
      this.#extend(current, stream);
      return;
    }
    if (current) this.stop((p) => p === current);
    // 全部届いていれば 1 本の音を、まだなら、今のフレームから、届いているところまでを鳴らす（続きは #extend でつなぐ）。
    const open = !stream.sound;
    const { sound, base } = open ? streamChunk(stream, stream.parts.findIndex((p) => p.frame === clip.currentFrame)) : { sound: stream.sound, base: 0 };
    const seconds = offset / sound.rate;
    this.playing.push({
      sound, owner: clip, onComplete: null, stream: true, nextFrame: clip.currentFrame + 1,
      base, next: open ? stream.parts.length : null, // next: 次につなぐ parts の番号（全部を鳴らしていれば null）
      startedAt: this.movie.now() - seconds * 1000, seconds: soundSeconds(sound), inPoint: 0,
      handle: this.output?.play(sound, { offset: Math.max(0, seconds - base), inPoint: 0, outPoint: undefined, loops: 1, volume: this.#volume(clip), open }) ?? null,
    });
  }

  // 鳴らし始めた後に届いたストリーム音を、鳴っている音 entry の後ろにつなぐ。
  #extend(entry, stream) {
    if (entry.next === null || entry.next >= stream.parts.length) return;
    const end = stream.parts[entry.next].at; // ここまでは、もう渡してある
    const skip = streamSkip(entry.sound);
    if (end - skip - (this.movie.now() - entry.startedAt) / 1000 > QUEUE_AHEAD) return;
    const { sound, base } = streamChunk(stream, entry.next);
    this.output?.append?.(entry.handle, sound, { time: end - skip - entry.base, inPoint: end - base });
    entry.next = stream.parts.length;
  }

  /**
   * 音の出力が（利用者の操作で）有効になったときに呼ぶ。流れの途中の音は、有効になる前に鳴らし始めた位置からずれているので、
   * 止めて、今の位置から鳴らし直させる（タイムラインのストリーム音は次のフレームで、FLV の音声はその場で）。
   */
  resync() {
    const restart = this.playing.filter((p) => p.restart);
    this.stop((p) => p.stream || p.restart);
    for (const p of restart) p.restart();
  }

  /** 鳴り終わった音を片付け、鳴り終わりを通知する。フレームごとに呼ぶ。 */
  update() {
    const now = this.movie.now();
    const done = this.playing.filter((p) => !p.stream && now - p.startedAt >= p.seconds * 1000);
    if (!done.length) return;
    this.playing = this.playing.filter((p) => !done.includes(p));
    for (const p of done) p.onComplete?.();
  }

  /** クリップ（null は全体）の音量を設定し、鳴っている音に反映する。 */
  setVolume(clip, volume) {
    this.volumes.set(clip, volume);
    for (const p of this.playing) this.output?.setVolume?.(p.handle, this.#volume(p.owner, p.gain));
  }

  /** 鳴っている音 entry だけにかける倍率を変える。 */
  setGain(entry, gain) {
    entry.gain = gain;
    if (this.playing.includes(entry)) this.output?.setVolume?.(entry.handle, this.#volume(entry.owner, gain));
  }

  getVolume(clip) {
    return this.volumes.get(clip) ?? UNITY;
  }
}

/**
 * タイムライン上のストリーム音（SoundStreamHead と各フレームの SoundStreamBlock）を、1 本のサウンドにまとめる。
 * @param {object} head  parseSoundStreamHead の結果
 * @param {Array<{ frame: number, sampleCount: number, seekSamples: number, data: Uint8Array }>} blocks
 * @returns {{ sound: object, offsets: Map<number, number> }} offsets はフレーム番号 → そのフレームの先頭のサンプル位置
 */
export function buildStream(head, blocks) {
  const offsets = new Map();
  const size = blocks.reduce((n, b) => n + b.data.length, 0);
  const data = new Uint8Array(size);
  let at = 0, samples = 0;
  for (const block of blocks) {
    offsets.set(block.frame, samples);
    data.set(block.data, at);
    at += block.data.length;
    samples += block.sampleCount;
  }
  const sound = { id: -1, format: head.format, rate: head.rate, bits: head.bits, channels: head.channels, sampleCount: samples, seekSamples: head.latencySeek, data };
  // ADPCM のストリームは、ブロックごとに独立した ADPCM データ。まとめて復号できないので、ブロックの境界を残す。
  if (head.format === 'adpcm') sound.blocks = blocks.map((b) => ({ data: b.data, sampleCount: b.sampleCount }));
  if (head.format === 'mp3') sound.sampleCount = Math.max(samples, scanMP3(data).samples);
  return { sound, offsets };
}

/**
 * 受け取りながら再生する間の、ストリーム音。届いたブロックを stream（最初は undefined）に足して返す。全部届いたら、buildStream の
 * 結果（sound）を足す。
 * offsets は buildStream と同じ。parts は { frame, sampleCount, data, at }。at は、全部を続けて復号したときの、そのブロックの始まり（秒）。
 */
export function growStream(stream, head, blocks) {
  stream ??= { head, offsets: new Map(), parts: [], samples: 0, end: 0, sound: null };
  for (const block of blocks.slice(stream.parts.length)) {
    stream.offsets.set(block.frame, stream.samples);
    stream.parts.push({ ...block, at: stream.end });
    stream.samples += block.sampleCount;
    const scan = head.format === 'mp3' ? scanMP3(block.data) : null;
    stream.end += scan ? (scan.rate ? scan.samples / scan.rate : 0) : block.sampleCount / head.rate;
  }
  return stream;
}

// parts の from 番目から、届いているところまでを、1 本のサウンドにする。base は、その音の先頭の at（つなぐために、from より少し前から始まる）。
function streamChunk({ head, parts }, from) {
  let first = from;
  const lead = head.format === 'mp3' ? MP3_LEAD : JOIN_LEAD;
  while (first > 0 && parts[from].at - parts[first].at < lead) first--;
  return { sound: buildStream(head, parts.slice(first)).sound, base: parts[first].at };
}

/** MP3 の先頭の読み飛ばし（SeekSamples）の秒数。復号した音は、この分だけ後ろにずれている。 */
export function streamSkip(sound) {
  return sound.format === 'mp3' ? Math.max(0, sound.seekSamples) / sound.rate : 0;
}
