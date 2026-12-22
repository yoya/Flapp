// frames: 1
// unverified: 全画面の大きさを渡すホストが要る（期待値は、画面が 1728x1117 の実機の trace。test/view.test.js）
var n = 0;
var info = function (m) { trace(m + " state=" + Stage.displayState + " mode=" + Stage.scaleMode + " align=[" + Stage.align + "] stage=" + Stage.width + "x" + Stage.height); };
var o = {};
o.onResize = function () { info("  onResize"); };
o.onFullScreen = function (b) { info("  onFullScreen " + b); };
Stage.addListener(o);
info("start");
onEnterFrame = function () {
  n++;
  var k = n - 5;
  if (k == 0) { Stage.scaleMode = "noScale"; info("noScale"); }
  if (k == 1) { Stage.scaleMode = "showAll"; info("showAll"); }
  if (k == 2) { Stage.displayState = "fullScreen"; info("full"); }
  if (k > 2 && k < 7) { info("-- frame"); }
  if (k == 7) { Stage.scaleMode = "noScale"; info("full noScale"); }
  if (k == 8) { info("-- frame"); }
  if (k == 9) { Stage.scaleMode = "exactFit"; info("full exactFit"); }
  if (k == 10) { Stage.scaleMode = "noScale"; info("full noScale"); }
  if (k == 12) { Stage.displayState = "normal"; info("normal"); }
  if (k > 12 && k < 17) { info("-- frame"); }
};
