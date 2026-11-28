// AI の判定を作者の作業に反映する。作者が入力・変更したものは上書きしない（AI は提案だけ）
import type { AnalyzeResult, StickerDoc } from '../../types';
import { LABEL } from '../../types';
import { fillRemaining, paintRect } from '../labels';

/** 空いている項目だけ AI の候補で埋める */
export function applyAnalysis(doc: StickerDoc, r: AnalyzeResult): Partial<StickerDoc> {
  const untouched = doc.layoutType === null;
  const suggestion: Record<string, string> = {
    casual: r.text,
    polite: r.suggestions.polite,
    one: r.suggestions.one,
    group: r.suggestions.group,
  };
  return {
    layoutType: doc.layoutType ?? r.layoutType,
    facing: untouched ? r.facing : doc.facing,
    faceBbox: doc.faceBbox ?? r.faceBbox,
    variants: doc.variants.map((v) => (v.content.trim() ? v : { ...v, content: suggestion[v.key] ?? '' })),
  };
}

/** その文言欄が AI の候補のままか（「AI候補」の印を出すため） */
export function isAiSuggestion(doc: StickerDoc, key: string): boolean {
  const r = doc.analysis?.result;
  if (!r) return false;
  const s = key === 'casual' ? r.text : r.suggestions[key as keyof AnalyzeResult['suggestions']];
  const v = doc.variants.find((x) => x.key === key);
  return !!s && !!v && v.content === s;
}

/**
 * AI の範囲（ボックス）でレイヤーを下塗りする。
 * キャラ → 吹き出し → 文字 の順に塗り（後ろが優先）、残りはキャラクターに。M3 で正確なマスクに置き換える。
 */
export function prefillFromRegions(doc: StickerDoc, r: AnalyzeResult): void {
  doc.labels.fill(0);
  for (const role of ['character', 'bubble', 'text'] as const) {
    if (role === 'bubble' && r.layoutType !== 'C_bubble') continue;
    const reg = r.regions.find((x) => x.role === role);
    if (reg) paintRect(doc.labels, doc.source, reg.bbox, LABEL[role]);
  }
  fillRemaining(doc.labels, doc.source, LABEL.character);
}
