import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';
import { journeys } from '../../client/src/utils/journeys';
import { gcj02ToWgs84, wgs84ToGcj02 } from '../../client/src/utils/coord';

process.env.TRIPTRACE_DB_PATH = ':memory:';
const { initSchema } = await import('../src/db/schema.js');
const { initFilterSchema, addHomeLocation, reclassifyPhoto } = await import('../src/services/filter-store.service.js');
const { insertPhotos, getMapData } = await import('../src/db/queries.js');
const { runNoiseFilter } = await import('../src/services/noise-filter.service.js');
const { runClustering, spatiotemporalCluster } = await import('../src/services/cluster.service.js');
const { default: trips } = await import('../src/routes/trips.js');

test('城市半径和时间间隔独立生效', () => {
  const points = [0, 0.2, 0.2].map((longitude, i) => ({
    longitude, latitude: 0, id: String(i), shootTime: new Date(i * 86400000).toISOString(),
  }));
  const cluster = (tripGapHours: number, stopRadiusKm: number) =>
    spatiotemporalCluster(points, { tripGapHours, stopRadiusKm });
  assert.equal(cluster(72, 5)[0].stops.length, 2);
  assert.equal(cluster(72, 50)[0].stops.length, 1);
  assert.equal(cluster(12, 50).length, 3);
});

test('生活圈选点与地图坐标可往返', () => {
  for (const [lat, lng] of [[31.23, 121.47], [51, 0]]) {
    const [x,y] = gcj02ToWgs84(...wgs84ToGcj02(lat, lng));
    assert.ok(Math.abs(x - lat) + Math.abs(y - lng) < 1e-7);
  }
});

test('同日分类、日期搜索、合并校验、手动修正和空结果重建', async t => {
  await initSchema();
  await initFilterSchema();
  await addHomeLocation({ name: '家', latitude: 31, longitude: 120, radius_km: 2 });
  await insertPhotos([120, 121, 121, 123, 123, 130].map((longitude, i) => ({
    id: String(i), filename: 'a.jpg', file_path: '/' + i, upload_time: '2025-12-01',
    latitude: 31, longitude, shoot_time: i < 3 ? '2025-12-01T10:00:00' : '2025-12-02T10:00:00',
    has_gps: true, device: null, trip_id: null, stop_id: null,
  })));
  const { stats } = await runNoiseFilter();
  assert.equal(stats.dailyPhotos, 1);
  assert.equal(stats.travelPhotos, 5);
  assert.equal(await runClustering(), 1);
  const data = await getMapData();
  assert.equal(data.photos.length, 4);
  assert.equal(data.stops.length, 2);
  assert.equal(journeys(data, '', '', '2025-12-01')[0].total_photos, 2);
  assert.equal(journeys(data, data.stops[0].city_name!, '', '')[0].stops.length, 2);
  assert.equal(journeys(data, '不存在的城市', '', '').length, 0);

  const app = express();
  app.use(express.json(), trips);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const base = 'http://127.0.0.1:' + address.port;
  const merge = (id: string) => fetch(base + '/' + id + '/merge', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ stopIdA: data.stops[0].id, stopIdB: data.stops[1].id }),
  });
  assert.equal((await merge('wrong')).status, 400);
  assert.equal((await merge(data.trips[0].id)).status, 200);
  const map = await (await fetch(base + '/map')).json();
  assert.equal(map.stops.length, 1);
  assert.equal(map.stops[0].photo_count, 4);

  await reclassifyPhoto('0', 'travel');
  await addHomeLocation({ name: '学校', latitude: 31, longitude: 122, radius_km: 110 });
  assert.equal((await runNoiseFilter(true)).stats.dailyPhotos, 4);
  assert.equal(await runClustering(), 0);
  assert.deepEqual(await getMapData(), { trips: [], photos: [], stops: [] });
});

// 在最小 JPEG 容器里嵌入 GPS 与拍摄时间，覆盖 ExifReader 在 Node 下的实际返回格式。
function withExif(jpg: Buffer, time: string) {
  const t = Buffer.alloc(178);
  t.write('II');
  t.writeUInt16LE(42, 2);
  t.writeUInt32LE(8, 4);
  function tag(at: number, id: number, type: number, count: number, value: number) {
    t.writeUInt16LE(id, at);
    t.writeUInt16LE(type, at + 2);
    t.writeUInt32LE(count, at + 4);
    t.writeUInt32LE(value, at + 8);
  }

  t.writeUInt16LE(2, 8);
  tag(10, 0x8769, 4, 1, 38); // EXIF 目录
  tag(22, 0x8825, 4, 1, 56); // GPS 目录
  t.writeUInt16LE(1, 38);
  tag(40, 0x9003, 2, 20, 110);
  t.writeUInt16LE(4, 56);
  tag(58, 1, 2, 2, 83); // S
  tag(70, 2, 5, 3, 130);
  tag(82, 3, 2, 2, 87); // W
  tag(94, 4, 5, 3, 154);
  t.write(time, 110);
  [33, 30, 0, 70, 30, 0].forEach((value, i) => {
    t.writeUInt32LE(value, 130 + 8 * i);
    t.writeUInt32LE(1, 134 + 8 * i);
  });
  return Buffer.concat([
    jpg.subarray(0, 2), Buffer.from([255, 225, 0, 186]), Buffer.from('Exif\0\0'), t, jpg.subarray(2),
  ]);
}

test('EXIF 能解析小文件、南纬、西经和原始拍摄时间', async t => {
  const { writeFileSync, unlinkSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { parseExif } = await import('../src/services/exif.service.js');
  const path = join(tmpdir(), 'triptrace-' + crypto.randomUUID() + '.jpg');
  writeFileSync(path, withExif(Buffer.from([255,216,255,217]), '2024:01:01 19:12:00'));
  t.after(() => unlinkSync(path));
  const photo = await parseExif(path);
  assert.equal(photo.hasGps, true);
  assert.equal(photo.latitude, -33.5);
  assert.equal(photo.longitude, -70.5);
  assert.equal(photo.shootTime, new Date(2024,0,1,19,12).toISOString());
});
