import OneDriveDeviceSync from './components/OneDriveDeviceSync';
import {migrateDeviceLibrary} from './deviceLibrary';
import {deviceMode} from './api';
import BrowserPane from './components/BrowserPane'
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Copy, Folder, FolderInput, Loader2, Pencil, SquareCheck, Trash2, X } from 'lucide-react';
import { api, getServerUrl, isCapacitor } from './api';
import { SUBJECT_COLORS } from './constants';
import Sidebar from './components/Sidebar';
import HomeView from './components/HomeView';
import LibraryView from './components/LibraryView';
import EditorView from './components/EditorView';
import OneDriveSyncModal from './components/OneDriveSyncModal';
import ConfirmModal from './components/ConfirmModal';
import FontSettingsModal from './components/FontSettingsModal';

function applyAppearance(fontFamily, fontScale) {
  const fam = fontFamily || 'Noto Sans SC';
  document.documentElement.style.setProperty(
    '--font-sans',
    `"${fam}", "Noto Sans SC", "Segoe UI Variable Text", "Microsoft YaHei", sans-serif`
  );
  const isTouchTablet = isCapacitor() || (typeof window !== 'undefined' && navigator.maxTouchPoints > 1 && /iPad|Macintosh/i.test(navigator.userAgent));
  if (isTouchTablet) {
    document.documentElement.dataset.platform = 'ipad';
    document.documentElement.style.zoom = '1';
  } else {
    const scale = Number(fontScale) || 100;
    document.documentElement.style.zoom = `${scale / 100}`;
  }
}

