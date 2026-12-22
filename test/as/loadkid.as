// swf: 8
// ほかのムービーに読み込まれる側（asx-loadstream）
var me = this;
this.st = function(m) { trace("  kid " + m + " cur=" + me._currentframe + " loaded=" + me._framesloaded + "/" + me._totalframes + " bytes=" + me.getBytesLoaded() + "/" + me.getBytesTotal()); };
this.st("script 1");
//// frame 2
this.st("script 2");
//// frame 3
this.st("script 3");
//// frame 4
this.st("script 4"); stop();
