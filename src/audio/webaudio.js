// Web Audio による音の出力（ブラウザ用）。player/sound.js の SoundMixer から呼ばれる。
//
//   const audio = new WebAudioOutput();
//   const movie = await Movie.load(bytes, { audio });
//   canvas.addEventListener('pointerdown', () => audio.resume()); // ブラウザは利用者の操作があるまで音を出さない
import { streamSkip } from '../player/sound.js';
import { decodeADPCM, decodeSound } from './decode.js';

// 続きをつなぐ音は、終わりの HOLD 秒（MP3 では、もう少し長い。holdOf）は続きの方で鳴らし、その始めの FADE 秒で入れ替える（同じ波形なので、混ぜても音は変わらない）。
// 端までそのまま鳴らしてつなぐと、境目が出力のサンプルの間に来たときに、1 サンプルだけ抜けるか重なって、雑音になる。
const HOLD = 0.005, FADE = 0.003;
// MP3 では、さらに手前でつなぐ。Safari の復号の結果は、末尾のこのサンプル数（復号器の遅れの分）が、いつも無音になる。
const MP3_TAIL = 529;
const holdOf = (sound) => HOLD + (sound.format === 'mp3' ? MP3_TAIL / sound.rate : 0);

export class WebAudioOutput {
  #buffers = new WeakMap(); // サウンド → AudioBuffer、または復号中の Promise

  /** @param {AudioContext} [context] */
  constructor(context = new AudioContext()) {
    this.context = context;
    // 出力の手前に計測用のノードを挟む（音が出ているかを level() で確かめられる）。
    this.analyser = context.createAnalyser();
    this.analyser.connect(context.destination);
  }

  /** 利用者の操作を受けて、音を出せる状態にする。 */
  resume() {
    return this.context.state === 'suspended' ? this.context.resume() : Promise.resolve();
  }

  /** いま出ている音の大きさ（0〜1 の実効値）。 */
  level() {
    const data = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(data);
    return Math.sqrt(data.reduce((sum, v) => sum + v * v, 0) / data.length);
  }

