// frames: 24
// stream: 1-24
// ルートのストリーム音のデータが足りなくなると、_soundbuftime 秒ぶんのフレームが届くまで、ルートだけが止まる（enterFrame も届かない）。
// 子のクリップは動き続ける。全部届いていれば、待たない。
trace(_soundbuftime);
_soundbuftime = 1;
var last = 0;
var idle = 0;
_root.createEmptyMovieClip("kid", 5);
kid.onEnterFrame = function() {
  _root.idle++;
};
_root.onEnterFrame = function() {
  if (idle > 5) {
    // 止まっていたフレームから数えて、1 秒（12 フレーム）ぶんが届いている
    trace("held " + (_framesloaded + 1 - last + 1 >= 12) + " " + (_currentframe - last));
    _soundbuftime = 0; // もう待たない
  }
  idle = 0;
  if (_currentframe != last && _currentframe > 4) { // 止まるのが何フレーム目かは、音の装置の動き出しで変わる
    trace("frame " + _currentframe);
  }
  last = _currentframe;
  if (last == 24) {
    stop();
    _root.onEnterFrame = null;
  }
};
