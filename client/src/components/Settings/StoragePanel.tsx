import { useState, useEffect, useCallback } from 'react';
import { fetchStorageStats, archiveAllTrips, fetchUnarchivedTrips } from '../../api/client';
import type { StorageStats } from '../../api/client';

export default function StoragePanel() {
  const [stats, setStats] = useState<StorageStats | null>(null);
  const [unarchived, setUnarchived] = useState<number>(0);
  const [archiving, setArchiving] = useState(false);
  const [message, setMessage] = useState<string>('');

  const loadStats = useCallback(async () => {
    try {
      const [s, u] = await Promise.all([
        fetchStorageStats(),
        fetchUnarchivedTrips(),
      ]);
      setStats(s);
      setUnarchived(u.length);
    } catch {
      // 静默
    }
  }, []);

  useEffect(() => { loadStats(); }, [loadStats]);

  const handleArchiveAll = async () => {
    if (!confirm('将把所有旅行照片打包为 .zip 归档，并删除原图。归档后查看照片时会自动按需解压。\n\n确定继续？')) return;
    setArchiving(true);
    setMessage('');
    try {
      const result = await archiveAllTrips();
      const savedGB = (result.savedBytes / (1024 * 1024 * 1024)).toFixed(2);
      setMessage(result.errors.length ? result.errors.join("，") : `✅ 已归档 ${result.archived} 个旅行，节省约 ${savedGB} GB`);
      await loadStats();
    } catch (e: any) {
      setMessage(`❌ 归档失败: ${e.message}`);
    } finally {
      setArchiving(false);
    }
  };

  return (
    <div className="storage-panel">
      <h4>💾 存储空间</h4>

      {stats && (
        <>
          <div className="storage-stat-total">
            <span>📦 总占用</span>
            <span style={{ color: 'var(--color-primary)', fontSize: 16 }}>{stats.formatted}</span>
          </div>
          <div className="storage-stats-grid">
            <div className="storage-stat-item">
              <div className="stat-label">🖼️ 原图</div>
              <div className="stat-value">
                {formatBytes(stats.photosDir.size)} ({stats.photosDir.fileCount} 张)
              </div>
            </div>
            <div className="storage-stat-item">
              <div className="stat-label">🖼️ 缩略图</div>
              <div className="stat-value">
                {formatBytes(stats.thumbnailsDir.size)} ({stats.thumbnailsDir.fileCount} 张)
              </div>
            </div>
            <div className="storage-stat-item">
              <div className="stat-label">📦 归档</div>
              <div className="stat-value">
                {formatBytes(stats.archivesDir.size)} ({stats.archivesDir.fileCount} 个)
              </div>
            </div>
            <div className="storage-stat-item">
              <div className="stat-label">待处理文件</div>
              <div className="stat-value">
                {formatBytes(stats.uploadsDir.size)} ({stats.uploadsDir.fileCount} 个)
              </div>
            </div>
          </div>

          {unarchived > 0 && (
            <div style={{ marginBottom: 12, fontSize: 12, color: 'var(--color-text-secondary)' }}>
              ⚠️ {unarchived} 个旅行尚未归档
            </div>
          )}

          <button
            className="storage-archive-btn primary"
            onClick={handleArchiveAll}
            disabled={archiving || unarchived === 0}
          >
            {archiving ? '⏳ 归档中...' : unarchived > 0 ? `📦 归档全部旅行` : '✅ 全部已归档'}
          </button>

          {message && (
            <div style={{ marginTop: 8, fontSize: 12, color: message.startsWith('✅') ? 'var(--color-success)' : 'var(--color-danger)' }}>
              {message}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`;
}
