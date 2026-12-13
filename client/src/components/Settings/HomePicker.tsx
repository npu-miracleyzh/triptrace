import { gcj02ToWgs84, wgs84ToGcj02 } from '../../utils/coord';
import { useState, useEffect, useCallback } from 'react';
import { MapContainer, TileLayer, Marker, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import { fetchHomeLocations, addHomeLocation, deleteHomeLocation } from '../../api/client';

// Fix leaflet icon
import iconUrl from 'leaflet/dist/images/marker-icon.png';
import iconRetinaUrl from 'leaflet/dist/images/marker-icon-2x.png';
import shadowUrl from 'leaflet/dist/images/marker-shadow.png';
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({ iconUrl, iconRetinaUrl, shadowUrl });

const homeIcon = L.divIcon({
  className: 'home-marker',
  html: '<div style="background:#ef4444;color:white;width:28px;height:28px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:16px;border:3px solid white;box-shadow:0 2px 6px rgba(0,0,0,0.3);">🏠</div>',
  iconSize: [28, 28], iconAnchor: [14, 14],
});

interface HomeLocation {
  id: string; name: string; latitude: number; longitude: number; radius_km: number;
}

interface HomePickerProps {
  onHomesChanged?: () => void;
}

function MapClickHandler({ onClick }: { onClick: (lat: number, lng: number) => void }) {
  useMapEvents({
    click(e) { onClick(...gcj02ToWgs84(e.latlng.lat, e.latlng.lng)); },
  });
  return null;
}

export default function HomePicker({ onHomesChanged }: HomePickerProps) {
  const [homes, setHomes] = useState<HomeLocation[]>([]);
  const [pickMode, setPickMode] = useState(false);
  const [pickName, setPickName] = useState('家');

  const loadHomes = useCallback(async () => {
    try { setHomes(await fetchHomeLocations()); } catch {}
  }, []);

  useEffect(() => { loadHomes(); }, [loadHomes]);

  const handleMapClick = async (lat: number, lng: number) => {
    if (!pickMode) return;
    try {
      await addHomeLocation({ name: pickName, latitude: lat, longitude: lng, radius_km: 2 });
      await loadHomes();
      onHomesChanged?.();
      setPickMode(false);
    } catch (e: any) { alert('添加失败: ' + e.message); }
  };

  const handleDelete = async (id: string) => {
    try { await deleteHomeLocation(id); await loadHomes(); onHomesChanged?.(); } catch {}
  };

  const center: [number, number] = homes.length > 0
    ? wgs84ToGcj02(homes[0].latitude, homes[0].longitude)
    : [35, 105];

  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <strong style={{ fontSize: 13 }}>🏠 家/公司位置</strong>
        <div style={{ display: 'flex', gap: 6 }}>
          {pickMode ? (
            <>
              <input
                value={pickName}
                onChange={e => setPickName(e.target.value)}
                style={{ width: 70, padding: '2px 6px', fontSize: 12, borderRadius: 4, border: '1px solid var(--color-border)' }}
                placeholder="地点名"
              />
              <button onClick={() => setPickMode(false)} style={{ padding: '2px 8px', fontSize: 11, border: '1px solid var(--color-border)', borderRadius: 4, background: 'white', cursor: 'pointer' }}>取消</button>
            </>
          ) : (
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              {['家', '学校', '公司', '老家'].map(label => (
                <button type="button" key={label}
                  onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); }}
                  onClick={(e) => { e.preventDefault(); e.stopPropagation(); setPickName(label); setPickMode(true); }}
                  style={{ padding: '3px 8px', fontSize: 11, background: 'var(--color-primary)', color: 'white', border: 'none', borderRadius: 4, cursor: 'pointer', zIndex: 10, position: 'relative' }}>
                  ＋ {label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {pickMode && (
        <div style={{
          padding: 6, background: '#fef3c7', borderRadius: 6, marginBottom: 8,
          fontSize: 11, color: '#92400e',
        }}>
          👆 点击地图标注「{pickName}」的位置
        </div>
      )}

      <div style={{ height: 180, borderRadius: 8, overflow: 'hidden', marginBottom: 8 }}>
        <MapContainer
          center={center}
          zoom={homes.length > 0 ? 14 : 4}
          scrollWheelZoom={false}
          style={{ width: '100%', height: '100%' }}
        >
          <TileLayer attribution='&copy; OSM' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
          <TileLayer
            attribution='&copy; <a href="https://www.amap.com">高德地图</a>'
            url="https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}"
            subdomains={['1','2','3','4']}
          />
          <MapClickHandler onClick={handleMapClick} />
          {homes.map(h => (
            <Marker key={h.id} position={wgs84ToGcj02(h.latitude, h.longitude)} icon={homeIcon}>
            </Marker>
          ))}
        </MapContainer>
      </div>

      {homes.map(h => (
        <div key={h.id} style={{ padding: '4px 8px', background: '#f8fafc', borderRadius: 4, marginBottom: 6, fontSize: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>🏠 {h.name} ({h.latitude.toFixed(4)}, {h.longitude.toFixed(4)})</span>
            <button onClick={() => handleDelete(h.id)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#ef4444', fontSize: 14 }}>✕</button>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
            <span style={{ fontSize: 10, color: '#94a3b8', minWidth: 40 }}>半径 {h.radius_km}km</span>
            <input type="range" min={1} max={30} step={1} value={h.radius_km}
              onChange={async (e) => {
                const newRadius = Number(e.target.value);
                try {
                  await fetch(`/api/filter/homes/${h.id}`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ radius_km: newRadius }),
                  });
                  await loadHomes();
                  onHomesChanged?.();
                } catch {}
              }}
              style={{ flex: 1, height: 4 }}
            />
          </div>
        </div>
      ))}

      {homes.length === 0 && !pickMode && (
        <div style={{ fontSize: 11, color: '#94a3b8', textAlign: 'center', padding: 12 }}>
          未设置家/公司位置，过滤器使用默认阈值<br/>
          标注后可更准确过滤日常照片
        </div>
      )}
    </div>
  );
}
