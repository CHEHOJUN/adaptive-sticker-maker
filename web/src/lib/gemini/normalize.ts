// Gemini の応答を検証し、スタンプのピクセル座標に変換する（DOM・SDK 非依存）
import type { AnalyzeResult, BBox, LayoutType, Role } from '../../types';

const LAYOUTS: LayoutType[] = ['A_separated', 'B_overlap', 'C_bubble'];
const ROLES: Role[] = ['character', 'bubble', 'text'];

export class AnalyzeFormatError extends Error {}

/** [ymin, xmin, ymax, xmax]（0〜1000）→ [x, y, w, h]（ピクセル）。壊れていれば null */
export function box2dToBBox(b: unknown, width: number, height: number): BBox | null {
  if (!Array.isArray(b) || b.length !== 4 || !b.every((v) => typeof v === 'number' && Number.isFinite(v))) return null;
  let [y0, x0, y1, x1] = (b as number[]).map((v) => Math.max(0, Math.min(1000, v)));
  if (y1 < y0) [y0, y1] = [y1, y0];
  if (x1 < x0) [x0, x1] = [x1, x0];
  if (x1 === x0 || y1 === y0) return null;
  const x = Math.floor((x0 / 1000) * width);
  const y = Math.floor((y0 / 1000) * height);
  const w = Math.min(width, Math.ceil((x1 / 1000) * width)) - x;
  const h = Math.min(height, Math.ceil((y1 / 1000) * height)) - y;
  return w > 0 && h > 0 ? [x, y, w, h] : null;
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** JSON テキスト → AnalyzeResult。必須項目が足りなければ AnalyzeFormatError */
export function normalizeResponse(jsonText: string, width: number, height: number): AnalyzeResult {
  let raw: Record<string, unknown>;
  try {
    // ```json ... ``` で囲まれて返ってくることがあるので外す
    raw = JSON.parse(jsonText.trim().replace(/^```(?:json)?\s*|\s*```$/g, ''));
  } catch {
    throw new AnalyzeFormatError('JSON として読めませんでした');
  }
  if (!raw || typeof raw !== 'object') throw new AnalyzeFormatError('応答がオブジェクトではありません');

  const layoutType = raw.layout_type as LayoutType;
  if (!LAYOUTS.includes(layoutType)) throw new AnalyzeFormatError(`layout_type が不正です: ${String(raw.layout_type)}`);
  const text = str(raw.text);
  if (!text) throw new AnalyzeFormatError('文言（text）が空です');

  const regions: AnalyzeResult['regions'] = [];
  for (const r of Array.isArray(raw.regions) ? raw.regions : []) {
    const role = (r as { role?: unknown })?.role as Role;
    const bbox = box2dToBBox((r as { box_2d?: unknown })?.box_2d, width, height);
    if (ROLES.includes(role) && bbox && !regions.some((x) => x.role === role)) regions.push({ role, bbox });
  }
  if (!regions.some((r) => r.role === 'text')) throw new AnalyzeFormatError('テキストの範囲がありません');

  const s = (raw.suggestions ?? {}) as Record<string, unknown>;
  return {
    layoutType,
    reason: str(raw.reason),
    text,
    regions,
    faceBbox: box2dToBBox(raw.face_box_2d, width, height),
    facing: raw.facing === 'left' ? 'left' : 'right',
    suggestions: { polite: str(s.polite), one: str(s.one), group: str(s.group) },
  };
}

/** 評価用: 全角・半角や空白の違いを無視して文言を比べる */
export function samePhrase(a: string, b: string): boolean {
  const n = (s: string) => s.normalize('NFKC').replace(/\s+/g, '').replace(/\.\.\./g, '…');
  return n(a) === n(b);
}

/** PNG のヘッダから幅・高さを読む（Node でも使えるように） */
export function pngSize(bytes: Uint8Array): { width: number; height: number } {
  const sig = [0x89, 0x50, 0x4e, 0x47];
  if (bytes.length < 24 || !sig.every((v, i) => bytes[i] === v)) throw new Error('PNG ではありません');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: dv.getUint32(16), height: dv.getUint32(20) };
}
