// ラベルマップ（1ピクセル = どのレイヤーか）を編集する道具。AI は使わない。
import type { BBox, RGBAImage } from '../types';
import { ALPHA_TH, createImage, diskOffsets } from './image';

const opaque = (img: RGBAImage, i: number) => img.data[i * 4 + 3] > 0;

/** 円ブラシ。value = 0 で消去 */
export function paintDisk(labels: Uint8Array, img: RGBAImage, cx: number, cy: number, r: number, value: number): void {
  const { width: w, height: h } = img;
  const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(w - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(h - 1, Math.ceil(cy + r));
  const r2 = r * r;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx, dy = y - cy;
      if (dx * dx + dy * dy <= r2) {
        const i = y * w + x;
        if (value === 0 || opaque(img, i)) labels[i] = value;
      }
    }
  }
}

/** 2点の間をブラシでなぞる */
export function paintStroke(
  labels: Uint8Array, img: RGBAImage,
  x0: number, y0: number, x1: number, y1: number, r: number, value: number,
): void {
  const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / Math.max(0.5, r / 2)));
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    paintDisk(labels, img, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, r, value);
  }
}

/** 矩形の中の不透明ピクセルを value にする */
export function paintRect(labels: Uint8Array, img: RGBAImage, box: BBox, value: number): void {
  const { width: w, height: h } = img;
  const [bx, by, bw, bh] = box;
  for (let y = Math.max(0, by); y < Math.min(h, by + bh); y++) {
    for (let x = Math.max(0, bx); x < Math.min(w, bx + bw); x++) {
      const i = y * w + x;
      if (value === 0 || opaque(img, i)) labels[i] = value;
    }
  }
}

/** 自動選択（色の近いピクセル）。contiguous = true ならクリック位置からつながっている部分だけ */
export function magicWand(
  labels: Uint8Array, img: RGBAImage, sx: number, sy: number,
  tolerance: number, contiguous: boolean, value: number,
): number {
  const { width: w, height: h, data: d } = img;
  if (sx < 0 || sy < 0 || sx >= w || sy >= h) return 0;
  const seed = (sy * w + sx) * 4;
  if (d[seed + 3] <= ALPHA_TH) return 0;
  const [sr, sg, sb] = [d[seed], d[seed + 1], d[seed + 2]];
  const match = (i: number) => {
    const p = i * 4;
    return d[p + 3] > ALPHA_TH &&
      Math.abs(d[p] - sr) <= tolerance && Math.abs(d[p + 1] - sg) <= tolerance && Math.abs(d[p + 2] - sb) <= tolerance;
  };
  let count = 0;
  if (!contiguous) {
    for (let i = 0; i < w * h; i++) if (match(i)) { labels[i] = value; count++; }
    return count;
  }
  const seen = new Uint8Array(w * h);
  const stack = [sy * w + sx];
  seen[sy * w + sx] = 1;
  while (stack.length) {
    const i = stack.pop()!;
    if (!match(i)) continue;
    labels[i] = value;
    count++;
    const x = i % w, y = (i - x) / w;
    const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1];
    for (const n of nb) if (n >= 0 && !seen[n]) { seen[n] = 1; stack.push(n); }
  }
  return count;
}

const isEdge = (src: Uint8Array, w: number, h: number, i: number, value: number) => {
  const x = i % w, y = (i - x) / w;
  return (x > 0 && src[i - 1] !== value) || (x < w - 1 && src[i + 1] !== value) ||
    (y > 0 && src[i - w] !== value) || (y < h - 1 && src[i + w] !== value);
};

/** value のレイヤーを r px 広げる（他のレイヤーより優先。縁取りのある文字に使う） */
export function growLabel(labels: Uint8Array, img: RGBAImage, value: number, r: number): void {
  const { width: w, height: h } = img;
  const src = labels.slice();
  const offs = diskOffsets(r);
  for (let i = 0; i < w * h; i++) {
    if (src[i] !== value || !isEdge(src, w, h, i, value)) continue;
    const x = i % w, y = (i - x) / w;
    for (const [dx, dy] of offs) {
      const tx = x + dx, ty = y + dy;
      if (tx < 0 || ty < 0 || tx >= w || ty >= h) continue;
      const j = ty * w + tx;
      if (opaque(img, j)) labels[j] = value;
    }
  }
}

