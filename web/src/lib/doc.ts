import type { PhraseVariant, RGBAImage, StickerDoc, VariantKey } from '../types';
import { LABEL } from '../types';
import type { ComposeInput } from './compose';
import { extractLayer, fillEnclosedByLabel } from './labels';

export const VARIANT_DEFS: Array<Pick<PhraseVariant, 'key' | 'when'>> = [
  { key: 'casual', when: { tone: 'casual' } },
  { key: 'polite', when: { tone: 'polite' } },
  { key: 'one', when: { audience: 'one' } },
  { key: 'group', when: { audience: 'group' } },
];

export const VARIANT_LABEL: Record<VariantKey, string> = {
  casual: 'タメ口',
  polite: '敬語',
  one: '1対1',
  group: 'グループ',
};

export function createDoc(id: string, source: RGBAImage, sourceBytes: Blob): StickerDoc {
  return {
    id,
    source,
    sourceBytes,
    layoutType: null,
    labels: new Uint8Array(source.width * source.height),
    rev: 0,
    facing: 'right',
    flipCharacter: true,
    flipBubble: true,
    textPlacement: 'mirror_position',
    faceBbox: null,
    characterOverride: null,
    variants: VARIANT_DEFS.map((v) => ({ ...v, content: '', image: null })),
    autoOutline: true,
    outlinePx: 3,
    analysis: null,
  };
}

export interface DocLayers {
  character: RGBAImage;
  bubble: RGBAImage | null;
  text: RGBAImage;
}

/** 書き出し・プレビュー用のレイヤー画像。bubble は C タイプのときだけ */
export function getLayers(doc: StickerDoc): DocLayers {
  return {
    character: doc.characterOverride ?? extractLayer(doc.source, doc.labels, LABEL.character),
    bubble: doc.layoutType === 'C_bubble'
      ? fillEnclosedByLabel(extractLayer(doc.source, doc.labels, LABEL.bubble), doc.labels, LABEL.bubble)
      : null,
    text: extractLayer(doc.source, doc.labels, LABEL.text),
  };
}

export function composeInput(doc: StickerDoc, layers: DocLayers, text: RGBAImage = layers.text): ComposeInput {
  return {
    width: doc.source.width,
    height: doc.source.height,
    character: layers.character,
    bubble: layers.bubble,
    text,
    facing: doc.facing,
    flipCharacter: doc.flipCharacter,
    flipBubble: doc.flipBubble,
    textPlacement: doc.textPlacement,
    faceBbox: doc.faceBbox,
  };
}

/** 書き出し時の文字画像ファイル名 */
export function variantFileName(key: VariantKey): string {
  return key === 'casual' ? 'text.png' : `text_${key}.png`;
}
