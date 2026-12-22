日本語 | [English](DESIGN.en.md)

# Flapp の設計

内部の作り、細かな挙動、実機との違いをまとめたものです。使い方は [README.md](README.md) にあります。

# ソースの構成

| 場所 | 役割 |
|---|---|
| [src/swf/](src/swf/) | SWF の読み取り（ヘッダ、タグ、圧縮の展開） |
| [src/player/](src/player/) | 定義の辞書、表示リスト、タイムラインの進行、音の管理。中心は [movie.js](src/player/movie.js) |
| [src/avm1/](src/avm1/) | ActionScript 1 / 2 の実行と、組み込みのクラス |
| [src/avm2/](src/avm2/) | ActionScript 3 の実行と、組み込みのクラス |
| [src/shape/](src/shape/)、[src/render/](src/render/) | 図形の輪郭の組み立てと、Canvas への描画 |
| [src/audio/](src/audio/)、[src/video/](src/video/) | 音とビデオの復号、音の出力 |
| [src/absent/](src/absent/) | 機能を絞った版で、外した機能の代わりに置くモジュール |
| [web/](web/) | 埋め込みの要素（[flapp.js](web/flapp.js)）、再生ページ、解析ページ |
| [tools/](tools/) | 束ねる道具、テスト用の SWF を作る道具、実機の出力を取る道具 |

# SWF を信用するかどうか

SWF は、`trust` が未設定または 0 のとき（既定）、信用できない入力として扱います。

- スクリプトは命令を 1 つずつ解釈して実行し、`eval` やコード生成は使いません。
- 命令数、割り当て数、呼び出しの深さ、表示オブジェクトの数、ビットマップの画素数などに上限があります。
- プレイヤーは自分では通信もページの移動もしません。`getURL` や `URLLoader` などの要求は記録され、移動と読み込みは、
  ホストが `Movie.load` の `network` オプションで渡した関数に任されます。`trust` が 0 のときは `network` を渡さないので、何も起きません
  （読み込みは、スクリプトには失敗として伝わります）。

`trust`（`?trust` だけ、または `trust=1`）のときは、信用する SWF として、実機と同じように動くことを目指します。ブラウザのページでは、`network` を渡して
スクリプトによるページの移動と読み込みを許します（下の「信用する SWF の通信と保存」）。今のところ `trust` で変わるのはこの点だけで、
上の実行の上限は、信用する場合でも適用されます。

# 埋め込みの要素の挙動

## 届いた分からの再生（streaming）

`streaming` を付けると、`src` の SWF を、全部届くのを待たずに、届いたフレームから再生します。まだ届いていないフレームの手前では、
実機と同じく、届くまで待ちます（読み込みの進み具合を見るスクリプトも、実機と同じに動きます）。付けなければ、全部届いてから再生を始めます。

- 途中で通信が切れると、`warning` のイベントを残して、届いた最後のフレームで止まります。
- メインのタイムラインにストリーム音がある SWF で、受信が音に追いつかなくなると、実機と同じく、音と再生ヘッドを止めて、続きを 5 秒ぶんためてから
  再開します。ためる秒数は、スクリプトの `_soundbuftime`（AS3 は `SoundMixer.bufferTime`）で変えられます。
  止めるのは、音のある 3 つ目のフレームからです。実機では、音の装置の動き出しによって、止まるフレームと再開する時機が、再生のたびに少し変わります。

スクリプトが読み込む SWF（`loadMovie`、`MovieClipLoader`、`Loader`）は、`streaming` を付けなくても、実機と同じく、届いたフレームから再生します
（`trust` を付けたとき）。`onLoadProgress` や `progress` は、データが届くたびに来ます。画像は、全部届いてから表示します。
コードから使うときは、`network.load` に渡る要求の `stream` が真なら、バイト列の代わりに `{ body, size, status }`（`body` は `fetch` の応答の `body`）を返すと、
届いた分から再生します。ムービーを捨てるときに `movie.stopLoading()` を呼ぶと、途中の受信が止まります。

ActionScript 3 のコード、クラスとの結び付け、`attachMovie` 用の書き出し名は、それが入っているフレームに再生ヘッドが初めて入ったときに使えるようになります。
全部届いている SWF でも同じです（実機と同じ）。

