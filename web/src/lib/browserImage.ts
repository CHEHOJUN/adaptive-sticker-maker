// ブラウザ（Canvas）が必要な画像処理
import type { BBox, RGBAImage } from '../types';
import { createImage } from './image';

export async function decodeImage(blob: Blob): Promise<RGBAImage> {
  const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const c = document.createElement('canvas');
  c.width = bmp.width;
  c.height = bmp.height;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  const d = ctx.getImageData(0, 0, c.width, c.height);
  return { width: c.width, height: c.height, data: d.data };
}

export function toCanvas(img: RGBAImage, canvas: HTMLCanvasElement = document.createElement('canvas')): HTMLCanvasElement {
  canvas.width = img.width;
  canvas.height = img.height;
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
  return canvas;
}

export function encodePng(img: RGBAImage): Promise<Blob> {
  return new Promise((resolve, reject) =>
    toCanvas(img).toBlob((b) => (b ? resolve(b) : reject(new Error('PNG の書き出しに失敗しました'))), 'image/png'),
  );
}

/**
 * 作者がアップロードした文字画像をスタンプと同じサイズの透過画像にする。
 * 同じサイズならそのまま、違うサイズなら box（テキストの範囲）に収まるよう縮小して中央に置く。
 */
export function fitIntoStickerSize(src: RGBAImage, width: number, height: number, box: BBox | null): RGBAImage {
  if (src.width === width && src.height === height) return src;
  const [bx, by, bw, bh] = box ?? [0, 0, width, height];
  const scale = Math.min(bw / src.width, bh / src.height, 1);
  const dw = Math.max(1, Math.round(src.width * scale));
  const dh = Math.max(1, Math.round(src.height * scale));
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(toCanvas(src), Math.round(bx + (bw - dw) / 2), Math.round(by + (bh - dh) / 2), dw, dh);
  const d = ctx.getImageData(0, 0, width, height);
  const out = createImage(width, height);
  out.data.set(d.data);
  return out;
}

export function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
