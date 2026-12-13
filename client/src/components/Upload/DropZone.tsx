import { useState, useRef, useCallback, type DragEvent, type ChangeEvent } from 'react';

interface DropZoneProps {
  onFiles: (files: File[]) => void;
  disabled?: boolean;
}

const IMAGE_AND_ZIP = '.jpg,.jpeg,.png,.heic,.heif,.webp,.gif,.bmp,.tiff,.tif,.zip';

/** Recursively read files from a directory entry */
async function readDirectoryEntry(entry: FileSystemDirectoryEntry): Promise<File[]> {
  const files: File[] = [];
  const reader = entry.createReader();

  const readBatch = (): Promise<FileSystemEntry[]> =>
    new Promise((resolve, reject) => { reader.readEntries(resolve, reject); });

  let batch = await readBatch();
  while (batch.length > 0) {
    for (const entry of batch) {
      if (entry.isFile) {
        const file = await new Promise<File>((resolve, reject) => {
          (entry as FileSystemFileEntry).file(resolve, reject);
        });
        const ext = file.name.split('.').pop()?.toLowerCase() || '';
        if (['jpg','jpeg','png','heic','heif','webp','gif','bmp','tiff','tif','zip'].includes(ext)) {
          files.push(file);
        }
      } else if (entry.isDirectory) {
        const sub = await readDirectoryEntry(entry as FileSystemDirectoryEntry);
        files.push(...sub);
      }
    }
    batch = await readBatch();
  }
  return files;
}

/** Extract files from DataTransferItems with folder support */
async function getFilesFromDataTransfer(dataTransfer: DataTransfer): Promise<File[]> {
  const files: File[] = [];
  const items = dataTransfer.items;
  if (items && items.length > 0) {
    const entries: FileSystemEntry[] = [];
    for (let i = 0; i < items.length; i++) {
      const entry = items[i].webkitGetAsEntry?.();
      if (entry) entries.push(entry);
    }
    if (entries.length > 0) {
      for (const entry of entries) {
        if (entry.isFile) {
          const file = await new Promise<File>((resolve, reject) => {
            (entry as FileSystemFileEntry).file(resolve, reject);
          });
          files.push(file);
        } else if (entry.isDirectory) {
          const sub = await readDirectoryEntry(entry as FileSystemDirectoryEntry);
          files.push(...sub);
        }
      }
      return files;
    }
  }
  // Fallback
  for (let i = 0; i < dataTransfer.files.length; i++) {
    files.push(dataTransfer.files[i]);
  }
  return files;
}

export default function DropZone({ onFiles, disabled }: DropZoneProps) {
  const [active, setActive] = useState(false);
  const [scanning, setScanning] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const handleDragOver = useCallback((e: DragEvent) => {
    e.preventDefault(); e.stopPropagation();
    if (!disabled) setActive(true);
  }, [disabled]);

  const handleDragLeave = useCallback((e: DragEvent) => {
    e.preventDefault(); e.stopPropagation();
    setActive(false);
  }, []);

  const handleDrop = useCallback(async (e: DragEvent) => {
    e.preventDefault(); e.stopPropagation();
    setActive(false);
    if (disabled) return;
    setScanning(true);
    try {
      const files = await getFilesFromDataTransfer(e.dataTransfer);
      if (files.length > 0) onFiles(files);
    } catch (err) {
      console.error('Drop error:', err);
    } finally {
      setScanning(false);
    }
  }, [disabled, onFiles]);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.length) onFiles(Array.from(e.target.files));
    e.target.value = ''; // reset so same file can be re-selected
  };

  return (
    <div
      className={`drop-zone ${active ? 'active' : ''}`}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      style={disabled ? { opacity: 0.5, cursor: 'not-allowed' } : {}}
    >
      {/* Hidden: file picker (images + zip) */}
      <input
        ref={fileInputRef}
        type="file" multiple
        accept={IMAGE_AND_ZIP}
        onChange={handleFileChange}
        style={{ display: 'none' }}
      />
      {/* Hidden: folder picker */}
      <input
        ref={folderInputRef}
        type="file" multiple
        // @ts-ignore webkitdirectory
        {...{ webkitdirectory: '', directory: '' }}
        onChange={handleFileChange}
        style={{ display: 'none' }}
      />

      <div className="drop-icon">{scanning ? '🔍' : '📁'}</div>
      <div className="drop-text">
        {scanning ? '正在扫描文件夹...' :
         active ? '松开以上传' :
         '拖拽照片、文件夹或 ZIP 到此处'}
      </div>
      <div className="drop-hint">支持 JPEG / PNG / HEIC / WebP · 文件夹 · .zip 压缩包</div>

      <div style={{ display: 'flex', gap: 12, marginTop: 16, justifyContent: 'center' }}>
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); fileInputRef.current?.click(); }}
          disabled={disabled || scanning}
          style={{
            padding: '8px 16px', fontSize: 13, fontWeight: 500,
            background: 'var(--color-primary)', color: 'white',
            border: 'none', borderRadius: 8, cursor: 'pointer',
          }}
        >
          📷 选择文件
        </button>
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); folderInputRef.current?.click(); }}
          disabled={disabled || scanning}
          style={{
            padding: '8px 16px', fontSize: 13, fontWeight: 500,
            background: 'var(--color-surface)', color: 'var(--color-text)',
            border: '1px solid var(--color-border)', borderRadius: 8, cursor: 'pointer',
          }}
        >
          📂 选择文件夹
        </button>
      </div>
    </div>
  );
}
