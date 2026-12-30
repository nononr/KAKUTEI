import JSZip from 'jszip';
import { JournalEntry, StoredDocument, UserSettings } from '../types';

export interface KakuteiZipManifest {
  app: 'KAKUTEI';
  version: 2;
  exportedAt: string;
  entriesCount: number;
  documentsCount: number;
  entries: JournalEntry[];
  settings?: Partial<UserSettings>;
}

interface StoredDocZipMeta extends Omit<StoredDocument, 'fileData' | 'previewPages'> {
  filePath?: string;
  fileMime?: string;
  previewPaths?: string[];
}

function parseDataUrl(dataUrl: string): { mime: string; base64: string } | null {
  const match = dataUrl.match(/^data:([^;]+);base64,([\s\S]+)$/);
  if (!match) return null;
  return { mime: match[1], base64: match[2] };
}

function sanitizeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 100) || 'document';
}

function inferMimeFromName(name: string, fileType: StoredDocument['fileType']): string {
  const lower = name.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.xlsx')) return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  if (lower.endsWith('.xls')) return 'application/vnd.ms-excel';
  if (lower.endsWith('.csv')) return 'text/csv';
  if (fileType === 'pdf') return 'application/pdf';
  if (fileType === 'image') return 'image/jpeg';
  return 'application/octet-stream';
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

/**
 * 仕訳（ゴミ箱含む）＋証憑保管庫（画像・PDF・Excel等）＋設定を
 * 1つの ZIP ファイルにまとめる完全バックアップ生成関数。
 */
export async function buildFullZipBackup(params: {
  entries: JournalEntry[];
  documents: StoredDocument[];
  settings: UserSettings;
}): Promise<{ blob: Blob; fileName: string; entriesCount: number; documentsCount: number }> {
  const zip = new JSZip();
  const docsFolder = zip.folder('documents');
  const previewsFolder = docsFolder?.folder('previews');

  const docMetas: StoredDocZipMeta[] = [];

  for (let i = 0; i < params.documents.length; i++) {
    const doc = params.documents[i];
    const { fileData, previewPages, ...rest } = doc;
    const meta: StoredDocZipMeta = { ...rest };

    if (fileData && docsFolder) {
      const parsed = parseDataUrl(fileData);
      if (parsed) {
        const safeName = `${sanitizeFileName(doc.id)}_${sanitizeFileName(doc.fileName)}`;
        docsFolder.file(safeName, parsed.base64, { base64: true });
        meta.filePath = `documents/${safeName}`;
        meta.fileMime = parsed.mime;
      }
    }

    if (Array.isArray(previewPages) && previewPages.length > 0 && previewsFolder) {
      const previewPaths: string[] = [];
      for (let pIdx = 0; pIdx < previewPages.length; pIdx++) {
        const parsed = parseDataUrl(previewPages[pIdx]);
        if (parsed) {
          const pName = `${sanitizeFileName(doc.id)}_p${pIdx}.jpg`;
          previewsFolder.file(pName, parsed.base64, { base64: true });
          previewPaths.push(`documents/previews/${pName}`);
        }
      }
      if (previewPaths.length > 0) {
        meta.previewPaths = previewPaths;
      }
    }

    docMetas.push(meta);
  }

  const manifest: KakuteiZipManifest = {
    app: 'KAKUTEI',
    version: 2,
    exportedAt: new Date().toISOString(),
    entriesCount: params.entries.length,
    documentsCount: params.documents.length,
    entries: params.entries,
    settings: params.settings,
  };

  zip.file('kakutei-backup.json', JSON.stringify(manifest, null, 2));
  if (docsFolder) {
    docsFolder.file('meta.json', JSON.stringify(docMetas, null, 2));
  }

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  const dateStr = new Date().toISOString().split('T')[0];
  const fileName = `KAKUTEI_full_backup_${dateStr}.zip`;
  return {
    blob,
    fileName,
    entriesCount: params.entries.length,
    documentsCount: params.documents.length,
  };
}

export interface ParsedFullZipBackup {
  entries: JournalEntry[];
  documents: StoredDocument[];
  settings?: Partial<UserSettings>;
  exportedAt?: string;
}

/**
 * ファイル先頭バイトが ZIP ("PK\x03\x04") か判定する。
 */
export async function isZipFile(file: File): Promise<boolean> {
  if (file.name.toLowerCase().endsWith('.zip') || file.type === 'application/zip' || file.type === 'application/x-zip-compressed') {
    return true;
  }
  try {
    const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    return head.length >= 4 && head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;
  } catch {
    return false;
  }
}

/**
 * KAKUTEI 完全バックアップ ZIP を読み込み、仕訳・証憑（バイナリ含む）・設定を復元用データへ展開する。
 */
export async function parseFullZipBackup(file: File): Promise<ParsedFullZipBackup> {
  const zip = await JSZip.loadAsync(file);
  const manifestFile = zip.file('kakutei-backup.json');
  if (!manifestFile) {
    throw new Error('ZIP内に kakutei-backup.json が見つかりません。');
  }

  const manifestText = await manifestFile.async('string');
  const manifest = JSON.parse(manifestText) as Partial<KakuteiZipManifest>;
  if (!Array.isArray(manifest.entries)) {
    throw new Error('仕訳データの形式が正しくありません。');
  }

  const normalizedEntries: JournalEntry[] = manifest.entries
    .filter((item) => item && typeof item.date === 'string' && typeof item.debitAccount === 'string' && typeof item.creditAccount === 'string')
    .map((item, idx) => {
      const dAmt = Number(item.debitAmount);
      const cAmt = Number(item.creditAmount ?? item.debitAmount);
      return {
        ...item,
        id: item.id || `zip-import-${Date.now()}-${idx}`,
        debitAmount: Number.isFinite(dAmt) ? dAmt : 0,
        creditAmount: Number.isFinite(cAmt) ? cAmt : 0,
        description: item.description || '',
      };
    })
    .filter((item) => item.debitAmount > 0 && item.creditAmount === item.debitAmount);

  const documents: StoredDocument[] = [];
  const metaFile = zip.file('documents/meta.json');
  if (metaFile) {
    try {
      const metas = JSON.parse(await metaFile.async('string')) as StoredDocZipMeta[];
      if (Array.isArray(metas)) {
        for (const meta of metas) {
          const { filePath, fileMime, previewPaths, ...rest } = meta;
          let fileData: string | undefined;
          if (filePath) {
            const entry = zip.file(filePath);
            if (entry) {
              const bytes = await entry.async('uint8array');
              const mime = fileMime || inferMimeFromName(meta.fileName, meta.fileType);
              fileData = `data:${mime};base64,${uint8ToBase64(bytes)}`;
            }
          }
          let previewPages: string[] | undefined;
          if (Array.isArray(previewPaths) && previewPaths.length > 0) {
            const loadedPreviews: string[] = [];
            for (const pPath of previewPaths) {
              const pEntry = zip.file(pPath);
              if (pEntry) {
                const bytes = await pEntry.async('uint8array');
                loadedPreviews.push(`data:image/jpeg;base64,${uint8ToBase64(bytes)}`);
              }
            }
            if (loadedPreviews.length > 0) {
              previewPages = loadedPreviews;
            }
          }
          documents.push({
            ...rest,
            fileData,
            previewPages,
          });
        }
      }
    } catch (err) {
      console.warn('Failed to parse documents/meta.json in ZIP:', err);
    }
  }

  return {
    entries: normalizedEntries,
    documents,
    settings: manifest.settings,
    exportedAt: manifest.exportedAt,
  };
}

/**
 * Blob を端末に保存（Android/iOS では共有シート対応、PC/フォールバックはダウンロード）。
 */
export async function downloadOrShareBlob(blob: Blob, fileName: string, title: string): Promise<'shared' | 'downloaded'> {
  try {
    const file = new File([blob], fileName, { type: blob.type || 'application/zip' });
    if (typeof navigator !== 'undefined' && navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({
        title,
        files: [file],
      });
      return 'shared';
    }
  } catch (err) {
    // ユーザーが共有シートをキャンセルした場合はフォールバックしない
    if (err instanceof Error && err.name === 'AbortError') {
      throw err;
    }
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', fileName);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return 'downloaded';
}

/**
 * Data URL（レシート画像・PDF等）を Blob に変換して共有シートまたはダウンロードで出力する。
 */
export async function shareDataUrlFile(
  dataUrl: string,
  fileName: string,
  title?: string
): Promise<'shared' | 'downloaded'> {
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  return downloadOrShareBlob(blob, fileName || 'document', title || fileName || 'KAKUTEI');
}
