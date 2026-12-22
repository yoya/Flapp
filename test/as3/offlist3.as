// unverified: 読み込みに実時間がかかるので、test/avm2.test.js で待ちながら進める（期待値は実機の trace）
// frames: 30
// 表示リストに載せない Loader の中身の進み方と、unload / unloadAndStop の後。読み込むのは、この SWF 自身
var self:MovieClip = this;
var keep:Function = function(e:Event):void { Hold.kept.push(e); };
var types:Array = ["added", "addedToStage", "removed", "removedFromStage"];
var hear:Function = function(o:Object, list:Array, capture:Boolean):void { for each (var t:String in list) { o.addEventListener(t, keep, capture); } };
hear(this, types, false); hear(this, types, true);
var names:Array = ["off", "on", "unload", "unloadAndStop"];
var kids:Array = [];
var n:int = 0;
if (Hold.root == null) {
  Hold.root = this;
  hear(stage, types, false); hear(stage, types, true);
  names.forEach(function(way:String, i:int, a:Array):void {
    var l:Loader = new Loader();
    Hold.kept.push(l);
    hear(l, types, false); hear(l, types, true);
    hear(l.contentLoaderInfo, ["open", "progress", "complete", "init", "unload", "httpStatus"], false);
    if (way == "on") { addChild(l); }
    l.contentLoaderInfo.addEventListener("complete", function(e:Event):void { Hold.kept.push(e, l.content); kids.push({ way: way, loader: l, mc: l.content, from: 0 }); });
    l.load(new URLRequest("as3x-offlist3.swf"));
  });
  addEventListener("enterFrame", function(e:Event):void {
    Hold.kept.push(e);
    if (kids.length < 4) { return; }
    n++;
    if (n > 8) { return; }
    kids.sortOn("way");
    var s:String = String(n);
    for each (var k:Object in kids) {
      if (n == 1) { k.from = k.mc.currentFrame; }
      s += " " + k.way + "=" + (k.mc.currentFrame - k.from);
      if (n == 3 && k.way.indexOf("unload") == 0) { k.loader[k.way](); }
    }
    trace(s);
  });
}
//// class
class Hold { public static var root:Object = null; public static var kept:Array = []; }
