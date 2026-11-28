// Vercel 関数: POST /api/analyze — Gemini プロキシ（保存・ログなし）
// 処理本体は web/src/lib/gemini/handler.ts（開発サーバーと共通）
import { handleAnalyzeRequest } from '../web/src/lib/gemini/handler.js';

export async function POST(request: Request): Promise<Response> {
  return handleAnalyzeRequest(request, process.env);
}