コードから使う `Movie.stream` では、`size` に全体のバイト数（`Content-Length`）を渡すと、AS3 の `bytesTotal` になります（省略すると、全部届くまで 0）。
最初のフレームが届くと `Movie` が返り、残りは、`advance()` を呼ぶたびに、届いた分を足します。

## 信用する SWF の通信と保存

`trust` を付けたときの通信は、次の属性で絞れます（どれも省略すると、実機と同じく許します）。
- `allow-networking`: `all`（既定）、`internal`（読み込みだけで、ページの移動をしない）、`none`（どちらもしない）。実機の `allowNetworking` と同じ段階です。
- `allow-origins`: 通信してよいオリジンを空白で区切って並べます（例: `allow-origins="https://cdn.example https://api.example"`）。`*` か省略なら、どこでも。
- `credentials`: 読み込みでクッキーなどを送るか。`same-origin`（既定）、`omit`、`include`。
- `allow-navigation`: `gesture`（既定。このページそのものの移動は、クリックやキーの直後だけ）、`always`。
- `redirect-to`（試験用）: `http://127.0.0.1:18124` のような localhost の起点。あると、SWF の読み込み・メディア・移動の宛先を、
  起点の `/x/<元のホスト>/<パス>?<クエリ>` に切り替えます（元の宛先への許可は先に従います）。移動はページを動かさず、同じメソッドと
  中身を送るだけです。localhost 以外の起点は、通信をすべて止めます。読み込みの応答を読むには、受信側が CORS を返す必要があります。

どの場合も、実機が許さないヘッダ（`Cookie`、`Referer`、`Authorization` など）は送りません。SharedObject の保存は、SWF ごとに合わせて 100KB
（実機の既定）までです。画面の外に出ているあいだは、1 秒に 2 回だけ進めます。ページを完全に分けたいときは、別のオリジンの `<iframe sandbox>` の中に
置いてください（スクリプトはそのページのオリジンで動きます）。

再生ページで「この SWF を信用する」をオンにしたとき（`?trust`）も含めて、信用する SWF では次のようになります。

- スクリプトによるページの移動（`getURL`、`navigateToURL`）と、読み込み（`fetch`）を行います。読み込めるのは、`LoadVars`・`XML`・`loadVariables`・`URLLoader` のデータ、`loadMovie`・`MovieClipLoader`・
  `loadMovieNum`・`Loader` の画像（JPEG・PNG・GIF）と SWF、`loadSound`・`Sound.load` の MP3 です。`NetStream.play` の FLV も、同じように http / https から取ります。
- `SharedObject` は、ブラウザの localStorage に保存します（SWF ごと。`flush()` と、ページを閉じるときに書き、次に開いたときに読みます。
  信用しないときは、再生中だけ値を持ちます）。保存できるのは、数値・文字列・真偽値・null・undefined・Date・配列・普通のオブジェクトで、100 KB までです。
- http / https 以外の URL（`javascript:` など）は開きません。
- 別のサーバからの読み込みは、相手が CORS で許しているときだけできます。既定は信用しません（`trust` が無いか `trust=0`）。

## 全画面

全画面には、2 つの入り方があります。

- **ページから**: `element.enterFullscreen()`、またはブラウザの `element.requestFullscreen()`。属性は要りません。
- **SWF から**: AS3 の `stage.displayState`、AS2 の `Stage.displayState`、`fscommand("fullscreen", "true")`。`allowFullScreen="true"` のときに、
  プレイヤーをクリックするかキーを押してから 1 秒以内だけ入れます。許されなければ、AS3 では SecurityError #2152 になり、ほかでは何も起きません。

どちらでも、SWF には同じように伝わります。実機と同じく、まず `fullScreen`（AS2 は `onFullScreen`）が届き、`scaleMode` が `noScale` なら、続けて
`resize`（`onResize`）が届きます。`stageWidth` / `Stage.width` が表示領域の大きさになるのは `noScale` のときだけで、ほかではステージの
大きさのままです。ステージの置き方は `scaleMode`・`align`・`fullScreenSourceRect` で決まり、余ったところには、ステージの外にある絵も見えます。
計算は [src/player/view.js](src/player/view.js) の 1 か所で行い、描画とマウスの位置の両方が使います。

