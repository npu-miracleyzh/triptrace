import type { MapData } from '../api/client';
import type { Photo, Stop, Trip } from '../types';

const palette = ['#087968', '#cf6539', '#426bb8', '#a74777', '#977517', '#6556ae'];
export type Journey = Trip & { color: string; stops: (Stop & { photos: Photo[] })[] };
export const day = (iso: string) => new Date(iso).toLocaleDateString('sv-SE');
export function dateRange(start: string, end: string) {
  const a = day(start), b = day(end);
  return a === b ? a : a + ' — ' + (a.slice(0, 4) === b.slice(0, 4) ? b.slice(5) : b);
}

function append<T>(map: Map<string, T[]>, key: string, value: T) {
  const group = map.get(key);
  if (group) group.push(value);
  else map.set(key, [value]);
}

// API 按拍摄时间和站点顺序返回。先按日期筛照片，再按城市匹配整段行程。
export function journeys(data: MapData, query: string, from: string, to: string): Journey[] {
  const byStop = new Map<string, Photo[]>();
  for (const photo of data.photos) {
    if (!photo.stop_id || !photo.shoot_time) continue;
    if (from || to) {
      const date = day(photo.shoot_time);
      if ((from && date < from) || (to && date > to)) continue;
    }
    append(byStop, photo.stop_id, photo);
  }
  const byTrip = new Map<string, Journey['stops']>();
  for (const stop of data.stops) {
    const photos = byStop.get(stop.id);
    if (!photos?.length) continue;
    append(byTrip, stop.trip_id, { ...stop, photos, photo_count: photos.length,
      time_start: photos[0].shoot_time, time_end: photos[photos.length - 1].shoot_time });
  }
  const search = query.trim().toLowerCase();
  return data.trips.flatMap((trip, i) => {
    const stops = byTrip.get(trip.id);
    if (!stops || (search && !stops.some(s => s.city_name?.toLowerCase().includes(search)))) return [];
    return [{ ...trip, stops, color: palette[i % palette.length],
      total_photos: stops.reduce((n, s) => n + s.photos.length, 0),
      time_start: stops.reduce((a, s) => s.time_start! < a ? s.time_start! : a, stops[0].time_start!),
      time_end: stops.reduce((a, s) => s.time_end! > a ? s.time_end! : a, stops[0].time_end!),
    }];
  });
}
