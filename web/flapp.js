// Flapp — SWF を JavaScript で再生する Flash Player（web 側の埋め込み部品）
// Copyright (c) 2026 Yoshihiro Yamazaki. MIT License (LICENSE).
// VP6 の復号器（src/video/vp6.js）だけは LGPL 2.1 以降で、別のファイルとして、VP6 のビデオを映すときにだけ読み込む。
// Version 2.2.0
//
// SWF をページに埋め込む部品（<flapp-player> 要素と embed 関数）と、ホスト側の取り決め（信用する SWF の通信と保存）。
//
//   <script type="module" src="flapp/web/flapp.js"></script>
//   <flapp-player src="movie.swf"></flapp-player>
//
// 属性: src（SWF の URL）、trust（付けると、信用する SWF として動かす。付けなければ、通信もページの移動もしない）、
//       allow-networking / allow-origins / credentials / allow-navigation（信用するときの通信の決まり。trustedHttp の policy）、
//       encoding（SWF 5 以前の文字コード。既定はブラウザの言語から）、match-player（実機と同じに映さないものを映さない）、
//       streaming（付けると、src の SWF を、全部届くのを待たずに、届いた分から再生する）、
//       allowfullscreen（Flash の allowFullScreen。"true" なら、SWF のスクリプトが、利用者の操作の直後に全画面にできる。大文字と小文字は区別しない）、
//       allowfullscreeninteractive（Flash の allowFullScreenInteractive。allowfullscreen に加えて "true" にすると、文字も打てる全画面 fullScreenInteractive を許す。
//       利用者が「許可」を押すまでは、ふつうの全画面と同じに、矢印・空白・Tab・Shift のほかのキーは届かない）、
//       fullscreen-fit（全画面で、縦横の比が合わないときの合わせ方。contain: 全体を収める、cover: 余白なしで、はみ出しは切る、fill: 比を無視して引き伸ばす。
//       付けると、全画面の中に切り替えのボタンも出る。付けなければ、SWF の scaleMode に従う）、
//       scale / salign（CSS で幅と高さの両方を決めた枠への、ステージの置き方。Flash の埋め込みのタグと同じ値）、
//       box-fit（その枠での合わせ方を、SWF の scaleMode より優先して決める。値は fullscreen-fit と同じで、読み直さずに変えられる）、
//       flash-lite（FSCommand2 を Flash Lite として実行し、fscommand2 のイベントで知らせる。detail.result に結果を入れる。
//       FullScreen は、ページが結果を入れなければ、allowfullscreen が "true" のとき全画面にする。全画面でも、Enter と 0〜9・*・# は届く）。
// プロパティ: movie（再生中の Movie）、メソッド: load(url か bytes, { label })、stop()、enterFullscreen() / exitFullscreen()（ページの側から全画面にする。属性は要らない）。
// イベント: trace（detail に文字列）、warning、error、loaded（再生を始めたとき。streaming では、まだ全部は届いていないことがある）、fullscreen（全画面に出入りしたとき。detail が真なら入った）。画面の大きさは SWF のステージの大きさ（CSS で変えられる）。
// 入力は、マウスかタッチ（タップはクリック、なぞるとドラッグ）と、キー（要素をクリックして選んでいる間）。音は、ページを最初にクリックするかキーを押した後から鳴る。
// ステージが画面より広ければ、縦横の比のまま、幅に収まるように縮めて表示する（スマートフォン）。
import { Movie } from '../src/player/movie.js';
import { CanvasRenderer, decodeImage } from '../src/render/canvas.js';
import { WebAudioOutput } from '../src/audio/webaudio.js';
import { WebCodecsVideo } from '../src/video/webcodecs.js';

// fullscreen-fit の値 → Movie の合わせ方（scaleMode の名前）と、切り替えのボタンの表示
const FITS = { contain: ['showAll', '全体', 'Fit'], cover: ['noBorder', '切り抜き', 'Crop'], fill: ['exactFit', '引き伸ばし', 'Stretch'] };
const QUIRKS = () => document.compatMode === 'BackCompat'; // 古い HTML のページ。高さの % が、祖先の高さが決まっていなくても効く
const SCALES = { showall: 'showAll', noborder: 'noBorder', exactfit: 'exactFit', noscale: 'noScale' }; // scale 属性（Flash の埋め込みのタグと同じ値）
const ASK_GUARD = 500; // 「許可」を出してから、押せるようになるまでの時間 (ms)。SWF を連打しているうちに、押してしまわないように
const BUTTON_SHOWN = 3000; // 切り替えのボタンを、最後の操作から見せておく時間（ms）
const FULLSCREEN_WAIT = 3000; // ブラウザが全画面にするのを待つ時間（ms）。過ぎたら、断られたものとして扱う
const MAX_FULL_PIXELS = 3840 * 2160; // 全画面か、ページが決めた枠で描く画素数の上限。超える画面では、粗く描いて広げる
const STORAGE_LIMIT = 100 * 1024; // SWF ごとの保存の総量（文字数。実機の、サイトごとの既定の保存量）

/**
 * SWF を信用するときの、SharedObject の保存先（Movie.load の storage オプション）。localStorage に、SWF ごと（?swf= で読んだときは
 * その URL、ファイルを選んだときはそのファイル名）に分けて書く。総量が上限を超える、または書けなければ（容量など）false
 * （スクリプトには、保存できなかったと伝わる）。
 */
export function trustedStorage(id, limit = STORAGE_LIMIT) {
  const prefix = `flapp:so:${id}:`;
  const key = (name) => prefix + name;
  const used = (except) => {
    let total = 0;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k?.startsWith(prefix) && k !== except) total += localStorage.getItem(k)?.length ?? 0;
      }
    } catch { /* 読めない */ }
    return total;
  };
  return {
    load(name) { try { return localStorage.getItem(key(name)); } catch { return null; } },
    save(name, text) {
      try {
        if (text === null) localStorage.removeItem(key(name));
        else if (used(key(name)) + text.length > limit) return false;
        else localStorage.setItem(key(name), text);
        return true;
      } catch { return false; }
    },
  };
}

