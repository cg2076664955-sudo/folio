import {Choice} from './RoundMenus'
import React, { useMemo, useState } from 'react';
import {
  SquarePen, Presentation, ArrowDownUp, CloudDownload,
  FilePlus2,
  FileUp,
  LayoutGrid,
  List,
  MoreHorizontal,
  NotebookPen,
  PanelLeftOpen,
  Star,
} from 'lucide-react';
import { api } from '../api';
import { formatRelativeTime } from '../constants';

export default function LibraryView({
  library, onGoHome, onCreateWhiteboard,
  activeView,
  searchQuery,
  sidebarCollapsed,
  onExpandSidebar,
  onOpenNote,
  onCreateBlankNote,
  onTriggerLocalPdf,
  onImportPdfFiles,
  onOpenSyncModal,
  onToggleStar,
  onOpenContextMenu,
}) {
  const [sortBy, setSortBy] = useState('updatedAt');
  const [viewMode, setViewMode] = useState('grid');
  const [isDraggingPdf, setIsDraggingPdf] = useState(false);
  const [failedThumbs, setFailedThumbs] = useState({});

  const subjectMap = useMemo(() => {
    const m = new Map();
    for (const s of library.subjects) m.set(s.id, s);
    return m;
  }, [library.subjects]);

  const filteredNotes = useMemo(() => {
    let list = [...library.notes];
    if (activeView.type === 'unfiled') {
      list = list.filter((n) => !n.subjectId || !subjectMap.has(n.subjectId));
    } else if (activeView.type === 'folder') {
      list = list.filter((n) => n.subjectId === activeView.id);
    }
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter((n) => {
        const subName = n.subjectId ? subjectMap.get(n.subjectId)?.name || '' : '';
        return n.title.toLowerCase().includes(q) || subName.toLowerCase().includes(q);
      });
    }
    if (sortBy === 'updatedAt') {
      list.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    } else if (sortBy === 'createdAt') {
      list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    } else if (sortBy === 'title') {
      list.sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'));
    }
    return list;
  }, [library.notes, activeView, searchQuery, sortBy, subjectMap]);

  const viewTitle = useMemo(() => {
    if (activeView.type === 'unfiled') return '未归类';
    if (activeView.type === 'folder') return subjectMap.get(activeView.id)?.name || '文件夹';
    return '全部笔记';
  }, [activeView, subjectMap]);

  const activeFolderDot =
    activeView.type === 'folder' ? subjectMap.get(activeView.id)?.color : null;

  return (
    <main
      className="library-main"
      onDragOver={(e) => {
        e.preventDefault();
        if (e.dataTransfer.types.includes('Files')) setIsDraggingPdf(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDraggingPdf(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingPdf(false);
        if (e.dataTransfer.files?.length) onImportPdfFiles(e.dataTransfer.files);
      }}
    >
      {isDraggingPdf && (
        <div className="dropzone-overlay">
          <FileUp size={36} />
          松开以导入 PDF 到当前文件夹
        </div>
      )}

      <nav className="library-crumbs">
        {sidebarCollapsed && <button className="btn-icon" onClick={onExpandSidebar}><PanelLeftOpen size={18}/></button>}
        <button onClick={onGoHome}>主页</button> › <span>{viewTitle}</span>
      </nav>
      <div className="library-scroll"><div className="library-content">
        <div className="library-title-wrap">
          {activeFolderDot && <span className="nb-folder-dot" style={{background:activeFolderDot,width:16,height:16}}/>}
          <h1 className="library-title">{viewTitle}</h1>
        </div>
        <div className="home-quick-row">
          <button className="home-quick-chip" onClick={onCreateBlankNote}><SquarePen/>记笔记</button>
          <button className="home-quick-chip" onClick={onTriggerLocalPdf}><FileUp/>导入文件</button>
          <button className="home-quick-chip" onClick={onOpenSyncModal}><CloudDownload/>OneDrive 导入</button>
          <button className="home-quick-chip" onClick={onCreateWhiteboard}><Presentation/>创建白板</button>
        </div>
        <div className="library-controls">
          <h2>笔记</h2>
          <Choice label="排序方式" icon={<ArrowDownUp size={17}/>} value={sortBy} options={[["updatedAt","按最近修改"],["createdAt","按创建时间"],["title","按名称排序"]]} change={setSortBy}/>

          <div className="view-toggle">
            <button
              className={`btn-icon ${viewMode === 'grid' ? 'active' : ''}`}
              onClick={() => setViewMode('grid')}
              title="网格视图"
            >
              <LayoutGrid size={15} />
            </button>
            <button
              className={`btn-icon ${viewMode === 'list' ? 'active' : ''}`}
              onClick={() => setViewMode('list')}
              title="列表视图"
            >
              <List size={15} />
            </button>
          </div>

        </div>
      <div className="library-body">
        {filteredNotes.length === 0 ? (
          <div className="empty-state">
            <div className="empty-icon">
              <NotebookPen size={26} />
            </div>
            <h2 className="empty-title">
              {searchQuery.trim() ? '没有找到匹配的笔记' : '此文件夹还没有笔记'}
            </h2>
            <p className="empty-desc">
              {searchQuery.trim()
                ? '试试更换左侧搜索框的关键词，或切换到「全部笔记」。'
                : '可以点击「一键从 OneDrive 导入」把 iPad 备份导入到本地，也可以直接新建笔记或拖入 PDF。'}
            </p>
            {!searchQuery.trim() && (
              <div className="empty-actions">
                <button className="btn btn-primary" onClick={onOpenSyncModal}>
                  <CloudDownload size={14} />
                  一键从 OneDrive 导入
                </button>
                <button className="btn btn-soft-blue" onClick={onTriggerLocalPdf}>
                  <FileUp size={14} />
                  导入本地 PDF
                </button>
                <button className="btn btn-soft-gray" onClick={onCreateBlankNote}>
                  <FilePlus2 size={14} />
                  新建笔记
                </button>
              </div>
            )}
          </div>
        ) : viewMode === 'grid' ? (
          <div className="notes-grid">
            {filteredNotes.map((note) => {
              const sub = note.subjectId ? subjectMap.get(note.subjectId) : null;
              const thumbKey = `${note.id}_${note.updatedAt}`;
              const showThumb = !failedThumbs[thumbKey];
              return (
                <div
                  key={note.id}
                  className="note-card"
                  onClick={() => onOpenNote(note)}
                  onContextMenu={(e) => onOpenContextMenu(e, 'note', note)}
                >
                  <div className="note-thumb">
                    {showThumb ? (
                      <img
                        src={api.getThumbnailUrl(note.id, note.updatedAt)}
                        alt={note.title}
                        onError={() =>
                          setFailedThumbs((prev) => ({ ...prev, [thumbKey]: true }))
                        }
                      />
                    ) : (
                      <div
                        className={`note-thumb-placeholder ${
                          note.hasSourcePdf ? '' : note.isWhiteboard ? 'dotted' : 'lined'
                        }`}
                      >
                        <div
                          style={{
                            height: 6,
                            width: '68%',
                            borderRadius: 4,
                            background: 'rgba(53,116,248,0.22)',
                          }}
                        />
                        <div
                          style={{
                            height: 4,
                            width: '90%',
                            borderRadius: 3,
                            background: 'rgba(24,26,31,0.08)',
                          }}
                        />
                        <div
                          style={{
                            height: 4,
                            width: '74%',
                            borderRadius: 3,
                            background: 'rgba(24,26,31,0.08)',
                          }}
                        />
                      </div>
                    )}
                    {note.hasSourcePdf && <span className="note-thumb-badge">PDF</span>}
                    {note.importedFrom === 'onedrive' && (
                      <span className="note-thumb-onedrive-badge">OneDrive</span>
                    )}
                    <button
                      className={`note-card-star ${note.starred ? 'starred' : ''}`}
                      onClick={(e) => onToggleStar(e, note)}
                      title={note.starred ? '取消星标' : '星标'}
                    >
                      <Star size={13} fill={note.starred ? '#f59e0b' : 'none'} />
                    </button>
                  </div>

                  <div className="note-card-info">
                    <div className="note-card-title-row">
                      <span className="note-card-title" title={note.title}>
                        {note.title}
                      </span>
                      <button
                        className="btn-icon"
                        style={{ width: 22, height: 22 }}
                        onClick={(e) => onOpenContextMenu(e, 'note', note)}
                      >
                        <MoreHorizontal size={14} />
                      </button>
                    </div>
                    <div className="note-card-meta">
                      <span className="note-subject-chip">
                        {sub ? (
                          <>
                            <span
                              className="nb-folder-dot"
                              style={{ width: 7, height: 7, background: sub.color }}
                            />
                            <span>{sub.name}</span>
                          </>
                        ) : (
                          <span>未归类</span>
                        )}
                      </span>
                      <span>
                        {note.pageCount > 0 ? `${note.pageCount} 页 · ` : ''}
                        {formatRelativeTime(note.updatedAt)}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="notes-list">
            {filteredNotes.map((note) => {
              const sub = note.subjectId ? subjectMap.get(note.subjectId) : null;
              const thumbKey = `${note.id}_${note.updatedAt}`;
              return (
                <div
                  key={note.id}
                  className="note-list-row"
                  onClick={() => onOpenNote(note)}
                  onContextMenu={(e) => onOpenContextMenu(e, 'note', note)}
                >
                  <div className="note-list-icon">
                    {!failedThumbs[thumbKey] ? (
                      <img
                        src={api.getThumbnailUrl(note.id, note.updatedAt)}
                        alt=""
                        onError={() =>
                          setFailedThumbs((prev) => ({ ...prev, [thumbKey]: true }))
                        }
                      />
                    ) : note.hasSourcePdf ? (
                      'PDF'
                    ) : (
                      '笔记'
                    )}
                  </div>
                  <span className="note-list-title">{note.title}</span>
                  {note.importedFrom === 'onedrive' && (
                    <span className="chip" style={{ color: 'var(--accent-soft-text)', background: 'var(--bg-pill-blue)' }}>
                      OneDrive
                    </span>
                  )}
                  <span className="note-subject-chip note-list-meta">
                    {sub ? (
                      <>
                        <span
                          className="nb-folder-dot"
                          style={{ width: 7, height: 7, background: sub.color }}
                        />
                        <span>{sub.name}</span>
                      </>
                    ) : (
                      '未归类'
                    )}
                  </span>
                  <span className="note-list-meta" style={{ minWidth: 46, textAlign: 'right' }}>
                    {note.pageCount > 0 ? `${note.pageCount} 页` : '-'}
                  </span>
                  <span className="note-list-meta" style={{ minWidth: 78, textAlign: 'right' }}>
                    {formatRelativeTime(note.updatedAt)}
                  </span>
                  <button
                    className="btn-icon"
                    onClick={(e) => onToggleStar(e, note)}
                    style={{ color: note.starred ? 'var(--warning)' : undefined }}
                  >
                    <Star size={14} fill={note.starred ? '#f59e0b' : 'none'} />
                  </button>
                  <button
                    className="btn-icon"
                    onClick={(e) => onOpenContextMenu(e, 'note', note)}
                  >
                    <MoreHorizontal size={15} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div></div></main>
  );
}
