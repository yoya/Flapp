// zlib
// loaderInfo の大きさ: 圧縮された SWF では、展開後ではなく、ファイルそのものの大きさになる
var kept:Array = [];
var info:LoaderInfo = loaderInfo;
trace(info.bytesLoaded, info.bytesTotal);
info.addEventListener(ProgressEvent.PROGRESS, function(e:ProgressEvent):void { kept.push(e); trace(e.type, e.bytesLoaded, e.bytesTotal); });
info.addEventListener(Event.COMPLETE, function(e:Event):void { kept.push(e); trace(e.type, info.bytesLoaded, info.bytesTotal); });
