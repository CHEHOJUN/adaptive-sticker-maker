// ブラウザ側: AI 設定と、サーバー経由 / BYOK（自分のキー）での判定呼び出し
import type { StickerDoc } from '../../types';
import type { AnalyzeOutput } from './analyze';
import { DEFAULT_MODEL, isModelId, type ModelId } from './prompt';

export type AiMode = 'server' | 'byok' | 'off';

export interface AiSettings {
  mode: AiMode;
  model: ModelId;
  /** サーバー側で ACCESS_TOKEN を設定しているときに送る */
  accessToken: string;
}

const SETTINGS_KEY = 'asm.ai';
const BYOK_KEY = 'asm.byok';

export function loadSettings(): AiSettings {
  try {
    const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') as Partial<AiSettings>;
    return {
      mode: s.mode === 'byok' || s.mode === 'off' ? s.mode : 'server',
      model: isModelId(s.model) ? s.model : DEFAULT_MODEL,
      accessToken: typeof s.accessToken === 'string' ? s.accessToken : '',
    };
  } catch {
    return { mode: 'server', model: DEFAULT_MODEL, accessToken: '' };
  }
}

export function saveSettings(s: AiSettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
}

/** BYOK のキーはこのタブ（sessionStorage）にだけ置く。閉じると消える */
export const getByokKey = () => sessionStorage.getItem(BYOK_KEY) ?? '';
export const setByokKey = (k: string) => (k ? sessionStorage.setItem(BYOK_KEY, k) : sessionStorage.removeItem(BYOK_KEY));

export class AiError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message);
  }
}

async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** 1枚を判定する。送るのはこのスタンプ1枚だけ */
export async function analyzeDoc(doc: StickerDoc, settings: AiSettings): Promise<AnalyzeOutput> {
  const image = await toBase64(doc.sourceBytes);
  if (settings.mode === 'byok') {
    const apiKey = getByokKey();
    if (!apiKey) throw new AiError('自分のキーが入力されていません（AI設定）', 'no_key');
    const { analyzeSticker } = await import('./analyze');
    return analyzeSticker({ apiKey, model: settings.model, pngBase64: image, width: doc.source.width, height: doc.source.height });
  }
  const res = await fetch('/api/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(settings.accessToken ? { 'x-access-token': settings.accessToken } : {}) },
    body: JSON.stringify({ image, model: settings.model }),
  });
  const body = (await res.json().catch(() => ({}))) as { error?: string; code?: string } & Partial<AnalyzeOutput>;
  if (!res.ok) throw new AiError(body.error ?? `サーバーエラー（${res.status}）`, body.code);
  return body as AnalyzeOutput;
}