// 実機が、スクリプトから足すことを許さないヘッダ（URLRequestHeader の説明にある一覧。小文字）。送る前に取り除く。
const BLOCKED_HEADERS = new Set([
  'accept-charset', 'accept-encoding', 'accept-ranges', 'age', 'allow', 'allowed', 'authorization', 'charge-to', 'connect', 'connection',
  'content-length', 'content-location', 'content-range', 'cookie', 'date', 'delete', 'etag', 'expect', 'get', 'head', 'host', 'if-modified-since',
  'keep-alive', 'last-modified', 'location', 'max-forwards', 'options', 'origin', 'post', 'proxy-authenticate', 'proxy-authorization',
  'proxy-connection', 'public', 'put', 'range', 'referer', 'request-range', 'retry-after', 'server', 'te', 'trace', 'trailer',
  'transfer-encoding', 'upgrade', 'uri', 'user-agent', 'vary', 'via', 'warning', 'www-authenticate', 'x-flash-version',
]);
// 応答の大きさ。HTTP の圧縮があると、Content-Length は届くバイト列の大きさと合わないので、分からない（undefined）ことにする。
const sizeOf = (res) => (res.headers.has('Content-Encoding') ? undefined : Number(res.headers.get('Content-Length')) || undefined);
const GESTURE_WINDOW = 1000; // 利用者の操作（クリック・キー）の後、ページの移動と、スクリプトによる全画面を許す時間（ms）

/**
 * SWF を信用するときの、移動と読み込み（Movie.load の network オプション）と、NetStream.play のファイル（media オプション）。
 * 相対 URL は、?swf= で読んだときはその SWF の URL から、ファイルを選んだときはこのページの URL から解決する。
 * http / https 以外（javascript: や file: など）は、開きも読みもしない。
 * policy（埋め込むページが SWF に許すこと）:
 *   networking: 'all'（既定）| 'internal'（読み込みだけ。ページの移動はしない）| 'none'（どちらもしない）。実機の allowNetworking と同じ段階
 *   origins: 通信してよいオリジンの並び（'https://a.example' など）。null（既定）なら、どこでもよい
 *   credentials: fetch の credentials（'same-origin' が既定。'omit' にすると、クッキーなどを送らない）
 *   navigation: 'gesture'（既定。このページそのものの移動は、利用者の操作の直後だけ）| 'always'
 *   lastInput: () => 最後の利用者の操作の時刻（performance.now()）
 *   redirect: null（既定）か、localhost（localhost・127.0.0.1・[::1]）の http の起点（'http://127.0.0.1:18124'）。
 *             あると、読み込み・メディア・移動の宛先を、起点の /x/<元のホスト>/<パス>?<クエリ> に切り替える（試験用。
 *             受信サーバで、SWF が何を送ったかを見る）。移動はページを動かさず、同じメソッドと中身を送るだけ。
 *             切り替え先が localhost でなければ、通信はすべて止める。
 */
// 起点が localhost（localhost・127.0.0.1・[::1]）の http なら、その origin。そうでなければ null。
export function loopbackOrigin(text) {
  try {
    const u = new URL(text);
    return u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) ? u.origin : null;
  } catch {
    return null;
  }
}

export function trustedHttp(base, trace, { networking = 'all', origins = null, credentials = 'same-origin', navigation = 'gesture', lastInput = () => -Infinity, redirect = null } = {}) {
  const local = redirect === null || redirect === undefined ? null : loopbackOrigin(redirect);
  const refused = redirect !== null && redirect !== undefined && local === null; // 切り替え先が localhost でないときは、何もしない
  const allowed = (url) => !origins || origins.includes(url.origin);
  const resolve = (url) => {
    try {
      const target = new URL(url, new URL(base ?? location.href, location.href));
      if (target.protocol !== 'http:' && target.protocol !== 'https:') trace(`[blocked] ${url}（http / https 以外は、開きも読みもしません）`);
      else if (!allowed(target)) trace(`[blocked] ${target.href}（許されたオリジンではありません）`);
      else if (refused) trace(`[blocked] ${target.href}（切り替え先が localhost ではありません）`);
      else if (local) return new URL(`/x/${target.host}${target.pathname}${target.search}`, local);
      else return target;
    } catch {
      trace(`[blocked] ${url}（解釈できない URL です）`);
    }
    return null;
  };
  const headersOf = (data, contentType, headers) => {
    const out = data && contentType ? { 'Content-Type': contentType } : {};
    for (const [name, value] of Object.entries(headers ?? {})) {
      if (BLOCKED_HEADERS.has(name.toLowerCase()) || /^(sec-|proxy-)/i.test(name)) trace(`[blocked] header ${name}`);
      else out[name] = value;
    }
    return out;
  };
  const network = {
    // 移動: target が空か _self / _parent / _top ならこのページを、それ以外の名前なら新しいタブ（そのウィンドウ名）を開く。
    // POST で送る中身があれば、フォームを作って送る。GET なら、中身を URL の後ろに付ける。
    navigate({ url, target, method, data }) {
      if (networking !== 'all') { trace(`[blocked] ${url}（ページの移動は許されていません）`); return; }
      const to = resolve(url);
      if (!to) return;
      if (local) {
        // 切り替えたときは、ページを動かさず、同じメソッドと中身を切り替え先へ送る（応答は読まない）。
        const post = method === 'POST';
        const init = post ? { method: 'POST', body: new URLSearchParams(data ?? '').toString(), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, mode: 'no-cors' } : { mode: 'no-cors' };
        if (!post && data) for (const [name, value] of new URLSearchParams(data)) to.searchParams.append(name, value);
        fetch(to, init).catch((e) => trace(`[navigate] ${to.href}: ${e.message}`));
        return;
      }
      const where = !target || /^_(self|parent|top)$/i.test(target) ? '_self' : target;
      if (where === '_self' && navigation !== 'always' && performance.now() - lastInput() > GESTURE_WINDOW) {
        trace(`[blocked] ${to.href}（このページの移動は、クリックやキーの直後だけです）`);
        return;
      }
      if (method === 'POST') {
        const form = Object.assign(document.createElement('form'), { method: 'post', action: to.href, target: where });
        for (const [name, value] of new URLSearchParams(data ?? '')) form.append(Object.assign(document.createElement('input'), { type: 'hidden', name, value }));
        document.body.append(form);
        form.submit();
        form.remove();
        return;
      }
      if (data) for (const [name, value] of new URLSearchParams(data)) to.searchParams.append(name, value);
      if (where === '_self') location.assign(to.href);
      else window.open(to.href, where, 'noopener');
    },
    // 読み込み: 結果のバイト列を返す。読めなければ null（スクリプトには失敗として伝わる）。
    // stream が真（loadMovie と Loader）なら、受け取りながら使えるように、{ body, size, status } を返す。
    async load({ url, method, data, contentType, headers, stream }) {
      if (networking === 'none') return null;
      const from = resolve(url);
      if (!from) return null;
      try {
        const res = await fetch(from, { method, body: data ?? undefined, headers: headersOf(data, contentType, headers), credentials });
        if (!res.ok) trace(`[load] ${from.href}: HTTP ${res.status}`);
        if (res.ok && stream && res.body) return { body: res.body, size: sizeOf(res) ?? 0, status: res.status };
        return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
      } catch (e) {
        trace(`[load] ${from.href}: ${e.message}`);
        return null;
      }
    },
  };
  // NetStream.play(url): FLV のバイト列を返す。読めなければ null（見つからない扱い）。
  const media = async (url) => {
    if (networking === 'none') return null;
    const from = resolve(url);
    if (!from) return null;
    try {
      const res = await fetch(from, { credentials });
      if (!res.ok) trace(`[play] ${from.href}: HTTP ${res.status}`);
      return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
    } catch (e) {
      trace(`[play] ${from.href}: ${e.message}`);
      return null;
    }
  };
  return { network, media };
}

