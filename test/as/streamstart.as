// frames: 24
// stream: 1-24
// ストリーム音のデータが足りなくて止まるのは、音のある 3 つ目のフレームから。それより前は、続きを待つ間も enterFrame が届く。
_soundbuftime = 1;
var idle = 0;
var last = 0;
_root.createEmptyMovieClip("kid", 5);
kid.onEnterFrame = function() { _root.idle++; };
_root.onEnterFrame = function() {
  if (idle > 5) { trace("held at " + last); _root.onEnterFrame = null; stop(); }
  else if (_currentframe != last) { trace("frame " + _currentframe); }
  if (_currentframe == 12) { trace("not held"); _root.onEnterFrame = null; stop(); }
  idle = 0;
  last = _currentframe;
};
