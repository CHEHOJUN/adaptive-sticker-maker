import { describe, expect, it } from 'vitest';
import { composeSticker, isCharacterFlipped, layoutFor, needsOutline, type ComposeInput } from '../src/lib/compose';
import { bboxOf, createImage, flipH, mirrorBox } from '../src/lib/image';
import { extractLayer } from '../src/lib/labels';
import { imageFromRows, randomImage, rng } from './helpers';

function input(over: Partial<ComposeInput> & Pick<ComposeInput, 'character' | 'text'>): ComposeInput {
  return {
    width: over.character.width, height: over.character.height, bubble: null,
    facing: 'right', flipCharacter: true, flipBubble: true, textPlacement: 'mirror_position', faceBbox: null,
    ...over,
  };
}

describe('反転', () => {
  it('反転公式 x\' = W - x - w と、画素の反転が一致する', () => {
    const img = imageFromRows(['......', '.YY...', '.YYY..']);
    const b = bboxOf(img)!;
    expect(bboxOf(flipH(img))).toEqual(mirrorBox(b, 6));
    expect(mirrorBox([1, 1, 3, 2], 6)).toEqual([2, 1, 3, 2]);
  });

  it('相手のほうを向く: 右向きは送信で反転、左向きは受信で反転', () => {
    expect(isCharacterFlipped('right', true, 'recv')).toBe(false);
    expect(isCharacterFlipped('right', true, 'send')).toBe(true);
    expect(isCharacterFlipped('left', true, 'recv')).toBe(true);
    expect(isCharacterFlipped('left', true, 'send')).toBe(false);
    expect(isCharacterFlipped('right', false, 'send')).toBe(false);
  });
});

describe('合成', () => {
  it('受信（反転なし）では、レイヤーを重ねると元画像に戻る', () => {
    const src = randomImage(37, 32, 7);
    const r = rng(3);
    const labels = new Uint8Array(37 * 32).map(() => 1 + Math.floor(r() * 3));
    const res = composeSticker(input({
      character: extractLayer(src, labels, 1), bubble: extractLayer(src, labels, 2), text: extractLayer(src, labels, 3),
    }), 'recv');
    // アルファ 0 のピクセルの色は意味がないので 0 にそろえて比べる
    const expected = Array.from(src.data);
    for (let i = 0; i < expected.length; i += 4) if (expected[i + 3] === 0) expected.fill(0, i, i + 3);
    expect(Array.from(res.image.data)).toEqual(expected);
  });

  it('送信では文字は反転せず、位置だけ左右対称に動く', () => {
    const text = imageFromRows(['BW....', '......']);
    const character = imageFromRows(['......', '...YY.']);
    const res = composeSticker(input({ character, text }), 'send');
    expect(res.characterFlipped).toBe(true);
    expect(res.textBox).toEqual([4, 0, 2, 1]);
    // 文字の並び（茶 → 白）はそのまま
    const px = (x: number, y: number) => Array.from(res.image.data.slice((y * 6 + x) * 4, (y * 6 + x) * 4 + 4));
    expect(px(4, 0)).toEqual([0x4a, 0x34, 0x26, 255]);
    expect(px(5, 0)).toEqual([255, 255, 255, 255]);
    // キャラクターは反転
    expect(bboxOf(flipH(character))).toEqual([1, 1, 2, 1]);
    expect(px(1, 1)[3]).toBe(255);
  });

  it('fixed なら文字は動かない', () => {
    const text = imageFromRows(['BW....']);
    const character = imageFromRows(['...YY.']);
    expect(layoutFor(input({ character, text, textPlacement: 'fixed' }), 'send').textBox).toEqual([0, 0, 2, 1]);
  });

  it('吹き出しはキャラクターと一緒に反転', () => {
    const character = imageFromRows(['Y.....']);
    const bubble = imageFromRows(['.W....']);
    const text = createImage(6, 1);
    const res = composeSticker(input({ character, text, bubble }), 'send');
    expect(res.bubbleFlipped).toBe(true);
    expect(res.image.data[4 * 4 + 3]).toBe(255); // 吹き出し x=1 → 4
  });

  it('反転後に文字が顔と重なると警告', () => {
    const character = createImage(10, 4);
    const text = imageFromRows(['BB........', '..........', '..........', '..........']);
    // 顔は右端。送信で反転すると左端 [0..2]、文字は右端 [8..9] に動く → 重ならない
    expect(layoutFor(input({ character, text, faceBbox: [8, 0, 2, 2] }), 'send').faceOverlap).toBe(false);
    // 顔が左端だと、反転後は右端 → 文字と重なる
    expect(layoutFor(input({ character, text, faceBbox: [0, 0, 2, 2] }), 'send').faceOverlap).toBe(true);
  });

  it('ダークでは文字とキャラクターの周りに白フチ', () => {
    const character = createImage(7, 7);
    const text = imageFromRows(['.......', '.......', '.......', '...B...', '.......', '.......', '.......']);
    const res = composeSticker(input({ character, text }), 'recv', 2);
    const a = (x: number, y: number) => res.image.data[(y * 7 + x) * 4 + 3];
    expect(a(3, 1)).toBe(255);
    expect(a(3, 0)).toBe(0);
    expect(Array.from(res.image.data.slice((3 * 7 + 3) * 4, (3 * 7 + 3) * 4 + 3))).toEqual([0x4a, 0x34, 0x26]);
  });

  it('暗い背景だけフチが必要', () => {
    expect(needsOutline('#1C1F24')).toBe(true);
    expect(needsOutline('#CBD2DE')).toBe(false);
  });
});
