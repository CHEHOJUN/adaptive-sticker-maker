// 混雑（503）時のモデル切り替え。Gemini SDK は差し替えて、実際には呼ばない
import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: string[] = [];
/** モデルごとの応答: 'ok' か、投げるエラーの HTTP ステータス */
let behavior: Record<string, 'ok' | number> = {};

const okBody = JSON.stringify({
  layout_type: 'A_separated',
  reason: '離れている',
  text: 'おはよう！',
  regions: [
    { role: 'character', box_2d: [300, 100, 900, 600] },
    { role: 'text', box_2d: [50, 100, 200, 600] },
  ],
  face_box_2d: [400, 200, 600, 400],
  facing: 'right',
  suggestions: { polite: 'おはようございます！', one: 'おはよ〜！', group: 'みんなおはよう！' },
});

vi.mock('@google/genai', () => ({
  GoogleGenAI: class {
    interactions = {
      create: async (req: { model: string }) => {
        calls.push(req.model);
        const b = behavior[req.model] ?? 'ok';
        if (b !== 'ok') throw Object.assign(new Error('api error'), { status: b, body: { error: { message: `status ${b}` } } });
        return { output_text: okBody, usage: { total_input_tokens: 10, total_output_tokens: 5, total_thought_tokens: 0 } };
      },
    };
  },
}));

const { analyzeSticker } = await import('../src/lib/gemini/analyze');
const input = { apiKey: 'k', model: 'gemini-4-hydrogen' as const, pngBase64: 'x', width: 370, height: 320 };

beforeEach(() => {
  calls.length = 0;
  behavior = {};
});

describe('混雑（503）のときのモデル切り替え', () => {
  it('hydrogen が 503 なら flash-lite に切り替えて答える', async () => {
    behavior = { 'gemini-4-hydrogen': 503 };
    const out = await analyzeSticker(input);
    expect(calls).toEqual(['gemini-4-hydrogen', 'gemini-3.5-flash-lite']);
    expect(out.model).toBe('gemini-3.5-flash-lite');
    expect(out.fallbackFrom).toBe('gemini-4-hydrogen');
    expect(out.result.text).toBe('おはよう！');
    expect(out.usage.input).toBe(10);
  });

  it('混雑していなければ切り替えない', async () => {
    const out = await analyzeSticker(input);
    expect(calls).toEqual(['gemini-4-hydrogen']);
    expect(out.model).toBe('gemini-4-hydrogen');
    expect(out.fallbackFrom).toBeUndefined();
  });

  it('429（上限）や 400 では切り替えない', async () => {
    behavior = { 'gemini-4-hydrogen': 429 };
    await expect(analyzeSticker(input)).rejects.toThrow(/429/);
    expect(calls).toEqual(['gemini-4-hydrogen']);
  });

  it('切り替え先も 503 ならエラー（それ以上は呼ばない）', async () => {
    behavior = { 'gemini-4-hydrogen': 503, 'gemini-3.5-flash-lite': 503 };
    await expect(analyzeSticker(input)).rejects.toThrow(/503/);
    expect(calls).toEqual(['gemini-4-hydrogen', 'gemini-3.5-flash-lite']);
  });

  it('fallback: false（モデル比較の評価）なら同じモデルで待ってやり直す', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    behavior = { 'gemini-4-hydrogen': 503 };
    const p = analyzeSticker({ ...input, fallback: false });
    const settled = expect(p).rejects.toThrow(/503/);
    await vi.advanceTimersByTimeAsync(2500);
    await settled;
    vi.useRealTimers();
    expect(calls).toEqual(['gemini-4-hydrogen', 'gemini-4-hydrogen']);
  });
});
