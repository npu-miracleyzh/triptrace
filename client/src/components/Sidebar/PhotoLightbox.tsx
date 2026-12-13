import { getFullPhotoUrl } from '../../api/client';
import { useEffect, useCallback } from 'react';
import type { Photo } from '../../types';

interface PhotoLightboxProps {
  photos: Photo[];
  currentIndex: number;
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
}

export default function PhotoLightbox({ photos, currentIndex, onClose, onPrev, onNext }: PhotoLightboxProps) {
  const photo = photos[currentIndex];

  const handleKey = useCallback((e: KeyboardEvent) => {
    if (e.key === 'Escape') onClose();
    if (e.key === 'ArrowLeft') onPrev();
    if (e.key === 'ArrowRight') onNext();
  }, [onClose, onPrev, onNext]);

  useEffect(() => {
    document.addEventListener('keydown', handleKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', handleKey);
      document.body.style.overflow = '';
    };
  }, [handleKey]);

  if (!photo) return null;

  return (
    <div style={{
      position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
      background: 'rgba(0,0,0,0.92)', zIndex: 99999,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
    }} onClick={onClose}>
      {/* 左箭头 */}
      {photos.length > 1 && (
        <button onClick={e => { e.stopPropagation(); onPrev(); }}
          style={{
            position: 'absolute', left: 20, top: '50%', transform: 'translateY(-50%)',
            background: 'rgba(255,255,255,0.2)', border: 'none', color: 'white',
            fontSize: 36, width: 50, height: 80, borderRadius: 8, cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            zIndex: 2,
          }}>
          ‹
        </button>
      )}

      {/* 图片 */}
      <img src={getFullPhotoUrl(photo.id)} alt=""
        onClick={e => e.stopPropagation()}
        style={{
          maxWidth: '90vw', maxHeight: '85vh',
          objectFit: 'contain', borderRadius: 4,
          boxShadow: '0 4px 24px rgba(0,0,0,0.5)',
        }}
      />

      {/* 右箭头 */}
      {photos.length > 1 && (
        <button onClick={e => { e.stopPropagation(); onNext(); }}
          style={{
            position: 'absolute', right: 20, top: '50%', transform: 'translateY(-50%)',
            background: 'rgba(255,255,255,0.2)', border: 'none', color: 'white',
            fontSize: 36, width: 50, height: 80, borderRadius: 8, cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            zIndex: 2,
          }}>
          ›
        </button>
      )}

      {/* 底部信息 */}
      <div style={{
        position: 'absolute', bottom: 20, left: '50%', transform: 'translateX(-50%)',
        color: 'white', fontSize: 13, background: 'rgba(0,0,0,0.6)',
        padding: '6px 16px', borderRadius: 20,
      }}>
        {currentIndex + 1} / {photos.length}
        {photo.shoot_time && <> · {new Date(photo.shoot_time).toLocaleDateString('zh-CN')}</>}
      </div>

      {/* 关闭按钮 */}
      <button onClick={onClose} style={{
        position: 'absolute', top: 16, right: 20,
        background: 'rgba(255,255,255,0.2)', border: 'none', color: 'white',
        fontSize: 20, width: 40, height: 40, borderRadius: '50%', cursor: 'pointer',
      }}>
        ✕
      </button>
    </div>
  );
}
