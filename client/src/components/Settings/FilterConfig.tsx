import { useState } from 'react';
import { runFilterAndCluster } from '../../api/client';

export default function FilterConfigPanel({ onFilterRun }: { onFilterRun: () => void }) {
  const [running, setRunning] = useState(false);
  async function run() {
    if (!confirm('按当前生活圈重新分类并重建行程？手动标记的照片会保留，手动合并的站点将重置。')) return;
    setRunning(true);
    try {
      await runFilterAndCluster();
      onFilterRun();
    } catch (error) {
      alert(String(error));
    } finally {
      setRunning(false);
    }
  }
  return <section>
    <p>生活圈内的照片归入日常，圈外的照片用于生成行程。修改位置后，点击下方按钮更新已有照片。</p>
    <button className="primary" disabled={running} onClick={run}>{running ? '整理中…' : '重新分类并生成行程'}</button>
  </section>;
}
