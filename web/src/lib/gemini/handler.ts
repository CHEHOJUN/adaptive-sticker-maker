// /api/analyze のリクエスト処理（Vercel 関数と開発サーバーで共通。Web 標準の Request/Response）
// 画像・結果は保存もログ出力もしない。届いた1枚を Gemini に渡して結果を返すだけ。
import { analyzeSticker } from './analyze.js';
import { AnalyzeFormatError, pngSize } from './normalize.js';
import { DEFAULT_MODEL, isModelId } from './prompt.js';

export interface HandlerEnv {
  GEMINI_API_KEY?: string;
  /** 設定すると、リクエストの x-access-token が一致しないと断る（公開デモの乱用対策） */
  ACCESS_TOKEN?: string;
}

/** 1枚 370×320 の PNG ならせいぜい数百 KB。余裕を見て 2MB まで */
const MAX_PNG_BYTES = 2 * 1024 * 1024;
const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_WINDOW = 60;
const hits = new Map<string, number[]>();

/** IP ごとの簡易レート制限（インスタンス内のメモリだけ。厳密ではない） */
function rateLimited(ip: string, now = Date.now()): boolean {
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.clear();
  return recent.length > MAX_PER_WINDOW;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export async function handleAnalyzeRequest(req: Request, env: HandlerEnv): Promise<Response> {
  if (req.method !== 'POST') return json(405, { error: 'POST だけ受け付けます' });
  // ダッシュボードに貼り付けたときの前後の空白・改行を取り除く
  const apiKey = env.GEMINI_API_KEY?.trim();
  if (!apiKey) return json(501, { error: 'サーバーに GEMINI_API_KEY が設定されていません', code: 'no_server_key' });
  if (env.ACCESS_TOKEN && req.headers.get('x-access-token') !== env.ACCESS_TOKEN) {
    return json(401, { error: 'アクセストークンが違います', code: 'bad_token' });
  }
  const ip = (req.headers.get('x-forwarded-for') ?? 'local').split(',')[0].trim();
  if (rateLimited(ip)) return json(429, { error: 'リクエストが多すぎます。少し待ってから試してください' });

  let body: { image?: unknown; model?: unknown };
  try {
    body = await req.json();
  } catch {
    return json(400, { error: 'JSON ではありません' });
  }
  if (typeof body.image !== 'string' || body.image.length > (MAX_PNG_BYTES * 4) / 3 + 4) {
    return json(400, { error: '画像がないか、大きすぎます' });
  }
  const model = body.model === undefined ? DEFAULT_MODEL : body.model;
  if (!isModelId(model)) return json(400, { error: '使えないモデルです' });

  let size;
  try {
    size = pngSize(Uint8Array.from(atob(body.image.slice(0, 64)), (c) => c.charCodeAt(0)));
  } catch {
    return json(400, { error: 'PNG ではありません' });
  }
  if (size.width > 370 || size.height > 320) return json(400, { error: 'スタンプは 370×320 以内です' });

  try {
    const out = await analyzeSticker({ apiKey, model, pngBase64: body.image, ...size });
    return json(200, out);
  } catch (e) {
    if (e instanceof AnalyzeFormatError) return json(502, { error: `AI の応答を読み取れませんでした（${e.message}）`, code: 'format' });
    // 画像は含めず、エラーの種類だけ返す
    const msg = e instanceof Error ? e.message : String(e);
    return json(502, { error: `Gemini API エラー: ${msg.slice(0, 300)}`, code: 'upstream' });
  }
}
