// document: LoadKid
// frames: 4
// ほかのムービーに読み込まれる側（as3x-loadstream）
var kept:Array = [];
var self:MovieClip = this;
var st:Function = function(m:String):void { trace("  kid", m, "cur=" + self.currentFrame, "loaded=" + self.framesLoaded + "/" + self.totalFrames, "parent=" + self.parent, "stage=" + (self.stage != null)); };
st("constructor");
if (parent == null) {
  addEventListener("added", function(e:Event):void { kept.push(e); st("added"); });
  addEventListener("addedToStage", function(e:Event):void { kept.push(e); st("addedToStage"); });
}
addFrameScript(0, function():void { st("script 1"); }, 1, function():void { st("script 2"); }, 2, function():void { st("script 3"); }, 3, function():void { st("script 4"); stop(); });
