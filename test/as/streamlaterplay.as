// swf: 8
// label: 5 five
// 受信しながらの再生: 途中まで届いてから、届いていないフレームへ gotoAndPlay
// enterFrame は、フレームか読み込み済みの数が変わったときだけ書く。24 行で打ち切る
if (_global.lines == undefined) { _global.lines = 0; _global.last = ""; }
_global.st = function(m) { if (_global.lines < 24) { _global.lines++; trace(m + " cur=" + _root._currentframe + "/" + _root._totalframes + " loaded=" + _root._framesloaded); } };
_root.onEnterFrame = function() {
  var s = _root._currentframe + " " + _root._framesloaded;
  if (s != _global.last) { _global.last = s; st("enterFrame"); }
  if (!_global.done) { _global.step(); }
};
_global.done = 0; if (_global.lines == 0) { stop(); } st("script 1");
_global.step = function() { if (_root._framesloaded >= 2) { _global.done = 1; _root.gotoAndPlay(5); st("after"); } };
//// frame 2
st("script 2");
//// frame 3
st("script 3");
//// frame 4
st("script 4");
//// frame 5
st("script 5");
//// frame 6
st("script 6");
stop();
