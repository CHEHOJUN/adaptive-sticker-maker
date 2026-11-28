import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BBox, LayoutType, PhraseVariant, Role, StickerDoc } from '../types';
import { LABEL } from '../types';
import { ImageView, Toggle } from '../components/ImageView';
import { LABEL_COLORS, MaskCanvas, type Tool } from '../components/MaskCanvas';
import { decodeImage, fitIntoStickerSize } from '../lib/browserImage';
import { composeSticker, needsOutline, type Side } from '../lib/compose';
import { VARIANT_LABEL, composeInput, getLayers } from '../lib/doc';
import { bboxOf } from '../lib/image';
import { clearLabel, countUnassigned, fillRemaining, growLabel, shrinkLabel } from '../lib/labels';
import { isAiSuggestion, prefillFromRegions } from '../lib/gemini/apply';
import type { AiMode } from '../lib/gemini/client';

type Patch = Partial<StickerDoc> | ((d: StickerDoc) => Partial<StickerDoc>);

interface Props {
  doc: StickerDoc;
  update: (patch: Patch) => void;
  onExport: () => void;
  /** スタンプごとの「元に戻す」履歴（スタンプを切り替えても消えないよう App が持つ） */
  undoStacks: Map<string, Uint8Array[]>;
  aiMode: AiMode;
  onReanalyze: () => void;
  onOpenAiSettings: () => void;
}

const TYPES: Array<{ v: LayoutType; name: string; desc: string }> = [
  { v: 'A_separated', name: 'A 離れている', desc: 'キャラと文字が離れている' },
  { v: 'B_overlap', name: 'B 重なっている', desc: '文字がキャラに重なっている' },
  { v: 'C_bubble', name: 'C 吹き出し', desc: '文字が吹き出しの中' },
];

const rgb = (c: [number, number, number]) => `rgb(${c.join(',')})`;

export function Workspace({ doc, update, onExport, undoStacks, aiMode, onReanalyze, onOpenAiSettings }: Props) {
  const [role, setRole] = useState<Role>('text');
  const [pane, setPane] = useState<'edit' | 'preview'>(doc.rev === 0 ? 'edit' : 'preview');
  const undo = useRef(undoStacks);

  // スタンプを切り替えたら、まだ手を付けていなければパーツ分けから
  useEffect(() => {
    setPane(doc.rev === 0 ? 'edit' : 'preview');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.id]);

  useEffect(() => {
    if (doc.layoutType !== 'C_bubble' && role === 'bubble') setRole('text');
  }, [doc.layoutType, role]);

  const beginEdit = useCallback(() => {
    const stack = undo.current.get(doc.id) ?? [];
    stack.push(doc.labels.slice());
    if (stack.length > 50) stack.shift();
    undo.current.set(doc.id, stack);
  }, [doc]);
  const commit = useCallback(() => update((d) => ({ rev: d.rev + 1 })), [update]);
  const undoLast = useCallback(() => {
    const prev = undo.current.get(doc.id)?.pop();
    if (!prev) return;
    doc.labels.set(prev);
    commit();
  }, [doc, commit]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        undoLast();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undoLast]);

  return (
    <div className="workspace">
      <LayerPanel doc={doc} update={update} role={role} setRole={setRole}
        ai={<AiPanel doc={doc} aiMode={aiMode} onReanalyze={onReanalyze} onOpenAiSettings={onOpenAiSettings} />} />
      <div className="col">
        <div className="col-head">
          <div className="tabs">
            <button className={pane === 'edit' ? 'on' : ''} onClick={() => setPane('edit')}>パーツ分け</button>
            <button className={pane === 'preview' ? 'on' : ''} onClick={() => setPane('preview')}>環境別プレビュー</button>
          </div>
          <span className="badge">2</span>
        </div>
        {pane === 'edit' ? (
          <EditPane doc={doc} update={update} role={role} beginEdit={beginEdit} commit={commit} undoLast={undoLast}
            canUndo={(undo.current.get(doc.id)?.length ?? 0) > 0} />
        ) : (
          <PreviewPane doc={doc} update={update} />
        )}
      </div>
      <PhrasePanel doc={doc} update={update} onExport={onExport} />
    </div>
  );
}

/* ---------------- AI の判定 ---------------- */

const TYPE_NAME: Record<LayoutType, string> = { A_separated: 'A 離れている', B_overlap: 'B 重なっている', C_bubble: 'C 吹き出し' };

