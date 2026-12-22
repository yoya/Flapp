// document: LateClass
// 後ろのフレームに置くコード（as3-streamdefs）
trace("LateClass constructor");
//// members
public static var ready:Boolean = LateClass.init();
public static function init():Boolean { trace("LateClass initialized"); return true; }
