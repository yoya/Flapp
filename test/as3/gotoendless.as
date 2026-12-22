// document: GotoEndless
// unverified: 実機は落ちる（期待値は test/avm2.test.js）
// frames: 3
// 2 つのフレームが、終わりなく互いに gotoAndStop し合う
var kept:Array = [];
var n:int = 0;
var ticks:int = 0;
var self:MovieClip = this;
addEventListener(Event.ENTER_FRAME, function(e:Event):void { kept.push(e); ticks++; if (ticks <= 3) { trace("enterFrame", ticks, n, self.currentFrame); } });
addFrameScript(1, function():void { n++; if (n <= 3 || n % 100 == 0) { trace("f2", n, ticks, self.currentFrame); } self.gotoAndStop(3); },
  2, function():void { if (n <= 3) { trace("f3", n, ticks, self.currentFrame); } self.gotoAndStop(2); });
