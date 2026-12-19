import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Instrument } from './types';

export type Download = {
  state: 'ready' | 'missing' | 'queued' | 'downloading' | 'failed';
  missing: number[];
  current?: number;
  received?: number;
  error?: string;
};
export type CatalogItem = Instrument & { transfer?: Download };

export function busy(item: CatalogItem) {
  return item.transfer?.state === 'queued' || item.transfer?.state === 'downloading';
}

export function progress(item: CatalogItem) {
  const { transfer, samples } = item;
  const total = samples.reduce((sum, sample) => sum + (sample.bytes ?? 0), 0);
  const missing = transfer?.missing ?? (item.installed ? [] : samples.map((_, i) => i));
  const remaining = missing.reduce((sum, i) => sum + (samples[i]?.bytes ?? 0), 0);
  const bytes = Math.min(total, total - remaining + (transfer?.received ?? 0));
  const count = samples.length - missing.length;
  const ratio = total ? bytes / total : count / samples.length;
  return { count, total, bytes, percent: item.installed ? 100 : Math.min(99, Math.floor(ratio * 1000) / 10) };
}

export function useDownloads(library: Instrument[], open: boolean) {
  const [snapshot, setSnapshot] = useState<Record<string, Download>>({});
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);
  const [pending, setPending] = useState<string[]>([]);
  const previous = useRef('');
  const [revision, refresh] = useState(0);
  const check = useCallback(() => refresh(n => n + 1), []);

  useEffect(() => {
    if (!library.length) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll(rescan: boolean) {
      let delay = open ? 700 : 2500;
      if (rescan) setChecking(true);
      try {
        const response = await fetch('/api/downloads' + (rescan ? '?rescan=1' : ''), { signal: controller.signal });
        if (!response.ok) throw Error();
        const body = await response.text();
        if (controller.signal.aborted) return;
        const next: Record<string, Download> = JSON.parse(body);
        if (Object.values(next).some(job => job.state === 'downloading')) delay = 350;
        if (previous.current !== body) {
          previous.current = body;
          setSnapshot(next);
        }
        setOffline(false);
      } catch {
        if (!controller.signal.aborted) setOffline(true);
      } finally {
        if (!controller.signal.aborted) {
          setChecking(false);
          timer = setTimeout(() => void poll(false), delay);
        }
      }
    }
    void poll(open);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [library, open, revision]);

  const items = useMemo<CatalogItem[]>(() => library.map(item => {
    const transfer = snapshot[item.id];
    if (!transfer) return item;
    return { ...item, transfer, installed: transfer.missing.length === 0 };
  }), [library, snapshot]);

  async function install(selection: CatalogItem[]) {
    const ids = selection.filter(i => !i.personal && !i.installed && !busy(i) && !pending.includes(i.id)).map(i => i.id);
    if (!ids.length) return;
    setPending(old => [...old, ...ids]);
    setError('');
    try {
      const response = await fetch('/api/instruments/ensure?wait=0', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }),
      });
      const result = await response.json();
      if (!response.ok) setError(result.error || '下载失败，请重试');
    } catch {
      setError('下载请求中断，请检查工作室连接并刷新状态');
    } finally {
      setPending(old => old.filter(id => !ids.includes(id)));
      check();
    }
  }
  return { items, install, pending, checking, check, offline, error };
}