- 許可の属性は Flash の埋め込みのタグと同じ名前で、`"true"` のときだけ許します（大文字と小文字は区別しません）。
- 全画面では、どこから入っても、文字の入力と、矢印・空白・Tab・Shift のほかのキーを届けません。偽の画面に、パスワードなどを打たせないためです。
  `flash-lite` を付けたときは、携帯のボタンに当たる Enter と 0〜9・`*`・`#` も届けます（暗証番号のような数字は防げないので、信用できない SWF には
  `allowFullScreen` を付けないでください）。Adobe の資料に合わせたもので、キーを制限しない単体の実機とは照合していません。
- `allowFullScreen` と `allowFullScreenInteractive` の両方が `"true"` なら、文字も打てる `fullScreenInteractive` に入れます。ドメインと
  「許可」のボタンを出し、押されるまではキーを制限したままにします。押すと `fullScreenInteractiveAccepted` が届きます。ゲームの操作で押して
  しまわないように、ボタンはマウスかタッチだけで、出てから 0.5 秒たつまで押せません。
- ブラウザの全画面は、頼んでから実際に変わるまで間があります。スクリプトには画面の大きさで入ったと伝え、決まった大きさが違えば、もう一度
  `resize` を届けます。ブラウザに断られるか、3 秒たっても変わらなければ、`warning` を出して元に戻します。
- 要素の全画面に対応していないブラウザ（iPhone の Safari など）では、ページの表示領域いっぱいに広げます。右上の × か Esc で戻ります。
- `fullscreen-fit` を付けると、合わせ方を SWF ではなくページと利用者が決めます。`contain` は内接（`showAll`）、`cover` は外接（`noBorder`）、
  `fill` は比を無視した引き伸ばし（`exactFit`）で、どれも中央に置きます。SWF の `scaleMode`・`align`・`fullScreenSourceRect` より優先し、
  全画面の間だけ効きます。このとき `noScale` の SWF にも、`stageWidth` などは元のステージの大きさを返します（自分で配置を組み直す SWF では、
  付けないほうがよいことがあります）。右上のボタンで順に切り替えられ、操作が 3 秒なければボタンは隠れます。スクリプトから属性を変えても、その場で効きます。
- 4K（3840×2160）を超える画素数の画面や枠では、描く細かさを抑えて広げます。

コードから使うときは、`Movie.load` の `fullscreen` オプションと、`movie.setFullscreen()`・`movie.setViewport()`・`movie.setFullscreenFit()`・`movie.toStage()` を使います。
全画面でない間の合わせ方は、`movie.setViewport()` に渡す `fit` で決めます。

## 大きさ・入力・音

大きさは SWF のステージの大きさです。ページが CSS で幅と高さの両方を決めると、その枠をステージの表示領域にします。Flash の埋め込みのタグに
`width` と `height` を付けたときに当たり、全画面とは別のものです。

- `displayState` は `normal` のままで、許可の属性は要らず、キーも制限しません。
- 置き方の初期値は `scale`（`showall`・`noborder`・`exactfit`・`noscale`）と `salign`（`t`・`b`・`l`・`r` の組み合わせ。省略すると中央）で決めます。
  スクリプトは `Stage.scaleMode` と `Stage.align` で変えられます。
- `box-fit` を付けると、合わせ方を SWF ではなくページが決めます。値と効き方は `fullscreen-fit` と同じで、全画面でない間だけ効きます。
- 再生ページの「ブラウザの枠いっぱい」は、要素を CSS で表示領域いっぱいに広げて、この枠を使います。SWF からは、大きな枠に貼られただけに見えます。
  合わせ方は `box-fit` で切り替えます。右上のボタンは、操作が 3 秒なければ隠れます。この間に端末の全画面に入ったときは、Esc は全画面を先に終わります。
  タッチで入ったときは、画面のキーボードが出ないように、キーを受ける所へは移しません。
