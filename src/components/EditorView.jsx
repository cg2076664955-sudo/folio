import useReadingPosition from './useReadingPosition';
import useReadingPointer from './useReadingPointer';
import ReadingTools from './ReadingTools';
import {getOfflineDraft,storeOfflineDraft,clearOfflineDraft,cacheNoteDoc} from '../offline';
import {Globe} from 'lucide-react'
import FindText from './FindText';
import {ColorMenu} from './RoundMenus'
import ToolHints from './ToolHints';
import Glyph from './Glyph';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  ArrowLeft,
  Check,
  ChevronDown, ChevronRight,
  Circle,
  Clock,
  Copy,
  CornerUpRight,
  Diamond,
  Download,
  Eraser,
  FilePlus2,
  FileUp,
  Hand,
  Hexagon,
  Highlighter,
  ImagePlus,
  LayoutGrid,
  Loader2,
  Minus,
  MoreHorizontal,
  MousePointer2,
  PanelLeftOpen,
  PanelRight,
  PenTool,
  Plus,
  PlusCircle,
  Presentation,
  Redo2,
  Shapes,
  Square,
  SquareDashedMousePointer,
  Star,
  StickyNote,
  Trash2,
  Triangle,
  Type,
  Undo2,
} from 'lucide-react';
import { api } from '../api';
import {
  HIGHLIGHTER_COLORS,
  PEN_COLORS,
  PEN_THICKNESS_STEPS,
  SHAPE_TYPES,
  STICKY_COLORS,
  createClientId,
} from '../constants';
import { exportNoteToPdf } from '../utils/pdfExport';
import PageCanvas from './PageCanvas';
import PageManagerDrawer from './PageManagerDrawer';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

function cloneDoc(doc) {
  return JSON.parse(JSON.stringify(doc));
}

function ShapeIcon({ type, size = 21 }) {
  const props = { size, strokeWidth: 1.65 };
  switch (type) {
    case 'line': return <svg width={size} height={size} viewBox="0 0 24 24"><path d="M3 21L21 3" stroke="currentColor" strokeWidth="1.5"/></svg>;
    case 'arrow':
      return <CornerUpRight {...props} />;
    case 'circle':
      return <Circle {...props} />;
    case 'triangle':
      return <Triangle {...props} />;
    case 'star':
      return <Star {...props} />;
    case 'diamond':
      return <Diamond {...props} />;
    case 'hexagon':
      return <Hexagon {...props} />;
    case 'rect':
    default:
      return <Square {...props} />;
  }
}

function LineStyleWave({ style }) {
  return (
    <svg width="40" height="16" viewBox="0 0 40 16" fill="none">
      <path
        d="M3 10C7 3 13 3 18 9C23 15 29 14 37 6"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeDasharray={style === 'dashed' ? '6 4' : style === 'dotted' ? '0.6 4.6' : undefined}
      />
    </svg>
  );
}

