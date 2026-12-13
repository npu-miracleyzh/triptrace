import { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import TripMap from '../components/Map/TripMap';
import TripList from '../components/Sidebar/TripList';
import DailyArchive from '../components/Sidebar/DailyArchive';
import DailyGallery from '../components/Sidebar/DailyGallery';
import ClusterSettings from '../components/Settings/ClusterSettings';
import FilterConfigPanel from '../components/Settings/FilterConfig';
import HomePicker from '../components/Settings/HomePicker';
import StoragePanel from '../components/Settings/StoragePanel';
import { useTripMap } from '../hooks/useTrips';
import { journeys } from '../utils/journeys';
import { recluster, mergeStops, fetchDailyPhotos } from '../api/client';
import type { Photo } from '../types';

const emptyFilter = { query: '', from: '', to: '' };

export default function MapView() {
  const { data, loading, error, reload } = useTripMap();
  const [filter, setFilter] = useState(emptyFilter);
  const [selected, setSelected] = useState<string | null>(null);
  const [merge, setMerge] = useState<string | null>(null);
  const [settings, setSettings] = useState(false);
  const [daily, setDaily] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [params, setParams] = useState({ tripGapHours: 72, stopRadiusKm: 50 });
  const [busy, setBusy] = useState(false);
  const [dailyPhotos, setDailyPhotos] = useState<Photo[]>([]);
  const [dailyLoading, setDailyLoading] = useState(false);
  const [dailyVersion, setDailyVersion] = useState(0);
  const [dailyError, setDailyError] = useState(false);

  useEffect(() => {
    if (!daily) return;
    let current = true;
    setDailyLoading(true);
    setDailyError(false);
    fetchDailyPhotos().then(photos => { if (current) setDailyPhotos(photos); })
      .catch(() => { if (current) setDailyError(true); })
      .finally(() => { if (current) setDailyLoading(false); });
    return () => { current = false; };
  }, [daily, data, dailyVersion]);

  const trips = useMemo(() => journeys(data, filter.query, filter.from, filter.to), [data, filter]);
  const filtered = Boolean(filter.query || filter.from || filter.to);
  const active = trips.find(t => t.id === selected)?.id ?? null;
  function select(id: string) {
    setMerge(null);
    setSelected(active === id ? null : id);
  }
  function changeFilter(next = emptyFilter) {
    setFilter(next);
    setMerge(null);
    setSelected(null);
  }
  function refresh() {
    changeFilter();
    setSettings(false);
    reload();
  }
  async function rebuild() {
    setBusy(true);
    try {
      await recluster(params);
      refresh();
    } catch (err) { setDailyVersion(v => v + 1); alert('重新聚类失败，' + String(err)); }
    finally { setBusy(false); }
  }
  async function handleMerge(id: string) {
    if (!active || busy) return;
    if (!merge || merge === id) { setMerge(merge ? null : id); return; }
    if (!confirm('合并两个完整站点？筛选范围外的照片也会一起移动。')) return;
    setBusy(true);
    try {
      await mergeStops(active, merge, id);
      setMerge(null);
      reload();
    } catch (err) { alert('合并失败，' + String(err)); }
    finally { setBusy(false); }
  }

  return <main className={'app-layout' + (expanded ? ' expanded' : '')}>
    <aside className="sidebar">
      <header className="sidebar-header row">
        <h1><svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
          <rect width="32" height="32" rx="10" fill="currentColor"/>
          <path d="M5 23 13 9l5 9 4-6 6 11H5Z" fill="none" stroke="white" strokeWidth="2" strokeLinejoin="round"/>
          <circle cx="21" cy="7" r="2" fill="#fed985"/>
        </svg>旅迹</h1>
        <button className="plain" aria-expanded={settings} onClick={() => {
          setSettings(!settings); setMerge(null);
        }}>{settings ? '关闭设置' : '设置'}</button>
        <Link className="primary" to="/tripmap/upload">＋ 导入照片</Link>
      </header>
      {settings ? <div className="sidebar-content settings">
        <HomePicker />
        <FilterConfigPanel onFilterRun={refresh} />
        <section><ClusterSettings params={params} onChange={setParams} loading={busy}
          onRecluster={() => { if (confirm('按当前参数重建全部行程？手动合并的站点将重置。')) rebuild(); }} /></section>
        <section><StoragePanel /></section>
      </div> : <>
        <nav>{['旅行地图', '日常存档'].map((label, i) =>
          <button key={label} aria-pressed={daily === Boolean(i)}
            onClick={() => { setDaily(Boolean(i)); setMerge(null); }}>{label}</button>)}</nav>
        {!daily && <div className="filters">
          <input type="search" aria-label="搜索城市" placeholder="搜索途经的城市" value={filter.query}
            onChange={e => changeFilter({ ...filter, query: e.target.value })} />
          <div className="row">
            <input type="date" aria-label="开始日期" value={filter.from} max={filter.to}
              onChange={e => changeFilter({ ...filter, from: e.target.value })} /> 至
            <input type="date" aria-label="结束日期" value={filter.to} min={filter.from}
              onChange={e => changeFilter({ ...filter, to: e.target.value })} />
          </div>
          <div className="row">
            <span>{trips.length} 段旅行 · {trips.reduce((n,t) => n + t.stops.length, 0)} 站 · {trips.reduce((n,t) => n + t.total_photos, 0)} 张照片</span>
            {filtered && <button className="plain" onClick={() => changeFilter()}>重置</button>}
          </div>
        </div>}
        <div className="sidebar-content">
          {daily ? dailyError ? <button className="plain" onClick={() => setDailyVersion(v => v + 1)}>日常照片加载失败，重试</button> :
            <DailyArchive photos={dailyPhotos} loading={dailyLoading} onReclassified={rebuild} /> :
            loading ? <div className="loading-container">正在读取行程…</div> :
            error ? <div role="alert">{error} <button className="plain" onClick={reload}>重新加载</button></div> :
            <TripList trips={trips} selected={active} select={select} merge={merge} onMerge={handleMerge}
              filtered={filtered} reset={() => changeFilter()} />}
        </div>
      </>}
    </aside>
    {daily ? <DailyGallery photos={dailyError ? [] : dailyPhotos} loading={dailyLoading} /> :
      <TripMap trips={trips} selected={active} select={select} />}
    <button className="mobile-sidebar-toggle" onClick={() => setExpanded(!expanded)}>
      {expanded ? '显示列表' : daily ? '查看图库' : '全屏地图'}
    </button>
  </main>;
}
