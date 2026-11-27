// DOM に依存しない画像処理（テストは Node で動かす）
import type { BBox, RGBAImage } from '../types';

/** eval_iou.py と同じしきい値。これより大きいアルファを「そのレイヤーのピクセル」とみなす */
export const ALPHA_TH = 8;

export function createImage(width: number, height: number): RGBAImage {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

export function cloneImage(img: RGBAImage): RGBAImage {
  return { width: img.width, height: img.height, data: new Uint8ClampedArray(img.data) };
}

export function bboxOf(img: RGBAImage, th = ALPHA_TH): BBox | null {
  const { width: w, height: h, data } = img;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] > th) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  return x1 < 0 ? null : [x0, y0, x1 - x0 + 1, y1 - y0 + 1];
}

/** 左右反転。bbox は x' = W - x - w になる */
export function flipH(img: RGBAImage): RGBAImage {
  const { width: w, height: h, data } = img;
  const out = createImage(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const s = (y * w + x) * 4;
      const d = (y * w + (w - 1 - x)) * 4;
      out.data[d] = data[s];
      out.data[d + 1] = data[s + 1];
      out.data[d + 2] = data[s + 2];
      out.data[d + 3] = data[s + 3];
    }
  }
  return out;
}

/** 平行移動（画像は反転しない）。はみ出した部分は捨てる */
export function translate(img: RGBAImage, dx: number, dy: number): RGBAImage {
  const { width: w, height: h, data } = img;
  const out = createImage(w, h);
  for (let y = 0; y < h; y++) {
    const ty = y + dy;
    if (ty < 0 || ty >= h) continue;
    for (let x = 0; x < w; x++) {
      const tx = x + dx;
      if (tx < 0 || tx >= w) continue;
      const s = (y * w + x) * 4;
      const d = (ty * w + tx) * 4;
      out.data[d] = data[s];
      out.data[d + 1] = data[s + 1];
      out.data[d + 2] = data[s + 2];
      out.data[d + 3] = data[s + 3];
    }
  }
  return out;
}

/** dst の上に src を重ねる（source-over、非プリマルチプライ）。dst を書き換える */
export function drawOver(dst: RGBAImage, src: RGBAImage): void {
  const d = dst.data, s = src.data;
  for (let i = 0; i < d.length; i += 4) {
    const sa = s[i + 3];
    if (sa === 0) continue;
    if (sa === 255) {
      d[i] = s[i]; d[i + 1] = s[i + 1]; d[i + 2] = s[i + 2]; d[i + 3] = 255;
      continue;
    }
    const a = sa / 255, b = d[i + 3] / 255;
    const oa = a + b * (1 - a);
    for (let c = 0; c < 3; c++) d[i + c] = (s[i + c] * a + d[i + c] * b * (1 - a)) / oa;
    d[i + 3] = oa * 255;
  }
}

/** 半径 r の円の中にあるオフセット一覧 */
export function diskOffsets(r: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  const ri = Math.ceil(r);
  for (let dy = -ri; dy <= ri; dy++) for (let dx = -ri; dx <= ri; dx++) if (dx * dx + dy * dy <= r * r) out.push([dx, dy]);
  return out;
}

/** アルファを半径 r だけ膨らませた白い縁取り画像（元の形も含む） */
export function outlineImage(img: RGBAImage, r: number, rgb: [number, number, number] = [255, 255, 255]): RGBAImage {
  const { width: w, height: h, data } = img;
  const out = createImage(w, h);
  if (r <= 0) return out;
  const offs = diskOffsets(r);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] <= ALPHA_TH) continue;
      for (const [dx, dy] of offs) {
        const tx = x + dx, ty = y + dy;
        if (tx < 0 || ty < 0 || tx >= w || ty >= h) continue;
        const p = (ty * w + tx) * 4;
        out.data[p] = rgb[0]; out.data[p + 1] = rgb[1]; out.data[p + 2] = rgb[2]; out.data[p + 3] = 255;
      }
    }
  }
  return out;
}

export function intersects(a: BBox, b: BBox): boolean {
  return a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
}

/** 反転後の bbox: x' = W - x - w */
export function mirrorBox(b: BBox, width: number): BBox {
  return [width - b[0] - b[2], b[1], b[2], b[3]];
}
