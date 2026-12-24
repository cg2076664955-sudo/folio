import LibrarySearch from './LibrarySearch';
import Glyph from './Glyph';
import {api} from '../api';
import {queueThumbnail} from '../utils/noteThumbnail';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronRight,
  FileUp,
  LayoutGrid,
  PanelLeftOpen,
  Presentation,
  SquarePen,
} from 'lucide-react';
import { STARTER_TEMPLATES, formatChineseDateHeader } from '../constants';

export default function HomeView({
  library, onSearch,

  sidebarCollapsed,
  onExpandSidebar,
  onCreateBlankNote,
  onCreateWhiteboard,
  onCreateFromTemplate,
  onTriggerLocalPdf,
  onGoAllNotes,
  onOpenNote,
}) {
  const dateHeader = useMemo(() => formatChineseDateHeader(new Date()), []);

  const recent = useMemo(() => [...library.notes]
    .sort((a,b) => new Date(b.updatedAt) - new Date(a.updatedAt)).slice(0,4), [library.notes]);


  const tablet = document.documentElement.dataset.platform === 'ipad';
  const visits = useMemo(()=>{
    try{return JSON.parse(localStorage.getItem('folio.visits')||'[]');}catch{return [];}
  },[]);
  const visitTime = new Map(visits.map(entry=>[entry.id,entry.time]));
  const tabletRecent=[...library.notes].sort((a,b)=>
    (visitTime.get(b.id)||0)-(visitTime.get(a.id)||0)
    || new Date(b.updatedAt)-new Date(a.updatedAt)).slice(0,12);
  const folderNames=new Map(library.subjects.map(folder=>[folder.id,folder.name]));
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
            <h2 className="home-section-title">{tablet?'最近浏览':'最近的笔记'}</h2>
            {!recent.length && <button className="home-quick-chip" onClick={onCreateBlankNote}>新建第一份笔记</button>}
            {tablet ? <div className="home-recent-strip" aria-label="最近浏览的文稿">
              {tabletRecent.map(note=><RecentCard key={note.id} note={note} folder={folderNames.get(note.subjectId)} open={onOpenNote}/>)}
            </div> : [...groups].map(([day,notes])=><div key={day}>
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


function RecentCard({note,folder,open}) {
  const [thumbnail,setThumbnail]=useState(()=>api.getThumbnailUrl(note.id,note.updatedAt));
  const controller=useRef(null);
  useEffect(()=>{
    const current=new AbortController();
    controller.current=current;
    return ()=>current.abort();
  },[]);
  function recover(){
    setThumbnail('');
    const signal=controller.current?.signal;
    if(signal)queueThumbnail(note,signal).then(url=>{if(url&&!signal.aborted)setThumbnail(url);}).catch(()=>{});
  }
  return <button className="home-recent-card" onClick={()=>open(note)}>
    <div className="home-recent-cover">
      {thumbnail?<img src={thumbnail} alt="" loading="lazy" onError={recover}/>:<Glyph name="note" size={28}/>}
    </div>
    <strong title={note.title}>{note.title}</strong>
    <div className="home-recent-meta">
      <time>{new Date(note.updatedAt).toLocaleDateString('zh-CN')}</time>
      {folder&&<small>{folder}</small>}
    </div>
  </button>;
}