/** value のレイヤーを r px 狭める（半径 r 以内に他のピクセルがあるものを未割り当てに戻す） */
export function shrinkLabel(labels: Uint8Array, img: RGBAImage, value: number, r: number): void {
  const { width: w, height: h } = img;
  const src = labels.slice();
  const offs = diskOffsets(r);
  for (let i = 0; i < w * h; i++) {
    if (src[i] !== value) continue;
    const x = i % w, y = (i - x) / w;
    for (const [dx, dy] of offs) {
      const tx = x + dx, ty = y + dy;
      if (tx < 0 || ty < 0 || tx >= w || ty >= h) continue;
      if (src[ty * w + tx] !== value) {
        labels[i] = 0;
        break;
      }
    }
  }
}

/** どのレイヤーにも入っていない不透明ピクセルを value にする */
export function fillRemaining(labels: Uint8Array, img: RGBAImage, value: number): number {
  let n = 0;
  for (let i = 0; i < labels.length; i++) if (labels[i] === 0 && opaque(img, i)) { labels[i] = value; n++; }
  return n;
}

export function clearLabel(labels: Uint8Array, value: number): void {
  for (let i = 0; i < labels.length; i++) if (labels[i] === value) labels[i] = 0;
}

/** 未割り当ての不透明ピクセル数（eval と同じしきい値） */
export function countUnassigned(labels: Uint8Array, img: RGBAImage): number {
  let n = 0;
  for (let i = 0; i < labels.length; i++) if (labels[i] === 0 && img.data[i * 4 + 3] > ALPHA_TH) n++;
  return n;
}

export function countLabel(labels: Uint8Array, img: RGBAImage, value: number): number {
  let n = 0;
  for (let i = 0; i < labels.length; i++) if (labels[i] === value && img.data[i * 4 + 3] > ALPHA_TH) n++;
  return n;
}

/**
 * C タイプ用: 吹き出しに囲まれた内側（文字の下に隠れていた部分）を、吹き出しの地の色で塗る。
 * 吹き出しは文字ごと反転されるので、穴のままだと反転後に文字とずれて穴が見える。
 * 生成ではなく単色の塗りつぶし。吹き出しが閉じていない（外とつながっている）ときは何もしない。
 */
export function fillEnclosedByLabel(layer: RGBAImage, labels: Uint8Array, wall: number): RGBAImage {
  const { width: w, height: h } = layer;
  const outside = new Uint8Array(w * h);
  const stack: number[] = [];
  const seed = (i: number) => {
    if (!outside[i] && labels[i] !== wall) {
      outside[i] = 1;
      stack.push(i);
    }
  };
  for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w, y = (i - x) / w;
    if (x > 0) seed(i - 1);
    if (x < w - 1) seed(i + 1);
    if (y > 0) seed(i - w);
    if (y < h - 1) seed(i + w);
  }
  // 地の色 = 内側の穴に接している吹き出しピクセルの最頻色
  const counts = new Map<number, number>();
  for (let i = 0; i < w * h; i++) {
    if (labels[i] === wall || outside[i]) continue;
    const x = i % w, y = (i - x) / w;
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
      if (j < 0 || labels[j] !== wall || layer.data[j * 4 + 3] < 250) continue;
      const p = j * 4;
      const key = (layer.data[p] << 16) | (layer.data[p + 1] << 8) | layer.data[p + 2];
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  if (counts.size === 0) return layer;
  const key = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const out: RGBAImage = { width: w, height: h, data: new Uint8ClampedArray(layer.data) };
  for (let i = 0; i < w * h; i++) {
    if (labels[i] === wall || outside[i]) continue;
    const p = i * 4;
    out.data[p] = (key >> 16) & 255; out.data[p + 1] = (key >> 8) & 255; out.data[p + 2] = key & 255; out.data[p + 3] = 255;
  }
  return out;
}

/** value のピクセルだけを元画像から取り出したレイヤー画像（スタンプと同じサイズ・透過） */
export function extractLayer(img: RGBAImage, labels: Uint8Array, value: number): RGBAImage {
  const out = createImage(img.width, img.height);
  for (let i = 0; i < labels.length; i++) {
    if (labels[i] !== value) continue;
    const p = i * 4;
    out.data[p] = img.data[p]; out.data[p + 1] = img.data[p + 1]; out.data[p + 2] = img.data[p + 2]; out.data[p + 3] = img.data[p + 3];
  }
  return out;
}
