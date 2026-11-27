import { describe, expect, it } from 'vitest';
import {
  countUnassigned, extractLayer, fillEnclosedByLabel, fillRemaining, growLabel, magicWand, paintDisk, paintRect, paintStroke, shrinkLabel,
} from '../src/lib/labels';
import { bboxOf } from '../src/lib/image';
import { imageFromRows, labelsToRows } from './helpers';

describe('ブラシ・矩形', () => {
  it('ブラシは不透明ピクセルだけ塗り、消しゴムは透明でも消す', () => {
    const img = imageFromRows(['YYY..', 'YYY..', 'YYY..']);
    const labels = new Uint8Array(15);
    paintDisk(labels, img, 2, 1, 1.5, 1);
    // 半径 1.5: (0,1) は距離 2 で外、(3,*) は透明なので塗らない
    expect(labelsToRows(labels, 5)).toEqual(['01100', '01100', '01100']);
    paintDisk(labels, img, 2, 1, 0, 0);
    expect(labels[1 * 5 + 2]).toBe(0);
  });

  it('ストロークは途切れない', () => {
    const img = imageFromRows(['YYYYYYYYYY']);
    const labels = new Uint8Array(10);
    paintStroke(labels, img, 0, 0, 9, 0, 0.5, 3);
    expect(labelsToRows(labels, 10)).toEqual(['3333333333']);
  });

  it('矩形は範囲内の不透明ピクセルだけ', () => {
    const img = imageFromRows(['Y.Y', 'YYY']);
    const labels = new Uint8Array(6);
    paintRect(labels, img, [0, 0, 3, 1], 2);
    expect(labelsToRows(labels, 3)).toEqual(['202', '000']);
  });
});

describe('自動選択', () => {
  const img = imageFromRows(['BB.BB', 'BW.WB', 'BB.BB']);
  it('つながっている同じ色だけ', () => {
    const labels = new Uint8Array(15);
    expect(magicWand(labels, img, 0, 0, 10, true, 3)).toBe(5);
    expect(labelsToRows(labels, 5)).toEqual(['33000', '30000', '33000']);
  });
  it('つながっていなくても同じ色すべて', () => {
    const labels = new Uint8Array(15);
    expect(magicWand(labels, img, 0, 0, 10, false, 3)).toBe(10);
  });
  it('透明をクリックしたら何もしない', () => {
    const labels = new Uint8Array(15);
    expect(magicWand(labels, img, 2, 0, 255, true, 3)).toBe(0);
  });
});

describe('広げる・狭める・残り', () => {
  it('広げると隣のレイヤーより優先され、透明には広がらない', () => {
    const img = imageFromRows(['YYYYY', 'YYYYY', 'YYYY.']);
    const labels = new Uint8Array(15).fill(1);
    labels[1 * 5 + 2] = 3;
    growLabel(labels, img, 3, 1);
    expect(labelsToRows(labels, 5)).toEqual(['11311', '13331', '11311']);
    shrinkLabel(labels, img, 3, 1);
    expect(labelsToRows(labels, 5)).toEqual(['11011', '10301', '11011']);
  });

  it('残りをキャラクターに → 未割り当て 0', () => {
    const img = imageFromRows(['YY.', 'BB.']);
    const labels = new Uint8Array(6);
    labels[0] = 3;
    expect(countUnassigned(labels, img)).toBe(3);
    expect(fillRemaining(labels, img, 1)).toBe(3);
    expect(countUnassigned(labels, img)).toBe(0);
    expect(labelsToRows(labels, 3)).toEqual(['310', '110']);
  });
});

describe('吹き出しの穴埋め', () => {
  const rows = ['BBBBBBB.', 'BWWWWWB.', 'BWWBWWB.', 'BWWWWWB.', 'BBBBBBB.'];
  const W = 8;
  const at = (x: number, y: number) => y * W + x;

  it('吹き出しに囲まれた文字の下を地の色（白）で塗り、外側は塗らない', () => {
    const img = imageFromRows(rows);
    const labels = new Uint8Array(W * 5).fill(2);
    labels[at(3, 2)] = 3; // 文字
    for (let y = 0; y < 5; y++) labels[at(7, y)] = 0;
    const filled = fillEnclosedByLabel(extractLayer(img, labels, 2), labels, 2);
    expect(Array.from(filled.data.slice(at(3, 2) * 4, at(3, 2) * 4 + 4))).toEqual([255, 255, 255, 255]);
    expect(filled.data[at(7, 0) * 4 + 3]).toBe(0);
  });

  it('文字が外までつながっていれば（閉じていなければ）塗らない', () => {
    const img = imageFromRows(rows);
    const labels = new Uint8Array(W * 5).fill(2);
    for (let y = 2; y < 5; y++) labels[at(3, y)] = 3;
    for (let y = 0; y < 5; y++) labels[at(7, y)] = 0;
    expect(fillEnclosedByLabel(extractLayer(img, labels, 2), labels, 2).data[at(3, 2) * 4 + 3]).toBe(0);
  });
});

describe('レイヤー画像', () => {
  it('取り出したレイヤーはスタンプと同じサイズで、bbox はそのピクセルだけ', () => {
    const img = imageFromRows(['YYY', 'YBB', 'YYY']);
    const labels = new Uint8Array(9).fill(1);
    labels[4] = 3; labels[5] = 3;
    const text = extractLayer(img, labels, 3);
    expect([text.width, text.height]).toEqual([3, 3]);
    expect(bboxOf(text)).toEqual([1, 1, 2, 1]);
  });
});