function AiPanel({ doc, aiMode, onReanalyze, onOpenAiSettings }: {
  doc: StickerDoc; aiMode: AiMode; onReanalyze: () => void; onOpenAiSettings: () => void;
}) {
  const a = doc.analysis;
  if (aiMode === 'off' && !a?.result) return null;
  const r = a?.result;
  return (
    <div className="ai-box" data-testid="ai-panel">
      <div className="head">
        <span className="ai-tag">AI</span>
        {!a && '未判定'}
        {(a?.status === 'pending' || a?.status === 'running') && '判定中…'}
        {a?.status === 'done' && r && `判定: ${TYPE_NAME[r.layoutType]}`}
        {a?.status === 'error' && <span style={{ color: 'var(--danger)' }}>判定できませんでした</span>}
        <span className="spacer" />
        {aiMode !== 'off' && a?.status !== 'pending' && a?.status !== 'running' && (
          <button className="btn small" onClick={onReanalyze}>{a ? '再判定' : '判定する'}</button>
        )}
      </div>
      {r && a?.status === 'done' && (
        <>
          {r.reason && <span>{r.reason}</span>}
          {doc.layoutType && doc.layoutType !== r.layoutType && <span className="hint">（作者の選択: {TYPE_NAME[doc.layoutType]}）</span>}
          <span className="hint">
            {a.model} ・ {((a.ms ?? 0) / 1000).toFixed(1)}秒
            {a.fallbackFrom && `（${a.fallbackFrom} が混雑していたため切り替え）`}
          </span>
        </>
      )}
      {a?.status === 'error' && (
        <>
          <span className="hint">{a.error}</span>
          <span className="hint">手作業で続けられます。<button className="btn small" onClick={onOpenAiSettings}>AI設定</button></span>
        </>
      )}
    </div>
  );
}

/* ---------------- ① レイヤー ---------------- */

function LayerPanel({ doc, update, role, setRole, ai }: {
  doc: StickerDoc; update: (p: Patch) => void; role: Role; setRole: (r: Role) => void; ai: React.ReactNode;
}) {
  const [overrideError, setOverrideError] = useState('');
  const isC = doc.layoutType === 'C_bubble';
  const items: Array<{ r: Role; icon: string; name: string; sub?: string }> = [
    { r: 'text', icon: 'T', name: 'テキスト', sub: '正方向' },
    ...(isC ? [{ r: 'bubble' as Role, icon: '◌', name: '吹き出し' }] : []),
    { r: 'character', icon: '○', name: 'キャラクター' },
  ];

  return (
    <div className="col">
      <div className="col-head">
        <h2>レイヤー</h2>
        <span className="badge">1</span>
      </div>

      <div className="section-label">判定タイプ</div>
      {ai}
      <div className="types" role="radiogroup" aria-label="判定タイプ">
        {TYPES.map((t) => (
          <label key={t.v} className={`type ${doc.layoutType === t.v ? 'on' : ''}`}>
            <input type="radio" name={`type-${doc.id}`} checked={doc.layoutType === t.v} onChange={() => update({ layoutType: t.v })} />
            <span><b>{t.name}</b><small>{t.desc}</small></span>
          </label>
        ))}
      </div>

      <div className="section-label">パーツ</div>
      <div>
        {items.map((it) => (
          <div key={it.r} className={`layer ${role === it.r ? 'active' : ''}`} onClick={() => setRole(it.r)} data-testid={`layer-${it.r}`}>
            <div className="name">
              <span className="icon">{it.icon}</span>
              {it.name}
              <span className="swatch" style={{ background: rgb(LABEL_COLORS[LABEL[it.r]]) }} />
              {it.sub && <span className="sub">{it.sub}</span>}
            </div>
            {role === it.r && it.r === 'character' && (
              <div className="opts">
                <div className="row">左右反転<Toggle label="左右反転" on={doc.flipCharacter} onChange={(v) => update({ flipCharacter: v })} /></div>
                <div className="row">
                  元の向き
                  <div className="seg" style={{ padding: 2 }}>
                    {(['left', 'right'] as const).map((f) => (
                      <button key={f} className={doc.facing === f ? 'on' : ''} onClick={(e) => { e.stopPropagation(); update({ facing: f }); }}>
                        {f === 'left' ? '左' : '右'}
                      </button>
                    ))}
                  </div>
                </div>
                <span className="hint">相手のほうを向くように、{doc.facing === 'right' ? '送信（右）' : '受信（左）'}で反転します</span>
              </div>
            )}
            {role === it.r && it.r === 'bubble' && (
              <div className="opts">
                <div className="row">キャラと一緒に反転<Toggle label="キャラと一緒に反転" on={doc.flipBubble} onChange={(v) => update({ flipBubble: v })} /></div>
                <span className="hint">しっぽがキャラを指すように反転します</span>
              </div>
            )}
            {role === it.r && it.r === 'text' && (
              <div className="opts">
                <div className="row">位置を左右対称に<Toggle label="位置を左右対称に" on={doc.textPlacement === 'mirror_position'}
                  onChange={(v) => update({ textPlacement: v ? 'mirror_position' : 'fixed' })} /></div>
                <span className="hint">文字そのものは反転しません</span>
              </div>
            )}
          </div>
        ))}
      </div>

      {doc.layoutType === 'B_overlap' && (
        <div className="notice warn">
          文字に隠れたキャラの部分は欠けたままです。補った画像（同じサイズの透過PNG）があれば差し替えられます。
          <div className="row" style={{ marginTop: 6, justifyContent: 'flex-start' }}>
            <label className="btn small">
              キャラ画像を差し替え
              <input type="file" accept="image/png" hidden onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                const img = await decodeImage(f);
                if (img.width !== doc.source.width || img.height !== doc.source.height) {
                  setOverrideError(`サイズが違います（${img.width}×${img.height}）`);
                  return;
                }
                setOverrideError('');
                update({ characterOverride: img });
              }} />
            </label>
            {doc.characterOverride && <button className="btn small" onClick={() => update({ characterOverride: null })}>元に戻す</button>}
          </div>
          {doc.characterOverride && <div>差し替え済み</div>}
          {overrideError && <div style={{ color: 'var(--danger)' }}>{overrideError}</div>}
        </div>
      )}
    </div>
  );
}

