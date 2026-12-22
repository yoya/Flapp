日本語 | [English](README.en.md)

# Flapp

Claude Code に Flash 仕様書を渡して生成された Flash Player です。
JavaScript で動きます。

# 機能

SWF ファイルを読み込んで、ブラウザの Canvas に再生します。依存パッケージはありません。

- **ファイル**: 無圧縮 (FWS)、zlib 圧縮 (CWS)、LZMA 圧縮 (ZWS) の SWF
- **表示**: 図形、ビットマップ、モーフ、文字、ボタン、マスク、ブレンド、9 分割拡大、フィルタ、3D 変形
- **スクリプト**: ActionScript 1 / 2 (AVM1) と ActionScript 3 (AVM2)
- **音**: イベント音とストリーム音（PCM、ADPCM、MP3）
- **ビデオ**: 埋め込みのビデオと FLV（Sorenson H.263、Screen Video、VP6。ブラウザでは H.264 と AAC も）
- **入力**: マウス、タッチ、キーボード

SWF は、既定では信用できない入力として扱い、通信もページの移動もしません。

Stage3D、RTMP、カメラとマイク、Nellymoser と Speex の音などには対応していません（[未対応のものの一覧](DESIGN.md#未対応のもの)）。
内部の作りや、実機との細かな違いは [DESIGN.md](DESIGN.md) にあります。

# 使い方

Node.js（22 で動作を確認）とブラウザが要ります。

## ページに SWF を埋め込む

`<flapp-player>` 要素で、ページの中に SWF を直接置けます（Flash の `<embed>` の代わりです）。
ES モジュールを読むので、ファイルではなく http で配信してください（`npm run serve` でも動きます）。

```html
<script type="module" src="web/flapp.js"></script>
<flapp-player src="movie.swf"></flapp-player>
```

| 属性 | 意味 |
|---|---|
| `src` | SWF の URL |
| `streaming` | 全部届くのを待たずに、届いた分から再生する（[詳細](DESIGN.md#届いた分からの再生streaming)） |
| `trust` | 信用する SWF として、通信とページの移動を許す（信用できない SWF には付けないでください） |
| `allow-networking`、`allow-origins`、`credentials`、`allow-navigation` | `trust` を付けたときの通信を絞る（[詳細](DESIGN.md#信用する-swf-の通信と保存)） |
| `allowFullScreen` | `"true"` なら、SWF のスクリプトが、利用者の操作の直後に全画面にするのを許す（[詳細](DESIGN.md#全画面)） |
| `allowFullScreenInteractive` | `allowFullScreen` に加えて `"true"` にすると、文字も打てる全画面（`fullScreenInteractive`）も許す。文字を打てるのは、利用者が「許可」を押してから |
| `scale`、`salign` | CSS で決めた枠への、ステージの置き方（[詳細](DESIGN.md#大きさ入力音)）。`scale` は `showall`（既定）、`noborder`、`exactfit`、`noscale`。`salign` は寄せる辺で、`t`・`b`・`l`・`r` の組み合わせ |
| `box-fit` | CSS で決めた枠での合わせ方を、SWF に任せずに決める。値は `fullscreen-fit` と同じ。読み直さずに変えられる |
| `fullscreen-fit` | 全画面で縦横の比が合わないときの合わせ方。`contain`（全体を収める）、`cover`（余白なしで、はみ出しは切る）、`fill`（比を無視して引き伸ばす）。付けると、全画面の中に切り替えのボタンも出る |
| `encoding` | SWF 5 以前の文字コード（省略するとブラウザの言語から決める） |
| `match-player` | 実機が映さないもの（回転した端末のフォントの文字欄など）を映さない |
| `flash-lite` | FSCommand2 を Flash Lite として実行する。携帯の SWF 向け（[詳細](DESIGN.md#flash-lite-の-fscommand2)） |

- 大きさは SWF のステージの大きさです。CSS で幅と高さの両方を決めると、その枠いっぱいに映します（`width: 100%; height: 100vh` なら、ブラウザの枠いっぱい）。音は、ページを最初にクリックするかキーを押した後から鳴ります。
- イベント: `trace`（`event.detail` に `trace()` の文字列、信用しないときは、スクリプトが要求した URL も）、`warning`、`error`、`loaded`（再生を始めたとき）、`fullscreen`（全画面に出入りしたとき）。
  `element.movie` が再生中の `Movie` です。`element.load(bytes, { label })` でバイト列から読めます。`element.stop()` で止めます。
- ページのボタンなどから全画面にするには、`element.enterFullscreen()` と `element.exitFullscreen()` を使います（属性は要りません）。
- スクリプトからは、`import { embed } from './web/flapp.js'; embed(document.body, 'movie.swf', { trust: false, streaming: true })` でも置けます。

動く例は [web/embed-demo.html](web/embed-demo.html) です（`?swf=` で別の SWF、`&trust` で信用する SWF として、`&streaming` で届いた分から再生し、`&fullscreen` で SWF の全画面を許し、`&fit=cover` などで合わせ方を選びます）。

## ブラウザで再生する

```bash
npm run serve
```

`http://localhost:8123/web/index.html` を開き、SWF ファイル（または FLV ファイル）を選ぶか、ページにドロップします。ファイルが無くても、「サンプル」の選択欄から、同梱の SWF（`web/samples/`。`test/fixtures` のコピーと、`tools/mksamples.js` で作ったもの）を選んで動かせます。
サーバはリポジトリ直下を、このマシン (127.0.0.1) にだけ公開します。

`trace()` の出力、スクリプトが要求した URL、警告は、ステージの下に表示されます。「この SWF を信用する」をオンにすると（または URL に `?trust` を付けると）、
スクリプトによる通信とページの移動を許します。信用できない SWF では、オンにしないでください。

「全画面」のボタンで画面いっぱいに映せます。縦横の比が合わないときの合わせ方は、一覧か、全画面の中のボタンで選べます（FLV は、いつも全体を収めます）。
「ブラウザの枠いっぱい」のボタンでは、端末の全画面にせずに、ブラウザの表示領域いっぱいに映します。キーは制限せず、合わせ方も同じように選べます。Esc か右上の × で戻ります。
SWF 自身が全画面にするのは、「allowFullScreen」をオンにしたときだけです。携帯の SWF（Flash Lite）では、「携帯の SWF」もオンにします。

iPhone と Android の画面でも使えます。タップはクリック、指でなぞるとドラッグになります（[できないことと、確認した環境](DESIGN.md#スマートフォンでの動き)）。

## 機能を絞った版を作る

使わない機能を外して、読み込む JavaScript を小さくした版を作れます。1 つのファイルに束ねて最小化します。

```bash
npm run build                    # 全部の構成を dist/ に作る
node tools/build.js flashlite-2  # 構成を選んで作る
```

束ねるのには [bun](https://bun.sh) を使います（再生するだけなら不要です。`web/flapp.js` は束ねなくても動きます）。
束ねたものは、[リリース](https://github.com/yoya/Flapp/releases)にも全部の構成を添付しています（1.3.0 から）。bun が無くても、そのまま使えます。
使い方は同じで、読み込むファイルだけを替えます。

```html
<script type="module" src="dist/flapp.flashlite-2.min.js"></script>
<flapp-player src="movie.swf"></flapp-player>
```

| 構成 | 外すもの | 大きさ | gzip |
|---|---|---|---|
| `full` | なし（最新の Flash Player 相当） | 552 KB | 192 KB |
| `flashplayer-8` | ActionScript 3、LZMA 圧縮、H.264 | 325 KB | 116 KB |
| `flashlite-4` | LZMA 圧縮 | 550 KB | 191 KB |
| `flashlite-2`（Flash Lite 1.1 / 2.0） | ActionScript 3、ビデオ、LZMA 圧縮、フィルタ・`flash.geom`・`BitmapData` | 269 KB | 95 KB |
| `no-video` | ビデオ | 530 KB | 184 KB |
| `no-avm2` | ActionScript 3 | 329 KB | 118 KB |
| `no-avm2-no-video` | ActionScript 3、ビデオ | 307 KB | 109 KB |
| `as3-only` | ActionScript 1 / 2 | 457 KB | 161 KB |
| `animation-only` | ActionScript 1 / 2 / 3、ビデオ | 192 KB | 70 KB |

（大きさは 2.3.0 の時点。束ねない `web/flapp.js` は、78 ファイルで 1,274 KB、gzip で 433 KB です。）

外した機能が要る SWF は、警告を残して、その機能なしで再生します。VP6 のビデオを映すときは、`dist/flapp-vp6.js` を束の横に置いてください
（[構成と VP6 の復号器の詳細](DESIGN.md#機能を絞った版)）。

## SWF の中身を見る（SWF インスペクタ）

`npm run serve` で `http://127.0.0.1:8123/web/inspect.html` を開き、SWF を渡すと、ヘッダ・要約・タグの一覧と、タグごとの中身や見本を表示します。
読むだけで、SWF は実行しません。

コマンドでは `node tools/swfdump.js file.swf` を使います（`-d` でタグの中身、`-D` で入れ子の項目まで）。

## コードから使う

```js
import { Movie } from './src/player/movie.js';
import { CanvasRenderer } from './src/render/canvas.js';

const renderer = new CanvasRenderer(canvas);
const movie = await Movie.load(bytes, {
  trace: console.log,
  rasterize: renderer.rasterizer(),
  vp6: () => import('./src/video/vp6.js').then((m) => m.VP6Decoder), // VP6 の復号器（LGPL。VP6 のビデオを映すときにだけ呼ぶ。省略すると VP6 は映らない）
  media: (url) => (url === 'movie.flv' ? flvBytes : null), // NetStream.play(url) が再生する FLV（プレイヤーは自分では取りに行かない）
  network: { // 移動と読み込みを許すときだけ渡す（どの URL を許すかは、ここで決める）
    navigate: ({ url, target, method, data }) => window.open(url, target || '_self'),
    load: async ({ url, method, data, contentType }) => new Uint8Array(await (await fetch(url, { method, body: data })).arrayBuffer()),
  },
});
await renderer.prepare(movie); // JPEG などのビットマップを復号する
setInterval(() => {
  movie.advance(); // 1 フレーム進める
  renderer.render(movie);
}, 1000 / movie.frameRate);
```

届いた分から再生するには、`Movie.load(bytes, options)` の代わりに `Movie.stream(source, options)` を使います（`source` は `fetch` の応答の `body` など）。

```js
const res = await fetch('movie.swf');
const movie = await Movie.stream(res.body, { size: Number(res.headers.get('Content-Length')) || undefined });
```

オプションは [src/player/movie.js](src/player/movie.js) の `load` の説明に、マウスやキーの伝え方は [DESIGN.md](DESIGN.md#入力の伝え方) にあります。
描画をしなければ Node.js だけでも動きます。

## テスト

```bash
npm test
```

実機は不要です。もとにした仕様書は [docs/](docs/) に、実機との照合のしかたは [DESIGN.md](DESIGN.md#実機との照合) にあります。

# ライセンス

Flapp は [MIT ライセンス](LICENSE)です。

ただし、VP6 の復号器（[src/video/vp6.js](src/video/vp6.js)）と、それに寄りかかるテスト用の素材の生成（[tools/mkvp6.js](tools/mkvp6.js)）だけは、
FFmpeg の移植なので、FFmpeg と同じ LGPL 2.1 以降（[LICENSES/LGPL-2.1-or-later.txt](LICENSES/LGPL-2.1-or-later.txt)）です。

- VP6 の復号器は、プレイヤーの本体からは別のファイルで、VP6 のビデオを映すときにだけ読み込まれます（[VP6 の復号器](DESIGN.md#vp6-の復号器)）。
  束ねた版（`dist/flapp.*.min.js`）には入っていないので、束は MIT のコードだけでできています。
- VP6 の復号器を配るとき（`dist/flapp-vp6.js`）は、LGPL の本文（`dist/LGPL-2.1-or-later.txt`）を一緒に置いてください。
  `flapp-vp6.js` は最小化していない、ソースそのままのファイルです。
- VP6 を配らないときは、`flapp-vp6.js` を置かなければ、MIT のコードだけで動きます（VP6 のビデオだけが映りません）。