- 枠の大きさは、最初のフレームのスクリプトから見えます。枠が変わると、`noScale` のときだけ `resize`（`onResize`）が届き、`stageWidth` なども変わります。
- 幅か高さの片方だけを決めたとき、親の高さが決まっていない `height: 100%`、`min-height` だけのときは、枠とは見なさず、ステージの大きさのまま映します
  （はみ出す幅は、比を保って縮めます。描いた絵を縮めるのではなく、縮んだ大きさで描きます）。
- 全画面から出ると、枠の大きさに戻ります。
- `scale` と `salign` の置き方の計算は、実機の全画面で測ったものと同じです。HTML の属性としての動きは、ブラウザのプラグインの実機では照合していません。

マウスの動きとボタンを伝え、キーは要素をクリックして選んでいる間だけ伝えます。
音は、ページを最初にクリックするかキーを押した後から鳴ります。

`src`・`trust`・`scale`・`salign` などの属性を変えると、SWF を最初から読み直します。`box-fit` と、全画面の 3 つの属性（`allowFullScreen`・
`allowFullScreenInteractive`・`fullscreen-fit`）は、読み直さずに効きます。SWF 5 以前の文字コードは、ファイルからは判別できないので、`encoding` か、再生ページの一覧で選びます。

# スマートフォンでの動き

再生ページ・埋め込み（`<flapp-player>`）・解析ページは、iPhone（Safari）と Android（Chrome）の画面でも使えるようにしてあります。

- **タッチ**: タップはクリック、指でなぞるとドラッグになります（マウスと同じ入力として SWF に伝えます）。SWF の上では、指の動きを SWF に渡すので、
  ページのスクロールや拡大はしません（ページを動かすときは、SWF の外を触ってください）。
- **表示**: ステージが画面より広いときは、縦横の比を保ったまま、画面の幅に収まるように縮めます。触った位置は、ステージの座標に直して伝えます。
- **文字の入力**: 入力フィールドをタップすると、画面のキーボードが出ます。ほかの所をタップすると閉じます。
- **音**: 最初にタップした後から鳴ります（ブラウザの制限）。

できないこと: マウスを乗せるだけの動き（ホバー）、2 本以上の指での操作（最初の 1 本だけを使います）、右クリックのメニュー。キーで操作する SWF には、
外付けのキーボードが要ります。

確認は、パソコンのブラウザをスマートフォンの画面の大きさ・タッチ入力にして行いました。iPhone は、iOS シミュレータ（iOS 26.3 の Safari）でも、描画・ドラッグ・文字の入力・サンプルの選択と、解析ページを、iOS 27.2 では、図形・線・文字・画像・フィルタの描画を実機の画面と比べて確かめています。
Android と、実機（iPhone・Android）では、まだ確かめていません。

# 機能を絞った版

ビデオを含む構成は、VP6 の復号器を束に入れず、`dist/flapp-vp6.js`（66 KB、gzip で 19 KB）として別に置きます（下の「VP6 の復号器」）。

- 外した機能が要る SWF は、警告（`warning` のイベント）を残して、その機能なしで再生します。スクリプトを外した版は絵と音だけを再生し、
  ビデオを外した版は埋め込みのビデオを映さず、FLV は見つからない扱いにします。LZMA を外した版は、ZWS の SWF を読めません（`error` のイベント）。
- Flash Lite と Flash Player の版ごとの構成は、「その版に無い機能を外したもの」です（Flapp が実装している範囲で）。その版のプレイヤーの
  細かな挙動まで再現するものではありません。Flash Lite の実機とは照合していません。
- 構成の定義は [tools/profiles.js](tools/profiles.js)、外した機能の代わりに置くモジュールは [src/absent/](src/absent/) にあります。

## VP6 の復号器

VP6 の復号器（[src/video/vp6.js](src/video/vp6.js)）は LGPL 2.1 以降なので、プレイヤーの本体とは別のファイルにしてあります。
本体は、VP6 のビデオ（埋め込みのビデオと FLV）を映すときにだけ、このファイルを読み込みます。VP6 を使わない SWF では読み込みません。

- 束ねた版では、ビデオを含む構成のとき、`dist/flapp-vp6.js`（`src/video/vp6.js` そのもの。最小化しないので、配るファイルがそのままソースです）と、
  LGPL の本文（`dist/LGPL-2.1-or-later.txt`）を、束の横に置きます。束はこのファイルを、束と同じ場所から読み込みます。