/* ---------------- ② パーツ分け ---------------- */

function EditPane({ doc, update, role, beginEdit, commit, undoLast, canUndo }: {
  doc: StickerDoc; update: (p: Patch) => void; role: Role;
  beginEdit: () => void; commit: () => void; undoLast: () => void; canUndo: boolean;
}) {
  const [tool, setTool] = useState<Tool>('rect');
  const [brush, setBrush] = useState(12);
  const [tol, setTol] = useState(40);
  const [contiguous, setContiguous] = useState(true);
  const [zoom, setZoom] = useState(1.5);
  const [overlay, setOverlay] = useState(true);
  const [showUnassigned, setShowUnassigned] = useState(true);
  const [showAiBoxes, setShowAiBoxes] = useState(true);
  const aiResult = doc.analysis?.status === 'done' ? doc.analysis.result : undefined;
  const label = LABEL[role];
  const unassigned = useMemo(() => countUnassigned(doc.labels, doc.source), [doc]);
  const act = (fn: () => void) => { beginEdit(); fn(); commit(); };

  const tools: Array<[Tool, string]> = [['rect', '矩形'], ['wand', '自動選択'], ['brush', 'ブラシ'], ['eraser', '消しゴム'], ['face', '顔の範囲']];
  const roleName = { character: 'キャラクター', bubble: '吹き出し', text: 'テキスト' }[role];

  return (
    <>
      <div className="toolbar">
        <div className="group">{tools.map(([t, n]) => <button key={t} className={`tool ${tool === t ? 'on' : ''}`} onClick={() => setTool(t)}>{n}</button>)}</div>
        {(tool === 'brush' || tool === 'eraser') && (
          <div className="group"><label>サイズ<input type="range" min={1} max={60} value={brush} onChange={(e) => setBrush(+e.target.value)} />{brush}</label></div>
        )}
        {tool === 'wand' && (
          <div className="group">
            <label>許容値<input type="range" min={0} max={160} value={tol} onChange={(e) => setTol(+e.target.value)} />{tol}</label>
            <label><input type="checkbox" checked={contiguous} onChange={(e) => setContiguous(e.target.checked)} />隣接のみ</label>
          </div>
        )}
        <div className="group">
          <select value={zoom} onChange={(e) => setZoom(+e.target.value)} aria-label="表示倍率" className="tool">
            {[1, 1.5, 2, 3].map((z) => <option key={z} value={z}>{z * 100}%</option>)}
          </select>
        </div>
      </div>
      <div className="toolbar">
        <div className="group">
          <button className="tool" onClick={() => act(() => growLabel(doc.labels, doc.source, label, 1))}>{roleName}を1px広げる</button>
          <button className="tool" onClick={() => act(() => shrinkLabel(doc.labels, doc.source, label, 1))}>1px狭める</button>
          <button className="tool" onClick={() => act(() => clearLabel(doc.labels, label))}>{roleName}を消去</button>
        </div>
        <div className="group">
          <button className="tool" onClick={() => act(() => fillRemaining(doc.labels, doc.source, LABEL.character))} disabled={unassigned === 0}>残りをキャラクターに</button>
          <button className="tool" onClick={undoLast} disabled={!canUndo}>元に戻す</button>
        </div>
        {aiResult && (
          <div className="group">
            <button
              className="tool"
              title="AIが示した範囲（四角）でレイヤーをざっくり塗ります。今の塗り分けは消えます（元に戻すで戻せます）"
              onClick={() => act(() => prefillFromRegions({ ...doc, layoutType: doc.layoutType ?? aiResult.layoutType }, aiResult))}
            >
              AIの範囲で下塗り
            </button>
          </div>
        )}
      </div>
      <div className="toolbar">
        <label><input type="checkbox" checked={overlay} onChange={(e) => setOverlay(e.target.checked)} />レイヤー色</label>
        <label><input type="checkbox" checked={showUnassigned} onChange={(e) => setShowUnassigned(e.target.checked)} />未割り当てを赤で表示</label>
        {aiResult && <label><input type="checkbox" checked={showAiBoxes} onChange={(e) => setShowAiBoxes(e.target.checked)} />AIの範囲</label>}
        <span className="hint">
          塗る先: <b style={{ color: rgb(LABEL_COLORS[label]) }}>{roleName}</b>（左の一覧で切り替え）・Option/Alt を押しながらで消去・⌘Z で元に戻す
        </span>
      </div>
      <div className="canvas-wrap">
        <MaskCanvas
          doc={doc} activeLabel={label} tool={tool} brushSize={brush} tolerance={tol} contiguous={contiguous} zoom={zoom}
          showOverlay={overlay} showUnassigned={showUnassigned}
          boxes={showAiBoxes && aiResult ? aiResult.regions : undefined}
          onBeginEdit={beginEdit} onCommit={commit} onFace={(b: BBox) => update({ faceBbox: b })}
        />
      </div>
      <div className="row">
        <span className="hint">{unassigned > 0 ? `未割り当て ${unassigned} px` : 'すべてのピクセルがどれかのレイヤーに入っています'}</span>
        {doc.faceBbox && <button className="btn small" onClick={() => update({ faceBbox: null })}>顔の範囲を消す</button>}
      </div>
    </>
  );
}

