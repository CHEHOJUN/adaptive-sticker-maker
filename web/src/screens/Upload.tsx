import { useRef, useState } from 'react';
import type { StickerDoc } from '../types';
import { ImageView } from '../components/ImageView';
import { decodeImage } from '../lib/browserImage';
import { createDoc } from '../lib/doc';
import {
  MAX_H, MAX_W, type PickedFile, filesFromDataTransfer, filesFromInput, idFromPath, sanitizeId, shouldSkip, uniqueId,
} from '../lib/upload';

interface Props {
  docs: StickerDoc[];
  aiEnabled: boolean;
  onAdd: (docs: StickerDoc[]) => void;
  onRename: (oldId: string, newId: string) => void;
  onRemove: (id: string) => void;
  onClearAll: () => Promise<void>;
  onNext: () => void;
}

const FEATURES = [
  { n: 1, title: 'パーツ分けと反転', body: 'キャラ・文字を分け、反転するかを選ぶ' },
  { n: 2, title: '見え方をすぐ確認', body: '送信／受信での見え方をその場で確認' },
  { n: 3, title: '場面ごとの文言', body: 'タメ口／敬語など、場面ごとの文言を1画面で登録' },
];

export function Upload({ docs, aiEnabled, onAdd, onRename, onRemove, onClearAll, onNext }: Props) {
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [rejected, setRejected] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const dirRef = useRef<HTMLInputElement>(null);

  async function load(picked: PickedFile[]) {
    setBusy(true);
    const taken = new Set(docs.map((d) => d.id));
    const added: StickerDoc[] = [];
    const ng: string[] = [];
    for (const { file, path } of picked.filter((p) => !shouldSkip(p.path)).sort((a, b) => a.path.localeCompare(b.path))) {
      try {
        const img = await decodeImage(file);
        if (img.width > MAX_W || img.height > MAX_H) {
          ng.push(`${path}: サイズが ${img.width}×${img.height} です（最大 ${MAX_W}×${MAX_H}）`);
          continue;
        }
        const id = uniqueId(idFromPath(path), taken);
        taken.add(id);
        added.push(createDoc(id, img, file));
      } catch {
        ng.push(`${path}: 画像を読み込めませんでした`);
      }
    }
    setRejected(ng);
    if (added.length) onAdd(added);
    setBusy(false);
  }

  return (
    <div className="upload">
      <div
        className={`drop ${over ? 'over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={async (e) => {
          e.preventDefault();
          setOver(false);
          await load(await filesFromDataTransfer(e.dataTransfer));
        }}
        data-testid="drop-zone"
      >
        <div className="big">スタンプのPNGをドラッグ＆ドロップ</div>
        <div className="hint">
          複数枚・フォルダごとでもOK（最大 {MAX_W}×{MAX_H}・透過PNG）。作業はこのブラウザの中に保存されます。
          {aiEnabled ? ' アップロードすると AI が1枚ずつ自動で判定します（送るのは処理中の1枚だけ・保存なし）。' : ''}
        </div>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn" onClick={() => fileRef.current?.click()} disabled={busy}>ファイルを選択</button>
          <button className="btn" onClick={() => dirRef.current?.click()} disabled={busy}>フォルダを選択</button>
        </div>
        <input
          ref={fileRef} type="file" accept="image/png" multiple hidden data-testid="file-input"
          onChange={(e) => {
            if (e.target.files) void load(filesFromInput(e.target.files));
            e.target.value = '';
          }}
        />
        <input
          ref={dirRef} type="file" multiple hidden
          {...({ webkitdirectory: '' } as Record<string, string>)}
          onChange={(e) => {
            if (e.target.files) void load(filesFromInput(e.target.files));
            e.target.value = '';
          }}
        />
      </div>

      {rejected.length > 0 && (
        <div className="notice err">
          読み込めなかったファイル
          <ul>{rejected.map((r) => <li key={r}>{r}</li>)}</ul>
        </div>
      )}

      {docs.length > 0 && (
        <div className="list">
          <div className="row">
            <b style={{ color: 'var(--gray900)' }}>読み込んだスタンプ（{docs.length}枚）</b>
            <span className="hint">IDは書き出すフォルダ名になります</span>
          </div>
          {docs.map((d) => (
            <div className="item" key={d.id}>
              <ImageView image={d.source} scale={0.18} />
              <input
                type="text"
                defaultValue={d.id}
                aria-label="ID"
                onBlur={(e) => {
                  const next = sanitizeId(e.target.value);
                  if (next === d.id) return;
                  const taken = new Set(docs.filter((x) => x.id !== d.id).map((x) => x.id));
                  const id = uniqueId(next, taken);
                  e.target.value = id;
                  onRename(d.id, id);
                }}
              />
              <span className="hint">{d.source.width}×{d.source.height}</span>
              <span className="spacer" />
              <button className="btn small" onClick={() => onRemove(d.id)}>削除</button>
            </div>
          ))}
          <div style={{ marginTop: 8 }}>
            <button className="btn-primary" onClick={onNext}>パーツ分けへ進む</button>
          </div>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button
              className="btn small"
              onClick={async () => {
                if (window.confirm(`このブラウザに保存した ${docs.length} 枚の作業をすべて削除します。元に戻せません。よろしいですか？`)) await onClearAll();
              }}
            >
              保存した作業をすべて削除
            </button>
          </div>
        </div>
      )}

      <div className="cards">
        {FEATURES.map((f) => (
          <div className="card" key={f.n}>
            <span className="badge">{f.n}</span>
            <h3>{f.title}</h3>
            <p>{f.body}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
