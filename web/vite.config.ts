import { defineConfig } from 'vitest/config';
import { loadEnv, type Plugin } from 'vite';
import { handleAnalyzeRequest } from './src/lib/gemini/handler';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs/promises';
import JSZip from 'jszip';

// リポジトリのルート（docs/sticker.schema.json を読むため・out/ に書くため）
const ROOT = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'out');

/**
 * 開発サーバー専用: 書き出した zip を受け取り、リポジトリの out/<id>/ に展開する。
 * `python tools/eval_iou.py --pred out/` で評価するためのもの。本番ビルドには含まれない。
 */
function devSaveExport(): Plugin {
  return {
    name: 'dev-save-export',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__dev/save-export', async (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end();
          return;
        }
        try {
          const chunks: Buffer[] = [];
          for await (const c of req) chunks.push(c as Buffer);
          const zip = await JSZip.loadAsync(Buffer.concat(chunks));
          const inside = (p: string) => p.startsWith(OUT_DIR + path.sep);
          // 上書き前に、zip に含まれる <id>/ フォルダを空にする（古い bubble.png などが残らないように）
          const tops = new Set(Object.keys(zip.files).map((n) => n.split('/')[0]).filter(Boolean));
          for (const t of tops) {
            const dir = path.resolve(OUT_DIR, t);
            if (inside(dir)) await fs.rm(dir, { recursive: true, force: true });
          }
          const written: string[] = [];
          for (const [name, entry] of Object.entries(zip.files)) {
            if (entry.dir) continue;
            const dest = path.resolve(OUT_DIR, name);
            if (!inside(dest)) continue; // zip slip 対策
            await fs.mkdir(path.dirname(dest), { recursive: true });
            await fs.writeFile(dest, await entry.async('nodebuffer'));
            written.push(name);
          }
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ outDir: OUT_DIR, written }));
        } catch (e) {
          res.statusCode = 500;
          res.end(String(e));
        }
      });
    },
  };
}

/**
 * 開発サーバー専用: Vercel 関数 api/analyze.ts と同じ処理を /api/analyze で動かす。
 * キーはリポジトリ直下の .env の GEMINI_API_KEY（vercel login なしで開発できるように）。
 */
function devAnalyzeApi(): Plugin {
  return {
    name: 'dev-analyze-api',
    apply: 'serve',
    configureServer(server) {
      const env = loadEnv('development', ROOT, '');
      server.middlewares.use('/api/analyze', async (req, res) => {
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(c as Buffer);
        const headers = new Headers();
        for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
        const request = new Request(`http://localhost${req.url ?? ''}`, {
          method: req.method,
          headers,
          body: req.method === 'POST' ? Buffer.concat(chunks) : undefined,
        });
        const response = await handleAnalyzeRequest(request, { GEMINI_API_KEY: env.GEMINI_API_KEY, ACCESS_TOKEN: env.ACCESS_TOKEN });
        res.statusCode = response.status;
        response.headers.forEach((v, k) => res.setHeader(k, v));
        res.end(await response.text());
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), devSaveExport(), devAnalyzeApi()],
  server: { fs: { allow: [ROOT] } },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
