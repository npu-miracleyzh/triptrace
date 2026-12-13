import { useState } from 'react';
import type { Photo } from '../../types';
import { getThumbnailUrl, getFullPhotoUrl } from '../../api/client';

interface PhotoGridProps {
  photos: Photo[];
}

export default function PhotoGrid({ photos }: PhotoGridProps) {
  if (photos.length === 0) {
    return (
      <div className="empty-state">
        <div className="empty-icon">🖼️</div>
        <h3>暂无照片</h3>
        <p>该站点下还没有照片</p>
      </div>
    );
  }

  return (
    <div className="photo-grid">
      {photos.map(photo => (
        <PhotoGridItem key={photo.id} photo={photo} />
      ))}
    </div>
  );
}

function PhotoGridItem({ photo }: { photo: Photo }) {
  const [showFull, setShowFull] = useState(false);

  return (
    <>
      <div className="photo-grid-item" onClick={() => setShowFull(true)}>
        <img
          src={getThumbnailUrl(photo.id)}
          alt={photo.filename}
          loading="lazy"
          title={formatPhotoTitle(photo)}
          onError={(e) => {
            // 缩略图加载失败，回退到原图
            const img = e.target as HTMLImageElement;
            if (img.src !== photo.file_path) {
              img.src = photo.file_path;
            }
          }}
        />
        <div className="photo-info">
          {formatPhotoDate(photo.shoot_time || photo.upload_time)}
          {!photo.has_gps && ' · ⚠️'}
        </div>
      </div>

      {/* 全屏查看原图 */}
      {showFull && (
        <div className="photo-lightbox" onClick={() => setShowFull(false)}>
          <div className="photo-lightbox-content" onClick={e => e.stopPropagation()}>
            <button className="lightbox-close" onClick={() => setShowFull(false)}>✕</button>
            <img
              src={getFullPhotoUrl(photo.id)}
              alt={photo.filename}
              onError={(e) => {
                (e.target as HTMLImageElement).src = photo.file_path;
              }}
            />
            <div className="lightbox-info">
              {photo.filename}<br/>
              {formatPhotoTitle(photo)}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function formatPhotoTitle(photo: Photo): string {
  const parts: string[] = [];
  if (photo.shoot_time) {
    parts.push(new Date(photo.shoot_time).toLocaleString('zh-CN'));
  }
  if (photo.device) {
    parts.push(photo.device);
  }
  return parts.join(' · ') || photo.filename;
}

function formatPhotoDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  } catch { return iso; }
}