- VP6 を配らないときは、`flapp-vp6.js` を置かないでください。VP6 のビデオだけが映らず（警告を残します）、ほかは同じに動きます。
  ビデオを含まない構成の束は、VP6 のファイルを一度も読みに行きません。
- 束ねない `web/flapp.js` は、`src/video/vp6.js` を読み込みます。

# Flash Lite の FSCommand2

デスクトップ版の実機は、FSCommand2 の命令を読み飛ばします（Flapp の既定も同じです）。Flash Lite の SWF を動かすときは、
`<flapp-player>` に `flash-lite` を付けると、FSCommand2 を Flash Lite として実行します（引数を取り出して、結果を返します）。

```html
<flapp-player src="lite.swf" flash-lite></flapp-player>
<script>
  document.querySelector('flapp-player').addEventListener('fscommand2', (e) => {
    const { command, args, setVariable } = e.detail;
    if (command === 'FullScreen') e.detail.result = 0;   // 結果を入れる。入れなければ -1（対応していない）
    if (command === 'GetLanguage') { setVariable(args[0], 'ja'); e.detail.result = 0; } // 変数に書く命令
  });
</script>
```

`FullScreen` だけは、ページが結果を入れなければ、`allowFullScreen="true"` のときに Flapp が全画面にして 0 を返します（許していなければ -1）。
携帯の SWF は最初のフレームで呼ぶことが多く、ブラウザは操作の直後しか全画面を許さないので、次にクリックするかキーを押すまで待ちます。利用者が
全画面を抜けた後は、読み直すまで従いません。Flapp に処理させたくなければ、イベントで `preventDefault()` を呼びます。

ほかのコマンドの中身は、ページの側で決めます。コードから使うときは、`Movie.load` の
`fscommand2` オプションに同じ処理を渡します。

# 入力の伝え方

入力は `movie.mouseMove(x, y)`（twips）、`mouseDown()`、`mouseUp()`、`keyDown(code, ascii, { shift, ctrl, alt })`、`keyUp(code)` で伝えます。
打ち込まれた文字は、キーが押されたこと（`keyDown`）とは別に `movie.textInput(text)` で渡します（フォーカスのある入力フィールドへ入ります。
ブラウザでの使い方は [web/flapp.js](web/flapp.js) の `attachInput`）。クリックでフォーカスが移り、Tab で次の入力フィールドへ移ります。
IME は変換中の文字列を `movie.compose(text)`、コピー・切り取り・貼り付けは `copySelection()` / `cutSelection()` / `paste(text)`、
ホイールは `mouseWheel(lines)` で伝えます。キャレットの点滅とスクロール（`scrollV` / `scrollH`）はプレイヤーが持ちます。
`Movie.load` のオプションは [src/player/movie.js](src/player/movie.js) の `load` の説明にあります。
描画をしなければ Node.js だけでも動きます（テストはこの形で動かしています）。

# SWF インスペクタ

`web/inspect.html` は、SWF のヘッダ・要約・タグの一覧を表にします。行をクリックすると、そのタグの中身（解釈した項目と先頭 256 バイトの 16 進ダンプ）を出します。
シェイプ・スプライト・画像・文字・ビデオ・音の行には見本（ビデオは最初のフレーム、音は波形）を出し、中身の欄にも大きく出します。ビデオと音は、中身の欄で再生できます。
読むだけで、SWF は実行しません。
同じサイトの SWF は `?src=../test/fixtures/button.swf` のように URL で開けます。再生ページと同じ「サンプル」の選択欄からも選べます。

# 対応しているものの内訳

- **表示**: 図形（単色・グラデーション・ビットマップの塗りと線）、ビットマップ、モーフ、文字（静的なテキストと、テキストフィールド。範囲ごとの書式と、`htmlText` の書式タグ・箇条書き・折り返し）、
  ボタン、マスク、ブレンド、9 分割拡大、シーン、フィルタ（ぼかし・影・光彩・ベベル・グラデーション光彩・グラデーションベベル・色行列・畳み込み・変位マップ）、
  3D 変形（AS3 の `z`・`rotationX` / `rotationY`・`Matrix3D`・透視投影）
