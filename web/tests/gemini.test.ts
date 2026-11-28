import { describe, expect, it } from 'vitest';
import { applyAnalysis, isAiSuggestion, prefillFromRegions } from '../src/lib/gemini/apply';
import { handleAnalyzeRequest } from '../src/lib/gemini/handler';
import { AnalyzeFormatError, box2dToBBox, normalizeResponse, pngSize, samePhrase } from '../src/lib/gemini/normalize';
import { createDoc } from '../src/lib/doc';
import { RESPONSE_SCHEMA } from '../src/lib/gemini/prompt';
import type { AnalyzeResult } from '../src/types';
import { imageFromRows } from './helpers';

const ok = {
  layout_type: 'C_bubble',
  reason: '文字が吹き出しの中にあるため',
  text: 'すき！',
  regions: [
    { role: 'character', box_2d: [384, 81, 963, 495] },
    { role: 'bubble', box_2d: [84, 505, 541, 981] },
    { role: 'text', box_2d: [159, 554, 313, 878] },
  ],
  face_box_2d: [600, 200, 800, 400],
  facing: 'right',
  suggestions: { polite: '大好きです！', one: 'すきだよ！', group: 'みんなすき！' },
};

describe('box_2d → [x, y, w, h]', () => {
  it('[ymin, xmin, ymax, xmax] 0〜1000 をピクセルに', () => {
    expect(box2dToBBox([0, 0, 1000, 1000], 370, 320)).toEqual([0, 0, 370, 320]);
    expect(box2dToBBox([500, 250, 750, 500], 400, 200)).toEqual([100, 100, 100, 50]);
  });
  it('逆順は入れ替え、範囲外は切り詰め、壊れていれば null', () => {
    expect(box2dToBBox([750, 500, 500, 250], 400, 200)).toEqual([100, 100, 100, 50]);
    expect(box2dToBBox([-10, -10, 2000, 2000], 370, 320)).toEqual([0, 0, 370, 320]);
    expect(box2dToBBox([1, 2, 3], 370, 320)).toBeNull();
    expect(box2dToBBox([10, 10, 10, 10], 370, 320)).toBeNull();
  });
});

describe('応答の正規化', () => {
  it('正しい応答をスタンプ座標に変換', () => {
    const r = normalizeResponse(JSON.stringify(ok), 370, 320);
    expect(r.layoutType).toBe('C_bubble');
    expect(r.text).toBe('すき！');
    expect(r.regions.map((x) => x.role)).toEqual(['character', 'bubble', 'text']);
    expect(r.regions[2].bbox).toEqual([204, 50, 121, 51]);
    expect(r.suggestions.polite).toBe('大好きです！');
  });
  it('```json で囲まれていても読める', () => {
    expect(normalizeResponse('```json\n' + JSON.stringify(ok) + '\n```', 370, 320).text).toBe('すき！');
  });
  it('壊れた応答は AnalyzeFormatError（UI は再試行 → 手動モード）', () => {
    expect(() => normalizeResponse('not json', 370, 320)).toThrow(AnalyzeFormatError);
    expect(() => normalizeResponse(JSON.stringify({ ...ok, layout_type: 'D' }), 370, 320)).toThrow(AnalyzeFormatError);
    expect(() => normalizeResponse(JSON.stringify({ ...ok, text: '' }), 370, 320)).toThrow(AnalyzeFormatError);
    expect(() => normalizeResponse(JSON.stringify({ ...ok, regions: [] }), 370, 320)).toThrow(AnalyzeFormatError);
  });
  it('文言の比較は全角・半角の違いを無視', () => {
    expect(samePhrase('えっ!?', 'えっ！？')).toBe(true);
    expect(samePhrase('ごめんね...', 'ごめんね…')).toBe(true);
    expect(samePhrase('すき', 'すき！')).toBe(false);
  });
  it('スキーマの必須項目と正規化が一致', () => {
    expect(RESPONSE_SCHEMA.required).toContain('suggestions');
  });
  it('PNG ヘッダから幅・高さ', () => {
    const b = new Uint8Array(24);
    b.set([0x89, 0x50, 0x4e, 0x47], 0);
    new DataView(b.buffer).setUint32(16, 370);
    new DataView(b.buffer).setUint32(20, 320);
    expect(pngSize(b)).toEqual({ width: 370, height: 320 });
    expect(() => pngSize(new Uint8Array(24))).toThrow();
  });
});

