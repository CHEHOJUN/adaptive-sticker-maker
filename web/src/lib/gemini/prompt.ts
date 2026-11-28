// Gemini への指示と応答の JSON スキーマ（ブラウザ・サーバー・評価スクリプトで共通）

/** 候補（docs/spec.md 4章）。既定は作者の判断で gemini-4-hydrogen（2026-11-28） */
export const MODELS = ['gemini-4-hydrogen', 'gemini-3.5-flash-lite', 'gemini-3.8-flash'] as const;
export type ModelId = (typeof MODELS)[number];
export const DEFAULT_MODEL: ModelId = 'gemini-4-hydrogen';
/** 混雑（503）のときに切り替える先。速くて安い flash-lite（samples 9/9 正解・1〜3秒） */
export const FALLBACK_MODEL: Partial<Record<ModelId, ModelId>> = {
  'gemini-4-hydrogen': 'gemini-3.5-flash-lite',
  'gemini-3.8-flash': 'gemini-3.5-flash-lite',
};
export const isModelId = (m: unknown): m is ModelId => typeof m === 'string' && (MODELS as readonly string[]).includes(m);

export const SYSTEM_INSTRUCTION = `You analyze one LINE sticker image (transparent PNG) for a tool that helps the sticker's own artist split it into layers.
You only PROPOSE; the artist reviews everything. Never invent content that is not in the image.

Layers:
- character: the character, including its props, effects (hearts, sweat, motion lines, "zzz") and anything that is not the speech bubble or the lettering.
- bubble: a speech bubble (outline, fill and tail). Only when the lettering is inside a bubble.
- text: the lettering (phrase), including its outline/stroke.

layout_type:
- "A_separated": lettering does not touch the character.
- "B_overlap": lettering overlaps the character (drawn on top of it).
- "C_bubble": lettering is inside a speech bubble.

Boxes: box_2d is [ymin, xmin, ymax, xmax] normalized to 0-1000 over the whole image. Make boxes tight around visible pixels.
regions: one box per layer that exists (character always; bubble only for C_bubble; text always). For text, one box around the whole phrase.
face_box_2d: tight box around the character's face (eyes + mouth + cheeks).
facing: the direction the character faces or leans. If it faces the viewer, answer "right".

text: transcribe the phrase exactly as written (keep full-width punctuation like "！", "？", "…", "ー").
suggestions (Japanese, short enough for a sticker, same meaning and mood, same punctuation style):
- polite: natural 敬語 that a Japanese speaker would actually send to a senior or client. Do not just append です/ます to a casual word; rephrase. e.g. うれしい！→うれしいです！, がんばれ！→頑張ってください！, まってて！→少々お待ちください！
- one: a warm version for a close one-on-one chat with a friend or partner. It should read a little more personal than the original. e.g. うれしい！→めっちゃうれしい！
- group: a version addressed to several people in a group chat. e.g. うれしい！→みんなありがとう、うれしい！
reason: one short Japanese sentence explaining the layout_type.`;

export const USER_PROMPT = 'このスタンプを分析して、指定の JSON で答えてください。';

const box = { type: 'array', items: { type: 'integer' }, minItems: 4, maxItems: 4 };

export const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    layout_type: { type: 'string', enum: ['A_separated', 'B_overlap', 'C_bubble'] },
    reason: { type: 'string' },
    text: { type: 'string' },
    regions: {
      type: 'array',
      minItems: 2,
      maxItems: 3,
      items: {
        type: 'object',
        properties: { role: { type: 'string', enum: ['character', 'bubble', 'text'] }, box_2d: box },
        required: ['role', 'box_2d'],
      },
    },
    face_box_2d: box,
    facing: { type: 'string', enum: ['left', 'right'] },
    suggestions: {
      type: 'object',
      properties: { polite: { type: 'string' }, one: { type: 'string' }, group: { type: 'string' } },
      required: ['polite', 'one', 'group'],
    },
  },
  required: ['layout_type', 'reason', 'text', 'regions', 'face_box_2d', 'facing', 'suggestions'],
} as const;