// 音の出力は、ページに 1 つ。ブラウザは利用者の操作があるまで音を出さないので、最初のクリックやキー操作で有効にする。
let sharedAudio = null;
export const audioOutput = () => {
  if (sharedAudio) return sharedAudio;
  sharedAudio = new WebAudioOutput();
  for (const type of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) { // iOS は、指を離したときの操作でないと有効にできないことがある
    window.addEventListener(type, () => {
      if (sharedAudio.context.state === 'suspended') sharedAudio.resume().then(() => { for (const el of document.querySelectorAll('flapp-player')) el.movie?.sounds.resync(); });
    }, { capture: true });
  }
  return sharedAudio;
};
const video = WebCodecsVideo.supported ? new WebCodecsVideo() : undefined; // H.264 は、ブラウザのデコーダで復号する

// VP6 の復号器（src/video/vp6.js。LGPL 2.1 以降）は、本体とは別のファイルで、VP6 のビデオを映すときにだけ読み込む。
// 束ねた版では、tools/build.js がこの行を、束の横に置く flapp-vp6.js に書き換える（VP6 を置かない構成では null にして、読みに行かない）。
const VP6_URL = new URL('../src/video/vp6.js', import.meta.url).href;
/** VP6 の復号器のクラスを読み込む関数（Movie.load の vp6 オプション）。VP6 を置かない構成では null。 */
export const loadVP6 = VP6_URL ? () => import(VP6_URL).then((m) => m.VP6Decoder) : null;

// SWF 5 以前の文字列の文字コードの既定（実機は OS の言語に合わせるので、ブラウザの言語から決める）。
const defaultEncoding = () => {
  const language = navigator.language.toLowerCase();
  return language.startsWith('ja') ? 'shift_jis' : language.startsWith('ko') ? 'euc-kr' : /^zh-(tw|hk|hant)/.test(language) ? 'big5' : language.startsWith('zh') ? 'gbk' : 'windows-1252';
};

/**
 * keydown をムービーへ伝える。キーは仮想キーコード（Key.getCode() の値）と文字コード（Key.getAscii() の値）で渡し、打ち込まれた文字
 * （1 文字のキー）は、フォーカスのある入力フィールドへ入れる（textInput）。コピー・切り取り・貼り付け（Ctrl / ⌘ + C・X・V）は、ブラウザの
 * イベント（attachInput）に任せる。⌘ + A 以外の ⌘ のキーはブラウザへ返す。Tab は、入力フィールドにフォーカスがあるときだけ、ブラウザの
 * 移動に使わせない。IME の変換中の入力は、attachInput が受ける。
 */
export function sendKey(movie, e) {
  if (!e.keyCode || e.isComposing || e.keyCode === 229 || (e.metaKey && e.key !== 'a')) return;
  const ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && 'cxv'.includes(e.key.toLowerCase())) return;
  movie.keyDown(e.keyCode, e.key.length === 1 && e.key >= ' ' && e.key <= '~' ? e.key.charCodeAt(0) : e.key === 'Enter' ? 13 : 0, { shift: e.shiftKey, ctrl, alt: e.altKey });
  if (e.key.length === 1 && !ctrl) movie.textInput(e.key);
  if (e.keyCode !== 9 || movie.focus) e.preventDefault();
}

/**
 * canvas のキーボード入力（キー、IME、コピー・切り取り・貼り付け）とマウスホイールを、ムービーへつなぐ。
 * キーは、canvas の横に置く見えない textarea が受ける（IME の変換は、textarea でないと受けられない）。canvas にフォーカスが来たら、
 * textarea へ移す。getMovie は今のムービー（無ければ null）、after は入力のあとに呼ぶ（描き直しなど）。
 */
