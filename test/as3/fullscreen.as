// frames: 1
// unverified: 全画面の大きさを渡すホストが要る（期待値は、画面が 1728x1117 の実機の trace。test/view.test.js）
// 全画面の出入りと scaleMode で、Stage の値とイベントがどう変わるか。実機では画面全体を覆う
var kept:Array = [];
var n:int = 0;
var st:Stage = stage; var self:MovieClip = this;
var keep:Function = function(e:Event):void { kept.push(e); };
var info:Function = function(m:String):void { trace(m + " state=" + st.displayState + " mode=" + st.scaleMode + " align=[" + st.align + "] stage=" + st.stageWidth + "x" + st.stageHeight + " full=" + st.fullScreenWidth + "x" + st.fullScreenHeight + " rect=" + st.fullScreenSourceRect + (/^ /.test(m) ? "" : " matrix=" + self.transform.concatenatedMatrix)); };
var tryIt:Function = function(m:String, f:Function):void { trace("> " + m); try { f(); } catch (e:Error) { trace("  error " + e.errorID + " " + e.name); } info("< " + m); };
var steps:Array = [
  ["noScale", function():void { st.scaleMode = "noScale"; }], ["showAll", function():void { st.scaleMode = "showAll"; }],
  ["bad mode", function():void { st.scaleMode = "xx"; }], ["align", function():void { st.align = "rtx"; }], ["align none", function():void { st.align = ""; }],
  ["bad state", function():void { st.displayState = "xx"; }],
  ["full", function():void { st.displayState = "fullScreen"; }], null, null, null, null,
  ["full noScale", function():void { st.scaleMode = "noScale"; }], null,
  ["full TL", function():void { st.align = "TL"; }], null,
  ["full exactFit", function():void { st.scaleMode = "exactFit"; }], ["full noBorder", function():void { st.scaleMode = "noBorder"; }],
  ["full again", function():void { st.displayState = "fullScreen"; }],
  ["full noScale 2", function():void { st.scaleMode = "noScale"; }], null,
  ["normal", function():void { st.displayState = "normal"; }], null, null, null, null];
st.addEventListener("resize", function(e:Event):void { kept.push(e); info("  resize " + e.bubbles + "/" + e.cancelable); });
st.addEventListener("fullScreen", function(e:Event):void { kept.push(e); info("  fullScreen " + Object(e).fullScreen); });
info("start");
addEventListener("enterFrame", function(e:Event):void { kept.push(e); n++; if (n < 5) { return; } var s:Object = steps[n - 5]; if (n - 5 < steps.length) { if (s) { tryIt(s[0], s[1]); } else { info("-- frame"); } } });
