// 補間しないビットマップを、装置の画素ごとに色を引いて描く。
//
// Safari（WebKit）は、パターンの塗りでは imageSmoothingEnabled = false を無視して、いつも補間する。そのブラウザでだけ、拡大済みの画像を
// ここで作り、装置の画素に 1 対 1 で合わせて塗る（render/canvas.js の #paint）。

let ignored; // このブラウザが、パターンの塗りで補間なしの指定を無視するか

/** 2 画素の画像を 8 倍に塗ってみて、間の色が出れば、指定が無視されている。 */
export function patternsIgnoreSmoothing() {
  if (ignored !== undefined) return ignored;
  const tile = new OffscreenCanvas(2, 1), t = tile.getContext('2d');
  t.fillStyle = '#fff';
  t.fillRect(0, 0, 2, 1);
  t.fillStyle = '#000';
  t.fillRect(0, 0, 1, 1);
  const c = new OffscreenCanvas(16, 1).getContext('2d');
  c.imageSmoothingEnabled = false;
  c.scale(8, 8);
  c.fillStyle = c.createPattern(tile, 'repeat');
  c.fillRect(0, 0, 2, 1);
  const { data } = c.getImageData(0, 0, 16, 1);
  return (ignored = data[6 * 4] !== 0 || data[9 * 4] !== 255);
}

/**
 * 装置の画素の範囲 box の各画素の中心で、画像の色を引く。
 * @param {{ data: Uint32Array, width: number, height: number }} image  1 画素を 1 つの数にした画像
 * @param {{ a, b, c, d, e, f }} to  装置の画素から、画像の画素への行列
 * @param {{ x: number, y: number, width: number, height: number }} box
 * @param {boolean} repeat  画像を繰り返すか。偽なら、範囲の外は縁の画素の色になる
 * @returns {Uint32Array}
 */
export function sampleNearest({ data, width: w, height: h }, to, box, repeat) {
  const out = new Uint32Array(box.width * box.height);
  const wrap = repeat ? (v, n) => { const i = Math.floor(v) % n; return i < 0 ? i + n : i; } : (v, n) => Math.max(0, Math.min(n - 1, Math.floor(v)));
  if (to.b === 0 && to.c === 0) { // 回転が無ければ、列と行を別々に求められる
    const columns = Int32Array.from({ length: box.width }, (_, i) => wrap(to.a * (box.x + i + 0.5) + to.e, w));
    let last = -1;
    for (let j = 0; j < box.height; j++) {
      const row = wrap(to.d * (box.y + j + 0.5) + to.f, h), start = j * box.width;
      if (row === last) out.copyWithin(start, start - box.width, start);
      else for (let i = 0, from = row * w; i < box.width; i++) out[start + i] = data[from + columns[i]];
      last = row;
    }
    return out;
  }
  for (let j = 0, k = 0; j < box.height; j++) {
    const y = box.y + j + 0.5;
    for (let i = 0; i < box.width; i++, k++) {
      const x = box.x + i + 0.5;
      out[k] = data[wrap(to.b * x + to.d * y + to.f, h) * w + wrap(to.a * x + to.c * y + to.e, w)];
    }
  }
  return out;
}
