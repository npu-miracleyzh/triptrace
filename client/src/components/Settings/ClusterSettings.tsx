interface ClusterSettingsProps {
  params: { tripGapHours: number; stopRadiusKm: number };
  onChange: (params: { tripGapHours: number; stopRadiusKm: number }) => void;
  onRecluster: () => void;
  loading: boolean;
}

export default function ClusterSettings({ params, onChange, onRecluster, loading }: ClusterSettingsProps) {
  return (
    <div style={{ fontSize: 13 }}>
      <div style={{ fontWeight: 600, marginBottom: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span>🔧 聚类参数设置</span>
        <button
          onClick={onRecluster}
          disabled={loading}
          style={{
            padding: '4px 12px', fontSize: 12, fontWeight: 600,
            background: loading ? '#94a3b8' : 'var(--color-primary)',
            color: 'white', border: 'none', borderRadius: 6, cursor: loading ? 'not-allowed' : 'pointer',
          }}
        >
          {loading ? '⏳ 聚类中...' : '🔄 重新聚类'}
        </button>
      </div>

      {/* Trip Gap */}
      <div style={{ marginBottom: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
          <label style={{ color: '#64748b' }}>🕐 旅行分割阈值</label>
          <span style={{ fontWeight: 600 }}>
            {params.tripGapHours % 24 !== 0 ? `${params.tripGapHours} 小时` : `${params.tripGapHours / 24} 天`}
          </span>
        </div>
        <input
          type="range"
          min="4" max="168" step="4"
          value={params.tripGapHours}
          onChange={e => onChange({ ...params, tripGapHours: Number(e.target.value) })}
          style={{ width: '100%' }}
        />
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#94a3b8' }}>
          <span>4h (敏感)</span><span>72h (默认)</span><span>7天 (宽松)</span>
        </div>
      </div>

      {/* Stop Radius */}
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
          <label style={{ color: '#64748b' }}>📍 城市聚合半径</label>
          <span style={{ fontWeight: 600 }}>{params.stopRadiusKm} km</span>
        </div>
        <input
          type="range"
          min="5" max="200" step="5"
          value={params.stopRadiusKm}
          onChange={e => onChange({ ...params, stopRadiusKm: Number(e.target.value) })}
          style={{ width: '100%' }}
        />
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#94a3b8' }}>
          <span>5km (精细)</span><span>50km (默认)</span><span>200km (宽松)</span>
        </div>
      </div>
    </div>
  );
}