/* ---------------- ② 環境別プレビュー ---------------- */

type Env = 'recv' | 'send' | 'dark';

function PreviewPane({ doc, update }: { doc: StickerDoc; update: (p: Patch) => void }) {
  const [env, setEnv] = useState<Env>('send');
  const [variantKey, setVariantKey] = useState<PhraseVariant['key']>('casual');
  const layers = useMemo(() => getLayers(doc), [doc]);
  const withImage = doc.variants.filter((v) => v.key === 'casual' || v.image);
  const variant = withImage.find((v) => v.key === variantKey) ?? withImage[0];

  const side: Side = env === 'recv' ? 'recv' : 'send';
  const dark = env === 'dark';
  const bg = dark ? '#1C1F24' : '#CBD2DE';
  const outline = doc.autoOutline && needsOutline(bg) ? doc.outlinePx : 0;
  const res = useMemo(
    () => composeSticker(composeInput(doc, layers, variant.image ?? layers.text), side, outline),
    [doc, layers, variant, side, outline],
  );

  return (
    <>
      <div className="seg" role="tablist">
        {([['recv', '受信（左）'], ['send', '送信（右）'], ['dark', 'ダーク']] as Array<[Env, string]>).map(([k, n]) => (
          <button key={k} className={env === k ? 'on' : ''} onClick={() => setEnv(k)}>{n}</button>
        ))}
      </div>
      <div className={`stage ${dark ? 'dark' : ''} ${side === 'recv' ? 'left' : 'right'}`} data-testid="stage">
        <div className="sticker-frame">
          <ImageView image={res.image} scale={0.8} />
        </div>
      </div>
      <div className="toolbar">
        <label>
          表示する文言
          <select className="tool" value={variant.key} onChange={(e) => setVariantKey(e.target.value as PhraseVariant['key'])}>
            {withImage.map((v) => <option key={v.key} value={v.key}>{VARIANT_LABEL[v.key]}{v.content ? `：${v.content}` : ''}</option>)}
          </select>
        </label>
        <label>
          <input type="checkbox" checked={doc.autoOutline} onChange={(e) => update({ autoOutline: e.target.checked })} />
          ダークで白フチ
        </label>
        <label>
          太さ
          <input type="range" min={0} max={8} value={doc.outlinePx} onChange={(e) => update({ outlinePx: +e.target.value })} />
          {doc.outlinePx}px
        </label>
      </div>
      <span className="hint">
        {side === 'send' ? '送信（右）: ' : '受信（左）: '}
        キャラ{res.characterFlipped ? 'を反転' : 'はそのまま'}
        {layers.bubble && bboxOf(layers.bubble) ? `・吹き出し${res.bubbleFlipped ? 'を反転' : 'はそのまま'}` : ''}
        ・文字は{res.textDx ? '位置だけ移動（反転しない）' : 'そのまま'}
      </span>
      {res.faceOverlap && <div className="notice warn">文字が顔に重なっています。文字の位置を固定にするか、顔の範囲を見直してください。</div>}
      {!doc.faceBbox && <span className="hint">「パーツ分け」で顔の範囲を指定すると、文字が顔に重なったときに警告します。</span>}
    </>
  );
}

