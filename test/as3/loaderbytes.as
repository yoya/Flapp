// document: LoaderBytes
// unverified: 実機のデバッガ版は、読み込んだ子のムービーの addedToStage の直後に落ちる（期待値は test/avm2.test.js。大きさは、落ちる前の progress で実機と同じ値を確認）
// Loader で読んだ圧縮された SWF の大きさ（as3-bytestotal.swf）
var kept:Array = [];
var l:Loader = new Loader();
kept.push(l);
l.contentLoaderInfo.addEventListener(ProgressEvent.PROGRESS, function(e:ProgressEvent):void { kept.push(e); if (e.bytesLoaded == e.bytesTotal) trace("loader", e.type, e.bytesTotal, l.contentLoaderInfo.bytesTotal); });
l.load(new URLRequest("as3-bytestotal.swf"));
