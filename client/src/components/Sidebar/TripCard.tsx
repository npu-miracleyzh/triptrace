import { useState } from 'react';
import { Link } from 'react-router-dom';
import { dateRange, type Journey } from '../../utils/journeys';
import { getThumbnailUrl, getFullPhotoUrl } from '../../api/client';
import PhotoLightbox from './PhotoLightbox';
import type { Photo } from '../../types';

function Thumbnail({ photo }: { photo: Photo }) {
  return <img loading="lazy" src={getThumbnailUrl(photo.id)} alt="" onError={e => {
    const img = e.currentTarget;
    if (!img.src.endsWith('/full')) img.src = getFullPhotoUrl(photo.id);
  }} />;
}

interface Props {
  trip: Journey;
  selected: boolean;
  select: (id: string) => void;
  merge: string | null;
  onMerge: (id: string) => void;
}

export default function TripCard({ trip, selected, select, merge, onMerge }: Props) {
  const [viewer, setViewer] = useState<{ photos: Photo[]; index: number } | null>(null);
  const names = trip.stops.map((s, i) => s.city_name || '站点 ' + (i + 1)).join(' → ');
  return <article className={'journey' + (selected ? ' selected' : '')}>
    <button className="journey-head" onClick={() => select(trip.id)} aria-expanded={selected}>
      <Thumbnail photo={trip.stops[0].photos[0]} />
      <span>
        <strong title={names}>{names}</strong>
        <small>{dateRange(trip.time_start, trip.time_end)}</small>
        <small><i style={{ background: trip.color }} />{trip.stops.length} 站　·　{trip.total_photos} 张照片</small>
      </span>
      <b>{selected ? '−' : '+'}</b>
    </button>
    {selected && <div className="itinerary">
      {trip.stops.map((stop, i) => <section key={stop.id} onContextMenu={event => {
        if (trip.stops.length > 1) { event.preventDefault(); onMerge(stop.id); }
      }}>
        <div className="row">
          <strong>{i + 1}. {stop.city_name || '未命名站点'}</strong>
          {trip.stops.length > 1 && <button className="plain" onClick={() => onMerge(stop.id)}>
            {merge === stop.id ? '取消合并' : merge ? '合并到所选站点' : '合并'}
          </button>}
        </div>
        <small>{dateRange(stop.time_start!, stop.time_end!)} · {stop.photos.length} 张</small>
        <div className="strip">{stop.photos.slice(0, 5).map((photo, index) =>
          <button key={photo.id} aria-label={'查看照片 ' + (index + 1)}
            onClick={() => setViewer({ photos: stop.photos, index })}>
            <Thumbnail photo={photo} />
            {index === 4 && stop.photos.length > 5 && <span>+{stop.photos.length - 5}</span>}
          </button>)}</div>
      </section>)}
      <Link to={'/tripmap/album/' + trip.id}>查看完整相册 →</Link>
    </div>}
    {viewer && <PhotoLightbox photos={viewer.photos} currentIndex={viewer.index} onClose={() => setViewer(null)}
      onPrev={() => setViewer({ ...viewer, index: Math.max(0, viewer.index - 1) })}
      onNext={() => setViewer({ ...viewer, index: Math.min(viewer.photos.length - 1, viewer.index + 1) })} />}
  </article>;
}
