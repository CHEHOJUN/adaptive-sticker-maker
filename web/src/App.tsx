import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { StickerDoc } from './types';
import { ImageView } from './components/ImageView';
import { checkDoc } from './lib/checks';
import { applyAnalysis } from './lib/gemini/apply';
import { type AiSettings, analyzeDoc, loadSettings, saveSettings } from './lib/gemini/client';
import { clearAll, loadDocs, saveDocs } from './lib/persist';
import { AiSettingsDialog } from './screens/AiSettings';
import { ExportDialog } from './screens/ExportDialog';
import { Upload } from './screens/Upload';
import { Workspace } from './screens/Workspace';

type Patch = Partial<StickerDoc> | ((d: StickerDoc) => Partial<StickerDoc>);

/** 同時に判定する枚数 */
const AI_CONCURRENCY = 2;
const MODE_LABEL = { server: 'サーバー経由', byok: '自分のキー', off: 'オフ' } as const;

export default function App() {
  const [docs, setDocs] = useState<StickerDoc[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [view, setView] = useState<'upload' | 'workspace'>('upload');
  const [exporting, setExporting] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [ai, setAi] = useState<AiSettings>(loadSettings);
  const [saveError, setSaveError] = useState('');
  const [tick, setTick] = useState(0);
  const undoStacks = useRef(new Map<string, Uint8Array[]>());
  const running = useRef(new Set<string>());
  const saved = useRef(new Map<string, StickerDoc>());

  const doc = docs.find((d) => d.id === selectedId) ?? docs[0] ?? null;

  const updateById = useCallback((id: string, patch: Patch) => {
    setDocs((ds) => ds.map((d) => (d.id === id ? { ...d, ...(typeof patch === 'function' ? patch(d) : patch) } : d)));
  }, []);
  const update = useCallback((patch: Patch) => doc && updateById(doc.id, patch), [doc, updateById]);

  // 起動時: このブラウザに保存した作業を読み込む
  useEffect(() => {
    loadDocs()
      .then((ds) => {
        saved.current = new Map(ds.map((d) => [d.id, d]));
        setDocs(ds);
        if (ds.length) {
          setSelectedId(ds[0].id);
          setView('workspace');
        }
      })
      .catch((e) => setSaveError(`保存した作業を読み込めませんでした: ${e}`))
      .finally(() => setLoaded(true));
  }, []);

  // 変更があれば少し待ってから保存（ブラシ操作のたびには書かない）
  useEffect(() => {
    if (!loaded) return;
    const t = setTimeout(() => {
      const ids = new Set(docs.map((d) => d.id));
      const changed = docs.filter((d) => saved.current.get(d.id) !== d);
      const removed = [...saved.current.keys()].filter((id) => !ids.has(id));
      if (!changed.length && !removed.length) return;
      saveDocs(docs, changed, removed)
        .then(() => {
          saved.current = new Map(docs.map((d) => [d.id, d]));
          setSaveError('');
        })
        .catch((e) => setSaveError(`このブラウザへの保存に失敗しました: ${e}`));
    }, 400);
    return () => clearTimeout(t);
  }, [docs, loaded]);

  // AI の判定キュー: pending のスタンプを順に判定する
  useEffect(() => {
    if (ai.mode === 'off') return;
    const free = AI_CONCURRENCY - running.current.size;
    const next = docs.filter((d) => d.analysis?.status === 'pending' && !running.current.has(d.id)).slice(0, Math.max(0, free));
    for (const d of next) {
      running.current.add(d.id);
      updateById(d.id, { analysis: { status: 'running', model: ai.model } });
      analyzeDoc(d, ai)
        .then((out) =>
          updateById(d.id, (cur) => ({
            ...applyAnalysis(cur, out.result),
            analysis: { status: 'done', model: out.model, fallbackFrom: out.fallbackFrom, result: out.result, ms: out.ms, usage: out.usage },
          })),
        )
        .catch((e: Error) => updateById(d.id, { analysis: { status: 'error', model: ai.model, error: e.message } }))
        .finally(() => {
          running.current.delete(d.id);
          setTick((t) => t + 1);
        });
    }
  }, [docs, ai, tick, updateById]);

  const status = useMemo(
    () =>
      new Map(
        docs.map((d) => {
          const a = d.analysis?.status;
          if (a === 'pending' || a === 'running') return [d.id, 'run'];
          if (a === 'error' && !d.layoutType) return [d.id, 'ng'];
          return [d.id, d.rev === 0 && !d.layoutType ? 'none' : checkDoc(d).errors.length ? 'ng' : 'ok'];
        }),
      ),
    [docs],
  );

  return (
    <div className="app">
      <header className="titlebar">
        <div>
          {view === 'workspace' && <button className="btn small" onClick={() => setView('upload')}>＋ スタンプを追加</button>}
        </div>
        <div className="title">Adaptive Sticker Maker{view === 'workspace' && doc ? ` — ${doc.id}` : ''}</div>
        <div className="right">
          <button className="btn small" onClick={() => setAiOpen(true)} data-testid="ai-settings">AI: {MODE_LABEL[ai.mode]}</button>
        </div>
      </header>

      {saveError && <div className="notice err" style={{ margin: '8px 16px 0' }}>{saveError}</div>}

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

      {!loaded ? null : view === 'upload' || !doc ? (
        <Upload
          docs={docs}
          aiEnabled={ai.mode !== 'off'}
          onAdd={(added) => {
            const withAi = added.map((d) => ({ ...d, analysis: ai.mode === 'off' ? null : { status: 'pending' as const } }));
            setDocs((ds) => [...ds, ...withAi]);
            if (!selectedId) setSelectedId(added[0].id);
          }}
          onRename={(oldId, newId) => {
            setDocs((ds) => ds.map((d) => (d.id === oldId ? { ...d, id: newId } : d)));
            const stack = undoStacks.current.get(oldId);
            if (stack) undoStacks.current.set(newId, stack);
            if (selectedId === oldId) setSelectedId(newId);
          }}
          onRemove={(id) => {
            setDocs((ds) => ds.filter((d) => d.id !== id));
            if (selectedId === id) setSelectedId(null);
          }}
          onClearAll={async () => {
            await clearAll();
            saved.current = new Map();
            undoStacks.current.clear();
            setDocs([]);
            setSelectedId(null);
          }}
          onNext={() => setView('workspace')}
        />
      ) : (
        <Workspace
          key={doc.id}
          doc={doc}
          update={update}
          onExport={() => setExporting(true)}
          undoStacks={undoStacks.current}
          aiMode={ai.mode}
          onReanalyze={() => updateById(doc.id, { analysis: { status: 'pending' } })}
          onOpenAiSettings={() => setAiOpen(true)}
        />
      )}

      {exporting && <ExportDialog docs={docs} onClose={() => setExporting(false)} onSelect={setSelectedId} />}
      {aiOpen && (
        <AiSettingsDialog
          settings={ai}
          onClose={() => setAiOpen(false)}
          onSave={(s) => {
            saveSettings(s);
            setAi(s);
            // 設定を変えたら、失敗していたものをやり直す
            if (s.mode !== 'off') {
              setDocs((ds) => ds.map((d) => (d.analysis?.status === 'error' ? { ...d, analysis: { status: 'pending' } } : d)));
            }
          }}
        />
      )}
    </div>
  );
}