/* ---------------- ③ 場面ごとの文言 ---------------- */

function PhrasePanel({ doc, update, onExport }: { doc: StickerDoc; update: (p: Patch) => void; onExport: () => void }) {
  const [err, setErr] = useState('');
  const setVariant = (key: PhraseVariant['key'], patch: Partial<PhraseVariant>) =>
    update((d) => ({ variants: d.variants.map((v) => (v.key === key ? { ...v, ...patch } : v)) }));

  async function upload(key: PhraseVariant['key'], f: File) {
    try {
      const img = await decodeImage(f);
      const textBox = bboxOf(getLayers(doc).text);
      setVariant(key, { image: fitIntoStickerSize(img, doc.source.width, doc.source.height, textBox) });
      setErr('');
    } catch {
      setErr('画像を読み込めませんでした');
    }
  }

  const card = (v: PhraseVariant) => (
    <div className="phrase" key={v.key}>
      <div className="k">
        <span className="row" style={{ gap: 6 }}>
          {VARIANT_LABEL[v.key]}
          {isAiSuggestion(doc, v.key) && <span className="ai-tag" title="AIの候補です。自由に書き換えてください">AI候補</span>}
        </span>
        {v.key === 'casual' ? (
          <span>元の文字</span>
        ) : v.image ? (
          <span className="img">
            <ImageView image={v.image} scale={0.12} />
            <button className="btn small" onClick={() => setVariant(v.key, { image: null })}>削除</button>
          </span>
        ) : (
          <label className="btn small">
            文字画像
            <input type="file" accept="image/png" hidden onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void upload(v.key, f);
            }} />
          </label>
        )}
      </div>
      <input
        type="text"
        value={v.content}
        placeholder={v.key === 'casual' ? '読み取った文言を入力' : '文言を入力'}
        aria-label={`${VARIANT_LABEL[v.key]}の文言`}
        onChange={(e) => setVariant(v.key, { content: e.target.value })}
      />
    </div>
  );

  return (
    <div className="col">
      <div className="col-head">
        <h2>場面ごとの文言</h2>
        <span className="badge">3</span>
      </div>
      <div className="section-label">トーン</div>
      {doc.variants.filter((v) => v.when.tone).map(card)}
      <div className="section-label">人数</div>
      {doc.variants.filter((v) => v.when.audience).map(card)}
      <span className="hint">文字画像は作者が描いたものをアップロードします（スタンプと同じサイズ推奨。違うサイズはテキストの範囲に合わせて配置）。</span>
      {err && <div className="notice err">{err}</div>}
      <div className="spacer" />
      <button className="btn-primary" onClick={onExport}>書き出す</button>
    </div>
  );
}
