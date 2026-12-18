// 解析ページの見本（サムネイルとプレビュー）。ブラウザでだけ動く。
//   - シェイプ・文字・スプライト: 定義を 1 つ置いた最小の SWF を、既存の描画（CanvasRenderer）で描く。
//   - 画像（DefineBits など）: 画素にして（圧縮されたものは decodeImage で）、そのまま描く。
//   - ビデオ（DefineVideoStream）: プレイヤーと同じ復号（player/video.js の embeddedSequence）でフレームを描く。
//     詳細欄では、再生・停止とフレームのスライダーを付ける。
//   - 音（DefineSound）: プレイヤーと同じ復号（ADPCM・PCM は自前、MP3 はブラウザ）で波形を描く。詳細欄では、再生・停止を付ける。
// サムネイルは、画面に見えてから 1 つずつ描く（多いと重いため）。
import { decodeSound } from '../src/audio/decode.js';
import { Movie } from '../src/player/movie.js';
import { embeddedSequence, vp6Source } from '../src/player/video.js';
import { CanvasRenderer, decodeImage } from '../src/render/canvas.js';
import { parseBitmap } from '../src/swf/bitmap.js';
import { parseDefineSound } from '../src/swf/sound.js';
import { parseDefineVideoStream, parseVideoFrame } from '../src/swf/video.js';
import { miniSWF, previewKind } from './inspect.js';

// VP6 の復号器（LGPL、別のファイル）。再生ページと同じく、VP6 のビデオを描くときにだけ読み込む。
const VP6_URL = new URL('../src/video/vp6.js', import.meta.url).href;
const loadVP6 = () => import(VP6_URL).then((m) => m.VP6Decoder);

/**
 * 定義の見本を、長い辺が max（px）に収まる要素にする（ふつうは canvas）。描けなければ null。
 * controls が true なら（詳細欄）、ビデオと音に再生の操作を付ける。
 */
export async function drawPreview(report, row, max, controls = false) {
  const kind = previewKind(row.code);
  if (kind === 'image') return drawImage(report, row, max);
  if (kind === 'video') return drawVideo(report, row, max, controls);
  if (kind === 'sound') return drawSound(row, max, controls);
  if (kind !== null) return drawVector(report, row, max);
  return null;
}

async function drawVector(report, row, max) {
  const bytes = miniSWF(report.swf, row.id);
  if (!bytes) return null;
  const movie = await Movie.load(bytes, { decodeImage, now: () => 0 });
  const w = Math.max(1, (movie.frameSize.xmax - movie.frameSize.xmin) / 20);
  const h = Math.max(1, (movie.frameSize.ymax - movie.frameSize.ymin) / 20);
  const scale = max / Math.max(w, h);
  const canvas = document.createElement('canvas');
  const renderer = new CanvasRenderer(canvas);
  await renderer.prepare(movie);
  renderer.render(movie, scale);
  await renderer.decoded(); // 画像の復号を待ってから、もう一度描く
  renderer.render(movie, scale);
  return canvas;
}

async function drawImage(report, row, max) {
  const bmp = await parseBitmap(row.raw, report.jpegTables);
  const rgba = bmp.rgba ?? (await decodeImage(bmp.encoded)).rgba;
  const { width, height } = bmp;
  const pixels = new Uint8ClampedArray(rgba);
  if (bmp.alpha) for (let i = 0; i < bmp.alpha.length; i++) pixels[i * 4 + 3] = bmp.alpha[i];
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d').putImageData(new ImageData(pixels, width, height), 0, 0);
  // 表示の大きさは CSS で決める（描いた画素はそのまま）
  const k = max / Math.max(width, height); // 小さい画像も、指定の大きさまで拡大する（描いた画素は変えない）
  canvas.style.width = `${Math.round(width * k)}px`;
  canvas.style.height = `${Math.round(height * k)}px`;
  return canvas;
}

// --- サムネイルの遅延描画 ---
// root の中の .thumb（data-i で行を指す）を、画面に見えたものから順に描く。描けないものは ✕ を出す。
export function lazyThumbs(root, report, size = 72) {
  const queue = [];
  let busy = false;
  const pump = async () => {
    if (busy) return;
    busy = true;
    while (queue.length) {
      const { slot, row } = queue.shift();
      try {
        const canvas = await drawPreview(report, row, size);
        if (canvas) {
          canvas.style.maxWidth = `${size}px`;
          canvas.style.maxHeight = `${size}px`;
          slot.replaceChildren(canvas);
        } else {
          slot.textContent = '—';
        }
      } catch {
        slot.textContent = '✕';
      }
    }
    busy = false;
  };
  const io = new IntersectionObserver((entries) => {
    for (const en of entries) {
      if (!en.isIntersecting) continue;
      io.unobserve(en.target);
      queue.push({ slot: en.target, row: report.tags[Number(en.target.dataset.i)] });
    }
    pump();
  }, { root: null, rootMargin: '200px' });
  for (const slot of root.querySelectorAll('.thumb')) io.observe(slot);
  return io;
}

