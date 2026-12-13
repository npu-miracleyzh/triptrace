import { useState, useMemo, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import DropZone from '../components/Upload/DropZone';
import ProgressBar from '../components/Upload/ProgressBar';
import { useUpload } from '../hooks/useUpload';
import { fetchLocalFiles } from '../api/client';

const ONE_GB = 1024 * 1024 * 1024;

function formatSize(bytes: number): string {
  if (bytes >= ONE_GB) return `${(bytes / ONE_GB).toFixed(1)} GB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export default function UploadPage() {
  const displayState = useUpload();
  const { uploading, result, upload, processLocal, cancel, reset } = displayState;
  const [files, setFiles] = useState<File[]>([]);
  const navigate = useNavigate();

  // 已有文件列表
  const [localFiles, setLocalFiles] = useState<Array<{ name: string; size: number; sizeFormatted: string; isZip: boolean }>>([]);
  const totalSize = useMemo(() => files.reduce((sum, f) => sum + f.size, 0), [files]);
  const isLargeUpload = totalSize > 10 * ONE_GB;

  // 页面加载时获取 uploads 中已有的文件列表
  useEffect(() => {
    fetchLocalFiles()
      .then(data => setLocalFiles(data.files || []))
      .catch(() => {}); // 静默失败，不影响主流程
  }, [result]); // 上传完成后重新刷新列表

  const handleFiles = (newFiles: FileList | File[]) => {
    const fileArray = Array.from(newFiles);
    setFiles(prev => [...prev, ...fileArray]);
  };

  const handleUpload = async () => {
    if (files.length === 0) return;
    await upload(files);
  };

  const handleProcessLocal = (filename: string) => processLocal([filename]);
  const handleProcessAllLocal = () => processLocal(localFiles.map(f => f.name));

  const handleDone = () => {
    reset();
    navigate('/tripmap');
  };

  const removeFile = (index: number) => {
    setFiles(prev => prev.filter((_, i) => i !== index));
  };

  /** 取文件基本名（去掉时间戳前缀） */
  const displayName = (raw: string) => {
    // multer 生成的文件名格式: timestamp-uuid-originalname
    // 尝试取最后一个 - 之后的部分
    const parts = raw.split('-');
    if (parts.length > 2 && raw.includes('.')) {
      // 取从倒数第二个开始（因为 uuid 最后一段不含 .）
      return parts.slice(-1)[0] || raw;
    }
    return raw;
  };

  return (
    <div className="upload-page">
      <div className="upload-container">
        <Link to="/tripmap" style={{ fontSize: 14, color: 'var(--color-primary)', textDecoration: 'none' }}>
          ← 返回地图
        </Link>
        <h2 style={{ marginTop: 16 }}>导入照片</h2>
        <p className="subtitle">选择带定位的原图或 ZIP。没有 GPS 的照片会跳过，拍摄时间用于划分行程。</p>

        {!displayState.result ? (
          <>
            <DropZone onFiles={handleFiles} disabled={uploading} />

            {/* ====== 已有文件（可直接处理，跳过上传） ====== */}
            {localFiles.length > 0 && !displayState.uploading && (
              <div style={{
                marginTop: 20, padding: '12px 16px',
                background: 'var(--color-surface)',
                border: '1px solid var(--color-border)', borderRadius: 8,
              }}>
                <div style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                  marginBottom: 8,
                }}>
                  <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--color-text-secondary)' }}>
                    本地待处理文件 · {localFiles.length} 个
                  </span>
                  <button
                    onClick={handleProcessAllLocal}
                    style={{
                      padding: '4px 10px', fontSize: 11, fontWeight: 600,
                      background: 'var(--color-primary)', color: 'white',
                      border: 'none', borderRadius: 4, cursor: 'pointer',
                    }}
                  >
                    处理全部 ({localFiles.length})
                  </button>
                </div>
                {localFiles.some(f => f.isZip) && <p style={{ fontSize: 12, marginBottom: 8 }}>
                  本地 ZIP 会保留。重复处理同一个压缩包会再次导入照片。
                </p>}
                {localFiles.slice(0, 10).map((f, i) => (
                  <div key={i} style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                    padding: '6px 0', borderBottom: i < localFiles.length - 1 ? '1px solid var(--color-border)' : 'none',
                    fontSize: 13,
                  }}>
                    <span>
                      {f.isZip ? '📦' : '📷'} <span title={f.name}>{displayName(f.name)}</span>
                    </span>
                    <span style={{ color: 'var(--color-text-secondary)', fontSize: 12 }}>
                      {f.sizeFormatted}
                    </span>
                    <button
                      onClick={() => handleProcessLocal(f.name)}
                      style={{
                        padding: '4px 12px', fontSize: 12, fontWeight: 600,
                        background: 'var(--color-success)', color: 'white',
                        border: 'none', borderRadius: 4, cursor: 'pointer',
                        marginLeft: 8,
                      }}
                    >
                      处理
                    </button>
                  </div>
                ))}
                {localFiles.length > 10 && (
                  <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 6, textAlign: 'center' }}>
                    ... 还有 {localFiles.length - 10} 个文件（可使用「处理全部」按钮）
                  </div>
                )}
              </div>
            )}

            {/* ====== 新上传的文件列表 ====== */}
            {files.length > 0 && (
              <div className="file-list">
                <div style={{
                  display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                  padding: '8px 0', borderBottom: '1px solid var(--color-border)',
                  marginBottom: 8, fontSize: 13, fontWeight: 600,
                }}>
                  <span>已选择 {files.length} 个文件</span>
                  <span style={{ color: isLargeUpload ? 'var(--color-warning)' : 'var(--color-text-secondary)' }}>
                    总计 {formatSize(totalSize)}
                    {isLargeUpload ? ' ⚠' : ''}
                  </span>
                </div>
                {isLargeUpload && (
                  <div style={{
                    padding: '8px 12px', marginBottom: 8, fontSize: 12,
                    background: 'rgba(255, 193, 7, 0.1)', color: 'var(--color-warning)',
                    borderLeft: '3px solid var(--color-warning)', borderRadius: 4,
                  }}>
                    ⚠️ 大文件上传提示：{formatSize(totalSize)} 较大，上传可能需要较长时间，请耐心等待，不要关闭页面。如果网络不稳定，建议拆分为多个小压缩包分批上传。
                  </div>
                )}
                {files.map((file, i) => (
                  <div key={i} className="file-item">
                    <span className="file-name">📷 {file.name}</span>
                    <span style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
                      {formatSize(file.size)}
                    </span>
                    {!uploading && (
                      <button
                        onClick={() => removeFile(i)}
                        style={{
                          background: 'none', border: 'none', cursor: 'pointer',
                          color: 'var(--color-danger)', fontSize: 16, marginLeft: 8,
                        }}
                      >
                        ✕
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            <ProgressBar
              progress={displayState.progress}
              uploading={displayState.uploading}
              phase={displayState.phase}
              fileCount={files.length}
              fileProgress={displayState.fileProgress || null}
              result={displayState.result}
              error={displayState.error}
            />

            {displayState.uploading && (
              <button
                onClick={cancel}
                style={{
                  width: '100%', marginTop: 12, padding: '10px 24px',
                  background: 'var(--color-danger)', color: 'white',
                  border: 'none', borderRadius: 8, fontSize: 14, fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {displayState.phase === 'processing' ? '停止等待（后台继续处理）' : '取消上传'}
              </button>
            )}

            {files.length > 0 && !displayState.uploading && !displayState.result && (
              <button
                onClick={handleUpload}
                style={{
                  width: '100%', marginTop: 20, padding: '12px 24px',
                  background: 'var(--color-primary)', color: 'white',
                  border: 'none', borderRadius: 8, fontSize: 16, fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                开始处理 ({files.length} 个文件)
              </button>
            )}
          </>
        ) : (
          <div style={{ textAlign: 'center', marginTop: 24 }}>
            <div style={{ fontSize: 48, marginBottom: 16 }}>🎉</div>
            <h3>导入结果</h3>
            <p style={{ color: 'var(--color-text-secondary)', marginTop: 8 }}>
              已入库 {displayState.result.uploaded} 张照片
              {displayState.result.videoCount ? (
                <span style={{ color: '#7c3aed', fontWeight: 600 }}>
                  {' · '}🎬 {displayState.result.videoCount} 个视频已分离
                </span>
              ) : null}
              {displayState.result.skipped ? ' · 跳过 ' + displayState.result.skipped + ' 张无定位照片' : ''}
            </p>
            {displayState.result.errors && displayState.result.errors.length > 0 && (
              <div style={{ marginTop: 12, textAlign: 'left' }}>
                <p style={{ color: 'var(--color-danger)', fontSize: 13 }}>
                  {displayState.result.errors.length} 个文件处理失败：
                </p>
                {displayState.result.errors.map((e, i) => (
                  <div key={i} style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
                    · {e.filename}: {e.error}
                  </div>
                ))}
              </div>
            )}
            <div style={{ marginTop: 24, display: 'flex', gap: 12, justifyContent: 'center' }}>
              <button
                onClick={() => { reset(); setFiles([]); }}
                style={{
                  padding: '10px 24px',
                  background: 'var(--color-surface)', color: 'var(--color-text)',
                  border: '1px solid var(--color-border)', borderRadius: 8,
                  fontSize: 14, cursor: 'pointer',
                }}
              >
                继续上传
              </button>
              <button
                onClick={handleDone}
                style={{
                  padding: '10px 24px',
                  background: 'var(--color-primary)', color: 'white',
                  border: 'none', borderRadius: 8,
                  fontSize: 14, fontWeight: 600, cursor: 'pointer',
                }}
              >
                查看地图
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
