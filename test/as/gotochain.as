// swf: 8
// 2 つのフレームが、互いに gotoAndStop し合う（どこまでも、同じ拍の中で続けて実行される。実機は、終わらなければ固まる）
if (n == undefined) { n = 0; ticks = 0; onEnterFrame = function() { ticks++; if (ticks <= 3) { trace("enterFrame ticks=" + ticks + " n=" + n + " cur=" + _currentframe); } }; }
//// frame 2
n++;
if (n <= 3 || n % 500 == 0) { trace("f2 n=" + n + " ticks=" + ticks + " cur=" + _currentframe); }
if (n < 2000) { gotoAndStop(3); if (n <= 3) { trace("f2 after cur=" + _currentframe); } }
//// frame 3
if (n <= 3) { trace("f3 n=" + n + " ticks=" + ticks + " cur=" + _currentframe); }
gotoAndStop(2);
