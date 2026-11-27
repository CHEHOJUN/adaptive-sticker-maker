import { useCallback, useMemo, useRef, useState } from 'react';
import type { StickerDoc } from './types';
import { ImageView } from './components/ImageView';
import { checkDoc } from './lib/checks';
import { ExportDialog } from './screens/ExportDialog';
import { Upload } from './screens/Upload';
import { Workspace } from './screens/Workspace';

type Patch = Partial<StickerDoc> | ((d: StickerDoc) => Partial<StickerDoc>);

export default function App() {
  const [docs, setDocs] = useState<StickerDoc[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [view, setView] = useState<'upload' | 'workspace'>('upload');
  const [exporting, setExporting] = useState(false);
  const undoStacks = useRef(new Map<string, Uint8Array[]>());

  const doc = docs.find((d) => d.id === selectedId) ?? docs[0] ?? null;

  const update = useCallback(
    (patch: Patch) => {
      if (!doc) return;
      setDocs((ds) => ds.map((d) => (d.id === doc.id ? { ...d, ...(typeof patch === 'function' ? patch(d) : patch) } : d)));
    },
    [doc],
  );

  const status = useMemo(() => new Map(docs.map((d) => [d.id, d.rev === 0 ? 'none' : checkDoc(d).errors.length ? 'ng' : 'ok'])), [docs]);

  return (
    <div className="app">
      <header className="titlebar">
        <div>
          {view === 'workspace' && <button className="btn small" onClick={() => setView('upload')}>＋ スタンプを追加</button>}
        </div>
        <div className="title">Adaptive Sticker Maker{view === 'workspace' && doc ? ` — ${doc.id}` : ''}</div>
        <div className="right" />
      </header>

      {view === 'workspace' && docs.length > 1 && (
        <nav className="stickerbar" aria-label="スタンプ一覧">
          {docs.map((d) => (
            <button key={d.id} className={`thumb ${doc?.id === d.id ? 'active' : ''}`} onClick={() => setSelectedId(d.id)} title={d.id}>
              <span className={`dot ${status.get(d.id)}`} />
              <ImageView image={d.source} scale={0.15} />
              <span className="id">{d.id}</span>
            </button>
          ))}
        </nav>
      )}

      {view === 'upload' || !doc ? (
        <Upload
          docs={docs}
          onAdd={(added) => {
            setDocs((ds) => [...ds, ...added]);
            if (!selectedId) setSelectedId(added[0].id);
          }}
          onRename={(oldId, newId) => {
            setDocs((ds) => ds.map((d) => (d.id === oldId ? { ...d, id: newId } : d)));
            if (selectedId === oldId) setSelectedId(newId);
          }}
          onRemove={(id) => {
            setDocs((ds) => ds.filter((d) => d.id !== id));
            if (selectedId === id) setSelectedId(null);
          }}
          onNext={() => setView('workspace')}
        />
      ) : (
        <Workspace key={doc.id} doc={doc} update={update} onExport={() => setExporting(true)} undoStacks={undoStacks.current} />
      )}

      {exporting && <ExportDialog docs={docs} onClose={() => setExporting(false)} onSelect={setSelectedId} />}
    </div>
  );
}
