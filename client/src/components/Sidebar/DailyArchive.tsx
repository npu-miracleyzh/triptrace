import { day } from '../../utils/journeys';
import { reclassifyPhoto, submitFeedback, getThumbnailUrl } from '../../api/client';
import LazyImage from '../common/LazyImage';
import type { Photo } from '../../types';

interface DailyArchiveProps {
  photos: Photo[];
  loading: boolean;
  onReclassified: () => void;
}

export default function DailyArchive({ photos, loading, onReclassified }: DailyArchiveProps) {
  // Group by date
  const grouped = new Map<string, Photo[]>();
  for (const p of photos) {
    const date = day(p.shoot_time || p.upload_time);
    if (!grouped.has(date)) grouped.set(date, []);
    grouped.get(date)!.push(p);
  }

  const handleMarkAsTravel = async (photoId: string) => {
    if (!confirm('标记为旅行并重建行程？手动合并的站点将重置。')) return;
    try {
      await reclassifyPhoto(photoId, 'travel', '用户标记为旅行');
      onReclassified?.();
    } catch (e: any) { alert('操作失败: ' + e.message); }
  };

  const handleMarkDayAsTravel = async (date: string, photoIds: string[]) => {
    if (!confirm(`将 ${date} 的 ${photoIds.length} 张照片全部标记为旅行并重建行程？手动合并的站点将重置。`)) return;
    let failed = 0;
    for (const id of photoIds) {
      try { await reclassifyPhoto(id, 'travel', '用户标记整日为旅行'); } catch { failed++; }
    }
    if (failed) { alert(failed + " 张标记失败，请重试"); onReclassified(); return; }
    try {
      await submitFeedback(date, { photoCount: photoIds.length }, true);
    } catch {}
    onReclassified?.();
  };

  if (loading) {
    return <div className="loading-container"><div className="spinner" /><span>加载中...</span></div>;
  }

  if (photos.length === 0) {
    return (
      <div className="empty-state">
        <div className="empty-icon">📂</div>
        <h3>日常存档为空</h3>
        <p>所有照片都参与了旅行聚类，或尚未执行过滤</p>
      </div>
    );
  }

  return (
    <div>
      <div style={{ fontSize: 12, color: '#64748b', marginBottom: 12, padding: '0 4px' }}>
        共 {photos.length} 张日常照片 · {grouped.size} 天
        <span style={{ marginLeft: 8, fontSize: 11 }}>
          💡 点击照片或日期旁的按钮标记旅行
        </span>
      </div>

      {Array.from(grouped.entries()).map(([date, dayPhotos]) => (
        <div key={date} style={{ marginBottom: 16 }}>
          {/* Date header */}
          <div style={{
            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
            padding: '6px 10px', background: '#f1f5f9', borderRadius: 6, marginBottom: 6,
          }}>
            <span style={{ fontSize: 13, fontWeight: 600 }}>📅 {date}</span>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <span style={{ fontSize: 11, color: '#64748b' }}>{dayPhotos.length} 张</span>
              <button
                onClick={() => handleMarkDayAsTravel(date, dayPhotos.map(p => p.id))}
                style={{
                  padding: '2px 8px', fontSize: 11, background: '#fef3c7', color: '#92400e',
                  border: '1px solid #f59e0b', borderRadius: 4, cursor: 'pointer',
                }}
              >
                ✈️ 这其实是旅行
              </button>
            </div>
          </div>

          {/* Photo thumbnails */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 4 }}>
            {dayPhotos.map(p => (
              <div
                key={p.id}
                style={{ position: 'relative', aspectRatio: '1', borderRadius: 4, overflow: 'hidden' }}
              >
                <LazyImage
                  src={getThumbnailUrl(p.id)}
                  fallbackSrc={p.file_path}
                  alt={p.filename}
                  style={{ width: '100%', height: '100%', objectFit: 'cover', cursor: 'pointer' }}
                  rootMargin="300px"
                  onClick={() => handleMarkAsTravel(p.id)}
                />
                <div style={{
                  position: 'absolute', bottom: 0, left: 0, right: 0,
                  background: 'rgba(0,0,0,0.6)', color: 'white', fontSize: 9,
                  padding: '2px 4px', display: 'flex', justifyContent: 'space-between',
                }}>
                  <span>{p.shoot_time ? new Date(p.shoot_time).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : '?'}</span>
                  <button
                    onClick={(e) => { e.stopPropagation(); handleMarkAsTravel(p.id); }}
                    style={{ background: 'none', border: 'none', color: '#fbbf24', cursor: 'pointer', fontSize: 10, padding: 0 }}
                    title="标记为旅行"
                  >
                    ✈️
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
