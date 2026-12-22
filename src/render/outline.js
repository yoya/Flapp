// 図形と線の輪郭を、実機の縁の出方に合わせて、装置の画素の座標で作る。
//
// 実機は、頂点を 1/4 画素に丸めてから、1 画素を 4×4 に分け、横の 4 行それぞれの上端で、内側かどうかを見る（斜めの塗りの画面で、
// 縁の画素の 99% がこの計算と一致した）。Canvas は面積で縁を塗るので、行の上端で見た左右の位置を、その行の高さの中央に来るように
// 置き直した輪郭を渡すと、ほぼ同じ濃さになる。実機の曲線は、これより 0.05 画素ほど外へ膨らむ（理由は分かっていない）。

const quarter = (v) => Math.round(v * 4) / 4;
const FLAT = 8; // これより寝た辺（横 / 縦）は、行ごとの階段にする
const MAX_STAIRS = 512; // 階段にする行の数の上限

// 折れ線の輪郭を受け取って、Path2D に書く。
class RowPath {
  path = new Path2D();
  #open = false;

  // 閉じた輪郭 1 つ。points は [x, y, x, y, …]
  loop(points) {
    this.#open = false;
    const n = points.length;
    for (let i = 0; i < n; i += 2) this.#edge(points[i], points[i + 1], points[(i + 2) % n], points[(i + 3) % n]);
    if (this.#open) this.path.closePath();
  }

  #to(x, y) {
    if (this.#open) this.path.lineTo(x, y);
    else { this.path.moveTo(x, y); this.#open = true; }
  }

  #edge(x0, y0, x1, y1) {
    const from = Math.ceil(Math.min(y0, y1) * 4), to = Math.ceil(Math.max(y0, y1) * 4); // この辺が受け持つ行
    if (from === to) return;
    const slope = (x1 - x0) / (y1 - y0), at = (row) => x0 + (row / 4 - y0) * slope;
    const down = y1 > y0;
    if (Math.abs(slope) > FLAT && to - from <= MAX_STAIRS) {
      for (let i = 0; i < to - from; i++) {
        const row = down ? from + i : to - 1 - i, x = at(row);
        this.#to(x, (down ? row : row + 1) / 4);
        this.#to(x, (down ? row + 1 : row) / 4);
      }
      return;
    }
    const top = at(from) - slope / 8, bottom = at(to) - slope / 8;
    if (down) { this.#to(top, from / 4); this.#to(bottom, to / 4); } else { this.#to(bottom, to / 4); this.#to(top, from / 4); }
  }
}

// 2 次曲線を折れ線にして、始点より後の点を out に足す。
function flatten(out, x0, y0, cx, cy, x1, y1) {
  const n = Math.min(64, Math.max(1, Math.ceil(Math.sqrt(Math.hypot(x0 - 2 * cx + x1, y0 - 2 * cy + y1) / 4 / 0.05))));
  for (let i = 1; i < n; i++) {
    const t = i / n, u = 1 - t;
    out.push(u * u * x0 + 2 * u * t * cx + t * t * x1, u * u * y0 + 2 * u * t * cy + t * t * y1);
  }
  out.push(x1, y1);
}

/** 塗りの輪郭。commands（twips）を行列 m で装置の画素に移す。 */
export function fillOutline(commands, m) {
  const rows = new RowPath();
  const X = (c, i) => quarter(m.a * c[i] + m.c * c[i + 1] + m.tx), Y = (c, i) => quarter(m.b * c[i] + m.d * c[i + 1] + m.ty);
  let points = [];
  for (const c of commands) {
    if (c[0] === 'M') { if (points.length > 4) rows.loop(points); points = [X(c, 1), Y(c, 1)]; }
    else if (c[0] === 'L') points.push(X(c, 1), Y(c, 1));
    else if (c[0] === 'Q') flatten(points, points.at(-2), points.at(-1), X(c, 1), Y(c, 1), X(c, 3), Y(c, 3));
  }
  if (points.length > 4) rows.loop(points);
  return rows.path;
}

/**
 * 線の輪郭。nonzero で塗る。辺ごとの四角形と、角・端の形を重ねて作る（向きはどれも同じにする）。
 * width は装置の画素での太さ、snap は細い線の点を画素に寄せる関数（render/canvas.js の deviceStroke）。
 */
export function strokeOutline(commands, m, { width, snap }, { startCap, endCap, join, miterLimit = 3 }) {
  const rows = new RowPath(), r = width / 2;
  const piece = (...p) => {
    let area = 0;
    for (let i = 0; i < p.length; i += 2) { p[i] = quarter(p[i]); p[i + 1] = quarter(p[i + 1]); }
    for (let i = 0; i < p.length; i += 2) area += p[i] * p[(i + 3) % p.length] - p[(i + 2) % p.length] * p[i + 1];
    if (area < 0) { const q = []; for (let i = p.length - 2; i >= 0; i -= 2) q.push(p[i], p[i + 1]); p = q; }
    if (area !== 0) rows.loop(p);
  };
  const steps = Math.min(64, Math.max(8, Math.ceil(Math.PI / Math.acos(Math.max(0, 1 - 0.05 / Math.max(r, 0.05))))));
  // 中心 (x, y) から (dx, dy) だけ離れた点を、angle だけ回した扇形
  const fan = (x, y, dx, dy, angle) => {
    const p = [x, y], n = Math.max(1, Math.ceil((Math.abs(angle) / (2 * Math.PI)) * steps));
    for (let i = 0; i <= n; i++) {
      const c = Math.cos((angle * i) / n), s = Math.sin((angle * i) / n);
      p.push(x + dx * c - dy * s, y + dx * s + dy * c);
    }
    piece(...p);
  };
  const finish = (p, smooth, closed) => {
    // 長さの無い辺を除いた、辺の向き
    const edges = [];
    for (let i = 0; i + 3 < p.length; i += 2) {
      const dx = p[i + 2] - p[i], dy = p[i + 3] - p[i + 1], len = Math.hypot(dx, dy);
      if (len > 1e-6) edges.push({ x0: p[i], y0: p[i + 1], x1: p[i + 2], y1: p[i + 3], ux: (dx / len) * r, uy: (dy / len) * r, len, smooth: smooth.has(i) });
    }
    if (!edges.length) { // 点
      if (startCap === 'round' || endCap === 'round') fan(p[0], p[1], r, 0, 2 * Math.PI);
      return;
    }
    // 曲線の途中のように滑らかに続く辺は、1 本の帯にまとめる。内側が折り返すほど急に曲がる所では分ける。
    const joined = new Set(); // 次の辺と、帯でつながっている辺
    for (let i = 0; i < edges.length; i++) {
      let e = edges[i];
      const left = [e.x0 + e.uy, e.y0 - e.ux], right = [[e.x0 - e.uy, e.y0 + e.ux]];
      for (let next = edges[i + 1]; next?.smooth; next = edges[i + 1]) {
        const nx = e.ux + next.ux, ny = e.uy + next.uy, sum = nx * nx + ny * ny; // 2 つの向きの和は、継ぎ目の向き
        const k = (2 * r * r) / sum; // 継ぎ目での太さの補正
        if (!(sum > 2 * r * r) || Math.abs(e.ux * next.uy - e.uy * next.ux) * k > r * Math.min(e.len, next.len)) break;
        left.push(e.x1 + ny * k, e.y1 - nx * k);
        right.push([e.x1 - ny * k, e.y1 + nx * k]);
        joined.add(e);
        e = next;
        i++;
      }
      piece(...left, e.x1 + e.uy, e.y1 - e.ux, e.x1 - e.uy, e.y1 + e.ux, ...right.reverse().flat());
    }
    edges.forEach((e, i) => {
      const next = edges[i + 1] ?? (closed ? edges[0] : null);
      if (!next || joined.has(e)) return;
      const { x1: x, y1: y } = e, cross = e.ux * next.uy - e.uy * next.ux, dot = e.ux * next.ux + e.uy * next.uy;
      if (Math.abs(cross) < 1e-6 * r * r && dot > 0) return;
      const s = cross > 0 ? 1 : -1; // 角の外側
      if (join === 'round' && !next.smooth) { fan(x, y, s * e.uy, -s * e.ux, s * Math.acos(Math.max(-1, Math.min(1, dot / (r * r))))); return; }
      const ax = x + s * e.uy, ay = y - s * e.ux, bx = x + s * next.uy, by = y - s * next.ux;
      const half = Math.sqrt(Math.max(0, (1 + dot / (r * r)) / 2)); // 曲がる角度の半分の余弦
      if (join === 'miter' && !next.smooth && half * miterLimit >= 1) {
        const k = 1 / (half * half * 2);
        piece(x, y, ax, ay, x + (ax - x + bx - x) * k, y + (ay - y + by - y) * k, bx, by);
      } else piece(x, y, ax, ay, bx, by);
    });
    if (closed) return;
    const first = edges[0], last = edges.at(-1);
    for (const [cap, x, y, ux, uy] of [[startCap, first.x0, first.y0, -first.ux, -first.uy], [endCap, last.x1, last.y1, last.ux, last.uy]]) {
      if (cap === 'round') fan(x, y, uy, -ux, Math.PI);
      else if (cap === 'square') piece(x + uy, y - ux, x + uy + ux, y - ux + uy, x - uy + ux, y + ux + uy, x - uy, y + ux);
    }
  };
  // 部分パスごとに点を集める。縦横の線の点だけを、画素に寄せる。
  let nodes = [], closed = false;
  const flush = () => {
    if (nodes.length) {
      if (closed && (nodes[0].x !== nodes.at(-1).x || nodes[0].y !== nodes.at(-1).y)) nodes.push({ x: nodes[0].x, y: nodes[0].y });
      const at = nodes.map(({ x, y }) => [quarter(x), quarter(y)]);
      const near = (a, b) => Math.abs(a - b) < 0.01;
      for (let i = 1; i < nodes.length; i++) {
        const a = nodes[i - 1], b = nodes[i];
        if (b.cx !== undefined) continue;
        if (near(a.y, b.y)) at[i - 1][1] = at[i][1] = snap(a.y);
        if (near(a.x, b.x)) at[i - 1][0] = at[i][0] = snap(a.x);
      }
      if (closed) { // 始点と終点は同じ点
        const f = at[0], l = at.at(-1);
        for (const k of [0, 1]) { const v = f[k] !== quarter(k ? nodes[0].y : nodes[0].x) ? f[k] : l[k]; f[k] = l[k] = v; }
      }
      const p = [...at[0]], smooth = new Set();
      for (let i = 1; i < nodes.length; i++) {
        const start = p.length;
        if (nodes[i].cx === undefined) p.push(...at[i]);
        else flatten(p, at[i - 1][0], at[i - 1][1], nodes[i].cx, nodes[i].cy, at[i][0], at[i][1]);
        for (let k = start; k < p.length - 1; k += 2) if (k > start) smooth.add(k - 2); // 曲線の途中の継ぎ目
      }
      finish(p, smooth, closed);
    }
    nodes = []; closed = false;
  };
  const X = (c, i) => m.a * c[i] + m.c * c[i + 1] + m.tx, Y = (c, i) => m.b * c[i] + m.d * c[i + 1] + m.ty;
  for (const c of commands) {
    if (c[0] === 'M') { flush(); nodes = [{ x: X(c, 1), y: Y(c, 1) }]; }
    else if (c[0] === 'L') nodes.push({ x: X(c, 1), y: Y(c, 1) });
    else if (c[0] === 'Q') nodes.push({ cx: X(c, 1), cy: Y(c, 1), x: X(c, 3), y: Y(c, 3) });
    else closed = true;
  }
  flush();
  return rows.path;
}
