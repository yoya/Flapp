// frames: 8
// sprite: Strip frames=20
// place: Strip in=Main frame=2 name=placed until=4
// 作った時機と、タイムラインが取り除いたクリップの進み方
var kept:Array = [];
var n:int = 0;
var self:MovieClip = this;
var all:Array = [];
var keep:Function = function(e:Event):void { kept.push(e); };
var watch:Function = function(o:Object):void { for each (var t:String in ["added", "addedToStage", "removed", "removedFromStage"]) { o.addEventListener(t, keep); } if (o is Strip) { for (var i:int = 0; i < o.numChildren; i++) { watch(o.getChildAt(i)); } } };
var make:Function = function(name:String, put:Boolean):Strip { var s:Strip = new Strip(); s.label = name; watch(s); all.push(s); if (put) { addChild(s); } return s; };
watch(this); watch(stage);
for each (var ct:String in ["added", "addedToStage", "removed", "removedFromStage"]) { stage.addEventListener(ct, keep, true); this.addEventListener(ct, keep, true); }
var show:Function = function(m:String):void { var s:String = m; for each (var c:Strip in all) { s += " " + c.label + "=" + c.currentFrame; } trace(s); };
make("ctorOff", false); make("ctorOn", true);
show("constructor");
addFrameScript(0, function():void { make("script1Off", false); make("script1On", true); show("script 1"); }, 1, function():void { if (all.indexOf(placed) < 0) { placed.label = "placed"; all.push(placed); } make("script2Off", false); make("script2On", true); show("script 2"); }, 7, function():void { stop(); });
addEventListener("frameConstructed", function(e:Event):void { kept.push(e); if (n == 4) { make("constructedOff", false); make("constructedOn", true); show("frameConstructed"); } });
addEventListener("exitFrame", function(e:Event):void { kept.push(e); if (n == 5) { make("exitOff", false); make("exitOn", true); show("exitFrame"); } if (n < 9) { show("exit " + n); } });
addEventListener("enterFrame", function(e:Event):void { kept.push(e); n++; if (n < 9) { show("enterFrame " + n); } if (n == 3) { make("enterOff", false); make("enterOn", true); show("made"); } });
//// members
public var placed:Strip;
//// class
class Strip extends MovieClip {
  public var label:String = "";
  public function Strip() {
    super();
    var k:Function = function(e:Event):void { Strip.kept.push(e); };
    for each (var t:String in ["added", "addedToStage", "removed", "removedFromStage"]) { addEventListener(t, k); for (var i:int = 0; i < numChildren; i++) { getChildAt(i).addEventListener(t, k); } }
  }
  public static var kept:Array = [];
}