// --- ビデオ ---

// 絵（{ width, height, rgba }）を canvas に描く。表示の大きさは CSS で、長い辺を max に合わせる。
// 高さは auto にして、幅が画面に収まるよう縮んだときも縦横比を保つ（狭い画面で、はみ出さない）。
function putPicture(canvas, image, max) {
  if (canvas.width !== image.width || canvas.height !== image.height) {
    canvas.width = image.width;
    canvas.height = image.height;
    const k = max / Math.max(image.width, image.height);
    canvas.style.width = `${Math.round(image.width * k)}px`;
    canvas.style.height = 'auto';
  }
  canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(image.rgba), image.width, image.height), 0, 0);
}

async function drawVideo(report, row, max, controls) {
  const video = parseDefineVideoStream(row.raw);
  // このストリームの VideoFrame を、スプライトの中のものも含めて、フレーム番号ごとに集める
  const frames = new Map();
  const walk = (tags) => {
    for (const t of tags) {
      if (t.code === 61) {
        const f = parseVideoFrame(t);
        if (f.streamId === row.id) frames.set(f.frameNum, f.data);
      }
      if (t.code === 39 && t.tags) walk(t.tags);
    }
  };
  walk(report.swf.tags);
  if (!frames.size) throw new Error('フレームがありません');
  const warnings = [];
  const warn = (message) => warnings.push(message);
  const vp6 = vp6Source(loadVP6, warn);
  if (video.codec === 'vp6' || video.codec === 'vp6a') await vp6.ready();
  const sequence = embeddedSequence(video.codec, frames, warn, video, false, vp6);
  // n 番のフレームの絵。show は一度に進める量に上限があるので、追いつくまで呼ぶ
  const pictureAt = (n) => {
    let image = sequence.show(n);
    for (let last = -2; !sequence.failed && sequence.decoded !== n && sequence.decoded !== last;) {
      last = sequence.decoded;
      image = sequence.show(n);
    }
    return image;
  };
  const first = Math.min(...frames.keys());
  const canvas = document.createElement('canvas');
  const image = pictureAt(first);
  if (!image) throw new Error(warnings[0] ?? `映せません（${video.codec}）`);
  putPicture(canvas, image, max);
  if (!controls) return canvas;

  // 詳細欄: 絵・再生と停止・スライダー・フレーム番号
  const last = Math.max(video.numFrames - 1, ...frames.keys());
  const box = document.createElement('div');
  const bar = document.createElement('div');
  bar.style.cssText = 'display:flex;gap:8px;align-items:center;justify-content:center;margin-top:8px';
  const button = document.createElement('button');
  const slider = Object.assign(document.createElement('input'), { type: 'range', min: first, max: last, value: first });
  slider.style.flex = '1';
  slider.style.maxWidth = '320px';
  const label = document.createElement('span');
  const note = document.createElement('div');
  note.className = 'warn';
  const showFrame = (n) => {
    const picture = pictureAt(n);
    if (picture) putPicture(canvas, picture, max);
    slider.value = n;
    label.textContent = `${n} / ${last}`;
    note.textContent = warnings.join(' / ');
  };
  let timer = null;
  const stop = () => { clearInterval(timer); timer = null; button.textContent = '再生'; };
  button.addEventListener('click', () => {
    if (timer) return stop();
    let n = Number(slider.value) >= last ? first : Number(slider.value);
    button.textContent = '停止';
    timer = setInterval(() => {
      if (!box.isConnected) return stop(); // 別の行を選んだら止める
      showFrame(n);
      if (++n > last) stop();
    }, 1000 / Math.max(1, report.header.frameRate));
  });
  slider.addEventListener('input', () => { stop(); showFrame(Number(slider.value)); });
  bar.append(button, slider, label);
  box.append(canvas, bar, note);
  stop();
  showFrame(first);
  return box;
}

// --- 音 ---

// 復号だけに使う（鳴らさない）。MP3 の復号にも使え、ユーザーの操作が無くても作れる。
let decoder = null;
// 鳴らすためのもの。iOS などでは、ユーザーの操作の中で作って resume する。
let output = null;

