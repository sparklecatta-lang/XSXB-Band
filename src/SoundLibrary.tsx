import { useEffect, useRef, useState } from 'react';
import { AudioLines, Check, ChevronDown, Download, ExternalLink, FolderOpen, HardDrive, ListMusic, LoaderCircle, Play, Plus, RefreshCw, Search, TriangleAlert, X } from 'lucide-react';
import type { Instrument } from './types';
import { noteName } from './utils';
import { busy, progress, type CatalogItem, type useDownloads } from './useDownloads';

const families: Record<string, string> = {
  keys: '键盘', strings: '弦乐', bass: '贝斯', winds: '木管', brass: '铜管', mallets: '键击乐',
  percussion: '打击乐', drums: '鼓组', chinese: '民乐', vocal: '人声', texture: '氛围',
  samples: '采样', synth: '合成器', cabinets: '箱体', amps: '箱头',
};
const familyName = (id: string) => families[id] ?? id;
const labels = { ready: '已就绪', queued: '排队中', downloading: '下载中', failed: '下载失败', missing: '未下载' };
const size = (bytes: number) => bytes < 1048576 ? Math.ceil(bytes / 1024) + ' KB' : (bytes / 1048576).toFixed(1) + ' MB';
const file = (url?: string) => url?.split('/').pop();

function matches(item: CatalogItem, query: string) {
  const terms = [item.name, item.englishName, item.id, item.description, familyName(item.family),
    ...item.articulations?.map(art => art.name) ?? []];
  return terms.join(' ').toLowerCase().includes(query.trim().toLowerCase());
}

export function transferLabel(item: CatalogItem) {
  if (item.installed) return labels.ready;
  if (item.personal) return '本地缺失';
  if (item.transfer?.state === 'missing' && item.transfer.missing.length < item.samples.length) return '部分缺失';
  return labels[item.transfer?.state ?? 'missing'];
}

function Files({ item }: { item: CatalogItem }) {
  const [onlyMissing, setOnlyMissing] = useState(!item.installed);
  const { transfer, samples } = item;
  const missing = new Set(transfer?.missing);
  return <section className="sample-files">
    <p>{item.description}</p>
    <div>
      {item.sourceUrl && <a href={item.sourceUrl} target="_blank" rel="noreferrer">原作者 / 来源 <ExternalLink size={12}/></a>}
      {item.licenseUrl && <a href={item.licenseUrl} target="_blank" rel="noreferrer">{item.license} · 许可说明 {item.author}</a>}
      {!item.installed && <label><input type="checkbox" checked={onlyMissing} onChange={e => setOnlyMissing(e.target.checked)}/>只看缺失文件</label>}
    </div>
    <ul>{samples.map((sample, index) => {
      const absent = transfer ? missing.has(index) : !item.installed;
      if (!item.installed && onlyMissing && !absent) return null;
      const status = transfer?.current === index && absent ? transferLabel(item) : absent ? '缺失' : '已就绪';
      return <li key={sample.url}>
        <span>{status}</span><code>{file(sample.url)}</code>
        <span>{noteName(sample.midi)} {sample.bytes ? size(sample.bytes) : ''}</span>
        {sample.downloadUrl && <a href={sample.downloadUrl} target="_blank" rel="noreferrer">原文件 <ExternalLink size={12}/></a>}
      </li>;
    })}</ul>
  </section>;
}

const views = {
  project: ['当前工程', FolderOpen],
  active: ['下载队列', Download],
  failed: ['下载失败', TriangleAlert],
  missing: ['缺失 / 未下载', HardDrive],
  ready: ['已就绪', Check],
  all: ['全部音源', ListMusic],
} as const;
export type LibraryView = keyof typeof views;

type Props = {
  downloads: ReturnType<typeof useDownloads>;
  projectItems: CatalogItem[];
  initial: LibraryView;
  hasTrack: boolean;
  onClose: () => void;
  onAdd: (item: Instrument) => void;
  onPreview: (item: Instrument) => void;
};

