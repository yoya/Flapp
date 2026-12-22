// frames: 4
// 受信しながらの再生: loaderInfo のバイト数（ファイルの大きさ）と、読み込みのイベント
var kept:Array = [];
var last:String = "";
var self:MovieClip = this;
var li:LoaderInfo = this.loaderInfo;
var st:Function = function(m:String):void { trace(m, "cur=" + self.currentFrame, "loaded=" + self.framesLoaded, "bytes=" + li.bytesLoaded + "/" + li.bytesTotal); };
st("constructor");
var on:Function = function(e:Event):void {
  kept.push(e);
  var p:ProgressEvent = e as ProgressEvent;
  var io:IOErrorEvent = e as IOErrorEvent;
  st(e.type + (p ? " " + p.bytesLoaded + "/" + p.bytesTotal : "") + (io ? " #" + io.errorID : "") + " " + e.bubbles + " " + e.cancelable);
};
for each (var type:String in ["open", "init", "progress", "complete", "ioError", "unload"]) { li.addEventListener(type, on); }
stage.loaderInfo.addEventListener("progress", function(e:Event):void { kept.push(e); trace("stage progress"); });
stage.loaderInfo.addEventListener("complete", function(e:Event):void { kept.push(e); trace("stage complete"); });
addFrameScript(0, function():void { st("script 1"); }, 1, function():void { st("script 2"); }, 2, function():void { st("script 3"); }, 3, function():void { st("script 4"); stop(); });
addEventListener(Event.ENTER_FRAME, function(e:Event):void { kept.push(e); var s:String = self.currentFrame + " " + self.framesLoaded; if (s != last) { last = s; st("enterFrame"); } });
