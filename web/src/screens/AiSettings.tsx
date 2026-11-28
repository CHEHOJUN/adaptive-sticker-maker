import { useState } from 'react';
import { type AiMode, type AiSettings, getByokKey, setByokKey } from '../lib/gemini/client';
import { MODELS, type ModelId } from '../lib/gemini/prompt';

const MODES: Array<{ v: AiMode; name: string; desc: string }> = [
  { v: 'server', name: 'サーバー経由', desc: 'このサイトのサーバーが Gemini に中継します（保存・ログなし）' },
  { v: 'byok', name: '自分のキー', desc: 'ブラウザから自分の Gemini API キーで直接呼びます。キーはこのタブを閉じると消えます' },
  { v: 'off', name: '使わない', desc: 'AI を使わず、すべて手作業で分けます' },
];

export function AiSettingsDialog({ settings, onSave, onClose }: { settings: AiSettings; onSave: (s: AiSettings) => void; onClose: () => void }) {
  const [s, setS] = useState(settings);
  const [key, setKey] = useState(getByokKey());

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="AI設定">
        <div className="row">
          <h2>AI設定</h2>
          <button className="btn small" onClick={onClose}>閉じる</button>
        </div>
        <span className="hint">
          アップロードすると、AI（Gemini）がタイプの判定・文言の読み取り・場面ごとの文言の候補を自動で提案します。
          送るのは処理中のスタンプ1枚だけで、保存はしません。提案はすべて作者が確認・修正できます。
        </span>
        <div className="types" role="radiogroup" aria-label="AIの使い方">
          {MODES.map((m) => (
            <label key={m.v} className={`type ${s.mode === m.v ? 'on' : ''}`}>
              <input type="radio" name="ai-mode" checked={s.mode === m.v} onChange={() => setS({ ...s, mode: m.v })} />
              <span><b>{m.name}</b><small>{m.desc}</small></span>
            </label>
          ))}
        </div>
        {s.mode !== 'off' && (
          <label className="row" style={{ justifyContent: 'flex-start', gap: 8 }}>
            モデル
            <select className="tool" value={s.model} onChange={(e) => setS({ ...s, model: e.target.value as ModelId })}>
              {MODELS.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </label>
        )}
        {s.mode === 'byok' && (
          <div className="check">
            <label>
              Gemini API キー
              <input
                type="password" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off"
                style={{ width: '100%', border: '1px solid var(--line)', borderRadius: 6, padding: '6px 8px', marginTop: 4 }}
              />
            </label>
            <span className="hint">
              作者のスタンプを処理するときは有料プランのキーを使ってください（無料プランでは入力が Google の製品改善に使われます）。
            </span>
          </div>
        )}
        {s.mode === 'server' && (
          <details>
            <summary className="hint">アクセストークン（サーバー側で設定している場合だけ）</summary>
            <input
              type="password" value={s.accessToken} onChange={(e) => setS({ ...s, accessToken: e.target.value })} autoComplete="off"
              style={{ width: '100%', border: '1px solid var(--line)', borderRadius: 6, padding: '6px 8px', marginTop: 4 }}
            />
          </details>
        )}
        <button className="btn-primary" onClick={() => { setByokKey(s.mode === 'byok' ? key.trim() : ''); onSave(s); onClose(); }}>保存</button>
      </div>
    </div>
  );
}
