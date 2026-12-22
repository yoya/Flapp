// frames: 6
// sprite: 7 frames 1 export sym square 20 defined 3
// 書き出し名は、再生ヘッドがそのフレームに初めて入ってから使える（全部届いていても同じ）。通り過ぎるだけの移動でも使えるようになり、戻っても残る。
_global.last = "";
_global.back = false;
_global.st = function(m) {
  var a = _root.attachMovie("sym", "a", 20);
  trace(m + " cur=" + _root._currentframe + " sym=" + (a != undefined));
  if (a != undefined) { a.removeMovieClip(); }
};
_root.onEnterFrame = function() {
  if (_root._currentframe != _global.last) { _global.last = _root._currentframe; st("enterFrame"); }
  else if (_root._currentframe == 5) { _global.back = true; gotoAndStop(2); st("back"); }
};
st("script 1");
//// frame 2
st("script 2");
if (!_global.back) { gotoAndStop(5); st("after goto"); }
//// frame 5
st("script 5");
