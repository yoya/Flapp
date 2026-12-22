// frames: 1
// sprite: Inner frames=3
// sprite: Strip frames=5
// place: Inner in=Strip frame=1 name=inner
// 表示リストに載っていないクリップの、タイムラインの進み方。フレームスクリプトは、exitFrame でまとめて名前の順に出す（載っていないもの同士の実機の順序は、フレームの内容によって入れ替わる）
var kept:Array = [];
var n:int = 0;
var self:MovieClip = this;
var keep:Function = function(e:Event):void { kept.push(e); };
var watch:Function = function(o:Object):void { for each (var t:String in ["added", "addedToStage", "removed", "removedFromStage"]) { o.addEventListener(t, keep); } if (o is Sprite && !(o == self)) { for (var i:int = 0; i < o.numChildren; i++) { watch(o.getChildAt(i)); } } };
var make:Function = function(name:String):Strip { var s:Strip = new Strip(); s.label = name; watch(s); kept.push(s); return s; };
watch(this); watch(stage);
var on:Strip = make("on");
addChild(on);
var alone:Strip = make("alone");
var box:Sprite = new Sprite();
watch(box);
var boxed:Strip = make("boxed");
box.addChild(boxed);
var gone:Strip = make("gone");
addChild(gone);
var halt:Strip = make("halt");
halt.stop();
var all:Array = [on, alone, boxed, gone, halt];
var show:Function = function(m:String):void {
  var s:String = m;
  for each (var c:Strip in all) { s += " " + c.label + "=" + c.currentFrame + "/" + (c.inner ? c.inner.currentFrame : "-"); }
  trace(s);
};
show("constructor");
alone.addEventListener("enterFrame", function(e:Event):void { kept.push(e); if (n < 4) { trace("  enterFrame alone " + alone.currentFrame); } });
addEventListener("exitFrame", function(e:Event):void { kept.push(e); if (Log.lines.length && n < 12) { trace("  " + Log.lines.sort().join(", ")); } Log.lines = []; });
addEventListener("enterFrame", function(e:Event):void {
  kept.push(e);
  n++;
  if (n < 9) { show("enterFrame " + n); }
  if (n == 2) { removeChild(gone); show("removed"); }
  if (n == 4) { alone.gotoAndPlay(2); show("goto"); }
  if (n == 6) { addChild(alone); show("added"); }
});
//// class
class Log { public static var lines:Array = []; public static function add(s:String):void { lines.push(s); } }
class Inner extends MovieClip {
  public function Inner() { super(); addFrameScript(1, function():void { Log.add("inner script 2 " + (parent ? Object(parent).label : "")); }); }
}
class Strip extends MovieClip {
  public var label:String = "";
  public var inner:Inner;
  public function Strip() {
    super();
    addFrameScript(0, function():void { Log.add("script 1 " + label); }, 1, function():void { Log.add("script 2 " + label); }, 3, function():void { Log.add("script 4 " + label); });
  }
}