export default function App() {
  const [library, setLibrary] = useState({ dividers: [], subjects: [], notes: [] });
  const [config, setConfig] = useState({ oneDrivePath: '', theme: 'light', lastSyncAt: null });
  const [loading, setLoading] = useState(() => !(isCapacitor() && !deviceMode()));

  const [browser,setBrowser]=useState(false)
  const previousSidebar=useRef(false)
  function toggleBrowser(){
    if(!browser){previousSidebar.current=sidebarCollapsed;setSidebarCollapsed(true)}
    else setSidebarCollapsed(previousSidebar.current)
    setBrowser(!browser)
  }
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const closeTabletDrawer = () => {
    if (document.documentElement.dataset.platform === 'ipad' && window.innerWidth <= 960) {
      setSidebarCollapsed(true);
    }
  };
  const [activeView, setActiveView] = useState({ type: 'home' }); // home | all | unfiled | folder
  const [activeNote, setActiveNote] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');

  const [showDeviceSync, setShowDeviceSync] = useState(false);
  const [showSyncModal, setShowSyncModal] = useState(false);
  const [showFontModal, setShowFontModal] = useState(false);
  const [confirmState, setConfirmState] = useState(null); // { title, message, confirmText, onConfirm }
  const [folderModal, setFolderModal] = useState(null); // { mode: 'create'|'edit', data }
  const [dividerModal, setDividerModal] = useState(null);
  const [renameNoteModal, setRenameNoteModal] = useState(null);
  const [moveNoteModal, setMoveNoteModal] = useState(null);
  const [contextMenu, setContextMenu] = useState(null); // { kind, x, y, item }
  const [toasts, setToasts] = useState([]);

  const pdfInputRef = useRef(null);

  const showToast = useCallback((message, type = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3000);
  }, []);

  useEffect(() => {
    if (isCapacitor() && !deviceMode()) {
      setNeedServer(true);
      setLoading(false);
      return;
    }
    async function init() {
      try {
        const [cfg, lib] = await Promise.all([api.getConfig(), api.getLibrary()]);
        setConfig(cfg);
        setLibrary(lib);
        const themeVal = cfg.theme || 'light';
        document.documentElement.setAttribute('data-theme', themeVal);
        if (window.folioDesktop?.isElectron) {
          document.documentElement.dataset.desktop = 'electron';
          window.folioDesktop.setTheme(themeVal);
        }
        applyAppearance(cfg.fontFamily || 'Noto Sans SC', cfg.fontScale || 100);
      } catch (err) {
        if (isCapacitor()) {
          setServerErr(`无法连接：${err.message}`);
          setNeedServer(true);
        } else {
          showToast(`无法连接本地服务：${err.message}`, 'error');
        }
      } finally {
        setLoading(false);
      }
    }
    init();
  }, [showToast]);

  const [drive,setDrive]=useState(null);
  const [needServer, setNeedServer] = useState(() => isCapacitor() && !deviceMode());
  const [serverDraft, setServerDraft] = useState(() => getServerUrl() || 'http://192.168.1.');
  const [serverErr, setServerErr] = useState('');
  const [connecting, setConnecting] = useState(false);

  async function handleConnectServer(e) {
    e?.preventDefault?.();
    const address = serverDraft.trim().replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(address)) {
      setServerErr('请输入电脑的局域网地址');
      return;
    }
    setConnecting(true);
    try {
      await migrateDeviceLibrary(address,(done,total)=>setServerErr('已迁移 ' + done + ' / ' + total + ' 份文稿'));
      localStorage.setItem('folio.deviceMode','on');
      location.reload();
    } catch (error) {
      setServerErr('迁移中断：' + error.message);
    } finally {
      setConnecting(false);
    }
  }

  const activeId=useRef(null);
  activeId.current=activeNote?.id;
  const canApplyDeviceSync=useCallback(()=>!activeId.current,[]);
  useEffect(()=>{
    let last,disposed=false,busy=false,previous=new Map();
    async function poll(){
      if(busy||disposed)return;
      busy=true;
      try{
        const state=await api.driveStatus();
        if(disposed)return;
        setDrive(state);
        if(state.revision!==last){
          const [lib,cfg]=await Promise.all([api.getLibrary(),api.getConfig()]);
          if(disposed)return;
          if(last && cfg.lastSyncSummary){
            const {imported,updated}=cfg.lastSyncSummary;
            const current=lib.notes.find(n=>n.id===activeId.current);
            if(current?.pdfRevision && previous.get(current.id)!==current.pdfRevision && updated) showToast('OneDrive 已更新，重新打开笔记可查看新底图');
            else if(imported||updated)showToast('OneDrive 已更新笔记库','success');
          }
          previous=new Map(lib.notes.map(n=>[n.id,n.pdfRevision]));last=state.revision;setLibrary(lib);setConfig(cfg);
        }
      }catch{}finally{busy=false}
    }
    poll();
    const timer=setInterval(poll,10000);
    window.addEventListener('focus',poll);
    return ()=>{disposed=true;clearInterval(timer);window.removeEventListener('focus',poll)};
  },[showToast]);

  const theme = config.theme || 'light';
  const activeFolderId = activeView.type === 'folder' ? activeView.id : null;

  async function refreshLibrary() {
    const lib = await api.getLibrary();
    setLibrary(lib);
    return lib;
  }

  async function handleToggleTheme() {
    const next = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    window.folioDesktop?.setTheme(next);
    setConfig((prev) => ({ ...prev, theme: next }));
    try {
      await api.updateConfig({ theme: next });
    } catch {
      // ignore
    }
  }

  async function handleCreateNoteFromTemplate(tpl = {}) {
    try {
      const isWb = Boolean(tpl.isWhiteboard);
      const isDocNote = Boolean(tpl.docMode);
      const created = await api.createNote({
        title: tpl.title || (isWb ? '新白板' : '新建笔记'),
        subjectId: activeFolderId,
        paperTemplate: {
          paperType: tpl.paperType || (isWb ? 'dotted' : isDocNote ? 'blank' : 'lined'),
          paperColor: tpl.paperColor || '#FFFFFF',
          lineSpacing: tpl.lineSpacing || (isWb ? 38 : 28),
          width: isWb || isDocNote ? 1440 : 612,
          height: isWb || isDocNote ? 1000 : 792,
        },
      });
      const nextNote = { ...created, isWhiteboard: isWb, isDocNote };
      if (isWb || isDocNote) {
        try {
          const doc = await api.getDoc(created.id);
          await api.saveDoc(created.id, {
            ...doc,
            isWhiteboard: isWb,
            docMode: isDocNote,
          });
        } catch {
          // ignore
        }
      }
      await refreshLibrary();
      closeTabletDrawer();
      setActiveNote(nextNote);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleOpenNote(note) {
    let enriched = note;
    if (!note.hasSourcePdf && (note.isWhiteboard === undefined || note.isDocNote === undefined)) {
      try {
        const doc = await api.getDoc(note.id);
        enriched = {
          ...note,
          isWhiteboard: Boolean(doc?.isWhiteboard || doc?.pages?.[0]?.paperType === 'dotted'),
          isDocNote: Boolean(doc?.docMode),
        };
      } catch {
        // ignore
      }
    }
    closeTabletDrawer();
    setActiveNote(enriched);
  }

  async function handleImportPdfFiles(fileList) {
    const pdfs = Array.from(fileList || []).filter((f) => f.name.toLowerCase().endsWith('.pdf'));
    if (!pdfs.length) return showToast('请选择 PDF 文件', 'error');
    let lastNote = null;
    try {
      for (const file of pdfs) {
        lastNote = await api.importLocalPdf(file, activeFolderId);
      }
      await refreshLibrary();
      showToast(`已导入 ${pdfs.length} 份本地 PDF`, 'success');
      if (pdfs.length === 1 && lastNote) setActiveNote(lastNote);
    } catch (err) {
      showToast(err.message || '导入 PDF 失败', 'error');
    }
  }

  function handleNoteUpdated(updatedNote) {
    setActiveNote((cur) => (cur && cur.id === updatedNote.id ? { ...cur, ...updatedNote } : cur));
    setLibrary((prev) => ({
      ...prev,
      notes: prev.notes.map((n) => (n.id === updatedNote.id ? { ...n, ...updatedNote } : n)),
    }));
  }

  async function handleToggleStar(e, note) {
    e.stopPropagation();
    try {
      await api.updateNote(note.id, { starred: !note.starred, touch: false });
      await refreshLibrary();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleDuplicateNote(note) {
    try {
      await api.duplicateNote(note.id);
      await refreshLibrary();
      showToast('已创建副本', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  const [librarySelectionRequest, setLibrarySelectionRequest] = useState(null);
  const batchRunning = useRef(false);

  async function runNoteBatch(notes, action, label) {
    if (batchRunning.current) return;
    batchRunning.current = true;
    let completed = 0;
    try {
      for (const note of notes) {
        try {
          await action(note);
          completed++;
        } catch {
          // Continue with the remaining notes and report the failed count.
        }
      }
      await refreshLibrary();
      const failed = notes.length - completed;
      showToast('已' + label + ' ' + completed + ' 份笔记' + (failed ? '，' + failed + ' 份失败' : ''), failed ? 'error' : 'success');
    } catch (error) {
      showToast('操作已执行，但列表刷新失败：' + error.message, 'error');
    } finally {
      batchRunning.current = false;
    }
  }

  function confirmBatchDelete(notes) {
    setConfirmState({
      title: '删除选中的笔记？',
      message: '确定永久删除选中的 ' + notes.length + ' 份笔记吗？删除后无法恢复。',
      confirmText: '删除',
      onConfirm: () => {
        setConfirmState(null);
        return runNoteBatch(notes, note => api.deleteNote(note.id), '删除');
      },
    });
  }

  function handleDeleteNote(note) {
    setConfirmState({
      title: '删除此笔记？',
      message: `确定永久删除「${note.title}」吗？删除后无法恢复。`,
      confirmText: '删除',
      onConfirm: async () => {
        setConfirmState(null);
        try {
          await api.deleteNote(note.id);
          if (activeNote?.id === note.id) setActiveNote(null);
          await refreshLibrary();
          showToast('已删除笔记');
        } catch (err) {
          showToast(err.message, 'error');
        }
      },
    });
  }

  async function handleSaveFolder() {
    if (!folderModal) return;
    const name = folderModal.data.name.trim();
    if (!name) return showToast('请输入文件夹名称', 'error');
    try {
      if (folderModal.mode === 'create') {
        await api.createSubject({
          name,
          color: folderModal.data.color,
          dividerId: folderModal.data.dividerId || null,
        });
      } else {
        await api.updateSubject(folderModal.data.id, {
          name,
          color: folderModal.data.color,
          dividerId: folderModal.data.dividerId || null,
        });
      }
      setFolderModal(null);
      await refreshLibrary();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function handleDeleteFolder(sub) {
    const insideCount = library.notes.filter((n) => n.subjectId === sub.id).length;
    setConfirmState({
      title: '删除此文件夹？',
      message:
        insideCount > 0
          ? `删除「${sub.name}」后，其中的 ${insideCount} 份笔记将移至「未归类」，不会被删除。`
          : `确定删除空文件夹「${sub.name}」吗？`,
      confirmText: '删除',
      onConfirm: async () => {
        setConfirmState(null);
        try {
          await api.deleteSubject(sub.id);
          if (activeView.type === 'folder' && activeView.id === sub.id) {
            closeTabletDrawer();
            setActiveView({ type: 'all' });
          }
          await refreshLibrary();
          showToast('已删除文件夹');
        } catch (err) {
          showToast(err.message, 'error');
        }
      },
    });
  }

  async function handleSaveDivider() {
    if (!dividerModal) return;
    const name = dividerModal.data.name.trim();
    if (!name) return;
    try {
      if (dividerModal.mode === 'create') await api.createDivider(name);
      else await api.updateDivider(dividerModal.data.id, { name });
      setDividerModal(null);
      await refreshLibrary();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleToggleDivider(div) {
    try {
      await api.updateDivider(div.id, { collapsed: !div.collapsed });
      await refreshLibrary();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function handleDeleteDivider(div) {
    setConfirmState({
      title: '删除此分组？',
      message: `删除「${div.name}」后，组内文件夹将保留在顶级列表。`,
      confirmText: '删除',
      onConfirm: async () => {
        setConfirmState(null);
        try {
          await api.deleteDivider(div.id);
          await refreshLibrary();
        } catch (err) {
          showToast(err.message, 'error');
        }
      },
    });
  }

  async function handleRenameNoteConfirm() {
    if (!renameNoteModal || !renameNoteModal.title.trim()) return;
    try {
      const updated = await api.updateNote(renameNoteModal.id, { title: renameNoteModal.title.trim() });
      handleNoteUpdated(updated);
      setRenameNoteModal(null);
      showToast('已重命名');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleMoveNote(note, subjectId) {
    if (note.notes) {
      if (batchRunning.current) return;
      setMoveNoteModal(null);
      return runNoteBatch(note.notes, item => api.updateNote(item.id, { subjectId, touch: false }), '移动');
    }
    try {
      await api.updateNote(note.id, { subjectId, touch: false });
      setMoveNoteModal(null);
      await refreshLibrary();
      showToast('已移动笔记');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function openContextMenu(e, kind, item) {
    e.stopPropagation();
    e.preventDefault();
    setContextMenu({
      kind,
      x: Math.min(e.clientX, window.innerWidth - 196),
      y: Math.min(e.clientY, window.innerHeight - 210),
      item,
    });
  }

  if (needServer) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24, background: 'linear-gradient(165deg,#f5fafb,#f2f7f8 55%,#eff7f9)' }}>
        <form onSubmit={handleConnectServer} style={{ width: 'min(420px, 100%)', background: '#fff', borderRadius: 20, border: '1px solid #e6e9ef', boxShadow: '0 12px 32px rgba(18,44,65,.08)', padding: 28, display: 'grid', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <img src="/folio-jelly-128.png" width={36} height={36} alt="" />
            <div>
              <div style={{ fontSize: 20, fontWeight: 750 }}>迁移文稿到此 iPad</div>
              <div style={{ fontSize: 13, color: '#6b7280' }}>首次迁移时让电脑和 iPad 接入同一 Wi‑Fi</div>
            </div>
          </div>
          <input
            type="url"
            value={serverDraft}
            onChange={(e) => setServerDraft(e.target.value)}
            placeholder="http://192.168.1.x:18420"
            autoComplete="off"
            autoCapitalize="off"
            style={{ width: '100%', padding: '12px 14px', borderRadius: 12, border: '1px solid #d8dde6', fontSize: 15, outlineColor: '#4676fa' }}
          />
          {serverErr && <div style={{ fontSize: 13, color: '#dc2626', lineHeight: 1.5 }}>{serverErr}</div>}
          <button className="btn" type="button" disabled={connecting} onClick={() => {
            localStorage.setItem('folio.deviceMode','on');
            location.reload();
          }}>使用空白本地文稿库</button>
          <button type="submit" disabled={connecting} style={{ height: 44, border: 0, borderRadius: 12, background: '#4676fa', color: '#fff', fontSize: 15, fontWeight: 600, cursor: 'pointer' }}>
            {connecting ? '正在连接…' : '连接并打开笔记库'}
          </button>
        </form>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="editor-loading" style={{ height: '100vh' }}>
        <Loader2 size={26} className="spin" color="#3574F8" />
        <span>正在启动 Folio…</span>
      </div>
    );
  }

  return (
    <div className="app-shell" onClick={() => contextMenu && setContextMenu(null)}>
      <input
        ref={pdfInputRef}
        type="file"
        accept=".pdf,application/pdf"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          handleImportPdfFiles(e.target.files);
          e.target.value = '';
        }}
      />

      <div className={`nb-sidebar-shell ${sidebarCollapsed ? 'collapsed' : ''}`}>
        <Sidebar toggleBrowser={toggleBrowser}
          library={library}
          config={config}
          theme={theme}
          activeView={activeView}
          activeNoteId={activeNote?.id || null}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          onGoHome={() => {
            setActiveNote(null);
            closeTabletDrawer();
            setActiveView({ type: 'home' });
          }}
          onGoAllNotes={() => {
            setActiveNote(null);
            closeTabletDrawer();
            setActiveView({ type: 'all' });
          }}
          onSelectUnfiled={() => {
            setActiveNote(null);
            closeTabletDrawer();
            setActiveView({ type: 'unfiled' });
          }}
          onSelectFolder={(id) => {
            setActiveNote(null);
            closeTabletDrawer();
            setActiveView({ type: 'folder', id });
          }}
          onOpenNote={handleOpenNote}
          onCreateBlankNote={() =>
            handleCreateNoteFromTemplate({
              title: '新建笔记',
              paperType: 'blank',
              paperColor: '#FFFFFF',
              docMode: true,
            })
          }
          onOpenSyncModal={() => deviceMode() ? setShowDeviceSync(true) : setShowSyncModal(true)}
          onOpenFontModal={() => setShowFontModal(true)}
          onOpenCreateFolder={() =>
            setFolderModal({
              mode: 'create',
              data: {
                name: '',
                color: SUBJECT_COLORS[library.subjects.length % SUBJECT_COLORS.length],
                dividerId: null,
              },
            })
          }
          onToggleDivider={handleToggleDivider}
          onToggleTheme={handleToggleTheme}
          onTriggerLocalPdf={() => pdfInputRef.current?.click()}
          onCollapse={() => setSidebarCollapsed(true)}
          onOpenContextMenu={openContextMenu}
        />
      </div>

      {!sidebarCollapsed && <button className="tablet-dismiss" aria-label="收起导航" onClick={closeTabletDrawer} />}
      <div className="app-content">
        {activeNote ? (
          <EditorView key={activeNote.id} toggleBrowser={toggleBrowser}
            backLabel={{home:"主页",all:"全部笔记",unfiled:"未归类",folder:library.subjects.find(x=>x.id===activeView.id)?.name}[activeView.type]||"笔记库"}
            note={activeNote}
            fontFamily={config.fontFamily || 'Noto Sans SC'}
            sidebarCollapsed={sidebarCollapsed}
            onExpandSidebar={() => setSidebarCollapsed(false)}
            onBack={() => {
              setActiveNote(null);
              refreshLibrary().catch(() => {});
            }}
            onNoteUpdated={handleNoteUpdated}
            onDuplicateNote={handleDuplicateNote}
            onDeleteNote={handleDeleteNote}
            onRequestConfirm={(opts) =>
              setConfirmState({
                ...opts,
                onConfirm: () => {
                  setConfirmState(null);
                  opts.onConfirm();
                },
              })
            }
            onTriggerLocalPdf={() => pdfInputRef.current?.click()}
            onCreateWhiteboard={() =>
              handleCreateNoteFromTemplate({
                title: '新白板',
                paperType: 'dotted',
                paperColor: '#FFFFFF',
                lineSpacing: 38,
                isWhiteboard: true,
              })
            }
            showToast={showToast}
          />
        ) : activeView.type === 'home' ? (
          <HomeView
            library={library}
            config={config}
            sidebarCollapsed={sidebarCollapsed}
            onExpandSidebar={() => setSidebarCollapsed(false)}
            onCreateBlankNote={() =>
            handleCreateNoteFromTemplate({
              title: '新建笔记',
              paperType: 'blank',
              paperColor: '#FFFFFF',
              docMode: true,
            })
          }
            onCreateWhiteboard={() =>
              handleCreateNoteFromTemplate({
                title: '新白板',
                paperType: 'dotted',
                paperColor: '#FFFFFF',
                lineSpacing: 38,
                isWhiteboard: true,
              })
            }
            onCreateFromTemplate={handleCreateNoteFromTemplate}
            onTriggerLocalPdf={() => pdfInputRef.current?.click()}
            onOpenSyncModal={() => deviceMode() ? setShowDeviceSync(true) : setShowSyncModal(true)}
            onGoAllNotes={() => setActiveView({ type: 'all' })}
            onOpenNote={handleOpenNote}
          />
        ) : (
          <LibraryView
            selectionRequest={librarySelectionRequest} consumeSelectionRequest={setLibrarySelectionRequest}
            onBatchMove={notes => setMoveNoteModal({ notes })}
            onBatchDelete={confirmBatchDelete}
            onGoHome={()=>{setSearchQuery('');setActiveView({type:'home'})}}
            onCreateWhiteboard={()=>handleCreateNoteFromTemplate({title:'新白板',paperType:'dotted',paperColor:'#FFFFFF',lineSpacing:38,isWhiteboard:true})}
            library={library}
            activeView={activeView}
            searchQuery={searchQuery}
            sidebarCollapsed={sidebarCollapsed}
            onExpandSidebar={() => setSidebarCollapsed(false)}
            onOpenNote={handleOpenNote}
            onCreateBlankNote={() =>
            handleCreateNoteFromTemplate({
              title: '新建笔记',
              paperType: 'blank',
              paperColor: '#FFFFFF',
              docMode: true,
            })
          }
            onTriggerLocalPdf={() => pdfInputRef.current?.click()}
            onImportPdfFiles={handleImportPdfFiles}
            onOpenSyncModal={() => deviceMode() ? setShowDeviceSync(true) : setShowSyncModal(true)}
            onToggleStar={handleToggleStar}
            onOpenContextMenu={openContextMenu}
          />
        )}
      </div>

      {browser&&<BrowserPane close={toggleBrowser}/>}
      {contextMenu && (
        <div
          className="popover-menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          {contextMenu.kind === 'note' && (
            <>
              {!activeNote && activeView.type !== 'home' && <button className="menu-item"
                onClick={() => {
                  setLibrarySelectionRequest({ id: contextMenu.item.id });
                  setContextMenu(null);
                }}><SquareCheck size={14} /> 多选文稿</button>}
              <button
                className="menu-item"
                onClick={() => {
                  setRenameNoteModal({ id: contextMenu.item.id, title: contextMenu.item.title });
                  setContextMenu(null);
                }}
              >
                <Pencil size={14} /> 重命名
              </button>
              <button
                className="menu-item"
                onClick={() => {
                  setMoveNoteModal(contextMenu.item);
                  setContextMenu(null);
                }}
              >
                <FolderInput size={14} /> 移动到文件夹…
              </button>
              <button
                className="menu-item"
                onClick={() => {
                  handleDuplicateNote(contextMenu.item);
                  setContextMenu(null);
                }}
              >
                <Copy size={14} /> 复制副本
              </button>
              <div className="menu-sep" />
              <button
                className="menu-item danger"
                onClick={() => {
                  handleDeleteNote(contextMenu.item);
                  setContextMenu(null);
                }}
              >
                <Trash2 size={14} /> 删除笔记
              </button>
            </>
          )}
          {contextMenu.kind === 'subject' && (
            <>
              <button
                className="menu-item"
                onClick={() => {
                  setFolderModal({ mode: 'edit', data: { ...contextMenu.item } });
                  setContextMenu(null);
                }}
              >
                <Pencil size={14} /> 编辑文件夹 / 颜色
              </button>
              <div className="menu-sep" />
              <button
                className="menu-item danger"
                onClick={() => {
                  handleDeleteFolder(contextMenu.item);
                  setContextMenu(null);
                }}
              >
                <Trash2 size={14} /> 删除文件夹
              </button>
            </>
          )}
          {contextMenu.kind === 'divider' && (
            <>
              <button
                className="menu-item"
                onClick={() => {
                  setDividerModal({ mode: 'edit', data: { ...contextMenu.item } });
                  setContextMenu(null);
                }}
              >
                <Pencil size={14} /> 重命名分组
              </button>
              <div className="menu-sep" />
              <button
                className="menu-item danger"
                onClick={() => {
                  handleDeleteDivider(contextMenu.item);
                  setContextMenu(null);
                }}
              >
                <Trash2 size={14} /> 删除分组
              </button>
            </>
          )}
        </div>
      )}

      {/* OneDrive Sync Modal */}
      {(showDeviceSync || deviceMode()) && <OneDriveDeviceSync visible={showDeviceSync} canApply={canApplyDeviceSync} onClose={() => setShowDeviceSync(false)} onRefresh={refreshLibrary} />}
      {showSyncModal && (
        <OneDriveSyncModal drive={drive}
          onOpenDeviceSync={activeNote ? undefined : () => {
            setShowSyncModal(false);
            setShowDeviceSync(true);
          }}
          config={config}
          onClose={() => setShowSyncModal(false)}
          onSynced={(res) => {
            if (res.library) setLibrary(res.library);
            if (res.config) setConfig(res.config);
          }}
          showToast={showToast}
        />
      )}

      {/* Font Library & Display Scale Modal */}
      {showFontModal && (
        <FontSettingsModal
          currentFont={config.fontFamily || 'Noto Sans SC'}
          currentScale={config.fontScale || 100}
          onPreviewChange={(fam, scale) => applyAppearance(fam, scale)}
          onCancel={() => {
            applyAppearance(config.fontFamily || 'Noto Sans SC', config.fontScale || 100);
            setShowFontModal(false);
          }}
          onSave={async (fam, scale) => {
            applyAppearance(fam, scale);
            setShowFontModal(false);
            try {
              const updated = await api.updateConfig({ fontFamily: fam, fontScale: scale });
              setConfig(updated);
              showToast(`已切换字体：${fam}（${scale}%）`, 'success');
            } catch (err) {
              showToast(`保存字体设置失败：${err.message}`, 'error');
            }
          }}
        />
      )}

      {/* Unified Notability Delete Confirmation Modal */}
      {confirmState && (
        <ConfirmModal
          title={confirmState.title}
          message={confirmState.message}
          confirmText={confirmState.confirmText || '删除'}
          onConfirm={confirmState.onConfirm}
          onCancel={() => setConfirmState(null)}
        />
      )}

      {/* Folder Create/Edit Modal */}
      {folderModal && (
        <div className="modal-backdrop" onClick={() => setFolderModal(null)}>
          <div className="modal-panel" style={{ maxWidth: 390 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="modal-title">
                {folderModal.mode === 'create' ? '新建文件夹' : '编辑文件夹'}
              </h3>
              <button className="btn-icon" onClick={() => setFolderModal(null)}>
                <X size={17} />
              </button>
            </div>
            <div className="modal-body">
              <div>
                <label className="field-label">名称</label>
                <input
                  className="text-input"
                  value={folderModal.data.name}
                  placeholder="例如：高等数学、阅读笔记"
                  autoFocus
                  onChange={(e) =>
                    setFolderModal({
                      ...folderModal,
                      data: { ...folderModal.data, name: e.target.value },
                    })
                  }
                  onKeyDown={(e) => e.key === 'Enter' && handleSaveFolder()}
                />
              </div>
              <div>
                <label className="field-label">标识圆点颜色</label>
                <div className="color-swatch-row">
                  {SUBJECT_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      className={`color-swatch ${folderModal.data.color === c ? 'active' : ''}`}
                      style={{ background: c }}
                      onClick={() =>
                        setFolderModal({
                          ...folderModal,
                          data: { ...folderModal.data, color: c },
                        })
                      }
                    />
                  ))}
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn" onClick={() => setFolderModal(null)}>取消</button>
              <button className="btn btn-primary" onClick={handleSaveFolder}>保存</button>
            </div>
          </div>
        </div>
      )}

      {/* Divider Modal */}
      {dividerModal && (
        <div className="modal-backdrop" onClick={() => setDividerModal(null)}>
          <div className="modal-panel" style={{ maxWidth: 380 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="modal-title">重命名分组</h3>
              <button className="btn-icon" onClick={() => setDividerModal(null)}>
                <X size={17} />
              </button>
            </div>
            <div className="modal-body">
              <input
                className="text-input"
                value={dividerModal.data.name}
                autoFocus
                onChange={(e) =>
                  setDividerModal({
                    ...dividerModal,
                    data: { ...dividerModal.data, name: e.target.value },
                  })
                }
                onKeyDown={(e) => e.key === 'Enter' && handleSaveDivider()}
              />
            </div>
            <div className="modal-footer">
              <button className="btn" onClick={() => setDividerModal(null)}>取消</button>
              <button className="btn btn-primary" onClick={handleSaveDivider}>保存</button>
            </div>
          </div>
        </div>
      )}

      {/* Rename Note Modal */}
      {renameNoteModal && (
        <div className="modal-backdrop" onClick={() => setRenameNoteModal(null)}>
          <div className="modal-panel" style={{ maxWidth: 380 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="modal-title">重命名笔记</h3>
              <button className="btn-icon" onClick={() => setRenameNoteModal(null)}>
                <X size={17} />
              </button>
            </div>
            <div className="modal-body">
              <input
                className="text-input"
                value={renameNoteModal.title}
                autoFocus
                onChange={(e) => setRenameNoteModal({ ...renameNoteModal, title: e.target.value })}
                onKeyDown={(e) => e.key === 'Enter' && handleRenameNoteConfirm()}
              />
            </div>
            <div className="modal-footer">
              <button className="btn" onClick={() => setRenameNoteModal(null)}>取消</button>
              <button className="btn btn-primary" onClick={handleRenameNoteConfirm}>确定</button>
            </div>
          </div>
        </div>
      )}

      {/* Move Note Modal */}
      {moveNoteModal && (
        <div className="modal-backdrop" onClick={() => setMoveNoteModal(null)}>
          <div className="modal-panel" style={{ maxWidth: 360 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="modal-title">{moveNoteModal.notes ? '移动 ' + moveNoteModal.notes.length + ' 份笔记' : '移动「' + moveNoteModal.title + '」'}</h3>
              <button className="btn-icon" onClick={() => setMoveNoteModal(null)}>
                <X size={17} />
              </button>
            </div>
            <div className="modal-body" style={{ gap: 4 }}>
              <div
                className={`nb-side-row ${!moveNoteModal.notes && !moveNoteModal.subjectId ? 'active' : ''}`}
                onClick={() => handleMoveNote(moveNoteModal, null)}
              >
                <Folder size={14} color="var(--text-secondary)" />
                <span className="nb-side-row-label">未归类</span>
              </div>
              {library.subjects.map((sub) => (
                <div
                  key={sub.id}
                  className={`nb-side-row ${moveNoteModal.subjectId === sub.id ? 'active' : ''}`}
                  onClick={() => handleMoveNote(moveNoteModal, sub.id)}
                >
                  <span className="nb-folder-dot" style={{ background: sub.color }} />
                  <span className="nb-side-row-label">{sub.name}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="toast-stack">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.type}`}>
            {t.message}
          </div>
        ))}
      </div>
    </div>
  );
}



