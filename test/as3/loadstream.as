// unverified: 1 本の SWF だけでは再生できない（期待値は、実機に localhost のサーバから少しずつ送って取った。test/stream.test.js）
// 読み込む SWF が少しずつ届くときの、Loader のイベントと、再生の進み方。実機のデバッガ版が落ちないように、イベントは全部取っておく
var kept:Array = [];
var l:Loader = new Loader();
var i:LoaderInfo = l.contentLoaderInfo;
var last:String = "";
var child:Function = function():MovieClip { try { return l.content as MovieClip; } catch (err:Error) { } return null; };
var st:Function = function(m:String):void { var c:MovieClip = child(); trace(m, "bytes=" + i.bytesLoaded + "/" + i.bytesTotal, c == null ? "null" : "cur=" + c.currentFrame + " loaded=" + c.framesLoaded); };
var keep:Function = function(e:Event):void { kept.push(e); };
for each (var o:Object in [this, l, stage]) { for each (var t:String in ["added", "addedToStage", "removed", "removedFromStage"]) { o.addEventListener(t, keep); } }
i.addEventListener("httpStatus", keep);
for each (var n:String in ["open", "progress", "init", "complete", "ioError", "unload"]) { i.addEventListener(n, function(e:Event):void { kept.push(e); st(e.type); }); }
addEventListener("enterFrame", function(e:Event):void { kept.push(e); var c:MovieClip = child(); var s:String = i.bytesLoaded + "|" + (c == null ? "" : c.currentFrame + "|" + c.framesLoaded); if (s != last) { last = s; st("enterFrame"); } });
addChild(l);
l.load(new URLRequest("as3-loadkid~gap300.swf"));
