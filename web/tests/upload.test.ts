import { describe, expect, it } from 'vitest';
import { idFromPath, sanitizeId, shouldSkip, uniqueId } from '../src/lib/upload';

describe('アップロード', () => {
  it('input.png はフォルダ名を ID にする', () => {
    expect(idFromPath('samples/A_separated/01_ohayou/input.png')).toBe('01_ohayou');
    expect(idFromPath('まめた_02.png')).toBe('まめた_02');
    expect(idFromPath('input.png')).toBe('input');
  });
  it('PNG 以外と gt/ の中は読まない', () => {
    expect(shouldSkip('samples/B_overlap/04_gomenne/gt/text.png')).toBe(true);
    expect(shouldSkip('a/readme.txt')).toBe(true);
    expect(shouldSkip('samples/B_overlap/04_gomenne/input.png')).toBe(false);
  });
  it('ID の重複と使えない文字', () => {
    expect(uniqueId('a', new Set(['a', 'a_2']))).toBe('a_3');
    expect(sanitizeId(' a/b c ')).toBe('a_b_c');
  });
});
