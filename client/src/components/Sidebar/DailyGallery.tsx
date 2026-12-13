import { day } from '../../utils/journeys';
import { useState, useRef, useEffect, useCallback } from 'react';
import type { Photo } from '../../types';
import { getThumbnailUrl, getFullPhotoUrl } from '../../api/client';
import LazyImage from '../common/LazyImage';

const BATCH_SIZE = 50; // 每批加载 50 张

interface DailyGalleryProps {
  photos: Photo[];
  loading: boolean;
}

export default function DailyGallery({ photos, loading }: DailyGalleryProps) {
  const [selectedPhoto, setSelectedPhoto] = useState<Photo | null>(null);
  const [visibleCount, setVisibleCount] = useState(BATCH_SIZE);
  const sentinelRef = useRef<HTMLDivElement>(null);

  // 展示的照片（分页）
  const visiblePhotos = photos.slice(0, visibleCount);
  const hasMore = visibleCount < photos.length;

  // 滚动到底部时加载更多
  const loadMore = useCallback(() => {
    setVisibleCount(prev => Math.min(prev + BATCH_SIZE, photos.length));
  }, [photos.length]);

  useEffect(() => {
    if (!hasMore) return;
    const sentinel = sentinelRef.current;
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          loadMore();
        }
      },
      { rootMargin: '400px' },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, loadMore]);

  // photos 变化时重置分页
  useEffect(() => {
    setVisibleCount(BATCH_SIZE);
  }, [photos]);

  if (loading) {
    return (
      <div style={{
        flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: '#f8fafc', color: '#94a3b8',
      }}>
        <div className="loading-container"><div className="spinner" /><span>加载中...</span></div>
      </div>
    );
  }

  if (photos.length === 0) {
    return (
      <div style={{
        flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: '#f8fafc', color: '#94a3b8', flexDirection: 'column', gap: 12,
      }}>
        <div style={{ fontSize: 48 }}>📂</div>
        <div style={{ fontSize: 16 }}>日常存档 — 这些照片不参与旅行聚类和地图展示</div>
        <div style={{ fontSize: 13 }}>在左侧面板中可以标记照片为旅行</div>
      </div>
    );
  }

  // Stats
  const dateSet = new Set<string>();
  photos.forEach(p => dateSet.add(day(p.shoot_time || p.upload_time)));
  const dateRange = Array.from(dateSet).sort();
  const firstDate = dateRange[0];
  const lastDate = dateRange[dateRange.length - 1];

  return (
    <div style={{
      flex: 1, display: 'flex', flexDirection: 'column',
      background: '#f8fafc', overflow: 'hidden',
    }}>
      {/* Stats bar */}
      <div style={{
        padding: '16px 24px', background: 'var(--color-surface)',
        borderBottom: '1px solid var(--color-border)',
        display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'center',
      }}>
        <div style={{ fontSize: 16, fontWeight: 700 }}>
          📂 日常存档
        </div>
        <div style={{ display: 'flex', gap: 16, fontSize: 13, color: '#64748b' }}>
          <span>📸 <strong>{photos.length}</strong> 张照片</span>
          <span>📅 <strong>{dateSet.size}</strong> 天</span>
          {firstDate && (
            <span>📆 {firstDate}{lastDate !== firstDate ? ` ~ ${lastDate}` : ''}</span>
          )}
          {hasMore && (
            <span style={{ color: 'var(--color-primary)' }}>
              已加载 {visibleCount}/{photos.length}
            </span>
          )}
        </div>
      </div>

      {/* Scrollable photo grid */}
      <div style={{
        flex: 1, overflowY: 'auto', padding: 16,
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))',
        gap: 8,
        alignContent: 'start',
      }}>
        {visiblePhotos.map(p => (
          <div
            key={p.id}
            style={{
              aspectRatio: '1',
              borderRadius: 8,
              overflow: 'hidden',
              cursor: 'pointer',
              transition: 'transform 0.2s',
              position: 'relative',
              background: '#e2e8f0',
            }}
            onClick={() => setSelectedPhoto(p)}
            onMouseEnter={(e) => {
              (e.currentTarget.style.transform = 'scale(1.03)');
            }}
            onMouseLeave={(e) => {
              (e.currentTarget.style.transform = 'scale(1)');
            }}
          >
            <LazyImage
              src={getThumbnailUrl(p.id)}
              fallbackSrc={p.file_path}
              alt={p.filename || 'photo'}
              style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              rootMargin="400px"
            />
            {/* Photo info overlay */}
            <div style={{
              position: 'absolute', bottom: 0, left: 0, right: 0,
              background: 'linear-gradient(transparent, rgba(0,0,0,0.65))',
              color: 'white', fontSize: 11, padding: '6px 8px',
              pointerEvents: 'none',
            }}>
              <div style={{ fontWeight: 600 }}>
                {p.shoot_time
                  ? new Date(p.shoot_time).toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
                  : '?'}
              </div>
            </div>
          </div>
        ))}

        {/* 加载更多哨兵 */}
        {hasMore && (
          <div
            ref={sentinelRef}
            style={{
              gridColumn: '1 / -1',
              height: 60,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#94a3b8',
              fontSize: 13,
            }}
          >
            <div className="spinner" style={{ marginRight: 8 }} />
            加载更多...
          </div>
        )}
      </div>

      {/* Lightbox */}
      {selectedPhoto && (
        <div
          style={{
            position: 'fixed', inset: 0, zIndex: 6000,
            background: 'rgba(0,0,0,0.92)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            backdropFilter: 'blur(8px)',
          }}
          onClick={() => setSelectedPhoto(null)}
        >
          <div style={{ position: 'relative', maxWidth: '95vw', maxHeight: '95vh' }}
               onClick={e => e.stopPropagation()}>
            <button
              onClick={() => setSelectedPhoto(null)}
              style={{
                position: 'absolute', top: -40, right: 0,
                background: 'rgba(255,255,255,0.15)', color: 'white',
                border: 'none', borderRadius: '50%', width: 32, height: 32,
                fontSize: 16, cursor: 'pointer',
              }}
            >✕</button>
            <img
              src={getFullPhotoUrl(selectedPhoto.id)}
              alt={selectedPhoto.filename}
              style={{
                maxWidth: '95vw', maxHeight: '85vh', objectFit: 'contain',
                borderRadius: 8, boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
              }}
              onError={(e) => {
                (e.target as HTMLImageElement).src = selectedPhoto.file_path;
              }}
            />
            <div style={{
              marginTop: 8, color: 'rgba(255,255,255,0.7)', fontSize: 12,
              textAlign: 'center',
            }}>
              {selectedPhoto.filename}<br />
              {[selectedPhoto.shoot_time && new Date(selectedPhoto.shoot_time).toLocaleString('zh-CN'),
                selectedPhoto.device].filter(Boolean).join(' · ')}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
