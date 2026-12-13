import { useState, useEffect, useRef } from 'react';
import { processLocalFiles, uploadPhotosWithProgress } from '../api/client';
import type { UploadResponse } from '../types';

export type UploadPhase = 'idle' | 'uploading' | 'processing' | 'done' | 'error';

export interface FileProgress {
  current: number;
  total: number;
}

interface UploadState {
  uploading: boolean;
  phase: UploadPhase;
  progress: number; // 0–100，仅在 uploading 阶段有实际意义
  result: UploadResponse | null;
  error: string | null;
  fileProgress: FileProgress | null;
}

const initial: UploadState = {
  uploading: false, phase: 'idle', progress: 0, result: null, error: null, fileProgress: null,
};

interface Snapshot extends FileProgress {
  type: string;
  jobId?: string;
  summary?: UploadResponse;
  error?: string;
}

function waitForBatch(jobId: string, signal: AbortSignal, progress: (value: FileProgress) => void) {
  return new Promise<UploadResponse>((resolve, reject) => {
    const stream = new EventSource('/api/upload/progress');
    const abort = () => finish('已停止等待');
    let polling = false;
    const timer = window.setInterval(async () => {
      if (polling) return;
      polling = true;
      try {
        const res = await fetch('/api/upload/progress/status', { signal, cache: 'no-store' });
        if (res.ok) receive(await res.json());
      } catch { /* SSE 会自动重连 */ }
      finally { polling = false; }
    }, 2500);

    function finish(error?: string, result?: UploadResponse) {
      clearInterval(timer);
      stream.close();
      signal.removeEventListener('abort', abort);
      if (error || !result) reject(new Error(error || '缺少导入结果'));
      else resolve(result);
    }
    function receive(event: Snapshot) {
      if (event.type === 'connected') return;
      if (event.jobId !== jobId) return finish('导入进度已过期，请返回地图检查结果');
      if (event.type === 'batch_done') return finish(event.error, event.summary);
      progress({ current: event.current, total: event.total });
    }
    signal.addEventListener('abort', abort);
    stream.onmessage = event => receive(JSON.parse(event.data));
  });
}

export function useUpload() {
  const [state, setState] = useState(initial);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);

  async function start(input: { files: File[] } | { names: string[] }) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    setState({ ...initial, uploading: true, phase: 'files' in input ? 'uploading' : 'processing' });
    try {
      const accepted = 'files' in input
        ? await uploadPhotosWithProgress(input.files, progress => setState(prev => ({
            ...prev, progress, phase: progress === 100 ? 'processing' : 'uploading',
          })), signal)
        : await processLocalFiles(input.names, signal);
      if (signal.aborted) return;
      if (accepted.accepted && !accepted.jobId) throw new Error('请重启后端服务后再试');
      const result = accepted.jobId ? await waitForBatch(accepted.jobId, signal, fileProgress =>
        setState(prev => ({ ...prev, phase: 'processing', fileProgress }))) : accepted;
      if (!signal.aborted) setState({ ...initial, phase: 'done', progress: 100, result });
    } catch (err) {
      if (!signal.aborted) setState({ ...initial, phase: 'error', error: String(err) });
    } finally {
      active.current = null;
    }
  }

  return { ...state, upload: (files: File[]) => start({ files }),
    processLocal: (names: string[]) => start({ names }),
    cancel: () => { active.current?.abort(); setState(initial); },
    reset: () => setState(initial) };
}
