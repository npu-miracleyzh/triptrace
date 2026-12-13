interface TripSummaryProps {
  summary: string | null;
  timeStart: string;
  timeEnd: string;
  photoCount: number;
  cityCount: number;
}

export default function TripSummary({ summary, timeStart, timeEnd, photoCount, cityCount }: TripSummaryProps) {
  const s = new Date(timeStart);
  const e = new Date(timeEnd);
  const calendarDay = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const days = (calendarDay(e) - calendarDay(s)) / 86400000 + 1;

  if (summary) {
    return (
      <div className="album-summary">
        {summary}
      </div>
    );
  }

  // 无 AI 总结时的默认文案
  return (
    <div className="album-summary" style={{ color: 'var(--color-text-secondary)', fontStyle: 'italic' }}>
      这段旅程从 {s.toLocaleDateString('zh-CN')} 到 {e.toLocaleDateString('zh-CN')}，
      共 {days} 天，途经 {cityCount} 个站点，拍摄了 {photoCount} 张照片。

    </div>
  );
}
