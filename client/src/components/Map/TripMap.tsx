import { useEffect } from 'react';
import { MapContainer, TileLayer, Polyline, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet.markercluster';
import type { Journey } from '../../utils/journeys';
import { getFullPhotoUrl } from '../../api/client';
import { wgs84ToGcj02 } from '../../utils/coord';

interface Props {
  trips: Journey[];
  selected: string | null;
  select: (id: string) => void;
}

function Markers({ trips, selected }: Pick<Props, 'trips' | 'selected'>) {
  const map = useMap();
  useEffect(() => {
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);

  useEffect(() => {
    const group = L.markerClusterGroup({ maxClusterRadius: 48, showCoverageOnHover: false });
    const markers: L.Marker[] = [];
    const bounds = L.latLngBounds([]);
    for (const trip of trips) {
      if (selected && trip.id !== selected) continue;
      const icon = L.divIcon({ className: 'photo-pin', iconSize: [14, 14],
        html: '<span style="background:' + trip.color + '"></span>' });
      for (const stop of trip.stops) {
        for (const photo of stop.photos) {
          if (photo.latitude == null || photo.longitude == null) continue;
          const point = wgs84ToGcj02(photo.latitude, photo.longitude);
          bounds.extend(point);
          markers.push(L.marker(point, { icon }).bindPopup(() => {
            const panel = document.createElement('div');
            const image = document.createElement('img');
            image.src = getFullPhotoUrl(photo.id);
            image.alt = photo.filename;
            image.style.cssText = 'display:block;width:210px;height:150px;object-fit:cover;border-radius:8px;margin-bottom:8px';
            panel.append(image, [stop.city_name, new Date(photo.shoot_time!).toLocaleString('zh-CN'), photo.device].filter(Boolean).join(' · '));
            return panel;
          }));
        }
      }
    }
    group.addLayers(markers);
    map.addLayer(group);
    if (bounds.isValid()) map.fitBounds(bounds, { padding: [35, 45], maxZoom: 13, animate: false });
    return () => { map.removeLayer(group); };
  }, [map, trips, selected]);
  return null;
}

export default function TripMap({ trips, selected, select }: Props) {
  return <div className="map-container">
    <MapContainer center={[35, 105]} zoom={4} maxZoom={18}>
        {/* 国外后备瓦片 — 高德没有的区域用 OSM 填充 */}
        <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
        {/* 高德瓦片（国内主力，覆盖在 OSM 之上） */}
        <TileLayer attribution='&copy; <a href="https://www.amap.com">高德地图</a>' url="https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}" subdomains={['1', '2', '3', '4']} />
      {trips.map(trip => trip.stops.length > 1 && <Polyline key={trip.id}
        positions={trip.stops.map(s => wgs84ToGcj02(s.center_lat, s.center_lng))}
        eventHandlers={{ click: () => select(trip.id) }}
        pathOptions={{ color: trip.color, weight: trip.id === selected ? 5 : 3,
          opacity: selected && selected !== trip.id ? 0.12 : 0.85 }} />)}
      <Markers trips={trips} selected={selected} />
    </MapContainer>
    {selected && <button className="overview" onClick={() => select(selected)}>查看全部路线</button>}
  </div>;
}
