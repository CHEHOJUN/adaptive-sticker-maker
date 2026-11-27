import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkDoc } from '../src/lib/checks';
import { createDoc, getLayers } from '../src/lib/doc';
import { buildStickerJson } from '../src/lib/sticker';
import { validateSticker } from '../src/lib/schema';
import type { LayoutType } from '../src/types';
import { imageFromRows } from './helpers';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

function makeDoc(type: LayoutType) {
  const img = imageFromRows(['BBWW..', 'YYYY..', 'YYYY..']);
  const doc = createDoc('t1', img, new Blob());
  doc.layoutType = type;
  doc.labels.set([3, 3, type === 'C_bubble' ? 2 : 1, type === 'C_bubble' ? 2 : 1, 0, 0, 1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 0, 0]);
  doc.variants[0].content = 'ありがとう！';
  doc.variants[1].content = 'ありがとうございます！';
  return doc;
}

describe('sticker.json', () => {
  it.each(['A_separated', 'B_overlap', 'C_bubble'] as const)('%s はスキーマを通る', (type) => {
    const doc = makeDoc(type);
    const json = buildStickerJson(doc, getLayers(doc));
    expect(validateSticker(json)).toEqual([]);
    expect(json.fallback).toBe('fallback.png');
    expect(json.inpainting_required).toBe(type === 'B_overlap');
    const roles = (json.layers as Array<{ role: string }>).map((l) => l.role);
    expect(roles).toEqual(type === 'C_bubble' ? ['character', 'bubble', 'text'] : ['character', 'text']);
    expect(checkDoc(doc).errors).toEqual([]);
  });

  it('text は反転しない・文言は入力したものだけ', () => {
    const doc = makeDoc('A_separated');
    const json = buildStickerJson(doc, getLayers(doc));
    const text = (json.layers as Array<Record<string, unknown>>).find((l) => l.role === 'text')!;
    expect(text.flip).toBe('never');
    expect(text.orientation).toBe('upright');
    expect(text.variants).toEqual([
      { when: { tone: 'casual' }, content: 'ありがとう！', src: 'text.png', origin: 'original' },
      { when: { tone: 'polite' }, content: 'ありがとうございます！', src: null, note: expect.any(String) },
    ]);
  });

  it('判定タイプ未選択・テキスト空はエラー', () => {
    const doc = makeDoc('A_separated');
    doc.layoutType = null;
    doc.labels.fill(1);
    const { errors } = checkDoc(doc);
    expect(errors).toContain('判定タイプが選ばれていません');
    expect(errors).toContain('テキストのレイヤーが空です');
  });

  it('サイズ超過はスキーマで弾く', () => {
    const doc = makeDoc('A_separated');
    const json = { ...buildStickerJson(doc, getLayers(doc)), size: { w: 400, h: 320 } };
    expect(validateSticker(json).length).toBeGreaterThan(0);
  });

  it('samples の正解 sticker.json 9件もスキーマを通る', () => {
    const index = JSON.parse(readFileSync(`${ROOT}samples/index.json`, 'utf8')) as Array<{ path: string }>;
    expect(index).toHaveLength(9);
    for (const s of index) {
      const json = JSON.parse(readFileSync(`${ROOT}${s.path}/gt/sticker.json`, 'utf8'));
      expect(validateSticker(json), s.path).toEqual([]);
    }
  });
});
