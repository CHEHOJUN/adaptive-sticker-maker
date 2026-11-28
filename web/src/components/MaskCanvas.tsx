// パーツ分けのキャンバス（ブラシ・矩形・自動選択・顔の範囲）
import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { BBox, Role, StickerDoc } from '../types';
import { ALPHA_TH } from '../lib/image';
import { magicWand, paintDisk, paintRect, paintStroke } from '../lib/labels';

export type Tool = 'brush' | 'eraser' | 'rect' | 'wand' | 'face';

export const LABEL_COLORS: Record<number, [number, number, number]> = {
  1: [0x06, 0xc7, 0x55],
  2: [0x2f, 0x80, 0xed],
  3: [0xff, 0x8a, 0x00],
};
const UNASSIGNED: [number, number, number] = [0xe5, 0x48, 0x3e];

interface Props {
  doc: StickerDoc;
  activeLabel: number;
  tool: Tool;
  brushSize: number;
  tolerance: number;
  contiguous: boolean;
  zoom: number;
  showOverlay: boolean;
  showUnassigned: boolean;
  onBeginEdit: () => void;
  onCommit: () => void;
  onFace: (box: BBox) => void;
  /** AI が示した範囲（点線の四角で表示するだけ） */
  boxes?: Array<{ role: Role; bbox: BBox }>;
}

interface Drag {
  kind: 'paint' | 'rect' | 'face';
  x0: number; y0: number; x1: number; y1: number;
  value: number;
}

const normBox = (d: Drag): BBox => [
  Math.min(d.x0, d.x1), Math.min(d.y0, d.y1), Math.abs(d.x1 - d.x0) + 1, Math.abs(d.y1 - d.y0) + 1,
];

