// 線の太さの小数の丸め（getBounds の広がりで見る）。画面は、倍率を変えた実機の画面と比べる。
var widths = [0, 0.4, 0.5, 0.6, 1, 1.25, 1.5, 1.75, 2.5, 3.5, 4.5, 5.5];
var i = 0;
while (i < widths.length) {
  var s = _root.createEmptyMovieClip("s" + i, i);
  s.lineStyle(widths[i], 0, 100);
  s.moveTo(20, 10 + i * 10);
  s.lineTo(100, 10 + i * 10);
  var b = s.getBounds(s);
  trace(widths[i] + " " + b.xMin + " " + b.xMax + " " + b.yMin + " " + b.yMax);
  i++;
}