export default function EditorView({ toggleBrowser,
  note,
  fontFamily,
  sidebarCollapsed,
  onExpandSidebar,
  onBack, backLabel,
  onNoteUpdated,
  onDuplicateNote,
  onDeleteNote,
  onRequestConfirm,
  onTriggerLocalPdf,
  onCreateWhiteboard,
  showToast,
}) {
  const [title, setTitle] = useState(note.title);
  const [doc, setDoc] = useState(null);
  const [pdfDoc, setPdfDoc] = useState(null);
  const [loading, setLoading] = useState(true);
  const [spread,setSpread]=useState(false);
  const offlineVersion=useRef(null);
  const saveQueue=useRef(Promise.resolve());
  const [saveState, setSaveState] = useState('saved');
  const [exporting, setExporting] = useState(false);

  const [pencilOnly, setPencilOnly] = useState(() => localStorage.getItem('folio.pencilOnly') !== 'off');
  const pencilInput = useRef({ id: null, pan: null });
  const [activeTool, setActiveTool] = useState('pen');
  const [openPopover, setOpenPopover] = useState(null); // pen | highlighter | eraser | add | more | null
  const [recentColors, setRecentColors] = useState([]);
  const [lastTrailingTool, setLastTrailingTool] = useState('pen'); // retains visual during smooth collapse
  const [toolConfig, setToolConfig] = useState({
    penColor: '#000000',
    penStep: 4,
    penWidth: PEN_THICKNESS_STEPS[3],
    lineStyle: 'solid', // solid | dashed | dotted
    highlighterColor: '#FFF000', highlighterStyle:'solid',
    highlighterStep: 9,
    highlighterWidth: 25.8,
    eraserSize: 26,
    eraserMode: 'whole', // whole | partial
    shapeType: 'rect',
    shapeColor: '#181A1F',
    shapeWidth: 2.2,
    stickyColor: 'mint',
  });

  const [zoom, setZoom] = useState(1);
  const [zoomMenuOpen, setZoomMenuOpen] = useState(false);
  const [tappedPage, setTappedPage] = useState(null);
  const [activePageIndex, setActivePageIndex] = useState(0);
  const [showPageDrawer, setShowPageDrawer] = useState(false);
  const [selection, setSelection] = useState(null);
  const [lineArrow,setLineArrow]=useState(false);
  const [expandedTools,setExpandedTools]=useState(false);
  const [dismissedStarter, setDismissedStarter] = useState(false);

  const [undoCount, setUndoCount] = useState(0);
  const [redoCount, setRedoCount] = useState(0);
  const undoStackRef = useRef([]);
  const redoStackRef = useRef([]);
  const saveTimerRef = useRef(null);
  const docRef = useRef(null);
  const scrollRef = useRef(null);
  useReadingPosition(scrollRef, note.id, !loading && Boolean(doc?.pages?.length), zoom, setZoom);
  const pointerPage = useReadingPointer(scrollRef, note.id, loading, activeTool, spread, zoom);
  const [readingWidth,setReadingWidth]=useState(0);
  useEffect(()=>{
    if(!spread || !scrollRef.current)return;
    const observer=new ResizeObserver(([entry])=>setReadingWidth(entry.contentRect.width));
    observer.observe(scrollRef.current);
    return ()=>observer.disconnect();
  },[spread,pdfDoc]);
  const imageInputRef = useRef(null);
  const pinchScroll = useRef(null);
  useLayoutEffect(() => {
    if (!pinchScroll.current) return;
    scrollRef.current?.scrollTo({...pinchScroll.current, behavior:'instant'});
    pinchScroll.current = null;
  }, [zoom]);
  const zoomRef = useRef(zoom);
  const undoRef = useRef(null);
  const redoRef = useRef(null);
  const showToastRef = useRef(showToast);

  docRef.current = doc;
  zoomRef.current = zoom;
  showToastRef.current = showToast;

  useEffect(() => {
    setTitle(note.title);
  }, [note.title]);

  useEffect(() => {
    let cancelled = false;
    let loadedPdf = null;

    async function load() {
      setLoading(true);
      setDismissedStarter(false); setExpandedTools(false);
      undoStackRef.current = [];
      redoStackRef.current = [];
      setUndoCount(0);
      setRedoCount(0);
      setSelection(null);
      setOpenPopover(null);

      try {
                const serverDoc = await api.getDoc(note.id);
        const draft = (await getOfflineDraft(note.id))?.doc;
        const fetchedDoc = draft || serverDoc;
        offlineVersion.current=fetchedDoc.offlineVersion;
        let nextDoc = {
          version: 1,
          docMode: Boolean(fetchedDoc.docMode || note.isDocNote),
          isWhiteboard: Boolean(fetchedDoc.isWhiteboard || note.isWhiteboard),
          initializedFromPdf: fetchedDoc.initializedFromPdf ?? !note.hasSourcePdf,
          pdfNeedsPageReconcile: Boolean(fetchedDoc.pdfNeedsPageReconcile),
          pdfRevision:fetchedDoc.pdfRevision,
          pages: Array.isArray(fetchedDoc.pages) ? fetchedDoc.pages : [],
          defaultPaper: fetchedDoc.defaultPaper,
        };

        if (note.hasSourcePdf) {
          const loadingTask = pdfjsLib.getDocument({
            url: api.getSourcePdfUrl(note.id, fetchedDoc.pdfRevision || note.updatedAt),
            cMapPacked: true,
            disableRange: !!(await getOfflineDraft(note.id)),
          });
          loadedPdf = await loadingTask.promise;
          if (cancelled) {
            loadedPdf.destroy();
            return;
          }
          setPdfDoc(loadedPdf);

          let needsSave = false;
          if (!nextDoc.initializedFromPdf || nextDoc.pages.length === 0) {
            const pages = [];
            for (let i = 1; i <= loadedPdf.numPages; i += 1) {
              const p = await loadedPdf.getPage(i);
              const vp = p.getViewport({ scale: 1 });
              pages.push({
                id: createClientId('pg'),
                type: 'pdf',
                pdfPageIndex: i - 1,
                width: Math.round(vp.width),
                height: Math.round(vp.height),
                strokes: [],
                shapes: [],
                textBoxes: [],
                stickyNotes: [],
                images: [],
              });
            }
            nextDoc.pages = pages;
            nextDoc.initializedFromPdf = true;
            nextDoc.pdfNeedsPageReconcile = false;
            needsSave = true;
          } else if (nextDoc.pdfNeedsPageReconcile) {
            const existingIndices = new Set(
              nextDoc.pages.filter((p) => p.type === 'pdf').map((p) => p.pdfPageIndex)
            );
            for (let i = 1; i <= loadedPdf.numPages; i += 1) {
              const idx = i - 1;
              if (!existingIndices.has(idx)) {
                const p = await loadedPdf.getPage(i);
                const vp = p.getViewport({ scale: 1 });
                nextDoc.pages.push({
                  id: createClientId('pg'),
                  type: 'pdf',
                  pdfPageIndex: idx,
                  width: Math.round(vp.width),
                  height: Math.round(vp.height),
                  strokes: [],
                  shapes: [],
                  textBoxes: [],
                  stickyNotes: [],
                  images: [],
                });
              }
            }
            nextDoc.pdfNeedsPageReconcile = false;
            needsSave = true;
          }
          if (needsSave) {
            const saveRes = draft ? null : await api.saveDoc(note.id, nextDoc).catch(() => null);
            if(saveRes?.offlineVersion)offlineVersion.current=saveRes.offlineVersion;
            if (saveRes?.note) onNoteUpdated(saveRes.note);
          }
        } else {
          setPdfDoc(null);
          if (nextDoc.pages.length === 0) {
            nextDoc.pages = [
              {
                id: createClientId('pg'),
                type: 'blank',
                width: 612,
                height: 792,
                paperType: 'lined',
                paperColor: '#FFFFFF',
                lineSpacing: 28,
                strokes: [],
                shapes: [],
                textBoxes: [],
                stickyNotes: [],
                images: [],
              },
            ];
          }
        }

        if (!cancelled) {
          setDoc(nextDoc);
          // Default to select/type mode for free-typing doc notes (matches Screenshot 4)
          if (nextDoc.docMode) setActiveTool('select');
          else setActiveTool('pen');
          setLoading(false);
        }
      } catch (err) {
        if (!cancelled) {
          showToast(`打开笔记失败：${err.message}`, 'error');
          setLoading(false);
        }
      }
    }

    load();
    return () => {
      cancelled = true;
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      if (loadedPdf) {
        try {
          loadedPdf.destroy();
        } catch {
          // ignore
        }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note.id]);

  const flushSave = useCallback(
    async (docToSave) => {
      const payload = docToSave || docRef.current;
      if (!payload) return;
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      const save = async () => {
      setSaveState('saving');
      try {
        const draft = (await getOfflineDraft(note.id))?.doc;
        const res = await api.saveDoc(note.id, payload, draft?.offlineVersion);
        offlineVersion.current=res.offlineVersion;
        await cacheNoteDoc(note.id,{...payload,offlineVersion:res.offlineVersion});
        if(draft)await clearOfflineDraft(note.id);
        setSaveState('saved');
        if (res?.note) onNoteUpdated(res.note);
      } catch (err) {
        if ((!err.status || err.status===409) && await storeOfflineDraft(note.id,{...payload,offlineVersion:offlineVersion.current}).catch(()=>false)) {
          setSaveState('offline');
          if(err.status===409)showToast(err.message,'error');
          return;
        }
        setSaveState('dirty');
        showToast(`自动保存失败：${err.message}`, 'error');
      }
      };
      const operation=saveQueue.current.then(save,save);
      saveQueue.current=operation;
      await operation;
    },
    [note.id, onNoteUpdated, showToast]
  );

  const scheduleSave = useCallback(
    (nextDoc) => {
      setSaveState('dirty');
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => flushSave(nextDoc), 800);
    },
    [flushSave]
  );

  function pushUndo(snapshot) {
    const stack = undoStackRef.current;
    stack.push(cloneDoc(snapshot));
    if (stack.length > 50) stack.shift();
    redoStackRef.current = [];
    setUndoCount(stack.length);
    setRedoCount(0);
  }

  function applyDocChange(nextDoc, recordUndo = true) {
    if (recordUndo && docRef.current) pushUndo(docRef.current);
    setDoc(nextDoc);
    scheduleSave(nextDoc);
  }

  function handleUpdatePageLive(pageIndex, updatedPage) {
    setDoc((prev) => {
      if (!prev) return prev;
      return { ...prev, pages: prev.pages.map((p, i) => (i === pageIndex ? updatedPage : p)) };
    });
  }

  function handleCommitPage(pageIndex, updatedPage, originalPage) {
    const prev = docRef.current;
    if (!prev) return;
    pushUndo(originalPage?{...prev,pages:prev.pages.map((p,i)=>i===pageIndex?originalPage:p)}:prev);
    const next = { ...prev, pages: prev.pages.map((p, i) => (i === pageIndex ? updatedPage : p)) };
    docRef.current=next;
    setDoc(next);
    scheduleSave(next);
    setDismissedStarter(true);
  }

  function handleUndo() {
    if (!undoStackRef.current.length || !docRef.current) return;
    redoStackRef.current.push(cloneDoc(docRef.current));
    const prev = undoStackRef.current.pop();
    setUndoCount(undoStackRef.current.length);
    setRedoCount(redoStackRef.current.length);
    setSelection(null);
    setDoc(prev);
    scheduleSave(prev);
  }

  function handleRedo() {
    if (!redoStackRef.current.length || !docRef.current) return;
    undoStackRef.current.push(cloneDoc(docRef.current));
    const next = redoStackRef.current.pop();
    setUndoCount(undoStackRef.current.length);
    setRedoCount(redoStackRef.current.length);
    setSelection(null);
    setDoc(next);
    scheduleSave(next);
  }

  function pickInkColor(color, kind = 'pen') {
    if (kind === 'highlighter') {
      setToolConfig((prev) => ({ ...prev, highlighterColor: color }));
    } else {
      setToolConfig((prev) => ({ ...prev, penColor: color, shapeColor: color }));
    }
    setRecentColors((prev) => [color, ...prev.filter((c) => c !== color)].slice(0, 7));
  }

  useEffect(() => {
    function onKeyDown(e) {
      const tag = document.activeElement?.tagName;
      const isEditingText = tag === 'TEXTAREA' || tag === 'INPUT';
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        flushSave();
        showToast('已保存', 'success');
        return;
      }
      if (!isEditingText && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (!isEditingText && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (!isEditingText && (e.key === 'Delete' || e.key === 'Backspace') && selection) {
        e.preventDefault();
        deleteSelection();
      }
      if (e.key === 'Escape') {
        setOpenPopover(null);
        setSelection(null);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection, flushSave]);

  useEffect(() => {
    async function onPaste(e) {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          e.preventDefault();
          const file = item.getAsFile();
          if (file) await insertImageFile(file);
          break;
        }
      }
    }
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePageIndex, doc]);

  async function insertImageFile(file) {
    if (!docRef.current) return;
    try {
      const res = await api.uploadAssetFile(note.id, file);
      const url = api.getAssetUrl(note.id, res.assetFile);
      const img = new Image();
      img.onload = () => {
        const currentDoc = docRef.current;
        if (!currentDoc) return;
        const pIdx = Math.min(activePageIndex, currentDoc.pages.length - 1);
        const page = currentDoc.pages[pIdx];
        const maxW = Math.min(340, (page.width || 612) * 0.65);
        const ratio = img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : 1;
        const w = Math.min(maxW, img.naturalWidth || 260);
        const h = w / ratio;
        const ann = {
          id: createClientId('img'),
          assetFile: res.assetFile,
          x: Math.max(20, ((page.width || 612) - w) / 2),
          y: Math.max(30, Math.min((page.height || 792) - h - 20, 120)),
          w,
          h,
        };
        handleCommitPage(pIdx, { ...page, images: [...(page.images || []), ann] });
        setSelection({ pageIndex: pIdx, kind: 'image', ids: [ann.id] });
        setActiveTool('select');
        showToast('已插入图片', 'success');
      };
      img.src = url;
    } catch (err) {
      showToast(`插入图片失败：${err.message}`, 'error');
    }
  }

  function deleteSelection() {
    if (!selection || !docRef.current) return;
    const page = docRef.current.pages[selection.pageIndex];
    if (!page) return;
    let updated = page;
    if (selection.kind === 'vector') {
      updated = {
        ...page,
        strokes: (page.strokes || []).filter((s) => !selection.ids.includes(s.id)),
        shapes: (page.shapes || []).filter((s) => !(selection.shapeIds || []).includes(s.id)),
      };
    } else if (selection.kind === 'text') {
      updated = { ...page, textBoxes: (page.textBoxes || []).filter((t) => !selection.ids.includes(t.id)) };
    } else if (selection.kind === 'sticky') {
      updated = { ...page, stickyNotes: (page.stickyNotes || []).filter((s) => !selection.ids.includes(s.id)) };
    } else if (selection.kind === 'image') {
      updated = { ...page, images: (page.images || []).filter((i) => !selection.ids.includes(i.id)) };
    }
    handleCommitPage(selection.pageIndex, updated);
    setSelection(null);
  }

  function recolorSelectedVector(color) {
    if (!selection || selection.kind !== 'vector' || !docRef.current) return;
    const page = docRef.current.pages[selection.pageIndex];
    if (!page) return;
    const strokes = (page.strokes || []).map((s) =>
      selection.ids.includes(s.id) ? { ...s, color } : s
    );
    const shapes = (page.shapes || []).map((s) =>
      (selection.shapeIds || []).includes(s.id) ? { ...s, color } : s
    );
    handleCommitPage(selection.pageIndex, { ...page, strokes, shapes });
  }



  async function handleSaveTitle() {
    const clean = title.trim();
    if (!clean) {
      setTitle(note.title);
      return;
    }
    if (clean === note.title) return;
    try {
      const updated = await api.updateNote(note.id, { title: clean });
      onNoteUpdated(updated);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleExportPdf() {
    if (!docRef.current) return;
    setExporting(true);
    try {
      await flushSave();
      await exportNoteToPdf({ ...note, title }, docRef.current, fontFamily || 'Noto Sans SC');
      showToast('已导出 PDF', 'success');
    } catch (err) {
      showToast(`导出 PDF 失败：${err.message}`, 'error');
    } finally {
      setExporting(false);
    }
  }

  function handleZoomFit() {
    if (scrollRef.current && doc?.pages?.[0]) {
      const avail = scrollRef.current.clientWidth - 72;
      const pW = Number(doc.pages[0].width) || 612;
      setZoom(Number(Math.max(0.5, Math.min(2, avail / pW)).toFixed(2)));
    }
  }

  const searchJump=useRef(null)
  useEffect(()=>{
    const jumpKey = note.searchPage == null ? null : note.searchHit
    if(loading||!doc||jumpKey==null||searchJump.current===jumpKey)return
    const i=Math.min(note.searchPage,doc.pages.length-1)
    const timer=setTimeout(()=>{
      const page=scrollRef.current?.querySelector('[data-page-index="'+i+'"]')
      if(page){
        searchJump.current=jumpKey
        page.scrollIntoView({behavior:'instant',block:'start'})
        setActivePageIndex(i)
        page.animate([{outline:'3px solid #497aff'},{outline:'3px solid transparent'}],1500)
      }
    },150)
    return ()=>clearTimeout(timer)
  },[loading,doc,note.id,note.searchPage,note.searchHit])
  undoRef.current = handleUndo;
  redoRef.current = handleRedo;

  function handleJumpToPage(idx) {
    setActivePageIndex(idx);
    const el = scrollRef.current?.querySelector(`[data-page-index="${idx}"]`);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function handleInsertPage(index, template) {
    const prev = docRef.current;
    if (!prev) return;
    const refPage = prev.pages[Math.max(0, Math.min(index - 1, prev.pages.length - 1))];
    const newPage = {
      id: createClientId('pg'),
      type: 'blank',
      width: refPage?.width || 612,
      height: refPage?.height || 792,
      paperType: template.paperType || 'lined',
      paperColor: template.paperColor || '#FFFFFF',
      lineSpacing: template.lineSpacing || 28,
      strokes: [],
      shapes: [],
      textBoxes: [],
      stickyNotes: [],
      images: [],
    };
    const pages = [...prev.pages];
    pages.splice(index, 0, newPage);
    applyDocChange({ ...prev, pages });
    setTimeout(() => handleJumpToPage(index), 80);
    showToast('已插入新页面');
  }

  function handleDeletePage(idx) {
    const prev = docRef.current;
    if (!prev || prev.pages.length <= 1) return;
    onRequestConfirm({
      title: `删除第 ${idx + 1} 页？`,
      message: '删除后该页上的手写笔迹和批注将一并移除。',
      confirmText: '删除',
      onConfirm: () => {
        const curDoc = docRef.current;
        if (!curDoc || curDoc.pages.length <= 1) return;
        const pages = curDoc.pages.filter((_, i) => i !== idx);
        applyDocChange({ ...curDoc, pages });
        setActivePageIndex((cur) => Math.max(0, Math.min(cur, pages.length - 1)));
        setSelection(null);
      },
    });
  }

  function handleMovePage(from, to) {
    const prev = docRef.current;
    if (!prev || to < 0 || to >= prev.pages.length) return;
    const pages = [...prev.pages];
    const [moved] = pages.splice(from, 1);
    pages.splice(to, 0, moved);
    applyDocChange({ ...prev, pages });
    setActivePageIndex(to);
  }

  function handleDuplicatePage(idx) {
    const prev = docRef.current;
    if (!prev) return;
    const copy = JSON.parse(JSON.stringify(prev.pages[idx]));
    copy.id = createClientId('pg');
    const pages = [...prev.pages];
    pages.splice(idx + 1, 0, copy);
    applyDocChange({ ...prev, pages });
    setTimeout(() => handleJumpToPage(idx + 1), 80);
  }

  function handleChangePageTemplate(idx, template) {
    const prev = docRef.current;
    if (!prev) return;
    const target = prev.pages[idx];
    if (!target || target.type !== 'blank') return;
    handleCommitPage(idx, {
      ...target,
      paperType: template.paperType,
      paperColor: template.paperColor,
    });
  }

  function selectTool(toolId) {
    if (toolId === 'pen' || toolId === 'highlighter' || toolId === 'eraser') {
      setLastTrailingTool(toolId);
      if (activeTool === toolId) {
        setOpenPopover((p) => (p === toolId ? null : toolId));
      } else {
        setActiveTool(toolId);
        setOpenPopover(null);
      }
    } else {
      setActiveTool(toolId);
      setOpenPopover(null);
    }
    if (toolId !== 'lasso' && toolId !== 'select' && !(toolId==='sticky'&&selection?.kind==='sticky')) setSelection(null);
  }

  const firstPage = doc?.pages?.[0];
  const isDocMode = Boolean(!note.hasSourcePdf && doc?.docMode && doc?.pages?.length === 1);
  const isWhiteboardMode =
    !note.hasSourcePdf &&
    !isDocMode &&
    doc?.pages?.length === 1 &&
    (note.isWhiteboard || doc?.isWhiteboard || firstPage?.paperType === 'dotted');

  // iPad multi-touch gestures: pinch-to-zoom, 2-finger pan, 2-finger tap undo, 3-finger tap redo
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let gesture = null;
    let frame = 0;
    let pending = null;

    function getMetrics(touches) {
      const n = touches.length;
      let sx = 0;
      let sy = 0;
      for (let i = 0; i < n; i++) {
        sx += touches[i].clientX;
        sy += touches[i].clientY;
      }
      const mx = sx / n;
      const my = sy / n;
      const dist = n >= 2
        ? Math.hypot(touches[1].clientX - touches[0].clientX, touches[1].clientY - touches[0].clientY)
        : 0;
      return { mx, my, dist };
    }

    function onTouchStart(e) {
      if (pencilInput.current.id !== null || Array.from(e.touches).some(t => t.touchType === 'stylus')) {
        gesture = null;
        return;
      }
      if (e.touches.length >= 2) pencilInput.current.pan = null;
      if (e.touches.length < 2) return;
      const { mx, my, dist } = getMetrics(e.touches);
      if (e.touches.length === 2) {
        gesture = {
          maxCount: 2,
          startTime: Date.now(),
          mx0: mx,
          my0: my,
          lastMx: mx,
          lastMy: my,
          dist0: dist || 1,
          zoom0: zoomRef.current,
          sl0: el.scrollLeft,
          st0: el.scrollTop,
          maxMove: 0,
        };
      } else if (e.touches.length >= 3) {
        gesture = {
          ...(gesture || { startTime: Date.now(), mx0: mx, my0: my, maxMove: 0 }),
          maxCount: Math.max(gesture?.maxCount || 0, e.touches.length),
          lastMx: mx,
          lastMy: my,
        };
      }
    }

    function onTouchMove(e) {
      if (pencilInput.current.id !== null || !gesture || e.touches.length < 2) return;
      e.preventDefault();
      const { mx, my, dist } = getMetrics(e.touches);
      const move = Math.hypot(mx - gesture.mx0, my - gesture.my0);
      if (move > gesture.maxMove) gesture.maxMove = move;
      if (e.touches.length === 2 && dist > 0) {
        const distMove = Math.abs(dist - gesture.dist0);
        if (distMove > gesture.maxMove) gesture.maxMove = distMove;

        if (gesture.maxCount === 2 && (distMove > 8 || move > 8)) {
          const nextZoom = Math.max(0.5, Math.min(3, Number((gesture.zoom0 * (dist / gesture.dist0)).toFixed(2))));
          const ratio = nextZoom / gesture.zoom0;
          const rect = el.getBoundingClientRect();
          const anchorX = gesture.mx0 - rect.left;
          const anchorY = gesture.my0 - rect.top;
          const curAnchorX = mx - rect.left;
          const curAnchorY = my - rect.top;

          pending = {
            zoom: nextZoom,
            left: (gesture.sl0 + anchorX) * ratio - curAnchorX,
            top: (gesture.st0 + anchorY) * ratio - curAnchorY,
          };
          if (!frame) frame = requestAnimationFrame(applyGesture);
        }
      }
      gesture.lastMx = mx;
      gesture.lastMy = my;
    }

    function applyGesture() {
      frame = 0;
      if (!pending) return;
      const { zoom: nextZoom, left, top } = pending;
      pending = null;
      if (nextZoom === zoomRef.current) {
        el.scrollTo({left, top, behavior:'instant'});
      } else {
        pinchScroll.current = {left, top};
        setZoom(nextZoom);
      }
    }

    function onTouchEnd(e) {
      if (e.type === 'touchcancel' || pencilInput.current.id !== null) gesture = null;
      if (!gesture) return;
      if (e.touches.length > 0) return;
      const elapsed = Date.now() - gesture.startTime;
      const { maxCount, maxMove } = gesture;
      gesture = null;
      if (elapsed < 280 && maxMove < 16) {
        if (maxCount === 2) {
          if (undoStackRef.current.length > 0) {
            undoRef.current?.();
            showToastRef.current?.('已撤销');
          }
        } else if (maxCount >= 3) {
          if (redoStackRef.current.length > 0) {
            redoRef.current?.();
            showToastRef.current?.('已重做');
          }
        }
      }
    }

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchEnd, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      pinchScroll.current = null;
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [loading, isDocMode]);

  const isDocEmpty =
    isDocMode &&
    !dismissedStarter &&
    !(firstPage?.docText || '').trim() &&
    (firstPage?.strokes?.length || 0) === 0 &&
    (firstPage?.shapes?.length || 0) === 0 &&
    (firstPage?.textBoxes?.length || 0) === 0 &&
    (firstPage?.stickyNotes?.length || 0) === 0 &&
    (firstPage?.images?.length || 0) === 0;

  const isEmptyBlankNote =
    !isDocMode &&
    !dismissedStarter &&
    !note.hasSourcePdf &&
    !isWhiteboardMode &&
    doc?.pages?.length === 1 &&
    (firstPage?.strokes?.length || 0) === 0 &&
    (firstPage?.shapes?.length || 0) === 0 &&
    (firstPage?.textBoxes?.length || 0) === 0 &&
    (firstPage?.stickyNotes?.length || 0) === 0 &&
    (firstPage?.images?.length || 0) === 0;

  const compactTools = (isDocEmpty || isEmptyBlankNote) && !expandedTools && ["pen","select"].includes(activeTool);
  const docTextPointerActive =
    isDocMode &&
    (activeTool === 'select' || activeTool === 'text' || activeTool === 'hand');

  const selectedVectorCount =
    selection?.kind === 'vector'
      ? (selection.ids?.length || 0) + (selection.shapeIds?.length || 0)
      : 0;

  const eraserPct = Math.round(((toolConfig.eraserSize - 6) / (44 - 6)) * 100);
  const eraserDotVisual = Math.max(5, Math.min(22, Math.round(toolConfig.eraserSize * 0.5)));

  const currentPopKind = openPopover === 'highlighter' ? 'highlighter' : 'pen';
  const currentPopStep =
    currentPopKind === 'highlighter' ? toolConfig.highlighterStep : toolConfig.penStep;
  const currentPopColor =
    currentPopKind === 'highlighter' ? toolConfig.highlighterColor : toolConfig.penColor;

  return (
    <div
      className={`editor-shell ${isWhiteboardMode ? 'whiteboard-mode' : ''} ${isWhiteboardMode && firstPage.paperType==='dotted'?'board-dots':''} ${isDocMode ? 'doc-mode' : ''}`}
      onClick={() => openPopover && setOpenPopover(null)}
    >
      <ToolHints/>
      <header className="editor-topbar" onClick={(e) => e.stopPropagation()}>
        <div className="editor-top-left">
          {sidebarCollapsed && (
            <button className="btn-icon" onClick={onExpandSidebar} title="展开侧栏">
              <PanelLeftOpen size={19} strokeWidth={1.7} />
            </button>
          )}
          <button
            className="btn-icon"
            onClick={async () => {
              await flushSave();
              onBack();
            }}
            title={"返回"+backLabel}
          >
            <ArrowLeft size={19} strokeWidth={1.8} />
          </button>
          {!isDocMode && (
            <input
              className="editor-title-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={handleSaveTitle}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            />
          )}
          <span className="save-badge">
            {saveState === 'saving' ? '保存中…' : saveState === 'offline' ? '离线草稿' : saveState === 'dirty' ? '未保存' : <><Check size={13} /> 已保存</>}
          </span>
        </div>

        <div className="editor-top-right">{doc&&<ReadingTools key={note.id} {...{note,doc,spread,showToast,setSpread}} pdf={pdfDoc} page={tappedPage ?? (doc.pages[pointerPage] ? pointerPage : activePageIndex)} workerUrl={pdfWorkerUrl} onSync={()=>flushSave()}/>}<button className="btn-icon" title="资料浏览器" onClick={toggleBrowser}><Globe size={18}/></button>{doc&&<FindText key={note.id} note={note} doc={doc} pdf={pdfDoc} jump={handleJumpToPage}/>}
          <button
            className={`btn-icon ${showPageDrawer ? 'active' : ''}`}
            onClick={() => setShowPageDrawer((v) => !v)}
            title="页面管理与纸张"
          >
            <PanelRight size={19} strokeWidth={1.7} />
          </button>
          <button
            className="btn-icon"
            onClick={handleExportPdf}
            disabled={exporting || loading}
            title="导出为 PDF"
          >
            {exporting ? <Loader2 size={18} className="spin" /> : <Download size={19} strokeWidth={1.7} />}
          </button>
          <button
            className="btn-icon"
            onClick={() => setOpenPopover((p) => (p === 'more' ? null : 'more'))}
            title="更多操作"
          >
            <MoreHorizontal size={20} strokeWidth={1.7} />
          </button>

          {openPopover === 'more' && (
            <div className="popover-menu" style={{ top: 48, right: 16 }}>
              <button
                className="menu-item"
                onClick={() => {
                  setOpenPopover(null);
                  setShowPageDrawer(true);
                }}
              >
                <LayoutGrid size={15} />
                页面管理 / 换纸张
              </button>
              <button
                className="menu-item"
                onClick={() => {
                  setOpenPopover(null);
                  handleExportPdf();
                }}
              >
                <Download size={15} />
                导出 PDF
              </button>
              <button
                className="menu-item"
                onClick={() => {
                  setOpenPopover(null);
                  onDuplicateNote(note);
                }}
              >
                <Copy size={15} />
                复制副本
              </button>
              <div className="menu-sep" />
              <button
                className="menu-item danger"
                onClick={() => {
                  setOpenPopover(null);
                  onDeleteNote(note);
                }}
              >
                <Trash2 size={15} />
                删除笔记
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Main Canvas Area */}
      <div className="editor-body">
        {loading ? (
          <div className="editor-loading">
            <Loader2 size={28} className="spin" color="#3574F8" />
            <span>正在加载笔记内容…</span>
          </div>
        ) : !doc ? (
          <div className="editor-loading">
            <span>未能加载笔记数据</span>
            <button className="btn" onClick={onBack}>返回</button>
          </div>
        ) : (
          <>
            <div className={`editor-canvas-scroll ${spread&&pdfDoc?"folio-spread":""}`} ref={scrollRef} data-zoom={zoom} onClickCapture={event=>{
              if(document.documentElement.dataset.platform!=='ipad')return;
              const sheet=event.target.closest('[data-page-index]');
              if(sheet)setTappedPage(Number(sheet.dataset.pageIndex));
            }} style={isWhiteboardMode?{'--dot-step':(34*zoom)+'px','--board-paper':firstPage.paperColor||'#fff'}:undefined}>
              {doc.pages.map((page, idx) => (
                <PageCanvas
                  key={page.id}
                  noteId={note.id}
                  page={page}
                  pageIndex={idx}
                  searchHit={note.searchPage === idx ? note.searchHit : null}
                  pdfDoc={pdfDoc}
                  zoom={spread&&pdfDoc&&readingWidth>24?zoom*Math.min(1,(readingWidth-20)/2/Math.max(...doc.pages.map(p=>p.width||612))):zoom}
                  activeTool={activeTool}
                  pencilInput={pencilInput}
                  pencilOnly={pencilOnly}
                  toolConfig={toolConfig}
                  selection={selection}
                  onSelect={setSelection}
                  onUpdatePage={handleUpdatePageLive}
                  onCommitPage={handleCommitPage}
                  onVisible={setActivePageIndex}
                />
              ))}

              {/* Free-Typing Pure-White Document Layer (Matches Screenshot 4) */}
              {isDocMode && firstPage && (
                <div
                  className="doc-free-layer"
                  style={{
                    pointerEvents: docTextPointerActive ? 'auto' : 'none',
                    zIndex: docTextPointerActive ? 20 : 1,
                  }}
                >
                  <div className="doc-free-inner">
                    <input
                      className="doc-free-title"
                      value={title}
                      placeholder="新建笔记"
                      onChange={(e) => setTitle(e.target.value)}
                      onBlur={handleSaveTitle}
                    />
                    <textarea
                      className="doc-free-textarea" style={{fontSize:(firstPage.typingSize||(firstPage.docText?18:localStorage.getItem('typing.size')||14))+'px',fontFamily:firstPage.typingFamily||(firstPage.docText?'var(--font-sans)':localStorage.getItem('typing.family')||'Segoe UI')}}
                      value={firstPage.docText || ''}
                      placeholder="粘贴内容（例如文档、ChatGPT 等）以开始，或直接自由输入文字…"
                      onChange={(e) => {
                        const updated = { ...firstPage, typingSize:firstPage.typingSize||(firstPage.docText?18:Number(localStorage.getItem('typing.size')||14)),typingFamily:firstPage.typingFamily||(firstPage.docText?'var(--font-sans)':localStorage.getItem('typing.family')||'Segoe UI'), docText: e.target.value };
                        const next = {
                          ...doc,
                          pages: doc.pages.map((p, i) => (i === 0 ? updated : p)),
                        };
                        setDoc(next);
                        scheduleSave(next);
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Empty Starter Pills (Shown for empty docMode or empty blank paper) */}
              {(isDocEmpty || isEmptyBlankNote) && (
                <div className="note-starter-overlay" style={isDocMode ? { justifyContent: 'flex-end' } : undefined}>
                  {!isDocMode && (
                    <div className="note-starter-top">
                      <input
                        className="note-starter-title"
                        value={title}
                        placeholder="新建笔记"
                        onChange={(e) => setTitle(e.target.value)}
                        onBlur={handleSaveTitle}
                      />
                      <div className="note-starter-hint">
                        直接用底部钢笔 / 荧光笔 / 形状工具开始书写，或点击下方快捷操作
                      </div>
                    </div>
                  )}
                  <div className="note-starter-bottom">
                    <div className="note-starter-divider">开始</div>
                    <div className="note-starter-pills">
                      <button className="starter-pill-btn" onClick={onTriggerLocalPdf}>
                        <FileUp size={15} />
                        导入 PDF
                      </button>
                      <button
                        className="starter-pill-btn"
                        onClick={() => imageInputRef.current?.click()}
                      >
                        <ImagePlus size={15} />
                        插入图片
                      </button>
                      <button
                        className="starter-pill-btn"
                        onClick={() => {
                          setDismissedStarter(true);
                          setShowPageDrawer(true);
                        }}
                      >
                        <LayoutGrid size={15} />
                        模板
                      </button>
                      <button className="starter-pill-btn" onClick={onCreateWhiteboard}>
                        <Presentation size={15} />
                        白板
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {showPageDrawer && (
              <PageManagerDrawer
                pages={doc.pages}
                activePageIndex={activePageIndex}
                onJumpToPage={handleJumpToPage}
                onInsertPage={handleInsertPage}
                onDeletePage={handleDeletePage}
                onMovePage={handleMovePage}
                onDuplicatePage={handleDuplicatePage}
                onChangePageTemplate={handleChangePageTemplate}
                onClose={() => setShowPageDrawer(false)}
              />
            )}
          </>
        )}

        {/* Lasso Vector Selection Bar */}
        {selectedVectorCount > 0 && (
          <div className="lasso-bar" onClick={(e) => e.stopPropagation()}>
            <span style={{ fontSize: 13.5, fontWeight: 600 }}>
              已选 {selectedVectorCount} 项（可拖动）
            </span>
            <div className="color-swatch-row" style={{ gap: 5 }}>
              {PEN_COLORS.slice(0, 6).map((c) => (
                <button
                  key={c}
                  className="color-swatch"
                  style={{ width: 20, height: 20, background: c }}
                  onClick={() => recolorSelectedVector(c)}
                  title="改色"
                />
              ))}
            </div>
            <button
              className="btn btn-danger"
              style={{ height: 30, fontSize: 13, padding: '0 10px' }}
              onClick={deleteSelection}
            >
              <Trash2 size={14} />
              删除
            </button>
          </div>
        )}

        {/* Bottom-Center Floating Dock & Contextual Sub-Bars (Matches Close-Up Screenshots 1–5) */}
        <div className="editor-dock-anchor" data-tool={activeTool} onClick={(e) => e.stopPropagation()}>
          {/* Pen / Highlighter 3-Section Popover (Screenshot 4) */}
          {(openPopover === 'pen' || openPopover === 'highlighter') && (
            <div className="nb-pen-popover" role="group" aria-label="画笔设置">
              <div className="nb-pop-section">
                <div className="nb-pop-head">
                  <span>粗细</span>
                  <label style={{display:'flex',alignItems:'center',gap:6,fontSize:14}}>
                    <input type="checkbox" checked={pencilOnly} onChange={event => {
                      const enabled = event.target.checked;
                      setPencilOnly(enabled);
                      localStorage.setItem('folio.pencilOnly', enabled ? 'on' : 'off');
                    }}/>仅用 Apple Pencil 书写
                  </label>
                </div>
                <div className="nb-seg-slider" style={{'--fill':(4.5+(currentPopStep<1?(currentPopStep===0.25?0:1):currentPopStep+1)*7)+'%'}}>
                  <input type="range" min="0" max="13" step="1" aria-label="粗细" value={currentPopStep<1?(currentPopStep===0.25?0:1):currentPopStep+1}
                    onChange={e=>{
                      const idx=Number(e.target.value); const step=idx===0?0.25:idx===1?0.5:idx-1
                      setToolConfig(prev=>currentPopKind==='highlighter'
                        ? {...prev,highlighterStep:step,highlighterWidth:6+step*2.2}
                        : {...prev,penStep:step,penWidth:step<1?step:PEN_THICKNESS_STEPS[step-1]})
                    }}/>
                  <div className="nb-seg-thumb" style={{left:'var(--fill)'}}>{currentPopStep}</div>
                </div>
              </div>

              {(
                <div className="nb-pop-section">
                  <div className="nb-pop-head">
                    <span>样式</span>
                  </div>
                  <div className="nb-style-row">
                    {['solid', 'dashed', 'dotted'].map((st) => (
                      <button
                        key={st}
                        type="button"
                        className={`nb-style-pill ${(currentPopKind==='pen'?toolConfig.lineStyle:toolConfig.highlighterStyle) === st ? 'active' : ''}`}
                        onClick={() => setToolConfig((prev) => ({ ...prev, [currentPopKind==='pen'?'lineStyle':'highlighterStyle']: st }))}
                        title={st === 'solid' ? '实线' : st === 'dashed' ? '虚线' : '点线'}
                      >
                        <LineStyleWave style={st} />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="nb-pop-section">
                <div className="nb-pop-head">
                  <span>颜色</span>
                  <ColorMenu wheel value={currentPopColor} change={color=>pickInkColor(color,currentPopKind)}/>
                </div>

                <div className="nb-recent-row">
                  <div className="nb-recent-clock" title="最近使用">
                    <Clock size={13} strokeWidth={1.9} />
                  </div>
                  {Array.from({ length: 7 }, (_, i) => {
                    const rc = recentColors[i];
                    return (
                      <button
                        key={i}
                        type="button"
                        className="nb-color-slot"
                        style={rc ? { background: rc, borderColor: 'rgba(0,0,0,0.1)' } : undefined}
                        onClick={() => rc && pickInkColor(rc, currentPopKind)}
                        disabled={!rc}
                        title={rc || '暂无最近颜色'}
                      />
                    );
                  })}
                </div>

                <div className="nb-color-grid-16">
                  {PEN_COLORS.map((c) => (
                    <button
                      key={c} title={"颜色 "+c}
                      type="button"
                      className={`nb-preset-dot ${currentPopColor.toLowerCase() === c.toLowerCase() ? 'active' : ''}`}
                      style={{ background: c }}
                      onClick={() => pickInkColor(c, currentPopKind)}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Eraser Popover (Screenshot 5: 整体 / 部分) */}
          {openPopover === 'eraser' && (
            <div className="nb-eraser-popover">
              <div className="nb-eraser-modes">
                <button
                  type="button"
                  className={`nb-eraser-mode-btn ${toolConfig.eraserMode === 'whole' ? 'active' : ''}`}
                  onClick={() => setToolConfig((prev) => ({ ...prev, eraserMode: 'whole' }))}
                >
                  整体
                </button>
                <button
                  type="button"
                  className={`nb-eraser-mode-btn ${toolConfig.eraserMode === 'partial' ? 'active' : ''}`}
                  onClick={() => setToolConfig((prev) => ({ ...prev, eraserMode: 'partial' }))}
                >
                  部分
                </button>
              </div>
              <div className="nb-eraser-slider-row">
                <span className="nb-eraser-dot-sm" />
                <input
                  type="range"
                  min={6}
                  max={44}
                  value={toolConfig.eraserSize}
                  style={{ '--pct': `${eraserPct}%` }}
                  className="nb-blue-range" aria-label="橡皮擦大小"
                  onChange={(e) =>
                    setToolConfig((prev) => ({ ...prev, eraserSize: Number(e.target.value) }))
                  }
                />
                <span className="nb-eraser-dot-lg" />
              </div>
            </div>
          )}

          {/* Insert (+) Menu */}
          {openPopover === 'add' && (
            <div className="editor-popover-up" style={{ minWidth: 210, padding: 6, gap: 2 }}>
              <button
                className="menu-item"
                style={{ fontSize: 14 }}
                onClick={() => {
                  setOpenPopover(null);
                  imageInputRef.current?.click();
                }}
              >
                <ImagePlus size={16} />
                <span>图像<small style={{display:"block",color:"var(--text-muted)"}}>JPEG、PNG、GIF、WEBP</small></span>
              </button>
              <button
                className="menu-item"
                style={{ fontSize: 14 }}
                onClick={() => {
                  setOpenPopover(null);
                  handleInsertPage(activePageIndex + 1, {
                    paperType: isWhiteboardMode ? 'dotted' : 'lined',
                    paperColor: '#FFFFFF',
                    lineSpacing: isWhiteboardMode ? 38 : 28,
                  });
                }}
              >
                <FilePlus2 size={16} />
                插入新页
              </button>
            </div>
          )}

          {/* Sticky Note 6-Color Floating Bar (Screenshot 2) */}
          {activeTool === 'sticky' && !openPopover && (
            <div className="editor-sticky-palette">
              {STICKY_COLORS.map((sc) => {
                const chosen=selection?.kind==='sticky'?doc?.pages[selection.pageIndex]?.stickyNotes?.find(n=>selection.ids.includes(n.id)):null
                const selected=(chosen?.color||toolConfig.stickyColor)===sc.id;
                return (
                  <button
                    key={sc.id}
                    type="button"
                    className="sticky-swatch-circle"
                    style={{ background: sc.bg }}
                    title={sc.label}
                    aria-pressed={selected}
                    onClick={()=>{
                      setToolConfig(prev=>({...prev,stickyColor:sc.id}))
                      if(chosen && chosen.color!==sc.id){
                        const page=doc.pages[selection.pageIndex]
                        handleCommitPage(selection.pageIndex,{...page,stickyNotes:page.stickyNotes.map(n=>n.id===chosen.id?{...n,color:sc.id}:n)})
                      }
                    }}
                  >
                    {selected && <Check size={17} strokeWidth={3} color="#FFFFFF" />}
                  </button>
                );
              })}
            </div>
          )}

          {/* 7-Shape Floating Sub-Dock (Screenshot 3) */}
          {activeTool === 'shape' && !openPopover && (
            <div className="editor-sub-dock">
              {SHAPE_TYPES.map((s) => (
                <button
                  key={s.id}
                  className={`dock-btn ${(toolConfig.shapeType === s.id || (s.id==='line' && toolConfig.shapeType==='arrow')) ? 'active' : ''}`}
                  title={s.id==='line'?(lineArrow?'箭头（再次点击切换直线）':'直线（再次点击切换箭头）'):s.label}
                  onClick={()=>{
                    const arrow=s.id==='line' && (['arrow','line'].includes(toolConfig.shapeType)?!lineArrow:lineArrow)
                    if(s.id==='line')setLineArrow(arrow)
                    setToolConfig(prev=>({...prev,shapeType:arrow?'arrow':s.id}))
                  }}
                >
                  <ShapeIcon type={s.id==='line'&&lineArrow?'arrow':s.id} size={22} />
                </button>
              ))}
            </div>
          )}

          {/* Primary Bottom Dock (Matches Screenshots 1–5) */}
          <div className={compactTools ? "editor-dock compact-tools" : "editor-dock"}>
            <button className="dock-btn" onClick={handleUndo} disabled={undoCount === 0} title="撤销 (Ctrl+Z)">
              <Undo2 size={20} strokeWidth={1.7} />
            </button>
            <button className="dock-btn" onClick={handleRedo} disabled={redoCount === 0} title="重做 (Ctrl+Y)">
              <Redo2 size={20} strokeWidth={1.7} />
            </button>

            <div className="dock-divider" />

            <button
              className={`dock-btn ${activeTool === 'select' ? 'active' : ''}`}
              aria-pressed={activeTool==='select'} onClick={()=>selectTool('select')}
              title="选择工具"
            >
              <Glyph name="pointer"/>
            </button>
            <button
              className={`dock-btn ${activeTool === 'hand' ? 'active' : ''}`}
              aria-pressed={activeTool==='hand'} onClick={()=>selectTool('hand')}
              title="浏览 / 手型"
            >
              <Glyph name="hand"/>
            </button>
            <button
              className={`dock-btn ${activeTool === 'text' ? 'active' : ''}`}
              aria-pressed={activeTool==='text'} onClick={()=>selectTool('text')}
              title="文本框"
            >
              <Glyph name="text"/>
            </button>
            <button
              className={`dock-btn ${activeTool === 'sticky' ? 'active' : ''}`}
              aria-pressed={activeTool==='sticky'} onClick={()=>selectTool('sticky')}
              title="便签纸"
            >
              <Glyph name="sticky"/>
            </button>
            <button
              className={`dock-btn ${activeTool === 'highlighter' ? 'active' : ''}`}
              aria-pressed={activeTool==='highlighter'} onClick={()=>selectTool('highlighter')}
              title="荧光笔（再次点击调整粗细/颜色）"
            >
              <Glyph name="marker"/>
            </button>
            <button
              className={`dock-btn ${activeTool === 'pen' ? 'active' : ''}`}
              aria-pressed={activeTool==='pen'} onClick={()=>selectTool('pen')}
              title="钢笔（再次点击调整粗细/样式/颜色）"
            >
              <Glyph name="pen"/>
            </button>
            <button
              className={`dock-btn ${activeTool === 'shape' ? 'active' : ''}`}
              aria-pressed={activeTool==='shape'} onClick={()=>selectTool('shape')}
              title="几何形状（按住 Shift 等比例）"
            >
              {activeTool === 'shape' ? (
                <ShapeIcon key={`sh_${toolConfig.shapeType}`} type={toolConfig.shapeType} size={21} />
              ) : (
                <Glyph name="shape"/>
              )}
            </button>
            <button
              className={`dock-btn ${activeTool === 'eraser' ? 'active' : ''}`}
              aria-pressed={activeTool==='eraser'} onClick={()=>selectTool('eraser')}
              title="橡皮擦（再次点击切换 整体/部分）"
            >
              <Glyph name="eraser"/>
            </button>
            <button
              className={`dock-btn ${openPopover === 'add' ? 'active' : ''}`}
              onClick={() => setOpenPopover((p) => (p === 'add' ? null : 'add'))}
              aria-expanded={openPopover==="add"} title="插入图片 / 新页面"
            >
              <PlusCircle size={21} strokeWidth={1.65} />
            </button>

            {/* Smoothly expanding/collapsing contextual trailing indicator (Screenshots 1 & 2) */}
            <div
              className={`dock-trailing-slot ${
                activeTool === 'pen' || activeTool === 'highlighter' || activeTool === 'eraser'
                  ? 'open'
                  : ''
              }`}
            >
              <div className="dock-divider" />
              {lastTrailingTool === 'eraser' ? (
                <button
                  type="button"
                  className="dock-trailing-eraser"
                  title="橡皮擦设置（整体 / 部分）"
                  onClick={() => setOpenPopover((p) => (p === 'eraser' ? null : 'eraser'))}
                >
                  <span
                    className="dock-trailing-eraser-dot"
                    style={{ width: eraserDotVisual, height: eraserDotVisual }}
                  />
                </button>
              ) : (
                <button
                  type="button"
                  className="dock-trailing-color"
                  style={{
                    background:
                      lastTrailingTool === 'highlighter'
                        ? toolConfig.highlighterColor
                        : toolConfig.penColor,
                  }}
                  title="粗细 / 样式 / 颜色"
                  onClick={() =>
                    setOpenPopover((p) =>
                      p === lastTrailingTool ? null : lastTrailingTool
                    )
                  }
                />
              )}
            </div>

            <button
              className={`dock-btn ${activeTool === 'lasso' ? 'active' : ''}`}
              aria-pressed={activeTool==='lasso'} onClick={()=>selectTool('lasso')}
              title="套索框选"
            >
              <SquareDashedMousePointer size={21} strokeWidth={1.65} />
            </button>
            {compactTools && <button className="dock-btn" title="展开工具栏" onClick={()=>setExpandedTools(true)}><ChevronRight/></button>}

          </div>

          <div className="editor-dock-handle" />
        </div>

        <input
          ref={imageInputRef}
          type="file"
          accept="image/*"
          style={{ display: 'none' }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) insertImageFile(f);
            e.target.value = '';
          }}
        />

        {/* Bottom-Right Zoom Capsule */}
        <div className="editor-zoom-capsule">
          <button
            className="btn-icon"
            style={{ width: 30, height: 30 }}
            onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))))}
            title="缩小"
          >
            <Minus size={16} strokeWidth={1.9} />
          </button>

          <div className="zoom-picker"
            onBlur={event => {
              if (!event.currentTarget.contains(event.relatedTarget)) setZoomMenuOpen(false);
            }}
            onKeyDown={event => {
              if (event.key === 'Escape') setZoomMenuOpen(false);
            }}>
            <button className="zoom-label" aria-expanded={zoomMenuOpen}
              onClick={() => setZoomMenuOpen(open => !open)}>
              {Math.round(zoom * 100)}% <ChevronDown size={13} />
            </button>
            {zoomMenuOpen && <div className="zoom-options" role="group" aria-label="缩放比例">
              <form className="zoom-entry" onSubmit={(event) => {
                event.preventDefault();
                event.stopPropagation();
                const field = event.currentTarget.elements.percent;
                if (!field.reportValidity()) return;
                setZoom(field.valueAsNumber / 100);
                event.currentTarget.closest('.zoom-picker').querySelector('.zoom-label').focus();
                setZoomMenuOpen(false);
              }}>
                <input name="percent" type="number" inputMode="decimal" min="50" max="300"
                  step="any" required defaultValue={Math.round(zoom * 100)}
                  aria-label="自定义缩放比例（50%至300%）"
                  ref={field => {
                    if (field && document.activeElement === field.closest('.zoom-picker').querySelector('.zoom-label')) {
                      field.focus();
                      field.select();
                    }
                  }}
                  onKeyDown={event => {
                    if (event.key === 'Escape') {
                      event.currentTarget.closest('.zoom-picker').querySelector('.zoom-label').focus();
                    } else {
                      event.stopPropagation();
                    }
                  }} />
                <span aria-hidden="true">%</span>
              </form>
              {[50, 75, 100, 110, 120, 130, 150, 175, 200, 250, 300].map(percent => (
                <button key={percent} aria-pressed={zoom === percent / 100}
                  onClick={() => { setZoom(percent / 100); setZoomMenuOpen(false); }}>{percent}%</button>
              ))}
              <button onClick={() => { handleZoomFit(); setZoomMenuOpen(false); }}>适应宽度</button>
            </div>}
          </div>
          <button
            className="btn-icon"
            style={{ width: 30, height: 30 }}
            onClick={() => setZoom((z) => Math.min(3, Number((z + 0.15).toFixed(2))))}
            title="放大"
          >
            <Plus size={16} strokeWidth={1.9} />
          </button>
        </div>
      </div>
    </div>
  );
}








