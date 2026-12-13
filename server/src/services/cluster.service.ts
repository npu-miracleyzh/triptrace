import { v4 as uuid } from 'uuid';
import { ClusterInput, ClusterTrip, ClusterStop, ClusterConfig } from '../types.js';
import { getPhotosForClustering } from '../db/queries.js';
import { getDb, persistDb } from '../db/connection.js';
import { getCityName } from './geocode.service.js';

const DEFAULT_CONFIG: ClusterConfig = {
  tripGapHours: 72,
  stopRadiusKm: 50,
};

type NamedStop = ClusterStop & { city: string | null };

async function prepareStops(stops: ClusterStop[], geocode: boolean) {
  const result: NamedStop[] = [];
  for (const stop of stops) {
    if (stop.photoIds.length < 2) continue;
    const city = geocode ? await getCityName(stop.centerLat, stop.centerLng) : null;
    const last = result.at(-1);
    if (city && last?.city === city &&
        haversineDistance(last.centerLat, last.centerLng, stop.centerLat, stop.centerLng) < 80) {
      const weight = stop.photoIds.length / (last.photoIds.length + stop.photoIds.length);
      last.centerLat += (stop.centerLat - last.centerLat) * weight;
      last.centerLng += (stop.centerLng - last.centerLng) * weight;
      if (stop.timeEnd > last.timeEnd) last.timeEnd = stop.timeEnd;
      last.photoIds = last.photoIds.concat(stop.photoIds);
    } else {
      result.push({ ...stop, city });
    }
  }
  return result;
}

export async function runClustering(
  config: Partial<ClusterConfig> = {},
  { geocode = true }: { geocode?: boolean } = {}
): Promise<number> {
  const photos = await getPhotosForClustering();
  const inputs = photos.flatMap(p =>
    p.latitude != null && p.longitude != null && p.shoot_time && Number.isFinite(Date.parse(p.shoot_time))
      ? [{ id: p.id, latitude: p.latitude, longitude: p.longitude, shootTime: p.shoot_time }]
      : []
  );
  const groups = spatiotemporalCluster(inputs, { ...DEFAULT_CONFIG, ...config });
  const trips: NamedStop[][] = [];
  for (const group of groups) {
    const stops = await prepareStops(group.stops, geocode);
    if (stops.length) trips.push(stops);
  }

  // 所有异步工作先完成，事务中不让其他请求看到半成品。
  const db = await getDb();
  db.run('BEGIN');
  try {
    db.run('UPDATE photos SET trip_id = NULL, stop_id = NULL');
    db.run('DELETE FROM stops');
    db.run('DELETE FROM trips');
    const assign = db.prepare('UPDATE photos SET trip_id = ?, stop_id = ? WHERE id = ?');
    try {
      for (const stops of trips) {
        const tripId = uuid();
        const count = stops.reduce((sum, stop) => sum + stop.photoIds.length, 0);
        const end = stops.reduce((max, stop) => stop.timeEnd > max ? stop.timeEnd : max, '');
        db.run('INSERT INTO trips (id,time_start,time_end,total_photos,created_at) VALUES (?,?,?,?,?)',
          [tripId, stops[0].timeStart, end, count, new Date().toISOString()]);
        stops.forEach((stop, index) => {
          const stopId = uuid();
          db.run(`INSERT INTO stops (id,trip_id,city_name,center_lat,center_lng,time_start,time_end,photo_count,stop_order)
                  VALUES (?,?,?,?,?,?,?,?,?)`, [stopId, tripId, stop.city, stop.centerLat, stop.centerLng,
            stop.timeStart, stop.timeEnd, stop.photoIds.length, index]);
          for (const id of stop.photoIds) assign.run([tripId, stopId, id]);
        });
      }
    } finally {
      assign.free();
    }
    db.run('COMMIT');
  } catch (error) {
    db.run('ROLLBACK');
    throw error;
  }
  persistDb();
  return trips.length;
}

/** 双层时空聚类 */
export function spatiotemporalCluster(
  photos: ClusterInput[],
  config: ClusterConfig = DEFAULT_CONFIG
): ClusterTrip[] {
  const sorted = [...photos].sort(
    (a, b) => new Date(a.shootTime).getTime() - new Date(b.shootTime).getTime()
  );

  if (sorted.length === 0) return [];

  // Layer 1: Trip splitting by time gap
  const gapMs = config.tripGapHours * 60 * 60 * 1000;
  const tripGroups: ClusterInput[][] = [];
  let currentGroup: ClusterInput[] = [sorted[0]];

  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    const deltaMs = new Date(curr.shootTime).getTime() - new Date(prev.shootTime).getTime();
    if (deltaMs > gapMs) {
      tripGroups.push(currentGroup);
      currentGroup = [curr];
    } else {
      currentGroup.push(curr);
    }
  }
  tripGroups.push(currentGroup);

  // Layer 2: DBSCAN within each Trip
  const trips: ClusterTrip[] = tripGroups.map(group => {
    const stops = dbscanClustering(group, config.stopRadiusKm);

    const clusterStops: ClusterStop[] = stops.map(stopPhotos => {
      const lats = stopPhotos.map(p => p.latitude);
      const lngs = stopPhotos.map(p => p.longitude);
      const times = stopPhotos.map(p => new Date(p.shootTime).getTime());

      return {
        photoIds: stopPhotos.map(p => p.id),
        centerLat: lats.reduce((a, b) => a + b, 0) / lats.length,
        centerLng: lngs.reduce((a, b) => a + b, 0) / lngs.length,
        timeStart: new Date(Math.min(...times)).toISOString(),
        timeEnd: new Date(Math.max(...times)).toISOString(),
      };
    });

    const allTimes = group.map(p => new Date(p.shootTime).getTime());
    return {
      photoIds: group.map(p => p.id),
      stops: clusterStops,
      timeStart: new Date(Math.min(...allTimes)).toISOString(),
      timeEnd: new Date(Math.max(...allTimes)).toISOString(),
    };
  });

  return trips;
}

/** DBSCAN 密度聚类（洪水填充） */
function dbscanClustering(photos: ClusterInput[], epsKm: number): ClusterInput[][] {
  if (photos.length === 0) return [];
  if (photos.length === 1) return [[photos[0]]];

  const n = photos.length;
  const visited = new Array(n).fill(false);
  const clusters: ClusterInput[][] = [];

  for (let i = 0; i < n; i++) {
    if (visited[i]) continue;
    visited[i] = true;
    const cluster: ClusterInput[] = [photos[i]];
    const queue = [i];

    for (let head = 0; head < queue.length; head++) {
      const curr = queue[head];
      for (let j = 0; j < n; j++) {
        if (visited[j]) continue;
        if (haversineDistance(
          photos[curr].latitude, photos[curr].longitude,
          photos[j].latitude, photos[j].longitude
        ) <= epsKm) {
          visited[j] = true;
          cluster.push(photos[j]);
          queue.push(j);
        }
      }
    }
    clusters.push(cluster);
  }

  return clusters;
}

/** Haversine 距离（公里） */
export function haversineDistance(
  lat1: number, lng1: number,
  lat2: number, lng2: number
): number {
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}
