import JSZip from 'jszip';
import type { StickerDoc } from '../types';
import { encodePng } from './browserImage';
import { checkDoc } from './checks';
import { getLayers, variantFileName } from './doc';
import { FALLBACK_FILE, buildStickerJson } from './sticker';

export interface ExportResult {
  blob: Blob | null;
  /** 書き出せなかったスタンプと理由 */
  failed: Array<{ id: string; errors: string[] }>;
}

/** <id>/sticker.json, character.png, bubble.png(C), text.png, text_*.png, fallback.png */
export async function buildZip(docs: StickerDoc[]): Promise<ExportResult> {
  const zip = new JSZip();
  const failed: ExportResult['failed'] = [];
  for (const doc of docs) {
    const layers = getLayers(doc);
    const { errors } = checkDoc(doc, layers);
    if (errors.length) {
      failed.push({ id: doc.id, errors });
      continue;
    }
    const dir = zip.folder(doc.id)!;
    const json = buildStickerJson(doc, layers);
    dir.file('sticker.json', JSON.stringify(json, null, 2) + '\n');
    dir.file('character.png', await encodePng(layers.character));
    if (layers.bubble && (json.layers as Array<{ role: string }>).some((l) => l.role === 'bubble')) {
      dir.file('bubble.png', await encodePng(layers.bubble));
    }
    dir.file(variantFileName('casual'), await encodePng(layers.text));
    for (const v of doc.variants) if (v.key !== 'casual' && v.image) dir.file(variantFileName(v.key), await encodePng(v.image));
    dir.file(FALLBACK_FILE, doc.sourceBytes);
  }
  const ok = docs.length - failed.length;
  return { blob: ok ? await zip.generateAsync({ type: 'blob' }) : null, failed };
}

/** 開発サーバーのときだけ: zip をリポジトリの out/ に展開する（eval_iou.py 用） */
export async function saveToOutDir(blob: Blob): Promise<string[]> {
  const res = await fetch('/__dev/save-export', { method: 'POST', body: blob });
  if (!res.ok) throw new Error(await res.text());
  return ((await res.json()) as { written: string[] }).written;
}
