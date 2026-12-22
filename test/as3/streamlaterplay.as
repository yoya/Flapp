// frames: 6
// label: five frame=5
// 受信しながらの再生: 途中まで届いてから、届いていないフレームへ gotoAndPlay
// enterFrame は、フレームか読み込み済みの数が変わったときだけ書く。24 行で打ち切る
var kept:Array = [];
var lines:int = 0;
var last:String = "";
var done:Boolean = false;
var self:MovieClip = this;
var st:Function = function(m:String):void { if (lines < 24) { lines++; trace(m, "cur=" + self.currentFrame + "/" + self.totalFrames, "loaded=" + self.framesLoaded, self.isPlaying); } };
addEventListener(Event.ENTER_FRAME, function(e:Event):void {
  kept.push(e);
  var s:String = self.currentFrame + " " + self.framesLoaded;
  if (s != last) { last = s; st("enterFrame"); }
  if (!done && self.framesLoaded >= 3) { done = true; self.gotoAndPlay(5); st("after"); }
});
addFrameScript(0, function():void { st("script 1"); if (!done) { stop(); } }, 1, function():void { st("script 2"); }, 2, function():void { st("script 3"); },
  3, function():void { st("script 4"); }, 4, function():void { st("script 5"); }, 5, function():void { st("script 6"); stop(); });
trace("constructor", currentFrame, totalFrames, framesLoaded);
