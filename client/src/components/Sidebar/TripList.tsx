import type { Journey } from '../../utils/journeys';
import TripCard from './TripCard';

interface Props {
  trips: Journey[];
  selected: string | null;
  select: (id: string) => void;
  merge: string | null;
  onMerge: (id: string) => void;
  filtered: boolean;
  reset: () => void;
}

export default function TripList({ trips, selected, select, merge, onMerge, filtered, reset }: Props) {
  if (!trips.length) return <div className="empty-state">
    <h3>{filtered ? '没有匹配的旅行' : '从第一段旅行开始'}</h3>
    {filtered ? <button className="plain" onClick={reset}>清除筛选</button> :
      <p>导入带定位的原图。同一站点至少有两张照片时，旅迹会把它们串成路线。可在设置里添加家或公司的位置，分开日常照片。</p>}
  </div>;
  return <>{trips.map(trip => <TripCard key={trip.id} trip={trip} selected={selected === trip.id}
    select={select} merge={merge} onMerge={onMerge} />)}</>;
}