export function MaskCanvas(p: Props) {
  const { doc, zoom } = p;
  const W = doc.source.width, H = doc.source.height;
  const ref = useRef<HTMLCanvasElement>(null);
  const native = useMemo(() => document.createElement('canvas'), []);
  const drag = useRef<Drag | null>(null);
  const hover = useRef<[number, number] | null>(null);

  /** 元画像 + レイヤー色を等倍キャンバスに描く */
  const renderNative = useCallback(() => {
    native.width = W;
    native.height = H;
    const src = doc.source.data, labels = doc.labels;
    const out = new ImageData(W, H);
    const d = out.data;
    for (let i = 0; i < labels.length; i++) {
      const q = i * 4;
      d[q] = src[q]; d[q + 1] = src[q + 1]; d[q + 2] = src[q + 2]; d[q + 3] = src[q + 3];
      if (src[q + 3] === 0) continue;
      const l = labels[i];
      const col = l ? (p.showOverlay ? LABEL_COLORS[l] : null) : p.showUnassigned && src[q + 3] > ALPHA_TH ? UNASSIGNED : null;
      if (col) {
        d[q] = src[q] * 0.4 + col[0] * 0.6;
        d[q + 1] = src[q + 1] * 0.4 + col[1] * 0.6;
        d[q + 2] = src[q + 2] * 0.4 + col[2] * 0.6;
        d[q + 3] = Math.max(src[q + 3], 160);
      }
    }
    native.getContext('2d')!.putImageData(out, 0, 0);
  }, [doc, native, W, H, p.showOverlay, p.showUnassigned]);

  const paint = useCallback(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);
    // 透明部分の市松模様
    const s = 8;
    for (let y = 0; y < c.height; y += s) for (let x = 0; x < c.width; x += s) {
      ctx.fillStyle = ((x + y) / s) % 2 ? '#e9e9e9' : '#ffffff';
      ctx.fillRect(x, y, s, s);
    }
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(native, 0, 0, W * zoom, H * zoom);

    const rect = (b: BBox, color: string, dash: number[]) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.setLineDash(dash);
      ctx.strokeRect(b[0] * zoom + 1, b[1] * zoom + 1, b[2] * zoom - 2, b[3] * zoom - 2);
      ctx.restore();
    };
    for (const b of p.boxes ?? []) {
      const lbl = { character: 1, bubble: 2, text: 3 }[b.role];
      rect(b.bbox, `rgb(${LABEL_COLORS[lbl].join(',')})`, [2, 3]);
    }
    if (doc.faceBbox) {
      rect(doc.faceBbox, '#111111', [5, 4]);
      ctx.fillStyle = '#111111';
      ctx.font = 'bold 11px system-ui';
      ctx.fillText('顔', doc.faceBbox[0] * zoom + 4, doc.faceBbox[1] * zoom + 14);
    }
    const d = drag.current;
    if (d && d.kind !== 'paint') rect(normBox(d), d.kind === 'face' ? '#111111' : d.value ? '#06C755' : '#E5483E', [4, 3]);
    const h = hover.current;
    if (h && (p.tool === 'brush' || p.tool === 'eraser')) {
      ctx.save();
      ctx.strokeStyle = '#111111';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc((h[0] + 0.5) * zoom, (h[1] + 0.5) * zoom, (p.brushSize / 2) * zoom, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }, [native, W, H, zoom, doc.faceBbox, p.tool, p.brushSize, p.boxes]);

  useEffect(() => {
    renderNative();
    paint();
  }, [renderNative, paint, doc.rev]);

  const pos = (e: React.PointerEvent): [number, number] => {
    const r = ref.current!.getBoundingClientRect();
    const x = Math.floor(((e.clientX - r.left) / r.width) * W);
    const y = Math.floor(((e.clientY - r.top) / r.height) * H);
    return [Math.max(0, Math.min(W - 1, x)), Math.max(0, Math.min(H - 1, y))];
  };

  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const [x, y] = pos(e);
    e.currentTarget.setPointerCapture(e.pointerId);
    const erase = e.altKey;
    switch (p.tool) {
      case 'brush':
      case 'eraser': {
        const value = p.tool === 'eraser' || erase ? 0 : p.activeLabel;
        p.onBeginEdit();
        paintDisk(doc.labels, doc.source, x, y, p.brushSize / 2, value);
        drag.current = { kind: 'paint', x0: x, y0: y, x1: x, y1: y, value };
        renderNative();
        paint();
        break;
      }
      case 'rect':
        drag.current = { kind: 'rect', x0: x, y0: y, x1: x, y1: y, value: erase ? 0 : p.activeLabel };
        break;
      case 'face':
        drag.current = { kind: 'face', x0: x, y0: y, x1: x, y1: y, value: 0 };
        break;
      case 'wand':
        p.onBeginEdit();
        magicWand(doc.labels, doc.source, x, y, p.tolerance, p.contiguous, erase ? 0 : p.activeLabel);
        p.onCommit();
        break;
    }
  };

  const onMove = (e: React.PointerEvent) => {
    const [x, y] = pos(e);
    hover.current = [x, y];
    const d = drag.current;
    if (d?.kind === 'paint') {
      paintStroke(doc.labels, doc.source, d.x1, d.y1, x, y, p.brushSize / 2, d.value);
      d.x1 = x;
      d.y1 = y;
      renderNative();
    } else if (d) {
      d.x1 = x;
      d.y1 = y;
    }
    paint();
  };

  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.kind === 'paint') p.onCommit();
    else if (d.kind === 'rect') {
      p.onBeginEdit();
      paintRect(doc.labels, doc.source, normBox(d), d.value);
      p.onCommit();
    } else {
      const b = normBox(d);
      if (b[2] > 3 && b[3] > 3) p.onFace(b);
      paint();
    }
  };

  return (
    <canvas
      ref={ref}
      className="mask-canvas"
      width={W * zoom}
      height={H * zoom}
      style={{ width: W * zoom, height: H * zoom }}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onPointerLeave={() => {
        hover.current = null;
        paint();
      }}
      data-testid="mask-canvas"
    />
  );
}
