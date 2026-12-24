import LibrarySearch from './LibrarySearch';
import Glyph from './Glyph';
import React, { useMemo } from 'react';
import {
  ChevronRight,
  CloudUpload,
  FileUp,
  LayoutGrid,
  PanelLeftOpen,
  Plus,
  Presentation,
  SquarePen,
  Upload,
} from 'lucide-react';
import { STARTER_TEMPLATES, formatChineseDateHeader, formatRelativeTime } from '../constants';
import { ArrowUp, NotepadText, Search } from 'lucide-react';

export default function HomeView({
  library, onSearch,
  config,

  sidebarCollapsed,
  onExpandSidebar,
  onCreateBlankNote,
  onCreateWhiteboard,
  onCreateFromTemplate,
  onTriggerLocalPdf,
  onOpenSyncModal,
  onGoAllNotes,
  onOpenNote,
}) {
  const dateHeader = useMemo(() => formatChineseDateHeader(new Date()), []);

  const recent = useMemo(() => [...library.notes]
    .sort((a,b) => new Date(b.updatedAt) - new Date(a.updatedAt)).slice(0,4), [library.notes]);


  const groups=new Map();
  for(const note of recent){
    const d=new Date(note.updatedAt);
    const day=d.toDateString()===new Date().toDateString()?'今天':d.toLocaleDateString('zh-CN',{dateStyle:'long'});
    if(!groups.has(day)) groups.set(day,[]);
    groups.get(day).push(note);
  }
  return (
    <div className="home-view">
      {/* Top Bar */}
      <div className="home-topbar">
        <div>
          {sidebarCollapsed && (
            <button className="btn-icon" onClick={onExpandSidebar} title="展开侧栏">
              <PanelLeftOpen size={17} strokeWidth={1.7} />
            </button>
          )}
        </div>
        <button className="home-pill-btn" onClick={onOpenSyncModal}>
          <CloudUpload size={14} strokeWidth={1.8} />
          OneDrive 导入
        </button>
      </div>

      {/* Centered Content (matches Screenshot 1) */}
      <div className="home-scroll">
        <div className="home-container">
          <div className="home-date-row">
            <h1 className="home-date-title">{dateHeader}</h1>

          </div>

          {/* Quick Action Pills */}
          <div className="home-quick-row">
            <button className="home-quick-chip" onClick={onCreateBlankNote}>
              <SquarePen size={14} strokeWidth={1.8} color="var(--text-secondary)" />
              记笔记
            </button>
            <button className="home-quick-chip" onClick={onTriggerLocalPdf}>
              <FileUp size={14} strokeWidth={1.8} color="var(--text-secondary)" />
              导入文件
            </button>
            <button className="home-quick-chip" onClick={onOpenSyncModal}>
              <CloudUpload size={14} strokeWidth={1.8} color="#3574F8" />
              OneDrive 导入
            </button>
            <button className="home-quick-chip" onClick={onCreateWhiteboard}>
              <Presentation size={14} strokeWidth={1.8} color="var(--text-secondary)" />
              创建白板
            </button>
            <button className="home-quick-chip" onClick={onGoAllNotes}>
              <LayoutGrid size={14} strokeWidth={1.8} color="var(--text-secondary)" />
              全部笔记
            </button>
          </div>

          <section className="local-section">
            <h2 className="home-section-title">同步与导入</h2>
            <div className="home-hero-card">
              <div>
                <h3 className="home-hero-title">从 iPad 继续记笔记</h3>
                <p className="home-hero-desc">导入 OneDrive 中的 PDF 备份，按文件夹整理，保留本地批注。</p>
                <div className="home-hero-actions">
                  <button className="btn btn-primary" onClick={onOpenSyncModal}><Upload size={21}/>OneDrive 导入</button>
                  <button className="btn btn-soft-blue" onClick={onTriggerLocalPdf}><Plus size={21}/>添加本地文件</button>
                </div>
              </div>
              <button className="sync-sheet" onClick={onGoAllNotes}>
                <b>本地笔记库</b>
                <span><i/> {library.subjects.length} 个文件夹</span>
                <span>已保存 <b>{library.notes.length} 份笔记</b></span>
                <b>最近更新</b>
                <span>{recent[0]?.title || '暂无笔记'}</span>
              </button>
            </div>
            <div className="home-status-bar"><span className="home-status-accent"/>{config?.lastSyncAt?'上次导入：'+formatRelativeTime(config.lastSyncAt):'尚未导入备份'}</div>
          </section>
          <section className="local-section">
            <h2 className="home-section-title">最近的笔记</h2>
            {!recent.length && <button className="home-quick-chip" onClick={onCreateBlankNote}>新建第一份笔记</button>}
            {[...groups].map(([day,notes])=><div key={day}>
              <div className="day-rule">{day}</div>
              {notes.map(n=><button key={n.id} className="recent-line" onClick={()=>onOpenNote(n)}>
                <span>{(n.isWhiteboard ?? n.title==="新白板")?<Glyph name="board" size={17}/>:<Glyph name="note" size={17}/>}</span>
                <div><strong>{n.title}</strong><small>{new Date(n.updatedAt).toLocaleDateString('zh-CN',{dateStyle:'long'})}</small></div>
                <time>{new Date(n.updatedAt).toLocaleTimeString('zh-CN',{hour:'numeric',minute:'2-digit',hour12:false})}</time>
              </button>)}
            </div>)}
          </section>
          <section className="local-section"><h2 className="home-section-title">从模板开始</h2>
          <div className="home-template-grid">
            {STARTER_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                className="home-template-card"
                onClick={() => onCreateFromTemplate(tpl)}
              >
                <div
                  className={`home-template-thumb ${
                    tpl.id === 'dark' ? 'dark' : tpl.paperType
                  }`}
                >
                  {tpl.id === 'lined' && <span className="margin-line"/>}
                </div>
                <span className="home-template-label">{tpl.title}</span>
              </button>
            ))}
          </div>
          </section>
        </div>
      </div>
      <LibrarySearch library={library} onOpenNote={onOpenNote}/>
    </div>
  );
}

