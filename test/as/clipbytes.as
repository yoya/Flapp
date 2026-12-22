// swf: 8
// sprite: 1 frames 3 name mc depth 1
// sprite: 2 frames 2 export sym square 40
// sprite: 3 name plain depth 3 square 40
// クリップの getBytesTotal / getBytesLoaded（子のクリップは、ムービー全体ではなく、自分の定義の大きさ）
function show(name, c) { trace(name + ": " + c.getBytesLoaded() + " / " + c.getBytesTotal() + " frames " + c._framesloaded + "/" + c._totalframes); }
show("root", _root); show("mc", mc); show("plain", plain);
attachMovie("sym", "a", 10); show("attached", a);
createEmptyMovieClip("e", 11); show("empty", e);
e.lineStyle(1); e.lineTo(50, 50); show("drawn", e);
mc.duplicateMovieClip("d", 12); show("duplicated", d);
e.attachMovie("sym", "x", 1); show("empty with child", e);
//// sprite 1 frame 2
var longVariableName = "some text in a script";
