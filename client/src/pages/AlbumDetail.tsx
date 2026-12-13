import { useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useTripDetail } from '../hooks/useTrips';
import PhotoLightbox from '../components/Sidebar/PhotoLightbox';
import { dateRange as formatDateRange } from '../utils/journeys';
import TripSummary from '../components/Album/TripSummary';
import { wgs84ToGcj02 } from '../utils/coord';
import { MapContainer, TileLayer, Marker, Polyline, Popup } from 'react-leaflet';
import { updatePhoto, getThumbnailUrl } from '../api/client';
import L from 'leaflet';
import type { StopWithPhotos } from '../types';

const STOP_COLORS = ['#2563eb', '#dc2626', '#16a34a', '#f59e0b', '#7c3aed', '#0891b2'];

export default function AlbumDetail() {
  const { id } = useParams<{ id: string }>();
  const { trip, loading, error, reload } = useTripDetail(id || null);
  const [editingPhoto, setEditingPhoto] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({ latitude: '', longitude: '', shoot_time: '' });

  if (loading) {
    return (
      <div className="album-page" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div className="loading-container"><div className="spinner" /><span>加载中...</span></div>
      </div>
    );
  }

  if (error || !trip) {
    return (
      <div className="album-page" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div className="empty-state">
          <div className="empty-icon">⚠️</div>
          <h3>{error ? '加载失败' : '未找到'}</h3>
          <p>{error || '该旅行可能已被删除'}</p>
          <Link to="/tripmap">← 返回</Link>
        </div>
      </div>
    );
  }

  const allPhotos = trip.stops.flatMap(s => s.photos);
  const hasMapPhotos = allPhotos.some(p => p.latitude != null && p.longitude != null);
  const mapStops = trip.stops.filter(s => s.center_lat != null && s.center_lng != null);

  const handleEditPhoto = (photoId: string, photo: any) => {
    setEditingPhoto(photoId);
    setEditForm({
      latitude: photo.latitude?.toString() || '',
      longitude: photo.longitude?.toString() || '',
      shoot_time: photo.shoot_time ? new Date(photo.shoot_time).toLocaleString('sv-SE').slice(0, 16).replace(' ', 'T') : '',
    });
  };

  const handleSaveEdit = async () => {
    if (!editingPhoto) return;
    try {
      await updatePhoto(editingPhoto, {
        latitude: editForm.latitude ? Number(editForm.latitude) : undefined,
        longitude: editForm.longitude ? Number(editForm.longitude) : undefined,
        shoot_time: editForm.shoot_time ? new Date(editForm.shoot_time).toISOString() : undefined,
      });
      setEditingPhoto(null);
      await reload();
    } catch (e: any) { alert('保存失败: ' + e.message); }
  };

  return (
    <div className="album-page">
      {/* Header */}
      <div className="album-header">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <Link to="/tripmap" className="album-back">← 返回地图</Link>
            <h2>{mapStops.map((s, i) => s.city_name || '站点 ' + (i + 1)).join(' → ') || '旅行相册'}</h2>
            <div className="album-meta">
              <span>📅 {formatDateRange(trip.time_start, trip.time_end)}</span>
              <span>🏙️ {trip.stops.length} 站</span>
              <span>📷 {trip.total_photos} 张</span>
            </div>
          </div>
        </div>
      </div>

      {/* Summary */}
      <div style={{ padding: '0 40px' }}>
        <TripSummary
          summary={trip.overall_summary}
          timeStart={trip.time_start}
          timeEnd={trip.time_end}
          photoCount={trip.total_photos}
          cityCount={trip.stops.length}
        />
      </div>

      {/* Mini Map */}
      {hasMapPhotos && mapStops.length > 0 && (
        <div className="album-map-small">
          <MapContainer
            bounds={mapStops.map(s => wgs84ToGcj02(s.center_lat, s.center_lng))}
            boundsOptions={{ padding: [28, 28], maxZoom: 12 }}
            scrollWheelZoom={false}
            style={{ width: '100%', height: '100%' }}
          >
            <TileLayer attribution='&copy; OSM' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
            <TileLayer
              attribution='&copy; <a href="https://www.amap.com">高德地图</a>'
              url="https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}"
              subdomains={['1','2','3','4']}
            />
            {mapStops.map((stop, i) => (
              <Marker
                key={stop.id}
                position={wgs84ToGcj02(stop.center_lat!, stop.center_lng!)}
                icon={L.divIcon({
                  className: 'stop-marker',
                  html: `<div style="background:${STOP_COLORS[i % STOP_COLORS.length]};color:white;width:24px;height:24px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:bold;border:2px solid white;box-shadow:0 2px 4px rgba(0,0,0,0.3);">${i + 1}</div>`,
                  iconSize: [24, 24], iconAnchor: [12, 12],
                })}
              >
                <Popup>
                  <strong>{stop.city_name || `站点 ${i + 1}`}</strong>
                  <br />📷 {stop.photo_count} 张
                </Popup>
              </Marker>
            ))}
            {mapStops.length >= 2 && (
              <Polyline
                positions={mapStops.map(s => wgs84ToGcj02(s.center_lat!, s.center_lng!) as [number, number])}
                pathOptions={{ color: '#2563eb', weight: 3, opacity: 0.6, dashArray: '8 4' }}
              />
            )}
          </MapContainer>
        </div>
      )}

      {/* Stop-by-stop photos */}
      {trip.stops.map((stop, i) => (
        <StopSection
          key={stop.id}
          stop={stop}
          index={i}
          editingPhoto={editingPhoto}
          editForm={editForm}
          onEditPhoto={handleEditPhoto}
          onSaveEdit={handleSaveEdit}
          onCancelEdit={() => setEditingPhoto(null)}
          onEditFormChange={setEditForm}
        />
      ))}
    </div>
  );
}

