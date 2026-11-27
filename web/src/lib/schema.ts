import Ajv2020 from 'ajv/dist/2020';
import schema from '../../../docs/sticker.schema.json';

const ajv = new Ajv2020({ allErrors: true });
const validate = ajv.compile(schema);

/** スキーマ検査。問題がなければ空配列 */
export function validateSticker(json: unknown): string[] {
  if (validate(json)) return [];
  return (validate.errors ?? []).map((e) => `${e.instancePath || '/'} ${e.message ?? ''}`.trim());
}
