// Gemini API（Interactions API）で1枚を判定する。サーバー関数・開発サーバー・BYOK（ブラウザ）・評価スクリプトで共通
import { GoogleGenAI } from '@google/genai';
import type { AnalyzeResult } from '../../types';
import { AnalyzeFormatError, normalizeResponse } from './normalize.js';
import { FALLBACK_MODEL, RESPONSE_SCHEMA, SYSTEM_INSTRUCTION, USER_PROMPT, type ModelId } from './prompt.js';

export interface AnalyzeInput {
  apiKey: string;
  model: ModelId;
  /** PNG の base64（data: なし） */
  pngBase64: string;
  width: number;
  height: number;
  thinkingLevel?: 'minimal' | 'low' | 'medium' | 'high';
  /** 判定全体（やり直しを含む）の上限（ミリ秒）。Vercel 関数の上限 60 秒に収まるよう既定 55 秒 */
  timeoutMs?: number;
  /** 混雑（503）のとき FALLBACK_MODEL に切り替える（既定 true。モデル比較の評価では false） */
  fallback?: boolean;
}

export interface AnalyzeOutput {
  result: AnalyzeResult;
  /** 実際に答えたモデル */
  model: ModelId;
  /** 混雑で切り替えたときの、もともと指定されたモデル */
  fallbackFrom?: ModelId;
  ms: number;
  usage: { input: number; output: number; thought: number };
  attempts: number;
}

/** Gemini API のエラー（SDK のエラーから本文のメッセージを取り出したもの） */
export class GeminiApiError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

/** SDK のエラーは message が汎用的なので、body の error.message を取り出す */
export function describeError(e: unknown): GeminiApiError {
  const err = e as { status?: number; statusCode?: number; body?: unknown; message?: string; name?: string };
  if (err?.name === 'TimeoutError' || err?.name === 'AbortError') return new GeminiApiError('時間切れ（応答が遅すぎました）');
  const status = err?.status ?? err?.statusCode;
  let detail = '';
  try {
    const body = typeof err?.body === 'string' ? JSON.parse(err.body) : err?.body;
    const first = Array.isArray(body) ? body[0] : body;
    detail = first?.error?.message ?? '';
  } catch {
    /* 本文が JSON でなければ message を使う */
  }
  return new GeminiApiError(`${status ? `${status}: ` : ''}${detail || err?.message || String(e)}`, status);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** やり直しを始めるのに最低限ほしい残り時間 */
const MIN_RETRY_MS = 10_000;

/**
 * 1回呼ぶ。混雑（503）のときは、時間が残っていれば
 *  - 切り替え先のモデルがあればすぐそちらで1回（同じモデルの混雑はすぐには引かないため）
 *  - なければ少し待って同じモデルで1回
 * やり直す（429 の日次上限などは待っても無駄なのでそのまま返す）。
 * state.model は切り替えたらそのまま後の呼び出しにも使う。
 */
async function callOnce(ai: GoogleGenAI, input: AnalyzeInput, state: CallState, deadline: number) {
  try {
    return await callRaw(ai, input, state.model, state.withThinking, deadline);
  } catch (e) {
    if (describeError(e).status !== 503 || deadline - Date.now() < MIN_RETRY_MS) throw e;
    const next = input.fallback === false ? undefined : FALLBACK_MODEL[state.model];
    if (next) state.model = next;
    else await sleep(2000);
    return callRaw(ai, input, state.model, state.withThinking, deadline);
  }
}

interface CallState {
  model: ModelId;
  withThinking: boolean;
}

async function callRaw(ai: GoogleGenAI, input: AnalyzeInput, model: ModelId, withThinking: boolean, deadline: number) {
  return ai.interactions.create({
    model,
    system_instruction: SYSTEM_INSTRUCTION,
    input: [
      { type: 'image', mime_type: 'image/png', data: input.pngBase64 },
      { type: 'text', text: USER_PROMPT },
    ],
    response_format: { type: 'text', mime_type: 'application/json', schema: RESPONSE_SCHEMA as unknown as Record<string, unknown> },
    generation_config: {
      temperature: 0,
      ...(withThinking ? { thinking_level: input.thinkingLevel ?? 'low' } : {}),
    },
    // 画像も結果も Google 側に保存させない（docs/spec.md 4章）
    store: false,
  }, {
    signal: AbortSignal.timeout(Math.max(1000, deadline - Date.now())),
    // SDK の自動リトライ（5xx で最大30秒）は切る。やり直しはここで時間を見ながら行う
    retries: { strategy: 'none' },
  });
}

/**
 * 判定する。JSON が読めない・必須項目が足りないときは1回だけやり直す（docs/spec.md 4章）。
 * それでもだめなら AnalyzeFormatError を投げる（UI は手動モードにする）。
 */
export async function analyzeSticker(input: AnalyzeInput): Promise<AnalyzeOutput> {
  // 画像 + テキストの input は v1beta でしか受け付けない（v1 だと 400）
  const ai = new GoogleGenAI({ apiKey: input.apiKey, apiVersion: 'v1beta' });
  const started = Date.now();
  const deadline = started + (input.timeoutMs ?? 55_000);
  const usage = { input: 0, output: 0, thought: 0 };
  const state: CallState = { model: input.model, withThinking: true };
  let lastError: unknown;
  for (let attempt = 1; attempt <= 2; attempt++) {
    let res;
    try {
      res = await callOnce(ai, input, state, deadline);
    } catch (e) {
      const err = describeError(e);
      // thinking_level 非対応のモデルなら外して同じ回数の中でやり直す
      if (!state.withThinking || !/thinking/i.test(err.message)) throw err;
      state.withThinking = false;
      try {
        res = await callOnce(ai, input, state, deadline);
      } catch (e2) {
        throw describeError(e2);
      }
    }
    usage.input += res.usage?.total_input_tokens ?? 0;
    usage.output += res.usage?.total_output_tokens ?? 0;
    usage.thought += res.usage?.total_thought_tokens ?? 0;
    try {
      const result = normalizeResponse(res.output_text ?? '', input.width, input.height);
      const fallbackFrom = state.model !== input.model ? input.model : undefined;
      return { result, model: state.model, ...(fallbackFrom ? { fallbackFrom } : {}), ms: Date.now() - started, usage, attempts: attempt };
    } catch (e) {
      if (!(e instanceof AnalyzeFormatError)) throw e;
      lastError = e;
      if (deadline - Date.now() < MIN_RETRY_MS) break;
    }
  }
  throw lastError;
}
