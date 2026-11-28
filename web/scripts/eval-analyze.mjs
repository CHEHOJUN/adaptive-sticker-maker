// M2 評価: Gemini の候補モデルで samples 9枚を判定し、タイプ判定・文言読み取り・時間・費用を比べる。
//
//   cd web && npm run eval:analyze                         # 3モデルすべて
//   cd web && npm run eval:analyze -- --models gemini-3.5-flash-lite --runs 3
//
// キーはリポジトリ直下の .env の GEMINI_API_KEY（表示しない）。サンプルは合成画像なので無料枠のキーでもよい。
// アプリと同じコード（src/lib/gemini/*）を Vite 経由で読み込んで使う。
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createServer } from 'vite';

const WEB = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const ROOT = path.resolve(WEB, '..');

/** $/1M トークン（2026-11-28 時点の Gemini API 有料枠。出力は思考トークンを含む） */
const PRICE = {
  'gemini-3.5-flash-lite': { input: 0.3, output: 2.5 },
  'gemini-3.8-flash': { input: 0.75, output: 3.75 },
  'gemini-4-hydrogen': { input: 1.5, output: 7.5 },
};

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}

function readEnvKey() {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY;
  const file = path.join(ROOT, '.env');
  if (!existsSync(file)) return '';
  const line = readFileSync(file, 'utf8').split(/\r?\n/).find((l) => /^\s*GEMINI_API_KEY\s*=/.test(l));
  return line ? line.split('=').slice(1).join('=').trim().replace(/^['"]|['"]$/g, '') : '';
}

const iou = (a, b) => {
  if (!a || !b) return 0;
  const x0 = Math.max(a[0], b[0]), y0 = Math.max(a[1], b[1]);
  const x1 = Math.min(a[0] + a[2], b[0] + b[2]), y1 = Math.min(a[1] + a[3], b[1] + b[3]);
  const inter = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  return inter / (a[2] * a[3] + b[2] * b[3] - inter);
};

const apiKey = readEnvKey();
if (!apiKey) {
  console.error('GEMINI_API_KEY がありません。リポジトリ直下の .env に GEMINI_API_KEY=... を書いてください。');
  process.exit(2);
}

const vite = await createServer({ root: WEB, logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' });
try {
  const { analyzeSticker } = await vite.ssrLoadModule('/src/lib/gemini/analyze.ts');
  const { MODELS } = await vite.ssrLoadModule('/src/lib/gemini/prompt.ts');
  const { pngSize, samePhrase } = await vite.ssrLoadModule('/src/lib/gemini/normalize.ts');

  const models = (arg('models', MODELS.join(','))).split(',').filter(Boolean);
  const runs = Number(arg('runs', '1'));
  const ids = arg('ids', '').split(',').filter(Boolean);
  const index = JSON.parse(readFileSync(path.join(ROOT, 'samples/index.json'), 'utf8'))
    .filter((s) => !ids.length || ids.includes(s.id))
    .slice(0, Number(arg('limit', '9')));
  const rows = [];

  for (const model of models) {
    for (let run = 1; run <= runs; run++) {
      for (const s of index) {
        const png = readFileSync(path.join(ROOT, s.path, 'input.png'));
        const gt = JSON.parse(readFileSync(path.join(ROOT, s.path, 'gt/sticker.json'), 'utf8'));
        const gtText = gt.layers.find((l) => l.role === 'text');
        const gtPolite = gtText.variants.find((v) => v.when.tone === 'polite')?.content ?? '';
        const row = { model, run, id: s.id, type: s.type, phrase: s.phrase };
        try {
          const out = await analyzeSticker({ apiKey, model, fallback: false, pngBase64: png.toString('base64'), ...pngSize(new Uint8Array(png)) });
          const r = out.result;
          const p = PRICE[model] ?? { input: 0, output: 0 };
          Object.assign(row, {
            ok: true,
            predType: r.layoutType,
            typeOk: r.layoutType === s.type,
            text: r.text,
            textOk: samePhrase(r.text, s.phrase),
            textExact: r.text === s.phrase,
            textBoxIoU: iou(r.regions.find((x) => x.role === 'text')?.bbox, gtText.bbox),
            polite: r.suggestions.polite,
            gtPolite,
            ms: out.ms,
            attempts: out.attempts,
            usage: out.usage,
            usd: (out.usage.input * p.input + (out.usage.output + out.usage.thought) * p.output) / 1e6,
          });
        } catch (e) {
          Object.assign(row, { ok: false, error: String(e?.message ?? e).slice(0, 200) });
        }
        rows.push(row);
        const mark = row.ok ? `${row.typeOk ? '○' : '×'}type ${row.textOk ? '○' : '×'}text ${row.ms}ms` : `ERROR ${row.error}`;
        console.error(`[${model} #${run}] ${s.id}: ${mark}${row.ok && !row.textOk ? ` 「${row.text}」` : ''}`);
      }
    }
  }

  // ---- 表 ----
  const pct = (n, d) => (d ? `${Math.round((n / d) * 100)}%` : '-');
  const med = (xs) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : 0);
  console.log('\n| モデル | タイプ判定 | 文言読み取り（完全一致） | 文字範囲 IoU 平均 | 応答時間 中央値 / 最大 | 1枚あたり費用 | エラー |');
  console.log('|---|---|---|---|---|---|---|');
  for (const model of models) {
    const rs = rows.filter((r) => r.model === model);
    const ok = rs.filter((r) => r.ok);
    const ms = ok.map((r) => r.ms);
    const avgUsd = ok.reduce((a, r) => a + r.usd, 0) / (ok.length || 1);
    const avgIoU = ok.reduce((a, r) => a + r.textBoxIoU, 0) / (ok.length || 1);
    console.log(
      `| ${model} | ${ok.filter((r) => r.typeOk).length}/${rs.length} | ${ok.filter((r) => r.textOk).length}/${rs.length}（${ok.filter((r) => r.textExact).length}） | ${avgIoU.toFixed(2)} | ${(med(ms) / 1000).toFixed(1)}s / ${(Math.max(0, ...ms) / 1000).toFixed(1)}s | $${avgUsd.toFixed(4)} | ${rs.length - ok.length} |`,
    );
  }
  console.log('\n| モデル | id | 判定 | 読み取り | 敬語の候補（参考: 正解データの例） |');
  console.log('|---|---|---|---|---|');
  for (const r of rows) {
    if (!r.ok) console.log(`| ${r.model} | ${r.id} | ERROR | ${r.error} | |`);
    else console.log(`| ${r.model} | ${r.id} | ${r.typeOk ? '○' : `× ${r.predType}`} | ${r.textOk ? '○' : `×「${r.text}」`} | ${r.polite}（${r.gtPolite}） |`);
  }

  mkdirSync(path.join(ROOT, 'out'), { recursive: true });
  const file = path.join(ROOT, 'out', `eval-analyze-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  writeFileSync(file, JSON.stringify(rows, null, 2));
  console.error(`\n詳細: ${path.relative(ROOT, file)}`);
} finally {
  await vite.close();
}
