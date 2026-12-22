[日本語](DESIGN.md) | English

# The design of Flapp

This document covers the internals, the detailed behavior, and the differences from the real player. For how to use Flapp, see [README.en.md](README.en.md).

# Source layout

| Place | Role |
|---|---|
| [src/swf/](src/swf/) | Reading SWF files (header, tags, decompression) |
| [src/player/](src/player/) | The dictionary of definitions, the display list, timeline progress, and sound management. The core is [movie.js](src/player/movie.js) |
| [src/avm1/](src/avm1/) | Running ActionScript 1 / 2, and its built-in classes |
| [src/avm2/](src/avm2/) | Running ActionScript 3, and its built-in classes |
| [src/shape/](src/shape/), [src/render/](src/render/) | Building shape outlines, and drawing to the Canvas |
| [src/audio/](src/audio/), [src/video/](src/video/) | Decoding sound and video, and sound output |
| [src/absent/](src/absent/) | Modules that stand in for the features left out of a smaller build |
| [web/](web/) | The embedding element ([flapp.js](web/flapp.js)), the playback page, and the inspector page |
| [tools/](tools/) | Tools that bundle the player, make the test SWFs, and record the real player's output |

# Whether a SWF is trusted

A SWF is treated as an untrusted input when `trust` is unset or 0 (the default).

- Scripts are run by interpreting one instruction at a time. `eval` and code generation are not used.
- There are limits on the instruction count, the allocation count, the call depth, the number of display objects, the number of bitmap pixels, and so on.
- The player does not do any network access or page navigation by itself. Requests such as `getURL` and `URLLoader` are recorded.
  Navigation and loading are left to the function the host passes as the `network` option of `Movie.load`. When `trust` is 0, `network` is not passed, so nothing happens
  (for loading, the script is told that it failed).

When `trust` is set (`?trust` alone, or `trust=1`), the SWF is treated as a trusted SWF, and Flapp aims to behave as the real player does. On a browser page, `network` is passed,
which allows page navigation and loading from the script (see "Network access and storage of a trusted SWF" below). For now, `trust` changes only this point,
and the execution limits above still apply when the SWF is trusted.

# Behavior of the embedding element

## Playing as the data arrives (streaming)

With `streaming`, the SWF in `src` is played from the frames that have arrived, without waiting for the whole file. Playback waits before a frame that has not arrived yet,
as in the real player (scripts that watch the loading progress also work as in the real player). Without it, playback starts after the whole file has arrived.

- If the connection is lost partway, a `warning` event is sent and playback stops at the last frame that arrived.
- When a SWF has streaming sound on its main timeline and the data does not arrive fast enough for the sound, the sound and the playhead stop, as in the real player,
  and resume after 5 more seconds have been buffered. Scripts can change this time with `_soundbuftime` (`SoundMixer.bufferTime` in AS3).
  This starts at the third frame that has sound. In the real player, the frame where it stops and the moment it resumes vary slightly each time, depending on how the audio device starts.

SWFs loaded by scripts (`loadMovie`, `MovieClipLoader`, `Loader`) play from the frames that have arrived, as in the real player, even without `streaming`
(when `trust` is set). `onLoadProgress` and `progress` come each time data arrives. Images are shown after they have arrived completely.
In code, when `stream` is true in the request passed to `network.load`, return `{ body, size, status }` (`body` is the `body` of a `fetch` response) instead of the bytes
to play from the part that has arrived. Calling `movie.stopLoading()` when you discard a movie stops the loads in progress.

ActionScript 3 code, links between symbols and classes, and export names for `attachMovie` become available when the playhead first enters the frame that contains them.
This is also true for a SWF that has arrived completely (as in the real player).

With `Movie.stream` in code, when `size` is given the total number of bytes (`Content-Length`), it becomes `bytesTotal` in AS3 (when omitted, `bytesTotal` is 0 until the whole file has arrived).
The `Movie` is returned when the first frame has arrived; after that, each call to `advance()` adds what has arrived.

## Network access and storage of a trusted SWF