describe('提案の反映（作者の入力は上書きしない）', () => {
  const result: AnalyzeResult = normalizeResponse(JSON.stringify(ok), 6, 3);
  const make = () => createDoc('d', imageFromRows(['YYYBBB', 'YYYWWW', 'YYYBBB']), new Blob());

  it('空の項目だけ埋める', () => {
    const doc = make();
    doc.variants[1].content = '作者の敬語';
    doc.faceBbox = [0, 0, 1, 1];
    const p = applyAnalysis(doc, result);
    expect(p.layoutType).toBe('C_bubble');
    expect(p.faceBbox).toEqual([0, 0, 1, 1]);
    expect(p.variants!.map((v) => v.content)).toEqual(['すき！', '作者の敬語', 'すきだよ！', 'みんなすき！']);
  });

  it('作者がタイプを選んでいれば変えない', () => {
    const doc = make();
    doc.layoutType = 'A_separated';
    doc.facing = 'left';
    const p = applyAnalysis(doc, { ...result, facing: 'right' });
    expect(p.layoutType).toBe('A_separated');
    expect(p.facing).toBe('left');
  });

  it('AI候補の印は、候補のままのときだけ', () => {
    const doc = { ...make(), analysis: { status: 'done' as const, result } };
    const filled = { ...doc, ...applyAnalysis(doc, result) };
    expect(isAiSuggestion(filled, 'polite')).toBe(true);
    filled.variants[1] = { ...filled.variants[1], content: '書き換えた' };
    expect(isAiSuggestion(filled, 'polite')).toBe(false);
  });

  it('範囲で下塗り: 文字が優先、残りはキャラ', () => {
    const doc = make();
    prefillFromRegions(doc, {
      ...result,
      layoutType: 'A_separated',
      regions: [{ role: 'character', bbox: [0, 0, 6, 3] }, { role: 'text', bbox: [3, 0, 3, 3] }],
    });
    expect(Array.from(doc.labels)).toEqual([1, 1, 1, 3, 3, 3, 1, 1, 1, 3, 3, 3, 1, 1, 1, 3, 3, 3]);
  });
});

describe('/api/analyze の入口チェック（Gemini は呼ばない）', () => {
  const post = (body: unknown, headers: Record<string, string> = {}) =>
    new Request('http://x/api/analyze', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

  it('キー未設定は 501', async () => {
    const r = await handleAnalyzeRequest(post({ image: 'x' }), {});
    expect(r.status).toBe(501);
    expect((await r.json()).code).toBe('no_server_key');
  });
  it('POST 以外は 405、トークン違いは 401', async () => {
    expect((await handleAnalyzeRequest(new Request('http://x/api/analyze'), { GEMINI_API_KEY: 'k' })).status).toBe(405);
    expect((await handleAnalyzeRequest(post({ image: 'x' }), { GEMINI_API_KEY: 'k', ACCESS_TOKEN: 't' })).status).toBe(401);
  });
  it('PNG でない・大きすぎる・知らないモデルは 400', async () => {
    const env = { GEMINI_API_KEY: 'k' };
    expect((await handleAnalyzeRequest(post({ image: btoa('hello world, not a png at all') }), env)).status).toBe(400);
    expect((await handleAnalyzeRequest(post({ image: 'A'.repeat(3_000_000) }), env)).status).toBe(400);
    expect((await handleAnalyzeRequest(post({ image: 'x', model: 'gpt' }), env)).status).toBe(400);
    const big = new Uint8Array(24);
    big.set([0x89, 0x50, 0x4e, 0x47], 0);
    new DataView(big.buffer).setUint32(16, 800);
    new DataView(big.buffer).setUint32(20, 600);
    expect((await handleAnalyzeRequest(post({ image: btoa(String.fromCharCode(...big)) }), env)).status).toBe(400);
  });
});
