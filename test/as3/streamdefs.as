// frames: 6
// sprite: Box frames=1 defined=3
// code: lateclass frame=3
// コードとクラスの結び付けは、再生ヘッドがそのフレームに初めて入ったときに有効になる（全部届いていても同じ）。戻っても残る。
var kept:Array = [];
var last:int = 0;
var back:Boolean = false;
var self:MovieClip = this;
var st:Function = function(m:String):void { trace(m, "cur=" + self.currentFrame, "class=" + ApplicationDomain.currentDomain.hasDefinition("LateClass"), "box=" + (new Box()).numChildren); };
st("constructor");
addFrameScript(0, function():void { st("script 1"); }, 1, function():void { st("script 2"); if (!back) { gotoAndStop(5); st("after goto"); } }, 4, function():void { st("script 5"); });
addEventListener(Event.ENTER_FRAME, function(e:Event):void {
  kept.push(e);
  if (self.currentFrame != last) { last = self.currentFrame; st("enterFrame"); }
  else if (last == 5) { back = true; gotoAndStop(2); st("back"); }
});
//// class
class Box extends Sprite { }
