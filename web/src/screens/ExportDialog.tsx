import { useMemo, useState } from 'react';
import type { StickerDoc } from '../types';
import { downloadBlob } from '../lib/browserImage';
import { checkDoc } from '../lib/checks';
import { buildZip, saveToOutDir } from '../lib/exportZip';

export function ExportDialog({ docs, onClose, onSelect }: { docs: StickerDoc[]; onClose: () => void; onSelect: (id: string) => void }) {
  const checks = useMemo(() => docs.map((d) => ({ doc: d, ...checkDoc(d) })), [docs]);
  const ready = checks.filter((c) => c.errors.length === 0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function run(mode: 'download' | 'out') {
    setBusy(true);
    setMessage('');
    try {
      const res = await buildZip(ready.map((c) => c.doc));
      if (!res.blob) throw new Error('書き出せるスタンプがありません');
      if (mode === 'download') {
        downloadBlob(res.blob, 'adaptive-stickers.zip');
        setMessage(`${ready.length}枚を zip に書き出しました`);
      } else {
        const written = await saveToOutDir(res.blob);
        setMessage(`out/ に ${written.length} ファイルを保存しました`);
      }
    } catch (e) {
      setMessage(`失敗しました: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="書き出す">
        <div className="row">
          <h2>書き出す</h2>
          <button className="btn small" onClick={onClose}>閉じる</button>
        </div>
        <span className="hint">
          スタンプごとに sticker.json・レイヤーPNG（character / bubble / text）・fallback.png（元の画像）をフォルダにまとめた zip を作ります。
        </span>
        {checks.map(({ doc, errors, warnings }) => (
          <div className="check" key={doc.id} data-testid={`check-${doc.id}`}>
            <div className="head">
              {doc.id}
              <span className={errors.length ? 'ng-text' : 'ok-text'}>{errors.length ? '書き出せません' : 'OK'}</span>
              <span className="spacer" />
              <button className="btn small" onClick={() => { onSelect(doc.id); onClose(); }}>開く</button>
            </div>
            {errors.length > 0 && <div className="notice err"><ul>{errors.map((e) => <li key={e}>{e}</li>)}</ul></div>}
            {warnings.length > 0 && <div className="notice warn"><ul>{warnings.map((w) => <li key={w}>{w}</li>)}</ul></div>}
          </div>
        ))}
        <button className="btn-primary" disabled={busy || ready.length === 0} onClick={() => run('download')}>
          zip をダウンロード（{ready.length} / {docs.length}枚）
        </button>
        {import.meta.env.DEV && (
          <button className="btn" disabled={busy || ready.length === 0} onClick={() => run('out')}>
            out/ に保存（開発用・eval_iou.py 用）
          </button>
        )}
        {message && <div className="hint" role="status">{message}</div>}
      </div>
    </div>
  );
}