// DefineSound を AudioBuffer にする。自前で復号できない形式は、ブラウザに任せられるもの（MP3）だけ任せる。
async function soundBuffer(sound) {
  if (sound.format === 'mp3') {
    decoder ??= new OfflineAudioContext(1, 1, 44100);
    return decoder.decodeAudioData(sound.data.slice().buffer); // 渡したバッファは使い切られるので、写しを渡す
  }
  const pcm = decodeSound(sound);
  if (!pcm || !pcm.channels[0]?.length) return null;
  const buffer = new AudioBuffer({ length: pcm.channels[0].length, numberOfChannels: pcm.channels.length, sampleRate: pcm.rate });
  pcm.channels.forEach((ch, i) => {
    const f = new Float32Array(ch.length);
    for (let j = 0; j < ch.length; j++) f[j] = ch[j] / 32768;
    buffer.copyToChannel(f, i);
  });
  return buffer;
}

// 波形（列ごとに、全チャンネルの最小と最大）を描く。
function drawWave(canvas, buffer) {
  const g = canvas.getContext('2d');
  const { width, height } = canvas;
  const style = getComputedStyle(document.documentElement);
  g.clearRect(0, 0, width, height);
  g.fillStyle = style.getPropertyValue('--line').trim() || '#888';
  g.fillRect(0, height / 2, width, 1);
  g.fillStyle = style.getPropertyValue('--accent').trim() || '#06c';
  const data = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
  const per = buffer.length / width;
  for (let x = 0; x < width; x++) {
    let lo = 0, hi = 0;
    const end = Math.min(buffer.length, Math.ceil((x + 1) * per));
    for (const d of data) for (let i = Math.floor(x * per); i < end; i++) { if (d[i] < lo) lo = d[i]; if (d[i] > hi) hi = d[i]; }
    const top = Math.round((1 - hi) * height / 2), bottom = Math.round((1 - lo) * height / 2);
    g.fillRect(x, top, 1, Math.max(1, bottom - top));
  }
}

async function drawSound(row, max, controls) {
  const sound = parseDefineSound(row.raw);
  const buffer = await soundBuffer(sound);
  if (!buffer) {
    if (!controls) return null;
    throw new Error(`この形式（${sound.format}）は再生できません`);
  }
  const canvas = document.createElement('canvas');
  canvas.width = max;
  canvas.height = Math.round(max / (controls ? 4 : 1.6));
  drawWave(canvas, buffer);
  if (!controls) return canvas;

  // 詳細欄: 波形・再生位置の線・再生と停止・長さ
  const wave = document.createElement('canvas');
  wave.width = canvas.width;
  wave.height = canvas.height;
  wave.getContext('2d').drawImage(canvas, 0, 0);
  canvas.style.background = 'none'; // 詳細欄の canvas の市松模様（透明の目印）は、波形には要らない
  const g = canvas.getContext('2d');
  const redraw = () => { g.clearRect(0, 0, canvas.width, canvas.height); g.drawImage(wave, 0, 0); }; // 波形は透明の上にあるので、消してから描く
  const box = document.createElement('div');
  const bar = document.createElement('div');
  bar.style.cssText = 'display:flex;gap:8px;align-items:center;justify-content:center;margin-top:8px';
  const button = document.createElement('button');
  button.textContent = '再生';
  const label = document.createElement('span');
  const seconds = (t) => `${t.toFixed(2)} 秒`;
  label.textContent = seconds(buffer.duration);
  // MP3 は、先頭の seekSamples ぶんを飛ばして鳴らす（プレイヤーの WebAudioOutput と同じ）
  const skip = sound.format === 'mp3' ? Math.min(buffer.duration, Math.max(0, sound.seekSamples) / sound.rate) : 0;
  let source = null;
  const stop = () => {
    if (source) { source.onended = null; source.stop(); source = null; }
    button.textContent = '再生';
    label.textContent = seconds(buffer.duration);
    redraw();
  };
  button.addEventListener('click', async () => {
    if (source) return stop();
    output ??= new AudioContext();
    await output.resume();
    source = new AudioBufferSourceNode(output, { buffer });
    source.connect(output.destination);
    source.onended = stop;
    const start = output.currentTime;
    source.start(0, skip);
    button.textContent = '停止';
    const tick = () => {
      if (!source) return;
      if (!box.isConnected) return stop(); // 別の行を選んだら止める
      const t = skip + output.currentTime - start;
      redraw();
      g.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--warn').trim() || '#c00';
      g.fillRect(Math.round((t / buffer.duration) * canvas.width), 0, 2, canvas.height);
      label.textContent = `${seconds(Math.min(t, buffer.duration))} / ${seconds(buffer.duration)}`;
      requestAnimationFrame(tick);
    };
    tick();
  });
  bar.append(button, label);
  box.append(canvas, bar);
  return box;
}
