// swf: 8
// unverified: 1 本の SWF だけでは再生できない（期待値は、実機に localhost のサーバから少しずつ送って取った。test/stream.test.js）
// 読み込む SWF が少しずつ届くときの、MovieClipLoader の通知と、再生の進み方
_root.createEmptyMovieClip("h", 1);
_global.last = "";
_global.st = function(m) { trace(m + " cur=" + h._currentframe + " loaded=" + h._framesloaded + "/" + h._totalframes + " bytes=" + h.getBytesLoaded() + "/" + h.getBytesTotal()); };
_root.onEnterFrame = function() { var s = h._currentframe + "|" + h._framesloaded + "|" + h.getBytesLoaded() + "|" + h.getBytesTotal(); if (s != _global.last) { _global.last = s; st("enterFrame"); } };
var m = new MovieClipLoader();
var o = new Object();
o.onLoadStart = function(t) { st("start"); };
o.onLoadProgress = function(t, a, b) { st("progress " + a + "/" + b); };
o.onLoadComplete = function(t, s) { st("complete " + s); };
o.onLoadInit = function(t) { st("init"); };
o.onLoadError = function(t, e, s) { st("error " + e + " " + s); };
m.addListener(o);
m.loadClip("as-loadkid~gap300.swf", h);
