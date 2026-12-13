import type { UploadPhase } from '../../hooks/useUpload';

interface ProgressBarProps {
  progress: number;        // 0-100
  uploading: boolean;
  phase?: UploadPhase;     // 当前阶段
  fileCount?: number;      // 文件总数量
  fileProgress?: { current: number; total: number } | null; // 文件级实时进度
  result: { uploaded: number; clustering?: { tripsCreated: number } } | null;
  error: string | null;
}

export default function ProgressBar({ progress, uploading, phase, fileCount, fileProgress, result, error }: ProgressBarProps) {
  if (!uploading && !result && !error) return null;

  const isProcessing = phase === 'processing';
  const isUploading = phase === 'uploading';

  // 文件级进度百分比
  const filePercent = fileProgress && fileProgress.total > 0
    ? Math.round((fileProgress.current / fileProgress.total) * 100)
    : 0;

  const totalFiles = fileProgress?.total || fileCount || 0;

  return (
    <div className="progress-bar-container">
      {/* 阶段提示 */}
      {uploading && (
        <div className="progress-phase">
          {isUploading && (
            <span className="phase-badge phase-uploading">📤 上传传输中</span>
          )}
          {isProcessing && (
            <span className="phase-badge phase-processing">⚙️ 服务器处理中</span>
          )}
          {totalFiles > 0 && (
            <span className="phase-file-count">
              {isProcessing && fileProgress
                ? `${fileProgress.current} / ${totalFiles} 个文件`
                : `${totalFiles} 个文件`}
            </span>
          )}
        </div>
      )}

      {/* 进度条 */}
      <div className={`progress-bar ${isProcessing && !fileProgress ? 'progress-indeterminate' : ''}`}>
        <div
          className={`progress-bar-fill ${isProcessing && !fileProgress ? 'fill-indeterminate' : ''}`}
          style={isProcessing && fileProgress
            ? { width: `${filePercent}%`, transition: 'width 0.3s ease' }
            : isProcessing
              ? undefined
              : { width: `${progress}%` }}
        />
      </div>

      {/* 状态文本 */}
      <div className="progress-text">
        {error && <span className="progress-error">❌ {error}</span>}
        {isUploading && (
          <span>
            上传中... {progress}%
            {fileCount ? `（${fileCount} 个文件，处理完成后会自动聚类）` : ''}
          </span>
        )}
        {isProcessing && (
          <span>
            {fileProgress
              ? `处理进度: ${fileProgress.current} / ${fileProgress.total} (${filePercent}%)`
              : '正在读取照片和定位信息…'}
            {fileCount ? ` · 共 ${fileCount} 个文件，请耐心等待` : ' 请耐心等待'}
          </span>
        )}
        {result && (
          <span className="progress-success">
            ✅ 成功处理 {result.uploaded} 张照片
            {result.clustering && ` · 生成 ${result.clustering.tripsCreated} 次旅行`}
          </span>
        )}
      </div>
    </div>
  );
}