function StopSection({
  stop, index, editingPhoto, editForm,
  onEditPhoto, onSaveEdit, onCancelEdit, onEditFormChange,
}: {
  stop: StopWithPhotos; index: number;
  editingPhoto: string | null;
  editForm: { latitude: string; longitude: string; shoot_time: string };
  onEditPhoto: (id: string, photo: any) => void;
  onSaveEdit: () => void;
  onCancelEdit: () => void;
  onEditFormChange: (f: any) => void;
}) {
  const [viewer, setViewer] = useState<number | null>(null);
  const color = STOP_COLORS[index % STOP_COLORS.length];

  return (
    <div style={{ padding: '20px 40px' }}>
      <div style={{
        display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16,
        paddingBottom: 8, borderBottom: `3px solid ${color}`,
      }}>
        <div style={{
          width: 28, height: 28, borderRadius: '50%', background: color,
          color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: 13, fontWeight: 'bold', flexShrink: 0,
        }}>{index + 1}</div>
        <div>
          <h3 style={{ fontSize: 18, margin: 0 }}>{stop.city_name || `站点 ${index + 1}`}</h3>
          <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
            {stop.time_start && stop.time_end && <span>{formatDateRange(stop.time_start, stop.time_end)} · </span>}
            📷 {stop.photo_count} 张
          </div>
        </div>
      </div>

      {stop.stop_summary && (
        <p style={{ fontSize: 14, lineHeight: 1.7, color: 'var(--color-text)', marginBottom: 16 }}>
          {stop.stop_summary}
        </p>
      )}

      {viewer !== null && <PhotoLightbox photos={stop.photos} currentIndex={viewer}
        onClose={() => setViewer(null)}
        onPrev={() => setViewer(Math.max(0, viewer - 1))}
        onNext={() => setViewer(Math.min(stop.photos.length - 1, viewer + 1))} />}

      <div className="photo-grid">
        {stop.photos.map((photo, position) => (
          <div key={photo.id} className="photo-grid-item" style={{ position: 'relative' }}>
            <img onClick={() => setViewer(position)} src={getThumbnailUrl(photo.id)} alt={photo.filename} loading="lazy" />
            <button
              onClick={() => onEditPhoto(photo.id, photo)}
              title="编辑信息"
              style={{
                position: 'absolute', top: 4, right: 4, zIndex: 5,
                background: 'rgba(0,0,0,0.5)', color: 'white', border: 'none',
                borderRadius: 4, padding: '2px 6px', fontSize: 11, cursor: 'pointer',
              }}
            >
              ✏️
            </button>
            <div className="photo-info">
              {formatPhotoDate(photo.shoot_time || photo.upload_time)}
              {!photo.has_gps && ' · ⚠️ 无GPS'}
            </div>
            {/* Inline editor */}
            {editingPhoto === photo.id && (
              <div style={{
                position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.8)',
                borderRadius: 8, padding: 12, display: 'flex', flexDirection: 'column',
                gap: 6, zIndex: 10, color: 'white', fontSize: 12,
              }}>
                <label>纬度 <input value={editForm.latitude} onChange={e => onEditFormChange({ ...editForm, latitude: e.target.value })}
                  style={{ width: '100%', padding: 2, fontSize: 11, borderRadius: 3, border: 'none' }} /></label>
                <label>经度 <input value={editForm.longitude} onChange={e => onEditFormChange({ ...editForm, longitude: e.target.value })}
                  style={{ width: '100%', padding: 2, fontSize: 11, borderRadius: 3, border: 'none' }} /></label>
                <label>时间 <input type="datetime-local" value={editForm.shoot_time} onChange={e => onEditFormChange({ ...editForm, shoot_time: e.target.value })}
                  style={{ width: '100%', padding: 2, fontSize: 11, borderRadius: 3, border: 'none' }} /></label>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button onClick={onSaveEdit} style={{ flex: 1, padding: 4, fontSize: 11, background: '#22c55e', color: 'white', border: 'none', borderRadius: 4, cursor: 'pointer' }}>保存</button>
                  <button onClick={onCancelEdit} style={{ flex: 1, padding: 4, fontSize: 11, background: '#94a3b8', color: 'white', border: 'none', borderRadius: 4, cursor: 'pointer' }}>取消</button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function formatPhotoDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  } catch { return iso; }
}