export default function SoundLibrary({ downloads, projectItems, initial, hasTrack, onClose, onAdd, onPreview }: Props) {
  const { items, pending, install, checking, check, offline, error } = downloads;
  const [view, setView] = useState(initial);
  const [query, setQuery] = useState('');
  const [family, setFamily] = useState('');
  const [expanded, setExpanded] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  useEffect(() => { list.current?.scrollTo(0, 0); }, [family, query, view]);

  const groups = {
    all: items, project: projectItems, active: items.filter(busy),
    failed: items.filter(i => i.transfer?.state === 'failed'),
    missing: items.filter(i => !i.installed && !busy(i)),
    ready: items.filter(i => i.installed),
  };
  const needed = projectItems.filter(i => !i.installed);
  const available = needed.filter(i => !busy(i) && !i.personal && !pending.includes(i.id));
  const shown = groups[view].filter(i => (!family || i.family === family) && matches(i, query));
  function select(next: LibraryView) {
    setView(next);
    setQuery('');
    setFamily('');
    setExpanded('');
  }

  return <dialog ref={dialog} className="sound-library" aria-label="音源管理" onCancel={onClose}
    onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
    <div className="sound-layout">
      <header>
        <h2><AudioLines size={23}/>音源管理</h2>
        <button className="text-button" disabled={checking} onClick={check}>
          <RefreshCw size={15} className={checking ? 'spin' : ''}/>{checking ? '检查中' : '检查本地文件'}
        </button>
        <button aria-label="关闭音源管理" className="icon-button" onClick={onClose}><X size={20}/></button>
      </header>
      <nav aria-label="音源状态">
        {(Object.keys(views) as LibraryView[]).map(key => {
          const [label, Icon] = views[key];
          return <button key={key} aria-pressed={key === view} onClick={() => select(key)}>
            <Icon size={16}/>{label}<b>{groups[key].length}</b>
          </button>;
        })}
        <a href="/api/license-doc" target="_blank" rel="noreferrer">音源许可清单 <ExternalLink size={13}/></a>
      </nav>
      <main>
        <section className="project-sounds">
          <div><strong>工程音源</strong> {projectItems.length - needed.length} / {projectItems.length} 已就绪
            <p>{needed.length ? '还缺 ' + needed.map(i => i.name).join('、') : '工程所需文件已齐全'}</p>
          </div>
          {available.length > 0 && <button className="primary" onClick={() => { select('project'); void install(available); }}>
            <Download size={16}/>补齐工程音源 · {available.length}
          </button>}
          {!available.length && needed.length > 0 && <button className="text-button" onClick={() => select('project')}>查看工程</button>}
        </section>
        <div className="sound-tools">
          <label><Search size={16}/><input type="search" aria-label="搜索乐器" placeholder="搜索音源、用途或奏法" value={query} onChange={e => setQuery(e.target.value)}/></label>
          <select aria-label="乐器分类" value={family} onChange={e => setFamily(e.target.value)}>
            <option value="">全部分类</option>
            {[...new Set(items.map(i => i.family))].map(id => <option key={id} value={id}>{familyName(id)}</option>)}
          </select>
          {view === 'failed' && groups.failed.some(i => !i.personal) &&
            <button className="text-button" onClick={() => void install(groups.failed)}>全部重试</button>}
        </div>
        {offline && <p className="sound-error" role="alert">工作室连接中断，正在重连。当前显示上次状态。</p>}
        {error && <p className="sound-error" role="alert">{error}</p>}
        <div className="sound-results" ref={list}>
          {!shown.length && <div className="no-sounds"><ListMusic size={28}/>
            {query || family ? '没有匹配的音源' : view === 'active' ? '当前没有排队或下载中的音源' :
              view === 'failed' ? '当前没有下载失败的音源' : '当前没有此类音源'}
            <button className="text-button" onClick={() => select('all')}>浏览全部音源</button>
          </div>}
          {shown.map(item => {
            const { id, name, transfer, samples, installed, kind } = item;
            const { count, total, bytes, percent } = progress(item);
            const active = busy(item);
            const current = transfer?.current === undefined ? undefined : samples[transfer.current];
            const currentFile = file(current?.url);
            const effect = kind === 'amp-model' || kind === 'cabinet';
            return <article key={id} className="sound-item">
              <div className="sound-row">
                <button className="sound-name" title="展开文件、来源和许可" aria-expanded={expanded === id} onClick={() => setExpanded(expanded === id ? '' : id)}>
                  <ChevronDown size={15}/><span style={{ borderColor: item.color || 'var(--blue)' }}>
                    <strong>{name}</strong><small>{familyName(item.family)} · {item.englishName || id}</small>
                  </span>
                </button>
                <div className="sound-status" data-state={transfer?.state}>
                  <b>{transferLabel(item)} {active && percent + '%'}</b>
                  <span>{count}/{samples.length} 文件{total ? ' · ' + (installed ? size(total) : size(bytes) + ' / ' + size(total)) : ''}</span>
                  {!installed && (active || count > 0) && <progress aria-label={name + '下载进度'} value={percent} max={100}/>}
                </div>
                <div className="sound-actions">
                  {installed && !effect && <button onClick={() => onPreview(item)}><Play size={14}/>试听</button>}
                  {!installed && !item.personal && <button disabled={active || pending.includes(id)} onClick={() => void install([item])}>
                    {active ? <LoaderCircle className="spin" size={14}/> : <Download size={14}/>}
                    {active ? transferLabel(item) : transfer?.error ? '重试' : count ? '补齐' : '下载'}
                  </button>}
                  <button className="add-sound" disabled={effect && !hasTrack} onClick={() => onAdd(item)}>
                    <Plus size={14}/>{kind === 'cabinet' ? '应用箱体' : kind === 'amp-model' ? '应用箱头' : '加入乐队'}
                  </button>
                </div>
              </div>
              {(currentFile || transfer?.error || (item.personal && !installed)) &&
                <p className={transfer?.error || item.personal ? 'sound-error' : 'current-file'}>
                  {currentFile} {current?.bytes && active ? size(transfer?.received ?? 0) + ' / ' + size(current.bytes) : ''}
                  {item.personal ? '请重新生成缺失的个人音色文件' : transfer?.error}
                </p>}
              {expanded === id && <Files item={item}/>}
            </article>;
          })}
        </div>
      </main>
    </div>
  </dialog>;
}
