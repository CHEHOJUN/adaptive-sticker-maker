export type Role = 'character' | 'bubble' | 'text';

/** ラベルマップの値（0 = どのレイヤーにも入っていない） */
export const LABEL = { character: 1, bubble: 2, text: 3 } as const satisfies Record<Role, number>;

export type LayoutType = 'A_separated' | 'B_overlap' | 'C_bubble';

/** [x, y, w, h] */
export type BBox = [number, number, number, number];

/** 非プリマルチプライの RGBA 画像 */
export interface RGBAImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export type Tone = 'casual' | 'polite';
export type Audience = 'one' | 'group';
export type VariantKey = 'casual' | 'polite' | 'one' | 'group';

export interface PhraseVariant {
  key: VariantKey;
  when: { tone?: Tone; audience?: Audience };
  content: string;
  /** 作者がアップロードした文字画像（スタンプと同じサイズ）。casual は元のテキストレイヤーを使うので常に null */
  image: RGBAImage | null;
}

export interface StickerDoc {
  id: string;
  source: RGBAImage;
  /** 元の PNG のバイト列（fallback.png にそのまま使う） */
  sourceBytes: Blob;
  layoutType: LayoutType | null;
  /** 1ピクセルごとのレイヤー番号。破壊的に更新し、rev を上げて再描画する */
  labels: Uint8Array;
  rev: number;
  facing: 'left' | 'right';
  flipCharacter: boolean;
  flipBubble: boolean;
  textPlacement: 'mirror_position' | 'fixed';
  faceBbox: BBox | null;
  /** B タイプで、文字に隠れた部分を作者が補ったキャラクター画像 */
  characterOverride: RGBAImage | null;
  variants: PhraseVariant[];
  autoOutline: boolean;
  outlinePx: number;
}
