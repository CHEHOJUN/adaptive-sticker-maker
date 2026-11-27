// 環境別プレビューの合成（受信／送信／ダーク）
import type { BBox, RGBAImage } from '../types';
import { bboxOf, createImage, drawOver, flipH, intersects, mirrorBox, outlineImage, translate } from './image';

export type Side = 'recv' | 'send';

export interface ComposeInput {
  width: number;
  height: number;
  character: RGBAImage;
  bubble: RGBAImage | null;
  text: RGBAImage;
  facing: 'left' | 'right';
  flipCharacter: boolean;
  flipBubble: boolean;
  textPlacement: 'mirror_position' | 'fixed';
  faceBbox: BBox | null;
}

export interface Layout {
  characterFlipped: boolean;
  bubbleFlipped: boolean;
  /** 文字を動かす量（反転はしない） */
  textDx: number;
  textBox: BBox | null;
  faceBox: BBox | null;
  faceOverlap: boolean;
}

/**
 * キャラクターは「相手のほう」を向くように反転する。
 * 元が右向きなら送信（右側に表示）で反転、左向きなら受信（左側）で反転。
 */
export function isCharacterFlipped(facing: 'left' | 'right', enabled: boolean, side: Side): boolean {
  if (!enabled) return false;
  return side === 'send' ? facing === 'right' : facing === 'left';
}

export function layoutFor(input: ComposeInput, side: Side): Layout {
  const W = input.width;
  const characterFlipped = isCharacterFlipped(input.facing, input.flipCharacter, side);
  const bubbleFlipped = characterFlipped && input.flipBubble;
  const tb = bboxOf(input.text);
  let textDx = 0;
  if (tb && characterFlipped && input.textPlacement === 'mirror_position') textDx = mirrorBox(tb, W)[0] - tb[0];
  const textBox: BBox | null = tb ? [tb[0] + textDx, tb[1], tb[2], tb[3]] : null;
  const faceBox = input.faceBbox ? (characterFlipped ? mirrorBox(input.faceBbox, W) : input.faceBbox) : null;
  const faceOverlap = !!(textBox && faceBox && intersects(textBox, faceBox));
  return { characterFlipped, bubbleFlipped, textDx, textBox, faceBox, faceOverlap };
}

export interface ComposeResult extends Layout {
  image: RGBAImage;
}

/**
 * 重ね順: character → bubble → text（後ろ → 前）。
 * outlinePx > 0（ダーク背景）なら character と text のアルファを膨らませた白フチを下に敷く。
 * text 画像は絶対に反転しない（位置だけ動かす）。
 */
export function composeSticker(input: ComposeInput, side: Side, outlinePx = 0): ComposeResult {
  const lay = layoutFor(input, side);
  const character = lay.characterFlipped ? flipH(input.character) : input.character;
  const bubble = input.bubble ? (lay.bubbleFlipped ? flipH(input.bubble) : input.bubble) : null;
  const text = lay.textDx ? translate(input.text, lay.textDx, 0) : input.text;

  const out = createImage(input.width, input.height);
  if (outlinePx > 0) drawOver(out, outlineImage(character, outlinePx));
  drawOver(out, character);
  if (bubble) drawOver(out, bubble);
  if (outlinePx > 0) drawOver(out, outlineImage(text, outlinePx));
  drawOver(out, text);
  return { ...lay, image: out };
}

/** 背景色が暗い（相対輝度が基準以下）ならフチ取りが必要 */
export function needsOutline(bgHex: string, threshold = 0.4): boolean {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(bgHex);
  if (!m) return false;
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const [r, g, b] = [1, 2, 3].map((k) => lin(parseInt(m[k], 16)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < threshold;
}
