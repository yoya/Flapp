// swf: 8
// sprite: 1 frames 3 name mc depth 1
// label: 4 four
// ifFrameLoaded（WaitForFrame / WaitForFrame2）が、どのフレームまでを読み込み済みとするか
s = "";
ifFrameLoaded(1) { s += "1 "; } ifFrameLoaded(4) { s += "4 "; } ifFrameLoaded(5) { s += "5 "; } ifFrameLoaded(6) { s += "6 "; }
ifFrameLoaded(7) { s += "7 "; } ifFrameLoaded(8) { s += "8 "; } ifFrameLoaded(100) { s += "100 "; }
trace("constant: " + s);
s = "";
n = -1; ifFrameLoaded(n) { s += n + " "; } n = 0; ifFrameLoaded(n) { s += n + " "; } n = 1; ifFrameLoaded(n) { s += n + " "; }
n = 5; ifFrameLoaded(n) { s += n + " "; } n = 6; ifFrameLoaded(n) { s += n + " "; } n = 7; ifFrameLoaded(n) { s += n + " "; }
n = 8; ifFrameLoaded(n) { s += n + " "; } n = 100; ifFrameLoaded(n) { s += n + " "; }
trace("variable: " + s);
s = "";
n = "four"; ifFrameLoaded(n) { s += n + " "; } n = "none"; ifFrameLoaded(n) { s += n + " "; } n = "5"; ifFrameLoaded(n) { s += "'5' "; }
n = "9"; ifFrameLoaded(n) { s += "'9' "; } n = undefined; ifFrameLoaded(n) { s += "undefined "; } n = 5.9; ifFrameLoaded(n) { s += n + " "; }
trace("other: " + s);
stop();
//// frame 6
stop();
//// sprite 1 frame 1
_root.t = "";
ifFrameLoaded(3) { _root.t += "3 "; } ifFrameLoaded(4) { _root.t += "4 "; } ifFrameLoaded(5) { _root.t += "5 "; } ifFrameLoaded(6) { _root.t += "6 "; }
trace("sprite: " + _root.t);
stop();
