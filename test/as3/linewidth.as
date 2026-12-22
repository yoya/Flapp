// frames: 1
// 線の太さの小数の丸め（getBounds の広がりで見る）。画面は、倍率を変えた実機の画面と比べる。
var widths:Array = [0, 0.4, 0.5, 0.6, 1, 1.25, 1.5, 1.75, 2.5, 3.5, 4.5, 5.5];
for (var i:int = 0; i < widths.length; i++) {
  var s:Shape = new Shape();
  s.graphics.lineStyle(widths[i], 0);
  s.graphics.moveTo(20, 10 + i * 10);
  s.graphics.lineTo(100, 10 + i * 10);
  addChild(s);
  trace(widths[i], s.getBounds(s));
}