- **ビデオ**: SWF に埋め込まれたビデオと FLV ファイル（Sorenson H.263、Screen Video、VP6 とアルファ付きの VP6。FLV では Screen Video v2 も。
  ブラウザでは H.264 と AAC も）

# 未対応のもの

- Screen Video v2 の、ストリームの中のパレット（実機も再生できません）
- 読み込んだ画像の画素は、ホストが `decodeImage`（ブラウザでは画像のデコーダ）を渡したときだけ読めます。JPEG の画素の値は、復号器の違いで
  実機と少しずれます
- `Loader` で読み込んだ ActionScript 1 / 2 の SWF のスクリプト（表示だけします）、AS3 の `ApplicationDomain` の分離（読み込んだ SWF の
  クラスは、いつも読み込んだ側の子のドメインとして扱います）、AS1 / 2 で版の違う SWF を読み込んだときの、版ごとのスクリプトの規則
- AVM2 のバイトコードの検証（VerifyError）はしません。定義の無いクラスを参照したときは、実行の途中で見つけるので、実機と違う例外になることがあります
  （実機は、親クラスが無いクラスを定義する段階で #1014 にします。Flapp は、そのクラスの初期化の途中で #1065 にします）。
- 表示リストに載っていないクリップ同士の、フレームスクリプトの実行順。載っているものの後に、新しいものから実行します（実機では、フレームの内容によって入れ替わります）
- Stage3D、RTMP / RTMFP、DRM、Pixel Bender、TLF、カメラとマイク、印刷、Worker
- Nellymoser と Speex の音
- テキストフィールドの入力のうち、右から左へ書く文字は、並べ替えて表示しますが、
  1 行の中で書式が変わるところをまたいだ並べ替えと、キャレット・選択の位置（文字列の順のまま）は未対応です。クリックで決まる
  キャレットの位置は、端末のフォントの幅で測るので、実機と 1 文字ほどずれることがあります
- `<img>` タグのうち、ライブラリのクリップや SWF を指す `src`（JPEG・PNG・GIF の URL は `network.load` で読み、ライブラリのビットマップは
  書き出し名・クラス名で描きます）、`align` の `left` と `right` 以外の指定、`getImageReference`
- `a:hover` などリンクの状態のスタイル（`StyleSheet` は AS2・AS3 とも `TextField.styleSheet` に付けられます）
- 3D 変形のうち、3D の部分木の中でのフィルタ・ブレンド・マスク・`scrollRect`・9 分割拡大、3D のものの `getBounds`、`Matrix3D.pointAt`
  （実機と同じ値にならない）
- `ShaderFilter`。`BitmapData` の `perlinNoise`・`pixelDissolve` は、乱数の列が実機と違うので値が一致しません。`applyFilter` のぼかし系は、
  縁の外の半透明の値が実機と少しずれます

# 大きさを変えたときの描き方

形・線・文字は、画面の画素の座標に移してから描きます。描いた絵を後から拡大や縮小はしないので、大きさを変えてもぼけません
（4K を超えるときだけは、粗く描いて広げます）。規則は、ウィンドウの大きさと縦横の比を変えた実機の画面から求めました。

- **線の太さ**: ステージと一緒に太くなります。変わらないのは、太さ 0 の極細線（いつも 1 画素）と、拡大縮小しない指定（`LineScaleMode.NONE`）の線です。
- **太さの刻み**: 画面の画素で 0.5 刻みに丸めます（最小は 1 画素）。`pixelHinting` の線は整数に切り捨てます。極細線、`pixelHinting` の線、
  ちょうど 1・2・3 画素の線は、縁がにじまないように画素の境界へ寄せます。
- **`lineStyle` の太さの小数**: AS2 は切り捨て、AS3 は四捨五入（ちょうど半分なら偶数へ）で整数にします。`getBounds` の値にも表れます。
- **縦横の倍率が違うとき（`exactFit`）**: フィルタのぼかしと距離、9 分割拡大の角は、縦横別に伸びます。端末のフォントの文字は、縦の倍率で
  大きさが決まり、横には伸びません（`TextField` の `scaleX` と `scaleY` が違うときも同じです）。
