// frames: 3
// sprite: Child frames=2
// sprite: Still frames=1
// place: Child name=child
// place: Still name=still
// isPlaying: 自然に進むだけでは真にならず、play などを呼んだ後だけ真になる（1 フレームのクリップではならない）
var self:MovieClip = this;
var n:int = 0;
var kept:Array = [];
var show:Function = function(label:String):void { trace(label, "frame=" + currentFrame, isPlaying, "child=" + self["child"].currentFrame, self["child"].isPlaying); };
var steps:Object = {
  5: function():void { trace("child.play"); self["child"].play(); },
  6: function():void { trace("stop"); stop(); },
  7: function():void { trace("nextFrame"); nextFrame(); },
  8: function():void { trace("play"); play(); },
  10: function():void { trace("nextFrame"); nextFrame(); },
  11: function():void { trace("prevFrame"); prevFrame(); },
  12: function():void { trace("gotoAndStop"); gotoAndStop(1); },
  13: function():void { trace("stop"); stop(); },
  14: function():void { trace("gotoAndStop"); gotoAndStop(3); },
  15: function():void { trace("gotoAndPlay"); gotoAndPlay(1); },
  17: function():void { trace("stop, gotoAndPlay same frame"); stop(); gotoAndPlay(currentFrame); },
  18: function():void { trace("child.stop"); self["child"].stop(); }
};
addEventListener(Event.ENTER_FRAME, function(e:Event):void {
  kept.push(e); n++;
  if (n > 20) return;
  show("enterFrame " + n);
  if (steps[n]) { steps[n](); show("  after"); }
});
addFrameScript(0, function():void { if (n <= 20) show("script 1"); }, 2, function():void { if (n <= 20) show("script 3"); });
trace("constructor", currentFrame, isPlaying);
var one:MovieClip = new MovieClip();
trace("new", one.isPlaying); one.play(); trace("new play", one.isPlaying); one.stop(); trace("new stop", one.isPlaying); one.gotoAndPlay(1); trace("new gotoAndPlay", one.isPlaying);
var off:MovieClip = new Child();
trace("new Child", off.isPlaying); off.play(); trace("new Child play", off.isPlaying); off.stop(); off.gotoAndPlay(2); trace("new Child gotoAndPlay", off.currentFrame, off.isPlaying);
still.play(); trace("one frame play", still.isPlaying); still.gotoAndPlay(1); trace("one frame gotoAndPlay", still.isPlaying);
//// members
public var still:MovieClip;
public var child:MovieClip;
//// class
dynamic class Child extends MovieClip {
}
dynamic class Still extends MovieClip {
}
