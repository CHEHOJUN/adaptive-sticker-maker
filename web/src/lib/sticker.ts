// sticker.json を組み立てる（docs/sticker.schema.json v0.1）
import type { StickerDoc } from '../types';
import { bboxOf } from './image';
import type { DocLayers } from './doc';
import { variantFileName } from './doc';

export const FALLBACK_FILE = 'fallback.png';

export function buildStickerJson(doc: StickerDoc, layers: DocLayers): Record<string, unknown> {
  const layerList: Record<string, unknown>[] = [];

  const character: Record<string, unknown> = {
    id: 'character',
    role: 'character',
    src: 'character.png',
    flip: doc.flipCharacter ? 'auto' : 'never',
    facing: doc.facing,
  };
  const cb = bboxOf(layers.character);
  if (cb) character.bbox = cb;
  if (doc.faceBbox) character.face_bbox = doc.faceBbox;
  layerList.push(character);

  if (layers.bubble) {
    const bb = bboxOf(layers.bubble);
    if (bb) {
      layerList.push({
        id: 'bubble',
        role: 'bubble',
        src: 'bubble.png',
        flip: doc.flipBubble ? 'follow_character' : 'never',
        bbox: bb,
      });
    }
  }

  const variants = doc.variants
    .filter((v) => v.key === 'casual' || v.content.trim() !== '' || v.image)
    .map((v) => {
      const out: Record<string, unknown> = { when: v.when, content: v.content.trim() };
      if (v.key === 'casual') {
        out.src = variantFileName('casual');
        out.origin = 'original';
      } else if (v.image) {
        out.src = variantFileName(v.key);
        out.origin = 'artist';
        const vb = bboxOf(v.image);
        if (vb) out.bbox = vb;
      } else {
        out.src = null;
        out.note = '文字画像は未作成（作者が描くか、AI生成の候補を採用する想定）';
      }
      return out;
    });

  const text: Record<string, unknown> = {
    id: 'text',
    role: 'text',
    src: 'text.png',
    flip: 'never',
    orientation: 'upright',
    placement: doc.textPlacement,
  };
  const tb = bboxOf(layers.text);
  if (tb) text.bbox = tb;
  text.variants = variants;
  layerList.push(text);

  return {
    version: '0.1',
    id: doc.id,
    size: { w: doc.source.width, h: doc.source.height },
    layout_type: doc.layoutType,
    layers: layerList,
    contrast: { auto_outline: doc.autoOutline, outline_px: doc.outlinePx },
    fallback: FALLBACK_FILE,
    inpainting_required: doc.layoutType === 'B_overlap' && !doc.characterOverride,
  };
}
