import { sampleInstalled, samplePath } from './download.mjs';

// UI, automatic prefetch and render requests all share this queue.
export function createDownloads(library, root, downloader) {
  const jobs = new Map();
  const pending = [];
  const cache = new Map();
  let running = 0;

  async function inspect(item) {
    const current = cache.get(item.id);
    const ready = await Promise.all(item.samples.map(sample =>
      sampleInstalled(samplePath(root, sample.url), sample)));
    const missing = ready.flatMap((ok, index) => ok ? [] : [index]);
    // A download may have committed a file while this scan was in flight.
    if (current === cache.get(item.id)) {
      cache.set(item.id, missing);
      const failure = jobs.get(item.id);
      if (failure?.state === 'failed' && (!missing.length || ready[failure.current])) {
        jobs.delete(item.id);
      }
    }
    return cache.get(item.id);
  }

  async function run(item, job) {
    const missing = await inspect(item);
    for (const index of missing) {
      const sample = item.samples[index];
      job.current = index;
      job.received = 0;
      if (!sample.downloadUrl) throw new Error('个人音色缺少本地文件，请重新生成');
      const filename = samplePath(root, sample.url);
      await downloader(sample, filename, { onProgress: bytes => { job.received = bytes; } });
      if (!await sampleInstalled(filename, sample)) throw new Error('文件未完整写入，请重试');
      cache.set(item.id, cache.get(item.id).filter(i => i !== index));
      job.received = 0;
      job.current = undefined;
    }
  }

  function pump() {
    while (running < 3 && pending.length) {
      const { item, job, resolve, reject } = pending.shift();
      running++;
      job.state = 'downloading';
      run(item, job).then(() => {
        jobs.delete(item.id);
        resolve();
      }, error => {
        job.state = 'failed';
        job.error = error.message;
        job.received = 0;
        reject(error);
      }).finally(() => {
        running--;
        pump();
      });
    }
  }

  function install(item) {
    const existing = jobs.get(item.id);
    if (existing && existing.state !== 'failed') return existing.promise;
    const job = { state: 'queued', received: 0 };
    job.promise = new Promise((resolve, reject) => pending.push({ item, job, resolve, reject }));
    jobs.set(item.id, job);
    pump();
    return job.promise;
  }

  async function snapshot(rescan) {
    await Promise.all(library.filter(item => rescan || !cache.has(item.id)).map(inspect));
    return Object.fromEntries(library.map(({ id }) => {
      const missing = cache.get(id);
      const job = jobs.get(id);
      const state = job?.state ?? (missing.length ? 'missing' : 'ready');
      return [id, { state, missing, current: job?.current, received: job?.received, error: job?.error }];
    }));
  }

  return { install, snapshot, installed: async item => !(await inspect(item)).length };
}
