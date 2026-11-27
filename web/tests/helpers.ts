import type { RGBAImage } from '../src/types';
import { createImage } from '../src/lib/image';

/** 文字列のマップから画像を作る。'.' = 透明, 'B' = 茶, 'W' = 白, 'Y' = 黄 */
export function imageFromRows(rows: string[]): RGBAImage {
  const h = rows.length, w = rows[0].length;
  const img = createImage(w, h);
  const colors: Record<string, [number, number, number, number]> = {
    '.': [0, 0, 0, 0],
    B: [0x4a, 0x34, 0x26, 255],
    W: [255, 255, 255, 255],
    Y: [0xf7, 0xd7, 0x74, 255],
  };
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      const c = colors[ch];
      img.data.set(c, (y * w + x) * 4);
    }),
  );
  return img;
}

export function labelsToRows(labels: Uint8Array, w: number): string[] {
  const rows: string[] = [];
  for (let i = 0; i < labels.length; i += w) rows.push(Array.from(labels.slice(i, i + w)).join(''));
  return rows;
}

/** 疑似乱数（再現性のため） */
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

export function randomImage(w: number, h: number, seed = 1): RGBAImage {
  const r = rng(seed);
  const img = createImage(w, h);
  for (let i = 0; i < img.data.length; i++) img.data[i] = Math.floor(r() * 256);
  return img;
}