With `trust`, network access can be narrowed with these attributes (when omitted, all are allowed, as in the real player):
- `allow-networking`: `all` (default), `internal` (loading only, no page navigation), or `none` (neither). The same levels as the real player's `allowNetworking`.
- `allow-origins`: the origins that may be reached, separated by spaces (for example, `allow-origins="https://cdn.example https://api.example"`). `*` or omitted means any origin.
- `credentials`: whether loads send cookies and the like. `same-origin` (default), `omit`, or `include`.
- `allow-navigation`: `gesture` (default; navigating the page itself only right after a click or a key press) or `always`.
- `redirect-to` (for testing): a localhost origin such as `http://127.0.0.1:18124`. When set, the destinations of the SWF's loads, media reads, and navigations are switched to
  `/x/<original host>/<path>?<query>` under that origin (the permissions for the original destination are still checked first). Navigation does not move the page; it only sends the same method and
  body. An origin that is not localhost blocks all network access. To read a response to a load, the receiving side must send CORS headers.

In every case, headers that the real player does not allow (`Cookie`, `Referer`, `Authorization`, and so on) are not sent. SharedObject storage is limited to 100 KB per SWF
(the real player's default). While the SWF is off screen, it advances only twice per second. To keep the page completely separate, put
the element inside an `<iframe sandbox>` on a different origin (the script then runs under that page's origin).

A trusted SWF, including one played with "trust this SWF" turned on (`?trust`) on the playback page, behaves as follows.

- The script can navigate the page (`getURL`, `navigateToURL`) and load data (`fetch`).
  The following can be loaded: data for `LoadVars`, `XML`, `loadVariables`, and `URLLoader`; images (JPEG, PNG, and GIF) and SWFs for `loadMovie`, `MovieClipLoader`,
  `loadMovieNum`, and `Loader`; and MP3 for `loadSound` and `Sound.load`. FLV for `NetStream.play` is also taken from http / https in the same way.
- `SharedObject` is stored in the browser's localStorage (per SWF; it is written by `flush()` and when the page is closed, and read the next time it is opened.
  When the SWF is not trusted, values are kept only while it plays). The values that can be stored are numbers, strings, booleans, null, undefined, Date, arrays, and plain objects, up to 100 KB.
- URLs other than http / https (such as `javascript:`) are not opened.
- Loads from another server work only when that server allows them with CORS. The default is not to trust (without `trust`, or with `trust=0`).

## Full screen

There are two ways to enter full screen.

- **From the page**: `element.enterFullscreen()`, or the browser's `element.requestFullscreen()`. No attribute is needed.
- **From the SWF**: `stage.displayState` in AS3, `Stage.displayState` in AS2, and `fscommand("fullscreen", "true")`. These work only with
  `allowFullScreen="true"`, within one second after the player is clicked or a key is pressed. When not allowed, AS3 throws SecurityError #2152 and
  nothing happens in the others.

Either way, the SWF is told in the same manner. As in the real player, `fullScreen` (`onFullScreen` in AS2) arrives first, and then, if `scaleMode` is
`noScale`, `resize` (`onResize`). `stageWidth` / `Stage.width` become the size of the display area only with `noScale`; otherwise they stay the size of
the stage. The placement of the stage follows `scaleMode`, `align`, and `fullScreenSourceRect`, and what lies outside the stage shows in the remaining
area. It is computed in one place, [src/player/view.js](src/player/view.js), and used for both drawing and the mouse position.

- The attributes that allow it have the same names as in Flash's embedding tags, and allow it only with `"true"` (case does not matter).
- In full screen, however it was entered, text input and keys other than the arrows, space, Tab, and Shift do not arrive, so that a fake screen cannot
  collect passwords. With `flash-lite`, the keys of a mobile phone, Enter, 0-9, `*`, and `#`, also arrive (this cannot protect digits such as a PIN, so
  do not add `allowFullScreen` for SWFs you do not trust). This follows Adobe's documents; it was not compared with the standalone player, which does not
  restrict keys.
- With both `allowFullScreen` and `allowFullScreenInteractive` set to `"true"`, a SWF can enter `fullScreenInteractive`, where text can be typed. The
  domain and an "Allow" button are shown, and keys stay restricted until it is pressed. Then `fullScreenInteractiveAccepted` arrives. So that playing a game
  does not press it by accident, the button works only with the mouse or touch, and not for the first 0.5 seconds.
- It takes a moment for the browser to go full screen. Scripts are told the size of the screen at once, and `resize` is sent again if the final size
  differs. If the browser refuses, or nothing happens for three seconds, a `warning` is sent and the state goes back.
- In browsers without full screen for elements (such as Safari on iPhone), the player fills the page's viewport instead. The × at the top right or Esc
  goes back.
- With `fullscreen-fit`, the page and the user choose the fit instead of the SWF: `contain` shows all of the stage (`showAll`), `cover` leaves no margins
  and crops the rest (`noBorder`), and `fill` stretches it, ignoring the ratio (`exactFit`). The stage is always centered. This takes priority over the
  SWF's `scaleMode`, `align`, and `fullScreenSourceRect`, only during full screen. `stageWidth` and so on then return the original stage size even with
  `noScale`, so it may be better left out for SWFs that lay themselves out. The button at the top right switches between the three, and hides after
  three seconds without input. Changing the attribute from a script also takes effect at once.
- On screens and in boxes with more pixels than 4K (3840×2160), the picture is drawn less finely and enlarged.

In code, use the `fullscreen` option of `Movie.load` with `movie.setFullscreen()`, `movie.setViewport()`, `movie.setFullscreenFit()`, and `movie.toStage()`.
The fit while not in full screen is the `fit` passed to `movie.setViewport()`.

## Size, input, and sound

The size is the SWF's stage size. When the page sets both the width and the height with CSS, that box becomes the display area of the stage. This corresponds to
`width` and `height` on the Flash embedding tag, and is separate from full screen.

- `displayState` stays `normal`, no permission attribute is needed, and keys are not limited.
- The initial placement is set with `scale` (`showall`, `noborder`, `exactfit`, or `noscale`) and `salign` (a combination of `t`, `b`, `l`, and `r`; centered if omitted).
  Scripts can change it with `Stage.scaleMode` and `Stage.align`.
- With `box-fit`, the page chooses the fit instead of the SWF. The values and the effect are the same as for `fullscreen-fit`, only while not in full screen.
- "ブラウザの枠いっぱい" (fill the browser window) on the playback page stretches the element over the viewport with CSS and uses this box. To the SWF it looks
  as if it were simply placed in a large box. The fit is switched with `box-fit`. The buttons at the top right hide after three seconds without input. If the
  device goes full screen meanwhile, Esc ends full screen first. When entered by touch, the focus is not moved to where keys are received, so that the
  on-screen keyboard does not appear.
- The scripts of the first frame already see the size of the box. When the box changes, `resize` (`onResize`) arrives and `stageWidth` and so on change only with `noScale`.
- When only the width or only the height is set, when `height: 100%` is used in a parent without a definite height, or when there is only `min-height`, it is not treated as a box
  and the SWF is shown at the stage size (shrunk with its ratio kept if it is too wide; it is drawn at the smaller size, not drawn and then shrunk).
- Leaving full screen returns to the size of the box.
- The placement for `scale` and `salign` is calculated in the same way as what was measured in full screen on the real player. How they behave as HTML attributes has not been
  checked against the browser plug-in.

Mouse movement and buttons are passed on; keys are passed on only while the element has been clicked and is selected.
Sound plays after the page is first clicked or a key is pressed.

Changing an attribute such as `src`, `trust`, `scale`, or `salign` loads the SWF again from the start. `box-fit` and the three attributes for full screen
(`allowFullScreen`, `allowFullScreenInteractive`, and `fullscreen-fit`) take effect without loading it again. The character encoding of SWF 5 and earlier cannot be determined from the file, so it is chosen with `encoding` or from the list on the playback page.

# Behavior on smartphones

The playback page, the embedded player (`<flapp-player>`), and the inspector page are made to work on iPhone (Safari) and Android (Chrome) screens.

- **Touch**: a tap is a click, and moving a finger is a drag (they are passed to the SWF as the same input as a mouse). On top of the SWF, finger movement goes to the SWF,
  so the page does not scroll or zoom there (touch outside the SWF to move the page).
- **Display**: when the stage is wider than the screen, it is scaled down to fit the screen width, keeping its aspect ratio. The touched position is converted to stage coordinates.
- **Text input**: tapping an input field shows the on-screen keyboard. Tapping elsewhere closes it.
- **Sound**: it plays after the first tap (a browser restriction).

Not possible: hover (moving the mouse over something without pressing), input with two or more fingers (only the first finger is used), and the right-click menu. SWFs that are controlled with keys
need an external keyboard.

This was checked in a desktop browser set to a smartphone screen size and touch input. On iPhone, drawing, dragging, text input, choosing a sample, and the inspector page were also checked in the iOS Simulator (Safari on iOS 26.3). On iOS 27.2, the drawing of shapes, lines, text, bitmaps, and filters was compared with the screen of the real player.
It has not yet been checked on Android or on real devices (iPhone or Android).

# Builds with fewer features

Profiles with video do not include the VP6 decoder in the bundle; it is placed separately as `dist/flapp-vp6.js` (66 KB, 19 KB with gzip). See "The VP6 decoder" below.

- A SWF that needs a feature that was left out plays without it and leaves a warning (the `warning` event). A build without scripts plays only the pictures and sound.
  A build without video does not show embedded video and treats FLV files as not found. A build without LZMA cannot read ZWS files (the `error` event).
- The profiles for Flash Lite and Flash Player versions leave out the features that version does not have (within what Flapp implements). They do not reproduce
  the detailed behavior of that version's player. They have not been compared with a real Flash Lite device.
- The profiles are defined in [tools/profiles.js](tools/profiles.js). The modules that stand in for the features left out are in [src/absent/](src/absent/).

## The VP6 decoder

The VP6 decoder ([src/video/vp6.js](src/video/vp6.js)) is under LGPL 2.1 or later, so it is kept in a file separate from the player itself.
The player loads that file only when it shows VP6 video (embedded video or FLV). SWFs that do not use VP6 never load it.

- In the bundled builds, profiles with video place `dist/flapp-vp6.js` (`src/video/vp6.js` as it is; it is not minified, so the distributed file is its own source)
  and the LGPL text (`dist/LGPL-2.1-or-later.txt`) next to the bundles. A bundle loads the file from the same place as itself.
- If you do not want to distribute VP6, leave `flapp-vp6.js` out. Only VP6 video goes unshown (with a warning); everything else works the same.
  Bundles of profiles without video never try to load the VP6 file.
- The unbundled `web/flapp.js` loads `src/video/vp6.js`.

# FSCommand2 of Flash Lite

The desktop player skips the FSCommand2 action (Flapp does the same by default). To run Flash Lite SWFs, add `flash-lite` to `<flapp-player>`;
FSCommand2 is then run as Flash Lite does (it takes its arguments and returns a result).

```html
<flapp-player src="lite.swf" flash-lite></flapp-player>
<script>
  document.querySelector('flapp-player').addEventListener('fscommand2', (e) => {
    const { command, args, setVariable } = e.detail;
    if (command === 'FullScreen') e.detail.result = 0;   // set the result; when not set, it is -1 (not supported)
    if (command === 'GetLanguage') { setVariable(args[0], 'ja'); e.detail.result = 0; } // a command that writes a variable
  });
</script>
```

For `FullScreen` only, if the page does not set a result, Flapp goes full screen when `allowFullScreen="true"` and returns 0 (-1 when not allowed).
SWFs for mobile phones often call it in the first frame, while browsers allow full screen only right after a user action, so Flapp waits for the next click
or key press. After the user leaves full screen, it is not obeyed until the SWF is loaded again. Call `preventDefault()` on the event to keep Flapp from
handling it.

What the other commands do is decided by the page. From code, pass the same handler as the
`fscommand2` option of `Movie.load`.

# Passing input

Input is passed with `movie.mouseMove(x, y)` (in twips), `mouseDown()`, `mouseUp()`, `keyDown(code, ascii, { shift, ctrl, alt })`, and `keyUp(code)`.
Typed characters are passed with `movie.textInput(text)`, separately from the key press (`keyDown`); they go into the focused input field.
For how the browser uses it, see `attachInput` in [web/flapp.js](web/flapp.js). A click moves the focus, and Tab moves to the next input field.
For IME, the string being converted is passed with `movie.compose(text)`; copy, cut, and paste use `copySelection()` / `cutSelection()` / `paste(text)`;
and the mouse wheel uses `mouseWheel(lines)`. The player keeps the caret blinking and scrolling (`scrollV` / `scrollH`).
The options of `Movie.load` are described at `load` in [src/player/movie.js](src/player/movie.js).
Without drawing, Node.js alone can run it (the tests run it this way).

# SWF inspector

`web/inspect.html` shows a SWF's header, summary, and list of tags as a table. Selecting a row shows the contents of that tag (its decoded fields and a hex dump of the first 256 bytes).
Rows of shapes, sprites, images, text, video, and sounds show a preview (the first frame for video, a waveform for sounds), which is also shown larger with the contents. Video and sounds can be played there.
It only reads the file; it does not run the SWF.
A SWF on the same site can be opened by URL, as in `?src=../test/fixtures/button.swf`. A sample can also be chosen from the same "サンプル" (sample) menu as on the playback page.

# Details of what is supported

- **Display**: shapes (solid, gradient, and bitmap fills and lines), bitmaps, morph shapes, text (static text and text fields, with per-range formats, `htmlText` format tags, bullets, and word wrap),
  buttons, masks, blend modes, 9-slice scaling, scenes, filters (blur, drop shadow, glow, bevel, gradient glow, gradient bevel, color matrix, convolution, and displacement map),
  3D transforms (AS3 `z`, `rotationX` / `rotationY`, `Matrix3D`, and perspective projection)
- **Video**: video embedded in a SWF and FLV files (Sorenson H.263, Screen Video, VP6, and VP6 with alpha; Screen Video v2 for FLV as well.
  In the browser, H.264 and AAC too)

# Not supported

- The palette inside a Screen Video v2 stream (the real player cannot play it either)
- The pixels of a loaded image can be read only when the host passes `decodeImage` (in the browser, the image decoder). The pixel values of a JPEG differ slightly
  from the real player, because the decoders differ
- Scripts of ActionScript 1 / 2 SWFs loaded with `Loader` (they are shown only), separation of `ApplicationDomain` in AS3 (a loaded SWF's
  classes are always treated as children of the loading domain), and the per-version script rules when an AS1 / 2 SWF of a different version is loaded
- AVM2 bytecode verification (VerifyError) is not done. When a missing class is referenced, the error is found while the code runs, so the exception can differ from the real player
  (the real player gives #1014 when it defines a class whose parent class is missing; Flapp gives #1065 during the class's initialization).
- The order in which the frame scripts of clips that are not on the display list run. They run after those on the list, newest first (in the real player, the order changes with the contents of the frame)
- Stage3D, RTMP / RTMFP, DRM, Pixel Bender, TLF, camera and microphone, printing, Worker
- Nellymoser and Speex sound
- Of text field input, right-to-left text is shown in reordered form, but reordering across a format change within one line, and the caret and selection positions (kept in string order), are not supported. The caret position set by clicking is measured with the device font's widths, so it can be about one character off from the real player
- Of `<img>` tags, a `src` that points to a library clip or a SWF (JPEG, PNG, and GIF URLs are loaded with `network.load`, and library bitmaps are drawn by their export name or class name), `align` values other than `left` and `right`, and `getImageReference`
- Link state styles such as `a:hover` (`StyleSheet` can be attached with `TextField.styleSheet` in both AS2 and AS3)
- Among 3D transforms: filters, blend modes, masks, `scrollRect`, and 9-slice scaling inside a 3D subtree; `getBounds` of 3D objects; and `Matrix3D.pointAt` (not the same values as the real player)
- `ShaderFilter`. `BitmapData`'s `perlinNoise` and `pixelDissolve` do not give the same values, because their random sequences differ from the real player. The blur-type `applyFilter` results differ slightly from the real player in the semi-transparent values outside the edges

# Drawing at different sizes

Shapes, lines, and text are moved to the coordinates of the screen's pixels first, and drawn there. The finished picture is not scaled afterwards, so it stays
sharp at any size (only above 4K is it drawn coarser and enlarged). The rules were taken from the real player's screen at different window sizes and ratios.

- **Line width**: Lines get thicker with the stage. The exceptions are hairlines of width 0 (always 1 pixel) and lines set not to scale (`LineScaleMode.NONE`).
- **Steps of the width**: Widths are rounded to steps of 0.5 screen pixels (at least 1 pixel). Lines with `pixelHinting` are rounded down to whole pixels.
  Hairlines, lines with `pixelHinting`, and lines of exactly 1, 2, or 3 pixels are moved to pixel boundaries so that their edges stay sharp.
- **Fractional widths in `lineStyle`**: AS2 drops the fraction, and AS3 rounds to the nearest integer (halves go to the even one). This also shows in `getBounds`.
- **Different horizontal and vertical scales (`exactFit`)**: The blur and distance of filters and the corners of 9-slice scaling stretch separately in each
  direction. Text in device fonts takes its size from the vertical scale and is not stretched horizontally (the same applies when the `scaleX` and `scaleY` of a
  `TextField` differ).
- **Density of edges**: The real player rounds vertices to 1/4 pixel, divides each pixel into 4×4, and counts what is inside at the top of each row. Flapp moves the
  points of the outline so that the browser's drawing comes out close to this ([src/render/outline.js](src/render/outline.js)). There is a limit per frame on
  rebuilding outlines. When a script draws thousands of lines every frame, for example, the rest is left to the browser's own drawing.
- **Unsmoothed bitmaps in Safari**: Safari (WebKit) ignores the setting for no smoothing when a canvas is filled with a pattern. Only in such browsers, the enlarged
  picture is made in JavaScript before filling ([src/render/nearest.js](src/render/nearest.js)). SWFs that move several screen-sized bitmaps every frame get
  slower by that much.
- **Rotated text fields**: The real player does not show a `TextField` with a device font, border included, when it ends up rotated, skewed, or mirrored on the
  screen. Flapp hides it in the same way only with `matchPlayer: true` (`match-player`). Otherwise it shows the field, because readable text matters more.

What still differs from the real player:

- The density of slanted edges differs slightly, depending on how the browser draws. Curves bulge about 0.05 pixels further out in the real player.
- In SWFs of version 7 or earlier, the pixel boundaries of bitmaps drawn without smoothing match at most scales, but at odd scales (such as 1.2) they can be off
  by one pixel.

# Comparison with the real player

- The specification documents that the implementation is based on are in [docs/](docs/) (SWF File Format Specification v19, AVM2 Overview, and Video File Format Specification v10).
- Behavior that the documents do not describe is matched by playing the same SWF in the real player (the debugger version of the Flash Player included with Adobe Animate) and comparing its `trace()` output and screen.
  The real player is used only to check behavior. Its code is not analyzed or ported.
- The real player's traces are committed in `test/expected/` (the screen images are not kept in git), so running the tests alone does not need the real player.
  Regenerating it (`npm run oracle`) requires macOS and the real player.
- Test SWFs are committed in `test/fixtures/`. To rebuild them, besides `npm run fixtures`, you need Java and FFDec for the ActionScript compilers `tools/mkas.js` / `tools/mkas3.js`.
- Some character metrics depend on the device font, so they do not always match the real player. The line height and the baseline use metrics measured on the real player (on macOS with a Japanese environment)
  for each font name: `_sans`, `_serif`, and `_typewriter` are drawn as Helvetica, Times, and Courier (the character widths are measured with the browser's fonts).
- The VP6 decoder ([src/video/vp6.js](src/video/vp6.js)) is a JavaScript port of FFmpeg's decoder, because VP6 has no published specification. That file and the test material generation that depends on it ([tools/mkvp6.js](tools/mkvp6.js))
  are under the same LGPL 2.1 or later as FFmpeg ([LICENSES/LGPL-2.1-or-later.txt](LICENSES/LGPL-2.1-or-later.txt)). The copyright notice is at the top of vp6.js.
  vp6.js is a single file that imports no other module, and the player uses it only through the `vp6` option of `Movie.load` (see "The VP6 decoder" above).
- Interlaced VP6 does not show on the real player (embedded video comes out black, and FLV shows nothing), but Flapp decodes it the same way as FFmpeg and shows it.
  Passing `matchPlayer: true` to `Movie.load` (on a browser page, adding `?matchPlayer` to the URL) makes it match the real player.
- When the real player draws embedded H.263 / VP6 video at an integer scale, it blends each pixel's right edge with the pixel to its right, horizontally only.
  Flapp draws without this blend, but with `matchPlayer: true` it blends the same way as the real player.
