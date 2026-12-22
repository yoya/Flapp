// swf: 8
// sprite: 1 frames 3 name mc depth 1
// label: 3 three
// 受信しながらの再生: スプライトの中の ifFrameLoaded と、番号でない指定。変わったときだけ書く
_global.lines = 0; _global.last = "";
_global.st = function(m) {
  var r = ""; var s = ""; var i = 0;
  while (i < 7) { i++; if (_root.up(i)) { r += i; } if (_root.mc.up(i)) { s += i; } }
  var t = "root " + _root._currentframe + "," + _root._framesloaded + " wait=" + r + " mc " + _root.mc._currentframe + "," + _root.mc._framesloaded + "/" + _root.mc._totalframes + " wait=" + s;
  t += " three=" + _root.up("three") + " none=" + _root.up("none") + " '2'=" + _root.up("2") + " 2.5=" + _root.up(2.5) + " 0=" + _root.up(0) + " '-1'=" + _root.up("-1") + " ' 3'=" + _root.up(" 3") + " '03'=" + _root.up("03") + " mc:9=" + _root.up("mc:9");
  if ((m != "" || t != _global.last) && _global.lines < 24) { _global.lines++; trace(m + t); }
  _global.last = t;
};
_root.up = function(n) { var r = false; ifFrameLoaded(n) { r = true; } return r; };
_root.onEnterFrame = function() { st(""); };
//// frame 4
stop();
//// sprite 1 frame 1
this.up = function(n) { var r = false; ifFrameLoaded(n) { r = true; } return r; };
//// sprite 1 frame 3
stop();
