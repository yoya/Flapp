// swf: 8
// sprite: 1 frames 3 name mc depth 1
// 受信しながらの再生: バイト数（展開後の大きさ）と ifFrameLoaded。変わったときだけ書く
_global.last = ""; _global.lines = 0;
_global.st = function(m) {
  var w = "";
  var i = 0; while (i < 9) { i++; if (_root.loadedTo(i)) { w += i; } }
  var s = "loaded=" + _root._framesloaded + "/" + _root._totalframes + " bytes=" + _root.getBytesLoaded() + "/" + _root.getBytesTotal() + " child=" + mc.getBytesLoaded() + "/" + mc.getBytesTotal() + " " + _root.mc.getBytesLoaded() + "/" + _root.mc.getBytesTotal() + " wait=" + w;
  if ((m != "" || s != _global.last) && _global.lines < 30) { _global.lines++; trace(m + "cur=" + _root._currentframe + " " + s); }
  _global.last = s;
};
_root.loadedTo = function(n) { var r = false; ifFrameLoaded(n) { r = true; } return r; };
_root.onEnterFrame = function() { st(""); };
st("script 1 ");
//// frame 2
st("script 2 ");
//// frame 3
st("script 3 ");
//// frame 4
stop();
