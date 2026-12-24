import SearchHighlight from './SearchHighlight';
import {Choice,ColorMenu} from './RoundMenus'
import StickyCard from './StickyCard';
import React, { useEffect, useRef, useState } from 'react';
import { GripHorizontal, Trash2, Bold, Italic } from 'lucide-react';
import { api } from '../api';
import { STICKY_COLORS, createClientId } from '../constants';
import {
  drawPaperTemplate,
  drawShape,
  drawShapesLayer,
  drawStroke,
  drawStrokesLayer,
  getCombinedBounds,
  getShapeBounds,
  hitTestShape,
  hitTestStroke,
  pointInPolygon,
} from '../utils/paperCanvas';

function buildCircleCursor(diameterPx, strokeColor = '#2C3038') {
  const d = Math.max(14, Math.min(62, Math.round(diameterPx)));
  const size = d + 4;
  const c = size / 2;
  const r = d / 2 - 0.8;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${strokeColor}" stroke-width="1.2"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${Math.round(c)} ${Math.round(c)}, crosshair`;
}

export default function PageCanvas({
  noteId,
  page,
  pageIndex,
  pdfDoc,
  zoom,
  activeTool,
  toolConfig,
  selection,
  onSelect,
  onUpdatePage,
  onCommitPage,
  onCaptureThumbnail,
  pencilInput, pencilOnly,
  onVisible,
  searchHit,
}) {
  const containerRef = useRef(null);
  const bgCanvasRef = useRef(null);
  const inkCanvasRef = useRef(null);
  const [isVisible, setIsVisible] = useState(pageIndex < 3);

  const [rasterZoom, setRasterZoom] = useState(zoom);
  useEffect(() => {
    const timer = setTimeout(() => setRasterZoom(zoom), 120);
    return () => clearTimeout(timer);
  }, [zoom]);

  const drawingRef = useRef(null);
  const activeTouchesRef = useRef(new Set());
  const [lassoRect, setLassoRect] = useState(null);

  const width = Number(page.width) || 612;
  const height = Number(page.height) || 792;
  const scaledW = Math.round(width * zoom);
  const scaledH = Math.round(height * zoom);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          setIsVisible(entry.isIntersecting);
          if (entry.isIntersecting) {
            if (entry.intersectionRatio >= 0.3 && onVisible) {
              onVisible(pageIndex);
            }
          }
        }
      },
      { rootMargin: '600px 0px', threshold: [0, 0.3, 0.6] }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [pageIndex, onVisible]);

  // Layer 1: Background (PDF or Paper Template)
  useEffect(() => {
    if (!isVisible) return;
    const canvas = bgCanvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    let renderTask = null;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pixelRatio = Math.min(4096 / Math.max(width, height), Math.max(1, rasterZoom * dpr));
    canvas.width = Math.round(width * pixelRatio);
    canvas.height = Math.round(height * pixelRatio);

    const ctx = canvas.getContext('2d');
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

    if (page.type === 'pdf' && pdfDoc && (page.pdfPageIndex??0)<pdfDoc.numPages) {
      const pdfPageNumber = (page.pdfPageIndex ?? 0) + 1;
      pdfDoc
        .getPage(pdfPageNumber)
        .then((pdfPage) => {
          if (cancelled) return;
          const baseVp = pdfPage.getViewport({ scale: 1 });
          const scaleX = (width / baseVp.width) * pixelRatio;
          const scaleY = (height / baseVp.height) * pixelRatio;
          const viewport = pdfPage.getViewport({ scale: Math.min(scaleX, scaleY) });
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          renderTask = pdfPage.render({ canvasContext: ctx, viewport });
          return renderTask.promise;
        })
        .then(() => {
          if (!cancelled && pageIndex === 0 && onCaptureThumbnail) {
            onCaptureThumbnail(canvas, page);
          }
        })
        .catch(() => {});
    } else {
      drawPaperTemplate(ctx, page, width, height);
      if (pageIndex === 0 && onCaptureThumbnail) {
        onCaptureThumbnail(canvas, page);
      }
    }

  return () => {
      cancelled = true;
      if (renderTask?.cancel) {
        try {
          renderTask.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [
    isVisible,
    page.type,
    page.pdfPageIndex,
    page.paperType,
    page.paperColor,
    page.lineSpacing,
    pdfDoc,
    width,
    height,
    rasterZoom,
    pageIndex,
    onCaptureThumbnail,
  ]);

  function getSelectionBounds() {
    if (!selection || selection.pageIndex !== pageIndex || selection.kind !== 'vector') return null;
    const selStrokes = (page.strokes || []).filter((s) => selection.ids.includes(s.id));
    const selShapes = (page.shapes || []).filter((s) => selection.shapeIds?.includes(s.id));
    return getCombinedBounds(selStrokes, selShapes);
  }

  // Layer 2: Strokes + Shapes + Live Preview + Lasso
  function paintInk(activeStroke = null, activeShape = null, lassoPoly = null) {
    const canvas = inkCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pixelRatio = Math.min(4096 / Math.max(width, height), Math.max(1.25, rasterZoom * dpr));
    const targetW = Math.round(width * pixelRatio);
    const targetH = Math.round(height * pixelRatio);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

    drawStrokesLayer(ctx, page.strokes || []);
    drawShapesLayer(ctx, page.shapes || []);
    if (activeStroke) drawStroke(ctx, activeStroke);
    if (activeShape) drawShape(ctx, activeShape);

    if (lassoPoly && lassoPoly.length > 1) {
      ctx.save();
      ctx.strokeStyle = '#3574F8';
      ctx.fillStyle = 'rgba(53, 116, 248, 0.08)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(lassoPoly[0].x, lassoPoly[0].y);
      for (let i = 1; i < lassoPoly.length; i += 1) {
        ctx.lineTo(lassoPoly[i].x, lassoPoly[i].y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    const bounds = getSelectionBounds();
    if (bounds) {
      ctx.save();
      ctx.strokeStyle = '#3574F8';
      ctx.fillStyle = 'rgba(53, 116, 248, 0.05)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([5, 4]);
      const pad = 6;
      ctx.fillRect(
        bounds.minX - pad,
        bounds.minY - pad,
        bounds.maxX - bounds.minX + pad * 2,
        bounds.maxY - bounds.minY + pad * 2
      );
      ctx.strokeRect(
        bounds.minX - pad,
        bounds.minY - pad,
        bounds.maxX - bounds.minX + pad * 2,
        bounds.maxY - bounds.minY + pad * 2
      );
      ctx.restore();
    }
  }

  useEffect(() => {
    if (!isVisible) return;
    paintInk();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isVisible, page.strokes, page.shapes, rasterZoom, selection, pageIndex]);

  useEffect(() => {
    setLassoRect(getSelectionBounds());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection, page.strokes, page.shapes, pageIndex]);

  function getLogicalPoint(e) {
    const rect = inkCanvasRef.current.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(width, (e.clientX - rect.left) / (rect.width / width))),
      y: Math.max(0, Math.min(height, (e.clientY - rect.top) / (rect.height / height))),
      p: e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.5,
    };
  }

  function handleCanvasPointerDown(e) {
    const input = pencilInput.current;
    if (input.id !== null) return;
    if (e.pointerType === 'pen' && shouldTouchNone) {
      input.pan = null;
      input.id = e.pointerId;
    }
    if (e.pointerType === 'touch' && pencilOnly && shouldTouchNone) {
      if (!e.isPrimary) {
        input.pan = null;
        return;
      }
      const viewport = e.currentTarget.closest('.editor-canvas-scroll');
      input.pan = { id:e.pointerId, viewport, x:e.clientX, y:e.clientY,
        left:viewport.scrollLeft, top:viewport.scrollTop };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (e.pointerType === 'touch') {
      activeTouchesRef.current.add(e.pointerId);
      if (activeTouchesRef.current.size >= 2) {
        if (drawingRef.current && ['draw', 'shape', 'lasso'].includes(drawingRef.current.mode)) {
          drawingRef.current = null;
          paintInk();
        }
        return;
      }
    }
    const pt = getLogicalPoint(e);

    if (activeTool === 'pen' || activeTool === 'highlighter') {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      const isHighlighter = activeTool === 'highlighter';
      const stroke = {
        id: createClientId('st'),
        tool: activeTool,
        color: isHighlighter ? toolConfig.highlighterColor : toolConfig.penColor,
        width: isHighlighter ? toolConfig.highlighterWidth : toolConfig.penWidth,
        lineStyle: isHighlighter ? (toolConfig.highlighterStyle||'solid') : (toolConfig.lineStyle || 'solid'),
        opacity: isHighlighter ? 0.36 : 1,
        points: [pt],
      };
      drawingRef.current = { mode: 'draw', stroke };
      onSelect(null);
      paintInk(stroke);
      return;
    }

    if (activeTool === 'shape') {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      const shape = {
        id: createClientId('sh'),
        type: toolConfig.shapeType || 'rect',
        x1: pt.x,
        y1: pt.y,
        x2: pt.x,
        y2: pt.y,
        color: toolConfig.shapeColor || toolConfig.penColor,
        strokeWidth: toolConfig.shapeWidth || 2.2,
      };
      drawingRef.current = { mode: 'shape', shape };
      onSelect(null);
      paintInk(null, shape);
      return;
    }

    if (activeTool === 'eraser') {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      drawingRef.current = {
        mode: 'erase',
        erasedAny: false,
        workingStrokes: [...(page.strokes || [])],
        workingShapes: [...(page.shapes || [])],
      };
      eraseAt(pt.x, pt.y);
      return;
    }

    if (activeTool === 'lasso' || activeTool === 'select') {
      // Allow dragging existing vector selection
      if (
        lassoRect &&
        selection?.pageIndex === pageIndex &&
        selection.kind === 'vector' &&
        pt.x >= lassoRect.minX - 8 &&
        pt.x <= lassoRect.maxX + 8 &&
        pt.y >= lassoRect.minY - 8 &&
        pt.y <= lassoRect.maxY + 8
      ) {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        drawingRef.current = {
          mode: 'move_selection',
          startPt: pt,
          origStrokes: (page.strokes || []).map((s) =>
            selection.ids.includes(s.id)
              ? { ...s, points: s.points.map((p) => ({ ...p })) }
              : s
          ),
          origShapes: (page.shapes || []).map((s) => ({ ...s })),
        };
        return;
      }

      if (activeTool === 'select') {
        // Click hit-test a single stroke or shape
        const hitShape = [...(page.shapes || [])].reverse().find((s) => hitTestShape(s, pt.x, pt.y, 8));
        if (hitShape) {
          onSelect({ pageIndex, kind: 'vector', ids: [], shapeIds: [hitShape.id] });
          return;
        }
        const hitStroke = [...(page.strokes || [])].reverse().find((s) => hitTestStroke(s, pt.x, pt.y, 8));
        if (hitStroke) {
          onSelect({ pageIndex, kind: 'vector', ids: [hitStroke.id], shapeIds: [] });
          return;
        }
        onSelect(null);
        return;
      }

      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      drawingRef.current = { mode: 'lasso', poly: [pt] };
      onSelect(null);
      paintInk(null, null, [pt]);
      return;
    }

    if (activeTool === 'text') {
      e.preventDefault();
      const box = {
        id: createClientId('tx'),
        x: Math.max(8, Math.min(width - 220, pt.x)),
        y: Math.max(8, Math.min(height - 60, pt.y)),
        w: 220,
        h: 56,
        text: '',
        fontSize:Number(localStorage.getItem('typing.size')||14),fontFamily:localStorage.getItem('typing.family')||'Segoe UI',
        color: toolConfig.penColor === '#FFFFFF' ? '#181A1F' : toolConfig.penColor,
        bold: false,
        italic: false,
      };
      onCommitPage(pageIndex, { ...page, textBoxes: [...(page.textBoxes || []), box] });
      onSelect({ pageIndex, kind: 'text', ids: [box.id] });
      return;
    }

    if (activeTool === 'sticky') {
      e.preventDefault();
      const sticky = {
        id: createClientId('sn'),
        x: Math.max(8, Math.min(width - 308, pt.x)),
        y: Math.max(8, Math.min(height - 308, pt.y)),
        w: Math.min(300,width-16), h: Math.min(300,height-16), version:2, size:Number(localStorage.getItem("typing.size"))||14, family:localStorage.getItem("typing.family")||"Segoe UI", styleName:"正文",
        text: '',
        color: toolConfig.stickyColor || 'yellow',
      };
      onCommitPage(pageIndex, { ...page, stickyNotes: [...(page.stickyNotes || []), sticky] });
      onSelect({ pageIndex, kind: 'sticky', ids: [sticky.id] });
      return;
    }

    onSelect(null);
  }

  function eraseAt(x, y) {
    const state = drawingRef.current;
    if (!state || state.mode !== 'erase') return;
    const radius = toolConfig.eraserSize || 16;
    const mode = toolConfig.eraserMode || 'whole';

    if (mode === 'partial') {
      const rSq = radius * radius;
      let changed = false;
      const nextStrokes = [];
      for (const s of state.workingStrokes) {
        const pts = s.points || [];
        if (!hitTestStroke(s, x, y, radius)) {
          nextStrokes.push(s);
          continue;
        }
        changed = true;
        // Split stroke into surviving segments outside eraser circle
        let seg = [];
        for (const p of pts) {
          const dSq = (p.x - x) ** 2 + (p.y - y) ** 2;
          if (dSq > rSq) {
            seg.push(p);
          } else if (seg.length > 0) {
            if (seg.length >= 2) {
              nextStrokes.push({ ...s, id: createClientId('st'), points: seg });
            }
            seg = [];
          }
        }
        if (seg.length >= 2) {
          nextStrokes.push({ ...s, id: createClientId('st'), points: seg });
        }
      }
      const nextShapes = state.workingShapes.filter((sh) => !hitTestShape(sh, x, y, radius));
      if (nextShapes.length !== state.workingShapes.length) changed = true;
      if (changed) {
        state.workingStrokes = nextStrokes;
        state.workingShapes = nextShapes;
        state.erasedAny = true;
        onUpdatePage(pageIndex, { ...page, strokes: nextStrokes, shapes: nextShapes });
      }
      return;
    }

    const nextStrokes = state.workingStrokes.filter((s) => !hitTestStroke(s, x, y, radius));
    const nextShapes = state.workingShapes.filter((sh) => !hitTestShape(sh, x, y, radius));
    if (
      nextStrokes.length !== state.workingStrokes.length ||
      nextShapes.length !== state.workingShapes.length
    ) {
      state.workingStrokes = nextStrokes;
      state.workingShapes = nextShapes;
      state.erasedAny = true;
      onUpdatePage(pageIndex, { ...page, strokes: nextStrokes, shapes: nextShapes });
    }
  }

  function handleCanvasPointerMove(e) {
    const { id, pan } = pencilInput.current;
    if (id !== null && id !== e.pointerId) return;
    if (e.pointerType === 'touch' && pencilOnly && shouldTouchNone) {
      if (pan?.id === e.pointerId) {
        pan.viewport.scrollLeft = pan.left + pan.x - e.clientX;
        pan.viewport.scrollTop = pan.top + pan.y - e.clientY;
      }
      return;
    }
    const state = drawingRef.current;
    if (!state) return;
    const pt = getLogicalPoint(e);

    if (state.mode === 'draw') {
      const pts = state.stroke.points;
      const samples = e.nativeEvent.getCoalescedEvents?.() || [];
      for (const point of [...samples.map(getLogicalPoint), pt]) {
        const last = pts[pts.length - 1];
        if (Math.hypot(point.x - last.x, point.y - last.y) < (e.pointerType === 'pen' ? 0.25 : 1.1)) continue;
        if (e.pointerType === 'pen') point.p = last.p * 0.3 + point.p * 0.7;
        pts.push(point);
      }
      paintInk(state.stroke);
    } else if (state.mode === 'shape') {
      let x2 = pt.x;
      let y2 = pt.y;
      if (e.shiftKey && !['arrow','line'].includes(state.shape.type)) {
        const dx = x2 - state.shape.x1;
        const dy = y2 - state.shape.y1;
        const side = Math.max(Math.abs(dx), Math.abs(dy));
        x2 = state.shape.x1 + Math.sign(dx || 1) * side;
        y2 = state.shape.y1 + Math.sign(dy || 1) * side;
      }
      state.shape = { ...state.shape, x2, y2 };
      paintInk(null, state.shape);
    } else if (state.mode === 'erase') {
      eraseAt(pt.x, pt.y);
    } else if (state.mode === 'lasso') {
      state.poly.push(pt);
      paintInk(null, null, state.poly);
    } else if (state.mode === 'move_selection') {
      const dx = pt.x - state.startPt.x;
      const dy = pt.y - state.startPt.y;
      const movedStrokes = state.origStrokes.map((s) =>
        selection?.ids?.includes(s.id)
          ? { ...s, points: s.points.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy })) }
          : s
      );
      const movedShapes = state.origShapes.map((sh) =>
        selection?.shapeIds?.includes(sh.id)
          ? { ...sh, x1: sh.x1 + dx, y1: sh.y1 + dy, x2: sh.x2 + dx, y2: sh.y2 + dy }
          : sh
      );
      onUpdatePage(pageIndex, { ...page, strokes: movedStrokes, shapes: movedShapes });
    }
  }

  function finishInput(e) {
    const input = pencilInput.current;
    if (input.pan?.id === e.pointerId) input.pan = null;
    if (input.id !== null && input.id !== e.pointerId) return false;
    if (input.id === e.pointerId) input.id = null;
    return true;
  }

  function handleCanvasPointerUp(e) {
    if (!finishInput(e)) return;
    if (e?.pointerType === 'touch') {
      activeTouchesRef.current.delete(e.pointerId);
    }
    const state = drawingRef.current;
    if (!state) return;
    drawingRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    if (state.mode === 'draw') {
      onCommitPage(pageIndex, { ...page, strokes: [...(page.strokes || []), state.stroke] });
    } else if (state.mode === 'shape') {
      const sh = state.shape;
      if (Math.hypot(sh.x2 - sh.x1, sh.y2 - sh.y1) > 4) {
        onCommitPage(pageIndex, { ...page, shapes: [...(page.shapes || []), sh] });
      } else {
        paintInk();
      }
    } else if (state.mode === 'erase') {
      if (state.erasedAny) {
        onCommitPage(pageIndex, {
          ...page,
          strokes: state.workingStrokes,
          shapes: state.workingShapes,
        });
      }
    } else if (state.mode === 'lasso') {
      const poly = state.poly;
      if (poly.length > 2) {
        const ids = (page.strokes || [])
          .filter((s) => (s.points || []).some((p) => pointInPolygon(p.x, p.y, poly)))
          .map((s) => s.id);
        const shapeIds = (page.shapes || [])
          .filter((sh) => {
            const b = getShapeBounds(sh);
            const cx = (b.minX + b.maxX) / 2;
            const cy = (b.minY + b.maxY) / 2;
          return (
              pointInPolygon(cx, cy, poly) ||
              pointInPolygon(b.minX, b.minY, poly) ||
              pointInPolygon(b.maxX, b.maxY, poly)
            );
          })
          .map((sh) => sh.id);
        if (ids.length > 0 || shapeIds.length > 0) {
          onSelect({ pageIndex, kind: 'vector', ids, shapeIds });
        }
      }
      paintInk();
    } else if (state.mode === 'move_selection') {
      onCommitPage(pageIndex, page);
    }
  }

  const latestPageRef = useRef(page);
  latestPageRef.current = page;

  function startItemDrag(e, kind, item, field = 'move') {
    e.stopPropagation();
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const originalPage=latestPageRef.current;
    const orig = { x: item.x, y: item.y, w: item.w, h: item.h };
    const ratio = orig.h > 0 ? orig.w / orig.h : 1;

    function onMove(ev) {
      const dx = (ev.clientX - startX) / zoom;
      const dy = (ev.clientY - startY) / zoom;
      let patch;
      if (field === 'move') {
        patch = {
          x: Math.max(0, Math.min(width - 40, orig.x + dx)),
          y: Math.max(0, Math.min(height - 30, orig.y + dy)),
        };
      } else if(field==='left'){
        const x=Math.max(0,Math.min(orig.x+orig.w-96,orig.x+dx))
        patch={x,w:orig.x+orig.w-x}
      } else if(field==='right'){
        patch={w:Math.max(96,Math.min(width-orig.x,orig.w+dx))}
      } else if (kind === 'image') {
        const newW = Math.max(40, Math.min(width - orig.x, orig.w + dx));
        patch = { w: newW, h: Math.max(30, newW / ratio) };
      } else {
        patch = {
          w: Math.max(80, Math.min(width - orig.x, orig.w + dx)),
          h: Math.max(36, Math.min(height - orig.y, orig.h + dy)),
        };
      }
      updateOverlayItem(kind, item.id, patch, false);
    }

    function onUp() {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);window.removeEventListener('pointercancel',onUp);
      if(originalPage!==latestPageRef.current)onCommitPage(pageIndex, latestPageRef.current,originalPage);
    }

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);window.addEventListener('pointercancel',onUp);
  }

  function updateOverlayItem(kind, id, patch, commit = false) {
    const key = kind === 'text' ? 'textBoxes' : kind === 'sticky' ? 'stickyNotes' : 'images';
    const current = latestPageRef.current;
    const list = (current[key] || []).map((item) =>
      item.id === id ? { ...item, ...patch } : item
    );
    const next = { ...current, [key]: list };
    latestPageRef.current = next;
    if (commit) onCommitPage(pageIndex, next);
    else onUpdatePage(pageIndex, next);
  }

  function deleteOverlayItem(kind, id) {
    const key = kind === 'text' ? 'textBoxes' : kind === 'sticky' ? 'stickyNotes' : 'images';
    const list = (page[key] || []).filter((item) => item.id !== id);
    onCommitPage(pageIndex, { ...page, [key]: list });
    onSelect(null);
  }

  const inkCursor =
    activeTool === 'eraser'
      ? buildCircleCursor((toolConfig.eraserSize || 18) * 2 * zoom, '#2C3038')
      : activeTool === 'pen'
      ? buildCircleCursor(Math.max(16, (toolConfig.penWidth || 2.5) * zoom + 14), '#2C3038')
      : activeTool === 'highlighter'
      ? buildCircleCursor((toolConfig.highlighterWidth || 16) * zoom + 4, '#2C3038')
      : activeTool === 'shape'
      ? 'crosshair'
      : activeTool === 'lasso'
      ? 'crosshair'
      : activeTool === 'text'
      ? 'text'
      : activeTool === 'sticky'
      ? 'copy'
      : activeTool === 'select'
      ? 'default'
      : 'grab';

  const shouldTouchNone =
    activeTool === 'pen' ||
    activeTool === 'highlighter' ||
    activeTool === 'shape' ||
    activeTool === 'eraser' ||
    activeTool === 'lasso';

  const overlayPointerActive =
    activeTool !== 'pen' &&
    activeTool !== 'highlighter' &&
    activeTool !== 'eraser' &&
    activeTool !== 'shape';

  function handleCanvasPointerCancel(e) {
    if (!finishInput(e)) return;
    if (e?.pointerType === 'touch') {
      activeTouchesRef.current.delete(e.pointerId);
    }
    const state = drawingRef.current;
    if (!state) return;
    if (['draw', 'shape', 'lasso'].includes(state.mode)) {
      drawingRef.current = null;
      paintInk();
      return;
    }
    handleCanvasPointerUp(e);
  }

  return (
    <div
      ref={containerRef}
      className="page-wrapper"
      data-page-index={pageIndex}
      style={{ width: scaledW, height: scaledH }}
    >
      <div className="page-number-badge">第 {pageIndex + 1} 页</div>

      <canvas
        ref={bgCanvasRef}
        className="page-layer-bg"
        style={{ width: scaledW, height: scaledH }}
      />

      <canvas
        ref={inkCanvasRef}
        className="page-layer-ink"
        style={{
          width: scaledW,
          height: scaledH,
          cursor: inkCursor,
          touchAction: shouldTouchNone ? 'none' : 'auto',
        }}
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handleCanvasPointerMove}
        onPointerUp={handleCanvasPointerUp}
        onPointerCancel={handleCanvasPointerCancel}
        onLostPointerCapture={event => {
          if (pencilInput.current.id === event.pointerId) handleCanvasPointerCancel(event);
        }}
      />

      <SearchHighlight hit={searchHit} pdf={pdfDoc} page={page} width={scaledW} height={scaledH} />
      <div className="page-layer-overlay">
        {(page.images || []).map((img) => {
          const isSel =
            selection?.pageIndex === pageIndex &&
            selection.kind === 'image' &&
            selection.ids.includes(img.id);
        return (
            <div
              key={img.id}
              className={`ann-image ${isSel ? 'selected' : ''}`}
              style={{
                left: img.x * zoom,
                top: img.y * zoom,
                width: img.w * zoom,
                height: img.h * zoom,
                pointerEvents: overlayPointerActive ? 'auto' : 'none',
              }}
              onPointerDown={(e) => {
                onSelect({ pageIndex, kind: 'image', ids: [img.id] });
                startItemDrag(e, 'image', img, 'move');
              }}
            >
              <img src={api.getAssetUrl(noteId, img.assetFile)} alt="" draggable={false} />
              {isSel && (
                <>
                  <div className="ann-drag-handle" onPointerDown={(e) => e.stopPropagation()}>
                    <button
                      title="删除图片"
                      onClick={() => deleteOverlayItem('image', img.id)}
                      style={{ color: 'var(--danger)' }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                  <div
                    className="ann-resize-corner"
                    onPointerDown={(e) => startItemDrag(e, 'image', img, 'resize')}
                  />
                </>
              )}
            </div>
          );
        })}

        {(page.textBoxes || []).map((tb) => {
          const isSel =
            selection?.pageIndex === pageIndex &&
            selection.kind === 'text' &&
            selection.ids.includes(tb.id);
        return (
            <div
              key={tb.id}
              className={`ann-textbox ${isSel ? 'selected' : ''}`}
              style={{
                left: tb.x * zoom,
                top: tb.y * zoom,
                width: tb.w * zoom,
                height: tb.h * zoom,
                pointerEvents: overlayPointerActive ? 'auto' : 'none',
              }}
              onClick={(e) => {
                e.stopPropagation();
                onSelect({ pageIndex, kind: 'text', ids: [tb.id] });
              }}
            >
              {isSel && (
                <div className="ann-drag-handle" onClick={(e) => e.stopPropagation()}>
                  <span
                    className="ann-drag-grip"
                    title="拖动文本框"
                    onPointerDown={(e) => startItemDrag(e, 'text', tb, 'move')}
                  >
                    <GripHorizontal size={13} />
                  </span>
                  <Choice label="字号" value={tb.fontSize||15} options={[12,14,15,18,22,26,32]} change={fontSize=>updateOverlayItem("text",tb.id,{fontSize},true)}/>
                  <button
                    onClick={() => updateOverlayItem('text', tb.id, { bold: !tb.bold }, true)}
                    style={{ color: tb.bold ? 'var(--accent)' : undefined }}
                    title="加粗"
                  >
                    <Bold size={12} />
                  </button>
                  <button
                    onClick={() => updateOverlayItem('text', tb.id, { italic: !tb.italic }, true)}
                    style={{ color: tb.italic ? 'var(--accent)' : undefined }}
                    title="斜体"
                  >
                    <Italic size={12} />
                  </button>
                  <ColorMenu value={tb.color||"#181a1f"} change={color=>updateOverlayItem("text",tb.id,{color},true)}/>
                  <button
                    onClick={() => deleteOverlayItem('text', tb.id)}
                    style={{ color: 'var(--danger)' }}
                    title="删除"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              )}
              <textarea
                value={tb.text}
                placeholder="输入文字…"
                onFocus={() => onSelect({ pageIndex, kind: 'text', ids: [tb.id] })}
                onChange={(e) => updateOverlayItem('text', tb.id, { text: e.target.value }, false)}
                onBlur={() => onCommitPage(pageIndex, latestPageRef.current)}
                style={{
                  fontFamily:tb.fontFamily, fontSize: `${(tb.fontSize || 15) * zoom}px`,
                  color: tb.color || '#181A1F',
                  fontWeight: tb.bold ? 700 : 400,
                  fontStyle: tb.italic ? 'italic' : 'normal',
                }}
              />
              {isSel && (
                <div
                  className="ann-resize-corner"
                  onPointerDown={(e) => startItemDrag(e, 'text', tb, 'resize')}
                />
              )}
            </div>
          );
        })}

        {(page.stickyNotes || []).map((sn) => {
          const isSel =
            selection?.pageIndex === pageIndex &&
            selection.kind === 'sticky' &&
            selection.ids.includes(sn.id);
          const palette = STICKY_COLORS.find((c) => c.id === sn.color) || STICKY_COLORS[0];
        return (
            <StickyCard key={sn.id} note={sn} selected={isSel} zoom={zoom} enabled={overlayPointerActive} palette={palette}
              select={()=>onSelect({pageIndex,kind:'sticky',ids:[sn.id]})}
              patch={p=>updateOverlayItem('sticky',sn.id,p,true)}
              remove={()=>deleteOverlayItem('sticky',sn.id)}
              drag={(e,field)=>startItemDrag(e,'sticky',sn,field)}/>
          );
        })}
      </div>
    </div>
  );
}

