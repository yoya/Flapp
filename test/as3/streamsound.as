// frames: 24
// stream: 1-24
// AS3 では、ストリーム音のデータをためている間も enterFrame は届く。止まるのは再生ヘッドだけ。
var kept:Array = [];
var root1:MovieClip = this;
var last:int = 0;
var idle:int = 0;
var put:Function = function(v:*):void { try { SoundMixer.bufferTime = v; trace(v, SoundMixer.bufferTime); } catch (e:Error) { trace(v, e.errorID, SoundMixer.bufferTime); } };
trace(SoundMixer.bufferTime);
put(1.7);
put("2");
put(-1);
put(5000000000);
put(undefined);
SoundMixer.bufferTime = 1;
var step:Function = function(e:Event):void {
  kept.push(e);
  if (root1.currentFrame == last) {
    if (root1.framesLoaded > last) { idle++; } // 次のフレームは、もう届いている
    return;
  }
  if (idle > 5) {
    trace("held", root1.framesLoaded - last + 1 >= 12, root1.currentFrame - last);
    SoundMixer.bufferTime = 0;
  }
  idle = 0;
  last = root1.currentFrame;
  if (last > 4) { trace("frame", last); } // 止まるのが何フレーム目かは、音の装置の動き出しで変わる
  if (last == 24) { root1.stop(); root1.removeEventListener("enterFrame", step); }
};
addEventListener("enterFrame", step);