  /** 再生前に、全サウンドを復号しておく。 */
  async prepare(sounds) {
    await Promise.all(sounds.map((sound) => this.#buffer(sound)));
  }

  // サウンドを AudioBuffer にする。PCM と ADPCM はその場で、MP3 と AAC（FLV の音声）はブラウザの復号（非同期）で。
  // chunk は、ストリーム音の一部か。MP3 を、出力の周波数に変えずに復号する（変えると、区切りの位置がサンプルの間にずれて、つなぎ目が乱れる）。
  #buffer(sound, chunk = false) {
    if (this.#buffers.has(sound)) return this.#buffers.get(sound);
    let result;
    if (sound.format === 'mp3' || sound.format === 'aac') {
      // decodeAudioData は渡したバッファを使い切るので、写しを渡す。
      result = (chunk ? new OfflineAudioContext(1, 1, sound.rate) : this.context).decodeAudioData(sound.data.slice().buffer).then((buffer) => {
        this.#buffers.set(sound, buffer);
        return buffer;
      }, () => {
        this.#buffers.set(sound, null);
        return null;
      });
    } else {
      // ストリームの ADPCM は、フレームごとのブロックが独立したデータなので、1 つずつ復号してつなぐ。
      const pcm = sound.blocks
        ? { rate: sound.rate, channels: this.#joinBlocks(sound) }
        : decodeSound(sound);
      result = pcm && pcm.channels[0].length ? this.#toBuffer(pcm) : null;
    }
    this.#buffers.set(sound, result);
    return result;
  }

  #joinBlocks(sound) {
    const parts = sound.blocks.map((b) => decodeADPCM(b.data, sound.channels, b.sampleCount));
    return Array.from({ length: sound.channels }, (_, c) => {
      const out = new Int16Array(parts.reduce((n, p) => n + p[c].length, 0));
      let at = 0;
      for (const p of parts) {
        out.set(p[c], at);
        at += p[c].length;
      }
      return out;
    });
  }

  #toBuffer({ rate, channels }) {
    const buffer = this.context.createBuffer(channels.length, channels[0].length, rate);
    channels.forEach((samples, c) => {
      const out = buffer.getChannelData(c);
      for (let i = 0; i < samples.length; i++) out[i] = samples[i] / 32768;
    });
    return buffer;
  }

  /**
   * 鳴らし始める。
   * @param {object} sound
   * @param {{ offset: number, inPoint: number, outPoint?: number, loops: number,
   *           envelope?: Array<{ time: number, left: number, right: number }>, volume: { ll, lr, rl, rr }, open?: boolean }} options
   *   open: 後から append で続きをつなぐ
   * @returns {object} stop / setVolume / append に渡す handle
   */
  play(sound, options) {
    // sources: 鳴っているか、これから鳴る音。input: それをつなぐ先。zero: offset が 0 の位置にあたる時刻（open のとき）
    const handle = { stopped: false, sources: new Set(), input: null, gains: null, volume: options.volume, zero: 0, begun: null };
    // 音を出せない状態（利用者の操作を待っている間）に予約すると、出せるようになった瞬間にまとめて鳴ってしまう。鳴らさずに捨てる。
    if (this.context.state !== 'running') return handle;
    const start = (buffer) => {
      if (handle.stopped) return;
      const ctx = this.context;
      const duration = buffer?.duration ?? 0;
      const skip = streamSkip(sound); // MP3 の先頭の読み飛ばし（SeekSamples）ぶんだけ、位置を後ろへずらす。
      const inPoint = Math.min(options.inPoint + skip, duration);
      const outPoint = Math.min((options.outPoint ?? duration - skip) + skip, duration);
      const span = Math.max(0, outPoint - inPoint);
      if (span <= 0 && !options.open) return;
      // モノラルは左右に同じ音を出す。左右それぞれに音量の変化（エンベロープ）を掛け、その後で Sound の変換（左右の混ぜ方）を掛ける。
      const stereo = ctx.createGain();
      stereo.channelCount = 2;
      stereo.channelCountMode = 'explicit';
      stereo.channelInterpretation = 'speakers';
      const splitter = ctx.createChannelSplitter(2);
      const merger = ctx.createChannelMerger(2);
      const envelope = [ctx.createGain(), ctx.createGain()];
      const now = ctx.currentTime;
      (options.envelope ?? []).forEach((point, i) => {
        const at = now + Math.max(0, point.time - options.offset);
        for (const [gain, value] of [[envelope[0], point.left], [envelope[1], point.right]]) {
          if (i === 0) gain.gain.setValueAtTime(value, now);
          gain.gain.linearRampToValueAtTime(value, at);
        }
      });
      // ll: 左 → 左、lr: 左 → 右、rl: 右 → 左、rr: 右 → 右
      const gains = { ll: ctx.createGain(), lr: ctx.createGain(), rl: ctx.createGain(), rr: ctx.createGain() };
      stereo.connect(splitter);
      splitter.connect(envelope[0], 0);
      splitter.connect(envelope[1], 1);
      envelope[0].connect(gains.ll).connect(merger, 0, 0);
      envelope[0].connect(gains.lr).connect(merger, 0, 1);
      envelope[1].connect(gains.rl).connect(merger, 0, 0);
      envelope[1].connect(gains.rr).connect(merger, 0, 1);
      merger.connect(this.analyser);
      handle.input = stereo;
      handle.gains = gains;
      handle.output = merger;
      this.setVolume(handle, handle.volume);
      if (options.open) {
        // 続きを、サンプルの単位でずれないようにつなぐため、始める時刻を決めて鳴らす。
        const when = ctx.currentTime + 0.01;
        handle.zero = when - options.offset;
        if (buffer) this.#schedule(handle, buffer, when, inPoint + options.offset, holdOf(sound));
        return;
      }
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(stereo);
      handle.sources.add(source);
      const loops = Math.max(1, options.loops);
      const offset = Math.min(options.offset, span * loops);
      if (loops > 1) {
        source.loop = true;
        source.loopStart = inPoint;
        source.loopEnd = outPoint;
      }
      source.start(0, inPoint + (offset % span), span * loops - offset);
      source.onended = () => handle.output.disconnect();
    };
    const buffer = this.#buffer(sound, options.open);
    if (buffer instanceof Promise) handle.begun = buffer.then(start); // MP3 の復号が済んでから鳴らす
    else handle.begun = Promise.resolve(start(buffer));
    return handle;
  }

  /**
   * open で鳴らし始めた音の続きをつなぐ。つなぐ時刻を過ぎていれば、過ぎた分を飛ばす。
   * @param {object} handle
   * @param {object} sound
   * @param {{ time: number, inPoint: number }} options  player/sound.js の冒頭を参照
   */
  async append(handle, sound, { time, inPoint }) {
    if (!handle?.begun) return; // 音を出せない状態で始めたもの
    const buffer = await this.#buffer(sound, true);
    await handle.begun;
    if (!buffer || handle.stopped) return;
    const hold = holdOf(sound);
    const when = handle.zero + time - hold;
    const late = Math.max(0, this.context.currentTime - when);
    this.#schedule(handle, buffer, when + late, inPoint - hold + late, hold, true);
  }

  // buffer の from 秒から後を、終わりの hold 秒を残して、時刻 when から鳴らす（fadeIn なら、前の音と入れ替えながら）。start の offset は、サンプルの単位に
  // 丸められるので、その分だけ時刻の方をずらす。
  #schedule(handle, buffer, when, from, hold, fadeIn = false) {
    const offset = Math.ceil(from * buffer.sampleRate - 1e-3) / buffer.sampleRate;
    const seconds = buffer.duration - hold - offset;
    if (seconds <= 0) return;
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    const fade = this.context.createGain();
    source.connect(fade).connect(handle.input);
    if (fadeIn) {
      fade.gain.setValueAtTime(0, when);
      fade.gain.linearRampToValueAtTime(1, when + FADE);
    }
    const end = when - from + buffer.duration - hold;
    fade.gain.setValueAtTime(1, Math.max(end, when + FADE));
    fade.gain.linearRampToValueAtTime(0, Math.max(end, when + FADE) + FADE);
    source.onended = () => { fade.disconnect(); handle.sources.delete(source); };
    source.start(when + offset - from, offset, seconds + FADE);
    handle.sources.add(source);
  }

  stop(handle) {
    if (!handle || handle.stopped) return;
    handle.stopped = true;
    for (const source of handle.sources) {
      try {
        source.stop();
      } catch {
        // まだ始まっていない
      }
    }
    handle.output?.disconnect();
  }

  setVolume(handle, volume) {
    if (!handle) return;
    handle.volume = volume;
    if (handle.gains) for (const key of ['ll', 'lr', 'rl', 'rr']) handle.gains[key].gain.value = volume[key];
  }
}
