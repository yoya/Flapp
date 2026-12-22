// 表示領域（埋め込んだ要素や、全画面の画面）の中に、ステージをどう置くか。規則は、実機の全画面で測った。

/**
 * ステージの座標 (px) から表示領域の座標 (px) への変換 { a, d, tx, ty } を求める。
 * @param {{ width: number, height: number }} stage  ステージの大きさ（SWF のヘッダ）
 * @param {{ width: number, height: number, ratio?: number } | null} viewport  表示領域。ratio は 1 px あたりの装置の画素数。null なら、ステージと同じ
 * @param {{ scaleMode: string, align: string, region: { x, y, width, height } | null, fit?: string | null }} how  region があれば、ステージのその範囲だけを収める（fullScreenSourceRect）。
 *   fit（scaleMode と同じ名前）は、ホストが決めた合わせ方。あれば、scaleMode と align より優先して、中央に置く
 */
export function placeStage(stage, viewport, { scaleMode, align, region, fit = null }) {
  if (!viewport) return { a: 1, d: 1, tx: 0, ty: 0 };
  const { x, y, width, height } = region ?? { x: 0, y: 0, ...stage };
  let a = width > 0 ? viewport.width / width : 1, d = height > 0 ? viewport.height / height : 1;
  const mode = fit ?? (region ? 'showAll' : scaleMode);
  if (fit) align = '';
  if (mode === 'noScale') a = d = 1;
  else if (mode === 'showAll') a = d = Math.min(a, d);
  else if (mode === 'noBorder') a = d = Math.max(a, d);
  // 揃える辺が無ければ中央。余りは、装置の画素の境目に切り捨てる。
  const ratio = viewport.ratio ?? 1;
  const place = (room, before, after) => (region || (!align.includes(before) && !align.includes(after)) ? Math.floor((room / 2) * ratio + 1e-6) / ratio : align.includes(before) ? 0 : room);
  return { a, d, tx: place(viewport.width - width * a, 'L', 'R') - x * a, ty: place(viewport.height - height * d, 'T', 'B') - y * d };
}