export function attachInput(canvas, getMovie, after = () => {}) {
  const area = document.createElement('textarea');
  area.setAttribute('aria-hidden', 'true');
  area.autocapitalize = 'off';
  area.spellcheck = false;
  area.style.cssText = 'position:absolute;left:0;top:0;width:1px;height:1px;padding:0;border:0;opacity:0;resize:none;overflow:hidden;font-size:16px;pointer-events:none';
  canvas.after(area);
  const act = (handle) => (e) => { const movie = getMovie(); if (movie) { handle(movie, e); after(movie); } };
  const place = () => { area.style.left = `${canvas.offsetLeft}px`; area.style.top = `${canvas.offsetTop}px`; };
  // タッチでは、入力フィールドを選んだときだけ textarea へ移す（タップのたびに、画面のキーボードが出ないように）。
  // ほかの所を触ったら、textarea から外して、キーボードを閉じる。マウスやペンでは、いつも移す。
  let touch = false; // 最後に押したのがタッチか
  canvas.addEventListener('pointerdown', (e) => { touch = e.pointerType === 'touch'; }, { capture: true });
  const focus = () => {
    if (touch && getMovie()?.focus?.type !== 'input') { area.blur(); return; }
    place();
    area.focus({ preventScroll: true });
  };
  canvas.addEventListener('focus', focus);
  canvas.addEventListener('click', focus); // タップの中で、同期して移す（iOS は、利用者の操作の中で移さないとキーボードが出ない）
  area.addEventListener('keydown', act(sendKey));
  canvas.addEventListener('keydown', act(sendKey)); // textarea へ移していないとき（タッチの後の、外付けのキーボード）
  canvas.addEventListener('keyup', act((movie, e) => { if (e.keyCode) movie.keyUp(e.keyCode); }));
  // 画面のキーボード（Android）は、keydown が keyCode 229 で来て、中身は beforeinput で届く。keydown で扱えたキーは、
  // そこで既定の動作を止めているので、ここには来ない。textarea は空のままにする（既定の動作を止める）。
  area.addEventListener('beforeinput', (e) => {
    const movie = getMovie();
    if (!movie || e.isComposing || /Composition/.test(e.inputType ?? '')) return; // 変換中は、composition のイベントで受ける
    if (e.inputType === 'insertText' && e.data) movie.textInput(e.data);
    else if (e.inputType === 'deleteContentBackward') { movie.keyDown(8, 0, {}); movie.keyUp(8); }
    else if (e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph') { movie.keyDown(13, 13, {}); movie.keyUp(13); }
    else return;
    e.preventDefault();
    after(movie);
  });
  area.addEventListener('keyup', act((movie, e) => { if (e.keyCode) movie.keyUp(e.keyCode); }));
  area.addEventListener('compositionupdate', act((movie, e) => movie.compose(e.data)));
  area.addEventListener('compositionend', act((movie, e) => { movie.textInput(e.data ?? ''); area.value = ''; }));
  area.addEventListener('copy', act((movie, e) => { const text = movie.copySelection(); if (text !== null) { e.clipboardData.setData('text/plain', text); e.preventDefault(); } }));
  area.addEventListener('cut', act((movie, e) => { const text = movie.cutSelection(); if (text !== null) { e.clipboardData.setData('text/plain', text); e.preventDefault(); } }));
  area.addEventListener('paste', act((movie, e) => { movie.paste(e.clipboardData.getData('text/plain')); e.preventDefault(); }));
  // ホイールは、1 目盛りを 3 行として、ポインタの下のフィールドを動かす（動かせなければ、ページのスクロールに任せる）。
  canvas.addEventListener('wheel', act((movie, e) => { if (movie.mouseWheel(Math.sign(e.deltaY) * 3)) e.preventDefault(); }), { passive: false });
  return area;
}

export class FlappPlayer extends HTMLElement {
  static observedAttributes = ['src', 'trust', 'encoding', 'match-player', 'allow-networking', 'allow-origins', 'credentials', 'allow-navigation', 'redirect-to', 'flash-lite', 'scale', 'salign', 'fullscreen-fit', 'box-fit'];
  #canvas = document.createElement('canvas');
  #renderer = new CanvasRenderer(this.#canvas);
  #drawnShrink = 1; // 最後に描いたときの #shrink()
  #probe = document.createElement('div'); // 要素の高さが、中身によらず決まっているかを見る（#box）
  #timer = 0;
  #generation = 0; // load のたびに増やし、古い読み込みの続きを捨てる
  #source = null; // { bytes, label, base }（属性を変えたときに読み直す。streaming で読んだときは、bytes が無い）
  #abort = null; // streaming で受け取っている通信（AbortController）
  #lastGesture = -Infinity; // 最後に押すか離すか、キーを押した時刻（全画面を許すのに使う）
  #filling = false; // 全画面の API が無いので、代わりに、ページの表示領域いっぱいに広げているか
  #fitButton = null;
  #fitTimer = 0;
  #popped = false; // そのために、popover の属性を足したか
  #requested = false; // ブラウザに全画面を頼んでいて、まだ取り消していないか
  #leaving = false; // ブラウザの全画面から、出る途中か
  #liteWaiting = false; // FSCommand2 の FullScreen が、利用者の操作を待っているか
  #liteDone = false; // 利用者が全画面を抜けたので、もう FSCommand2 の FullScreen には従わないか
  #ask = null; // fullScreenInteractive の「許可」の画面
  #asking = false;
  #askedAt = 0;
  #fromScript = false; // スクリプトの求めで出入りしているところか（ムービーは自分で状態を変えるので、伝えない）
  #lastInput = -Infinity; // 最後の利用者の操作（クリック・キー）の時刻
  #visible = true; // 画面の中に見えているか（見えていなければ、1 秒に 2 回だけ進める）
  movie = null;

  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>:host { display: inline-block; line-height: 0; position: relative; max-width: 100%; } canvas { display: block; outline: none; max-width: 100%; height: auto; touch-action: none; } .probe { ${QUIRKS() ? 'height: 0' : 'float: left; height: 100%'}; width: 0; }
      :host(:fullscreen) { max-width: none; border: 0 !important; padding: 0 !important; background: #000; }
      :host([fills-window]) { display: block !important; position: fixed !important; inset: 0 !important; width: 100vw !important; height: 100vh !important; height: 100dvh !important; max-width: none !important; max-height: none !important; margin: 0 !important; padding: 0 !important; border: 0 !important; transform: none !important; overflow: hidden !important; z-index: 2147483647 !important; background: #000 !important; }
      button { display: none; position: absolute; top: calc(8px + env(safe-area-inset-top, 0px)); right: calc(8px + env(safe-area-inset-right, 0px)); min-width: 40px; height: 40px; padding: 0; border: 1px solid #fff; border-radius: 20px; background: rgba(0, 0, 0, .6); color: #fff; font: 20px/38px sans-serif; }
      :host([fills-window]) .close, .fit.shown { display: block; }
      .fit { right: calc(56px + env(safe-area-inset-right, 0px)); padding: 0 14px; font-size: 14px; }
      .ask { display: none; position: absolute; top: 20%; left: 50%; transform: translateX(-50%); box-sizing: border-box; width: min(420px, 90%); padding: 16px; border: 1px solid #fff; border-radius: 8px; background: #222; color: #fff; font: 14px/1.6 sans-serif; text-align: center; }
      .ask.shown { display: block; }
      .ask button { display: block; position: static; margin: 12px auto 0; padding: 0 24px; font-size: 14px; }</style>`;
    this.#probe.className = 'probe';
    root.append(this.#probe, this.#canvas);
    // 全画面の代わりに広げたときの、閉じるボタン（いつも SWF の絵より手前にある）
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'close';
    close.textContent = '×';
    close.setAttribute('aria-label', /^ja/i.test(navigator.language) ? '全画面を終わる' : 'Exit full screen');
    close.addEventListener('click', () => this.exitFullscreen());
    root.append(close);
    // 合わせ方の切り替え（fullscreen-fit を付けたときの、全画面の間だけ。操作が無ければ隠れる）
    const fit = this.#fitButton = document.createElement('button');
    fit.type = 'button';
    fit.className = 'fit';
    fit.addEventListener('click', () => {
      const names = Object.keys(FITS);
      this.setAttribute('fullscreen-fit', names[(names.indexOf(this.getAttribute('fullscreen-fit')) + 1) % names.length]);
    });
    root.append(fit);
    // 文字も打てる全画面（fullScreenInteractive）の確認。ゲームのキー操作で押してしまわないように、マウスとタッチだけで押せる。
    const ja = /^ja/i.test(navigator.language);
    const ask = this.#ask = document.createElement('div');
    ask.className = 'ask';
    ask.textContent = ja ? `${location.host} の全画面で、SWF が文字の入力を求めています。Esc で全画面を終わります。` : `The SWF on ${location.host} asks for full keyboard input in full screen. Press Esc to exit.`;
    const allow = document.createElement('button');
    allow.type = 'button';
    allow.className = 'allow';
    allow.tabIndex = -1;
    allow.textContent = ja ? '許可' : 'Allow';
    allow.addEventListener('click', (e) => {
      if (!e.detail || !this.#asking || performance.now() - this.#askedAt < ASK_GUARD) return; // detail が 0 なら、キーで押した
      this.#asking = false;
      this.#showAsk();
      canvas.focus();
      this.movie?.acceptInteractive();
      this.#draw();
    });
    ask.append(allow);
    root.append(ask);
    for (const type of ['pointermove', 'pointerdown']) this.addEventListener(type, () => { if (this.#isFull()) this.#showFit(); }, { capture: true });
    const canvas = this.#canvas;
    // マウスとキーの入力をムービーへ伝える。キー入力は、要素をクリックして選んでいる間だけ受け取る。
    const input = (handle) => (e) => {
      if (!this.movie) return;
      handle(this.movie, e);
      canvas.style.cursor = this.movie.avm && !this.movie.avm.mouseVisible ? 'none' : this.movie.hoverButton ? 'pointer' : '';
      this.#draw();
    };
    const moveTo = (movie, e) => {
      const rect = canvas.getBoundingClientRect();
      const k = (movie.viewport ?? movie.frameBox()).width / canvas.clientWidth; // 表示が縮んでいても、表示領域の座標に合わせる（枠線は除く）
      const { x, y } = movie.toStage((e.clientX - rect.left - canvas.clientLeft) * k, (e.clientY - rect.top - canvas.clientTop) * k);
      movie.mouseMove(x, y);
    };
    canvas.tabIndex = 0;
    for (const type of ['pointerdown', 'keydown']) this.addEventListener(type, () => { this.#lastInput = performance.now(); }, { capture: true });
    for (const type of ['pointerdown', 'pointerup', 'keydown']) this.addEventListener(type, () => { this.#lastGesture = performance.now(); }, { capture: true });
    // FSCommand2 の FullScreen が待っていれば、最初の操作で全画面にする（ブラウザは、pointerdown では許さないことがある）
    for (const type of ['pointerup', 'keydown']) {
      this.addEventListener(type, (e) => {
        if (!this.#liteWaiting || !this.movie || e.key === 'Escape') return;
        if (this.movie.displayState !== 'normal' || this.movie.requestDisplayState('fullScreen')) this.#liteWaiting = false;
        this.#draw();
      }, { capture: true });
    }
    this.addEventListener('fullscreenchange', (e) => { if (e.target === this) this.#fullscreenChanged(); });
    window.addEventListener('resize', () => { if (this.#isFull()) this.#fullscreenChanged(); else this.#resized(); });
    if (typeof ResizeObserver === 'function') { const sizes = new ResizeObserver(() => this.#resized()); for (const el of [this, this.#probe, this.#canvas]) sizes.observe(el); }
    window.addEventListener('keydown', (e) => { if (this.#filling && e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); this.exitFullscreen(); } }, { capture: true });
    // 画面の外にあるときは遅くする（実機のプラグインと同じく 1 秒に 2 回）。ページが隠れているときは、ブラウザがタイマーを止める。
    if (typeof IntersectionObserver === 'function') new IntersectionObserver((entries) => { this.#visible = entries.at(-1).isIntersecting; }).observe(this);
    // ポインタ（マウス・タッチ・ペン）の入力。指を離しても、押したままの間は動きを伝え続ける（ポインタを捕まえる）。
    canvas.addEventListener('pointermove', input((movie, e) => { if (e.isPrimary) moveTo(movie, e); }));
    canvas.addEventListener('pointerleave', input((movie, e) => { if (e.isPrimary) movie.mouseLeave(); }));
    canvas.addEventListener('pointerdown', input((movie, e) => {
      if (!e.isPrimary) return;
      try { canvas.setPointerCapture(e.pointerId); } catch { /* 捕まえられないポインタ（合成のイベントなど）は、捕まえずに続ける */ }
      moveTo(movie, e);
      pressed = true;
      movie.mouseDown();
    }));
    let pressed = false; // 絵の上で押したままか（ページのほかの所やボタンを押して離したことは、伝えない）
    const release = input((movie, e) => { if (e.isPrimary && pressed) { pressed = false; movie.mouseUp(); } });
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    attachInput(canvas, () => this.movie, () => { canvas.style.cursor = this.movie.avm && !this.movie.avm.mouseVisible ? 'none' : this.movie.hoverButton ? 'pointer' : ''; this.#draw(); });
    addEventListener('pagehide', () => this.movie?.saveSharedObjects()); // 実機も、閉じるときに保存する
  }

  connectedCallback() { if (this.hasAttribute('src') && !this.movie) this.#fetch(); }
  disconnectedCallback() { this.exitFullscreen(); this.stop(); }
  attributeChangedCallback(name, old, value) {
    if (old === value) return;
    if (name === 'fullscreen-fit') { // 読み直さずに、その場で変える
      this.movie?.setFullscreenFit(this.#fit());
      this.#showFit();
      this.#draw();
      return;
    }
    if (name === 'box-fit') { this.#resized(); return; }
    if (!this.isConnected) return;
    if (name === 'src') this.#fetch();
    else if (this.#source && !this.#source.bytes) this.#fetch(); // streaming: バイト列は残していないので、取り直す
    else if (this.#source) this.load(this.#source.bytes, { label: this.#source.label, base: this.#source.base });
  }

  // --- 全画面 ---

  /** この要素を全画面にする（ページの側から。利用者の操作の中で呼ぶ）。全画面の API が無いか使えなければ、ページの表示領域いっぱいに広げる。 */
  enterFullscreen() {
    if (this.#isFull() || this.#requested) return;
    if (!this.requestFullscreen || document.fullscreenEnabled === false) {
      this.#filling = true;
      this.setAttribute('fills-window', '');
      // 使えれば popover にして、いちばん手前の層に出す（position: fixed だけでは、親に transform などがあると、その中に収まってしまう）
      if (this.showPopover && !this.hasAttribute('popover')) { this.#popped = true; this.setAttribute('popover', 'manual'); this.showPopover(); }
      this.#fullscreenChanged();
      return;
    }
    this.#requested = true;
    const refused = (why) => {
      clearTimeout(timer);
      if (!this.#requested || this.#isFull()) return;
      this.#requested = false;
      this.dispatchEvent(new CustomEvent('warning', { detail: `full screen was refused: ${why}` }));
      this.#fullscreenChanged(); // スクリプトは入ったつもりでいるので、元に戻ったことを伝える
    };
    const timer = setTimeout(refused, FULLSCREEN_WAIT, 'no answer from the browser');
    Promise.resolve(this.requestFullscreen({ navigationUI: 'hide' })).then(() => {
      clearTimeout(timer);
      if (!this.#requested && this.#isFull()) this.exitFullscreen(); // 入るのを待つ間に、取り消された
    }, (e) => refused(e.message));
  }

  /** 全画面をやめる。 */
  exitFullscreen() {
    this.#requested = false;
    if (this.#filling) {
      this.#filling = false;
      this.removeAttribute('fills-window');
      if (this.#popped) { this.#popped = false; this.removeAttribute('popover'); } // 属性を外すと、手前の層からも外れる
      this.#fullscreenChanged();
    } else if (this.#isFull()) {
      this.#leaving = true;
      Promise.resolve(document.exitFullscreen()).catch(() => { this.#leaving = false; this.#fullscreenChanged(); });
    }
  }

  #isFull() { return this.#filling || this.matches(':fullscreen'); }

  // Flash の埋め込みのタグと同じく、"true" のときだけ許す（既定は許さない）。
  #allows(name) { return this.getAttribute(name)?.trim().toLowerCase() === 'true'; }

  #showAsk() {
    const shown = this.#asking && this.#isFull();
    if (shown && this.#ask.className === 'ask') this.#askedAt = performance.now();
    this.#ask.className = shown ? 'ask shown' : 'ask';
  }

  // FSCommand2 の FullScreen（Flash Lite）。受け付ければ 0、許していなければ -1。携帯の SWF は最初のフレームで呼ぶことが多いが、
  // ブラウザは操作の直後しか許さないので、次の操作まで待つ。利用者が抜けた後は、もう従わない。
  #liteFullscreen(on) {
    if (!this.#allows('allowfullscreen')) return -1;
    this.#liteWaiting = false;
    const full = !!this.movie && this.movie.displayState !== 'normal';
    if (!on) { if (full) this.movie.requestDisplayState('normal'); return 0; }
    if (full) return 0;
    if (this.#liteDone) return -1;
    this.#liteWaiting = !this.movie?.requestDisplayState('fullScreen');
    return 0;
  }

  #fit(name = 'fullscreen-fit') { return FITS[this.getAttribute(name)]?.[0] ?? null; }

  // 合わせ方のボタンに今の合わせ方を出し、しばらく見せる。全画面でないか、属性が無ければ隠す。
  #showFit() {
    const names = FITS[this.getAttribute('fullscreen-fit')];
    const shown = !!names && this.#isFull();
    const ja = /^ja/i.test(navigator.language);
    clearTimeout(this.#fitTimer);
    this.#fitButton.className = shown ? 'fit shown' : 'fit';
    if (!shown) return;
    this.#fitButton.textContent = ja ? names[1] : names[2];
    this.#fitButton.setAttribute('aria-label', ja ? `画面への合わせ方: ${names[1]}` : `Picture size: ${names[2]}`);
    this.#fitTimer = setTimeout(() => { this.#fitButton.className = 'fit'; }, BUTTON_SHOWN);
  }

  // ページが縦と横の両方を決めた枠の大きさ（余白は除く）。中身で決まる（ページが決めていない）なら null。
  // 高さが決まっていなければ、probe の height: 100% は 0 になる。決まっていれば、canvas を外しても縦の並びは動かないので、外して横幅を見る。
  // 高さを、先に canvas を外して見ることはしない（要素が一瞬つぶれて、ページのスクロールの位置がずれる）。
  #box() {
    const { paddingLeft, paddingRight, paddingTop, paddingBottom } = getComputedStyle(this);
    let height = this.#probe.offsetHeight;
    if (QUIRKS()) { // % では見分けられないので、中身を 1 px はみ出させて、要素が伸びなければ決まっている
      const before = this.clientHeight;
      height = Math.round(before - parseFloat(paddingTop) - parseFloat(paddingBottom));
      this.#probe.style.height = `${height + 1}px`;
      if (this.clientHeight !== before) height = 0;
      this.#probe.style.height = '';
    }
    if (!(height > 0)) return null;
    const { style } = this.#canvas, { position } = style;
    style.position = 'absolute';
    const width = Math.round(this.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight));
    style.position = position;
    return width > 0 ? { width, height, ratio: window.devicePixelRatio || 1, fit: this.#fit('box-fit') } : null;
  }

  // 枠の大きさが変わったら、ムービーへ伝える。全画面の間と、隠れている間（display: none）は、そのまま。
  #resized() {
    const { movie } = this;
    if (!movie || this.#isFull() || movie.displayState !== 'normal' || !this.getClientRects().length) return;
    const box = this.#box(), now = movie.viewport;
    if (box?.width === now?.width && box?.height === now?.height && box?.ratio === now?.ratio && box?.fit === now?.fit) {
      if (!box && this.#shrink() !== this.#drawnShrink) this.#draw();
      return;
    }
    movie.setViewport(box);
    this.#draw();
  }

  // 全画面のときの表示領域。大きさがまだ決まっていなければ、画面の大きさ。
  #area(full = this.#isFull()) {
    const { width, height } = full ? { width: this.clientWidth, height: this.clientHeight } : window.screen;
    return { width: Math.max(1, width), height: Math.max(1, height), ratio: window.devicePixelRatio || 1 };
  }

  // 実際の表示の状態を、ムービーへ伝える（入ったとき、出たとき、断られたとき、全画面のまま大きさが変わったとき）。
  #fullscreenChanged() {
    const on = this.#isFull();
    if (on && this.#leaving) return; // 出る途中の resize
    this.#leaving = false;
    this.#requested &&= on;
    if (!on) this.#asking = false;
    this.#showAsk();
    if (!on) this.#lastGesture = -Infinity; // 抜けた直後に、スクリプトがすぐ全画面へ戻せないようにする（また操作すれば入れる）
    this.#showFit();
    if (!this.#fromScript) {
      if (!on && this.movie && this.movie.displayState !== 'normal') this.#liteDone = true; // 利用者かページが抜けたか、ブラウザが断った
      this.movie?.setFullscreen(on, on ? this.#area() : null);
      if (!on) this.#resized(); // 全画面の間に、枠の大きさが変わっているかもしれない
      this.#draw();
    }
    if (on !== this.#wasFull) this.dispatchEvent(new CustomEvent('fullscreen', { detail: on }));
    this.#wasFull = on;
  }

  #wasFull = false;

  // SWF のスクリプトによる全画面（Movie.load の fullscreen オプション）。許されていて、このプレイヤーを操作した直後だけ入れる。
  #scriptFullscreen(generation) {
    const mine = () => generation === this.#generation;
    return {
      allowed: () => this.#allows('allowfullscreen'),
      allowedInteractive: () => this.#allows('allowfullscreen') && this.#allows('allowfullscreeninteractive'),
      restrictKeys: () => (this.hasAttribute('flash-lite') ? 'lite' : true),
      screen: () => { const { width, height } = window.screen; return { width, height }; },
      enter: (interactive) => {
        if (!mine() || !this.#allows('allowfullscreen') || (interactive && !this.#allows('allowfullscreeninteractive'))) return null;
        if (!this.#isFull()) {
          if (performance.now() - this.#lastGesture > GESTURE_WINDOW || navigator.userActivation?.isActive === false) return null;
          this.#fromScript = true;
          try { this.enterFullscreen(); } finally { this.#fromScript = false; }
        }
        this.#asking = interactive;
        this.#showAsk();
        return this.#area();
      },
      exit: () => {
        if (!mine()) return;
        this.#fromScript = true;
        try { this.exitFullscreen(); } finally { this.#fromScript = false; }
      },
    };
  }

  async #fetch() {
    const src = this.getAttribute('src');
    if (!src) return;
    const url = new URL(src, location.href).href;
    const generation = ++this.#generation;
    const abort = this.hasAttribute('streaming') ? new AbortController() : null;
    try {
      const res = await fetch(url, { signal: abort?.signal });
      if (!res.ok) throw new Error(`${src}: HTTP ${res.status}`);
      if (abort) {
        if (generation !== this.#generation) { abort.abort(); return; }
        await this.#play({ label: src, base: url, abort }, (options) => Movie.stream(res.body, { ...options, size: sizeOf(res) }));
        return;
      }
      const bytes = await res.arrayBuffer();
      if (generation === this.#generation) await this.load(bytes, { label: src, base: url });
    } catch (e) {
      this.dispatchEvent(new CustomEvent('error', { detail: e.message }));
    }
  }

  /** SWF のバイト列（または URL）を読んで、最初から再生する。base は、相対 URL の基準（URL から読んだときの、その SWF の URL）。 */
  async load(source, { label = '', base } = {}) {
    if (typeof source === 'string') { this.setAttribute('src', source); return; }
    await this.#play({ bytes: source, label, base }, (options) => Movie.load(source, options));
  }

  // open(Movie のオプション) でムービーを作って、最初から再生する。abort は、受け取りながら再生するときの通信（stop で止める）。
  async #play({ bytes, label, base, abort = null }, open) {
    this.stop();
    const generation = ++this.#generation;
    this.#source = { bytes, label, base };
    this.#abort = abort;
    const trace = (text) => { this.dispatchEvent(new CustomEvent('trace', { detail: text })); };
    // 信用するときの通信の決まり（属性）。allow-networking: all | internal | none、allow-origins: 許すオリジンを空白で区切って並べる
    // （* か省略なら、どこでも）、credentials: same-origin | omit | include、allow-navigation: gesture | always。
    const word = (name, values, otherwise) => (values.includes(this.getAttribute(name)) ? this.getAttribute(name) : otherwise);
    const origins = (this.getAttribute('allow-origins') ?? '*').trim();
    const http = this.hasAttribute('trust') && this.getAttribute('trust') !== '0' ? trustedHttp(base, trace, {
      networking: word('allow-networking', ['all', 'internal', 'none'], 'all'),
      origins: origins === '*' || origins === '' ? null : origins.split(/\s+/).map((o) => { try { return new URL(o).origin; } catch { return o; } }),
      credentials: word('credentials', ['same-origin', 'omit', 'include'], 'same-origin'),
      navigation: word('allow-navigation', ['gesture', 'always'], 'gesture'),
      lastInput: () => this.#lastInput,
      redirect: this.getAttribute('redirect-to'), // 試験用: 宛先を localhost に切り替える（trustedHttp の redirect）
    }) : null;
    // 信用しないときは、URL から読んだ SWF の NetStream.play のファイルだけ、同じサーバから渡す。
    const media = http ? http.media : base && (async (url) => {
      const target = new URL(url, base);
      if (target.origin !== location.origin) return null;
      const res = await fetch(target);
      return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
    });
    let movie;
    try {
      movie = await open({
        trace, audio: audioOutput(), video, vp6: loadVP6, media, network: http?.network, storage: http ? trustedStorage(label || base || '') : undefined,
        onRequest: ({ kind, url, target, method }) => {
          if (!http) trace(`[${kind}${method ? ` ${method}` : ''}] ${url}${target ? ` → ${target}` : ''}${kind === 'play' && base ? '（同じサーバにあれば読みます）' : '（信用していないので、開きも読みもしません）'}`);
        },
        matchPlayer: this.hasAttribute('match-player'), rasterize: this.#renderer.rasterizer(), decodeImage, fullscreen: this.#scriptFullscreen(generation),
        viewport: this.#isFull() ? null : this.#box(), scaleMode: SCALES[this.getAttribute('scale')?.trim().toLowerCase()], align: this.getAttribute('salign') ?? '',
        encoding: this.getAttribute('encoding') ?? defaultEncoding(), language: navigator.language.slice(0, 2),
        // flash-lite: FSCommand2 を Flash Lite として実行する。処理は fscommand2 のイベントで受ける（detail.result に結果を入れる。
        // 入れなければ、FullScreen は Flapp が処理し、ほかは -1 = 対応していない。preventDefault すると、FullScreen も -1 のまま）。
        fscommand2: this.hasAttribute('flash-lite') ? (command, args, { setVariable }) => {
          const detail = { command, args, result: -1, setVariable };
          const left = this.dispatchEvent(new CustomEvent('fscommand2', { detail, cancelable: true })) && detail.result === -1;
          return left && generation === this.#generation && /^fullscreen$/i.test(command) ? this.#liteFullscreen(/^(true|1)$/i.test(String(args[0]))) : detail.result;
        } : undefined,
      });
    } catch (e) {
      if (!abort?.signal.aborted) this.dispatchEvent(new CustomEvent('error', { detail: e.message }));
      return;
    }
    await this.#renderer.prepare(movie);
    if (generation !== this.#generation) { abort?.abort(); return; } // 読み込み中に、別の SWF が指定されたか、止められた
    this.movie = movie;
    movie.setFullscreenFit(this.#fit());
    if (this.#isFull()) movie.setFullscreen(true, this.#area()); // 全画面のまま、別の SWF に替わった
    else this.#resized(); // 読み込む間に、枠の大きさが変わった
    this.#draw();
    this.dispatchEvent(new CustomEvent('loaded', { detail: { version: movie.version, frameRate: movie.frameRate } }));
    // フレームレートは、スクリプトが途中で変えることがあるので、毎回読む。0 は実質停止。
    const tick = () => {
      if (this.movie !== movie) return;
      if (movie.frameRate > 0) movie.advance();
      this.#draw();
      if (movie.warnings.length) { for (const w of movie.warnings.splice(0)) this.dispatchEvent(new CustomEvent('warning', { detail: w })); }
      this.#timer = setTimeout(tick, this.#visible ? (movie.frameRate > 0 ? 1000 / movie.frameRate : 100) : 500);
    };
    this.#timer = setTimeout(tick, movie.frameRate > 0 ? 1000 / movie.frameRate : 100);
  }

  /** 再生を止めて、ムービーを捨てる（SharedObject は保存する）。 */
  stop() {
    clearTimeout(this.#timer);
    this.#generation++;
    this.#abort?.abort();
    this.#abort = null;
    this.movie?.saveSharedObjects();
    this.movie?.stopLoading();
    this.movie?.sounds.stop(); // 鳴っている音も止める
    this.movie = null;
    this.#liteWaiting = this.#liteDone = this.#asking = false;
    this.#showAsk();
  }

  /** ページの幅に収まるように、CSS が canvas を縮めている割合（1 以下）。枠も全画面も使っていないときだけ意味を持つ。 */
  #shrink() {
    const width = parseFloat(getComputedStyle(this.#canvas).width);
    return width > 0 ? Math.min(1, width / this.movie.frameBox().width) : 1; // 表示されていないときは測れない
  }

  #draw() {
    const movie = this.movie;
    if (!movie) return;
    const full = this.#isFull();
    if (full !== (movie.displayState !== 'normal')) return; // ブラウザが全画面に出入りしている途中。終わると、また呼ばれる
    const ratio = window.devicePixelRatio || 1;
    const area = movie.viewport; // 全画面か、ページが大きさを決めた枠
    // 縮んで見えるときは、描いた絵を縮めるのではなく、見える大きさで描く（極細線の太さなどが、実機と同じく画素に合う）。
    if (!area) Object.assign(this.#canvas.style, { position: '', maxWidth: '', width: `${movie.frameBox().width}px`, height: '' });
    this.#drawnShrink = area ? 1 : this.#shrink();
    const scale = area ? Math.min(ratio, Math.sqrt(MAX_FULL_PIXELS / (area.width * area.height))) : ratio * this.#drawnShrink;
    this.#renderer.render(movie, scale);
    if (!area) return;
    this.#canvas.style.position = full ? '' : 'absolute'; // 枠の大きさに影響しないようにする
    this.#canvas.style.maxWidth = full ? '' : 'none';
    this.#canvas.style.width = full ? '100%' : `${area.width}px`;
    this.#canvas.style.height = full ? '100%' : `${area.height}px`;
  }
}
customElements.define('flapp-player', FlappPlayer);

/** target（要素か、その中に <flapp-player> を作る入れ物）に SWF を埋め込む。<flapp-player> を返す。options: trust、encoding、matchPlayer、flashLite、streaming、allowFullScreen（真偽）、allowFullScreenInteractive（真偽。文字も打てる全画面も許す）、fullscreenFit（'contain' / 'cover' / 'fill'）、scale（'showall' / 'noborder' / 'exactfit' / 'noscale'）、salign（'t' 'b' 'l' 'r' の組み合わせ）。 */
export function embed(target, src, { trust = false, encoding, matchPlayer = false, flashLite = false, streaming = false, allowFullScreen = false, allowFullScreenInteractive = false, fullscreenFit, scale, salign } = {}) {
  const el = target instanceof FlappPlayer ? target : document.createElement('flapp-player');
  if (trust) el.setAttribute('trust', '');
  if (encoding) el.setAttribute('encoding', encoding);
  if (matchPlayer) el.setAttribute('match-player', '');
  if (flashLite) el.setAttribute('flash-lite', '');
  if (streaming) el.setAttribute('streaming', '');
  if (fullscreenFit) el.setAttribute('fullscreen-fit', fullscreenFit);
  if (scale) el.setAttribute('scale', scale);
  if (salign) el.setAttribute('salign', salign);
  if (allowFullScreen) el.setAttribute('allowfullscreen', 'true');
  if (allowFullScreenInteractive) el.setAttribute('allowfullscreeninteractive', 'true');
  if (!(target instanceof FlappPlayer)) target.append(el);
  el.setAttribute('src', src);
  return el;
}