- **縁の濃さ**: 実機は、頂点を 1/4 画素に丸め、1 画素を 4×4 に分けて、各行の上端で内側かどうかを数えます。Flapp は、ブラウザの描画がこれに近い
  濃さになるように、輪郭の点を動かして渡します（[src/render/outline.js](src/render/outline.js)）。輪郭を作り直す量には 1 コマごとの上限があり、
  スクリプトが毎コマ何千本も線を引くときなどは、超えた分をブラウザの描き方に任せます。
- **Safari の補間しないビットマップ**: Safari（WebKit）は、Canvas のパターンの塗りで、補間しない指定を無視します。そのブラウザでだけ、拡大した画像を
  JavaScript で作ってから塗ります（[src/render/nearest.js](src/render/nearest.js)）。全画面ほどの画像が毎コマ何枚も動く SWF では、その分遅くなります。
- **回転した文字欄**: 端末のフォントの `TextField` は、画面で回転・傾き・裏返しになると、実機では枠ごと映りません。Flapp は、`matchPlayer: true`
  （`match-player`）のときだけ、同じように映しません。ふだんは、文字が読めるほうを優先して映します。

実機と違うまま残っているもの:

- 斜めの縁の濃さは、ブラウザの描画の仕方によって、少し違います。曲線は、実機のほうが 0.05 画素ほど外へ膨らみます。
- バージョン 7 以前の SWF の、補間しないビットマップの画素の境目は、多くの拡大率で実機と合いますが、半端な拡大率（1.2 倍など）では、
  1 画素ずれることがあります。

# 実機との照合

- 実装のもとにした仕様書は [docs/](docs/) にあります（SWF File Format Specification v19、AVM2 Overview、Video File Format Specification v10）。
- 仕様書に無い挙動は、実機（Adobe Animate 同梱の Flash Player デバッガ版）で同じ SWF を再生し、`trace()` の出力や画面と
  突き合わせて合わせています。実機は挙動を確かめるためだけに使い、そのコードは解析も移植もしていません。
- 実機の trace は `test/expected/` にコミットしてあるので（画面の画像は git の対象外）、テストを走らせるだけなら実機は不要です。
  取り直す (`npm run oracle`) には、macOS と実機が要ります。
- テスト用の SWF も `test/fixtures/` にコミットしてあります。作り直すには、`npm run fixtures` のほかに、
  ActionScript をコンパイルする `tools/mkas.js` / `tools/mkas3.js` 用の Java と FFDec が要ります。
- 端末のフォントで決まる文字の寸法など、実機と同じにならないところがあります。行の高さと基準線の位置は、実機（mac の日本語の環境）で
  フォントの名前ごとに測った値を使い、`_sans`・`_serif`・`_typewriter` は Helvetica・Times・Courier で描きます（文字の幅は、ブラウザの
  フォントで測ります）。
- VP6 には公開された仕様が無いので、VP6 の復号（[src/video/vp6.js](src/video/vp6.js)）だけは、FFmpeg の復号器を JavaScript に移したものです。
  このファイルと、それに寄りかかるテスト用の素材の生成（[tools/mkvp6.js](tools/mkvp6.js)）は、FFmpeg と同じ LGPL 2.1 以降
  （[LICENSES/LGPL-2.1-or-later.txt](LICENSES/LGPL-2.1-or-later.txt)）で、著作権の表示は vp6.js の冒頭にあります。
  vp6.js はほかのモジュールを読み込まない 1 つのファイルで、プレイヤーの本体からは `Movie.load` の `vp6` オプションを通してだけ使います
  （上の「VP6 の復号器」）。
- インターレースの VP6 は、実機では映りません（埋め込みのビデオは黒くなり、FLV は何も映りません）が、Flapp は FFmpeg と同じに復号して
  映します。`Movie.load` に `matchPlayer: true` を渡すと（ブラウザのページでは URL に `?matchPlayer` を付けると）、実機と同じに映しません。
- 実機は、埋め込みの H.263 / VP6 のビデオを整数倍で描くとき、横方向だけ、各画素の右端を右隣の画素と混ぜます。
  Flapp は混ぜずに描きますが、`matchPlayer: true` のときは実機と同じに混ぜます。
