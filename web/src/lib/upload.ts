// アップロードされたファイル・フォルダから PNG を集める
export const MAX_W = 370;
export const MAX_H = 320;

export interface PickedFile {
  file: File;
  /** フォルダごと入れたときの相対パス（なければファイル名） */
  path: string;
}

const GENERIC_NAMES = new Set(['input', 'sticker', 'original', 'fallback', 'image']);

/** PNG 以外と、正解フォルダ（gt/）の中身は読まない */
export function shouldSkip(path: string): boolean {
  const parts = path.split('/').filter(Boolean);
  return !/\.png$/i.test(path) || parts.slice(0, -1).includes('gt');
}

/** samples/A_separated/01_ohayou/input.png → 01_ohayou */
export function idFromPath(path: string): string {
  const parts = path.split('/').filter(Boolean);
  const base = (parts[parts.length - 1] ?? 'sticker').replace(/\.png$/i, '');
  const id = GENERIC_NAMES.has(base.toLowerCase()) && parts.length >= 2 ? parts[parts.length - 2] : base;
  return sanitizeId(id);
}

export function sanitizeId(id: string): string {
  const s = id.trim().replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^\.+/, '');
  return s || 'sticker';
}

export function uniqueId(id: string, taken: Set<string>): string {
  if (!taken.has(id)) return id;
  for (let n = 2; ; n++) if (!taken.has(`${id}_${n}`)) return `${id}_${n}`;
}

type Entry = FileSystemEntry;

function readEntries(dir: FileSystemDirectoryEntry): Promise<Entry[]> {
  const reader = dir.createReader();
  const all: Entry[] = [];
  return new Promise((resolve, reject) => {
    const next = () =>
      reader.readEntries((batch) => {
        if (batch.length === 0) resolve(all);
        else {
          all.push(...batch);
          next();
        }
      }, reject);
    next();
  });
}

async function walk(entry: Entry, prefix: string, out: PickedFile[]): Promise<void> {
  const path = prefix ? `${prefix}/${entry.name}` : entry.name;
  if (entry.isFile) {
    const file = await new Promise<File>((res, rej) => (entry as FileSystemFileEntry).file(res, rej));
    out.push({ file, path });
  } else if (entry.isDirectory) {
    for (const child of await readEntries(entry as FileSystemDirectoryEntry)) await walk(child, path, out);
  }
}

export async function filesFromDataTransfer(dt: DataTransfer): Promise<PickedFile[]> {
  const entries = Array.from(dt.items)
    .map((it) => (it.kind === 'file' ? it.webkitGetAsEntry?.() : null))
    .filter((e): e is Entry => !!e);
  if (entries.length === 0) return Array.from(dt.files).map((file) => ({ file, path: file.name }));
  const out: PickedFile[] = [];
  for (const e of entries) await walk(e, '', out);
  return out;
}

export function filesFromInput(list: FileList): PickedFile[] {
  return Array.from(list).map((file) => ({ file, path: file.webkitRelativePath || file.name }));
}
