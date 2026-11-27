// 書き出し前のチェック（エラーは書き出し不可、警告は書き出し可）
import type { StickerDoc } from '../types';
import { LABEL } from '../types';
import { layoutFor } from './compose';
import { composeInput, getLayers, type DocLayers } from './doc';
import { bboxOf } from './image';
import { countLabel, countUnassigned } from './labels';
import { buildStickerJson } from './sticker';
import { validateSticker } from './schema';

export interface DocCheck {
  errors: string[];
  warnings: string[];
}

export function checkDoc(doc: StickerDoc, layers: DocLayers = getLayers(doc)): DocCheck {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!doc.layoutType) errors.push('判定タイプが選ばれていません');
  if (!bboxOf(layers.character)) errors.push('キャラクターのレイヤーが空です');
  if (!bboxOf(layers.text)) errors.push('テキストのレイヤーが空です');
  if (doc.layoutType === 'C_bubble' && !(layers.bubble && bboxOf(layers.bubble))) errors.push('吹き出しのレイヤーが空です');

  const unassigned = countUnassigned(doc.labels, doc.source);
  if (unassigned > 0) warnings.push(`どのレイヤーにも入っていないピクセルが ${unassigned} 個あります`);
  if (doc.layoutType !== 'C_bubble' && countLabel(doc.labels, doc.source, LABEL.bubble) > 0) {
    warnings.push('吹き出しとして塗った部分は、タイプC以外では書き出されません');
  }
  if (doc.layoutType === 'B_overlap' && !doc.characterOverride) {
    warnings.push('文字に隠れたキャラクターの部分が欠けています（補った画像に差し替えできます）');
  }
  if (!doc.variants[0].content.trim()) warnings.push('読み取った文言（タメ口）が未入力です');
  if (doc.faceBbox && bboxOf(layers.text) && layoutFor(composeInput(doc, layers), 'send').faceOverlap) {
    warnings.push('送信（右）で文字が顔に重なります');
  }

  if (errors.length === 0) {
    for (const e of validateSticker(buildStickerJson(doc, layers))) errors.push(`スキーマ: ${e}`);
  }
  return { errors, warnings };
}
