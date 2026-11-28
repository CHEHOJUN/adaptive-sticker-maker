// 作業内容をこのブラウザの IndexedDB に保存する（画像は外に出ない）
import type { StickerDoc } from '../types';

const DB_NAME = 'adaptive-sticker-maker';
const DB_VERSION = 1;
const DOCS = 'docs';
const META = 'meta';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(DOCS)) db.createObjectStore(DOCS, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

let dbPromise: Promise<IDBDatabase> | null = null;
const db = () => (dbPromise ??= open());

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/** 保存されているスタンプを、保存したときの並び順で読み込む */
export async function loadDocs(): Promise<StickerDoc[]> {
  const d = await db();
  const tx = d.transaction([DOCS, META], 'readonly');
  const all = new Promise<StickerDoc[]>((res, rej) => {
    const r = tx.objectStore(DOCS).getAll();
    r.onsuccess = () => res(r.result as StickerDoc[]);
    r.onerror = () => rej(r.error);
  });
  const order = new Promise<string[]>((res, rej) => {
    const r = tx.objectStore(META).get('order');
    r.onsuccess = () => res((r.result as string[] | undefined) ?? []);
    r.onerror = () => rej(r.error);
  });
  const [docs, ids] = await Promise.all([all, order]);
  const rank = new Map(ids.map((id, i) => [id, i]));
  return docs
    .map((doc) => {
      // 古い保存データへの後方互換と、途中で止まった判定のやり直し
      const analysis = doc.analysis ?? null;
      return { ...doc, analysis: analysis?.status === 'running' ? { ...analysis, status: 'pending' as const } : analysis };
    })
    .sort((a, b) => (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9));
}

/** 変わったスタンプだけ書き込み、消えたスタンプを削除する */
export async function saveDocs(docs: StickerDoc[], changed: StickerDoc[], removedIds: string[]): Promise<void> {
  const d = await db();
  const tx = d.transaction([DOCS, META], 'readwrite');
  const store = tx.objectStore(DOCS);
  for (const id of removedIds) store.delete(id);
  for (const doc of changed) store.put(doc);
  tx.objectStore(META).put(docs.map((x) => x.id), 'order');
  await done(tx);
}

export async function clearAll(): Promise<void> {
  const d = await db();
  const tx = d.transaction([DOCS, META], 'readwrite');
  tx.objectStore(DOCS).clear();
  tx.objectStore(META).clear();
  await done(tx);
}
