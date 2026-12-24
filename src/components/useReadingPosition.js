import { useLayoutEffect, useRef } from 'react';

export default function useReadingPosition(ref, id, ready, zoom, setZoom) {
  const position = useRef(null);
  const anchor = useRef(null);
  const restored = useRef(false);

  useLayoutEffect(() => {
    const viewport = ref.current;
    if (!ready || !viewport) return;
    const key = 'folio.readingPosition.' + id;
    restored.current = false;
    try { position.current = JSON.parse(localStorage.getItem(key)); }
    catch { position.current = null; }
    if (position.current?.zoom >= 0.5 && position.current.zoom <= 3) {
      setZoom(position.current.zoom);
    }

    function save() {
      if (!restored.current) return;
      try {
        localStorage.setItem(key, JSON.stringify({
          zoom: Number(viewport.dataset.zoom),
          top: viewport.scrollTop,
          left: viewport.scrollLeft,
        }));
      } catch { /* Storage may be unavailable. */ }
    }

    function wheel(event) {
      if (!event.ctrlKey || event.target.closest('input, textarea, [contenteditable="true"]')) return;
      event.preventDefault();
      const previous = anchor.current?.zoom ?? Number(viewport.dataset.zoom);
      const delta = event.deltaY * ([1, 16, 160][event.deltaMode] ?? 1);
      const next = Math.max(0.5, Math.min(3, previous * Math.exp(-delta * 0.002)));
      if (previous === next) return;
      const sheet = event.target.closest('[data-page-index]');
      const bounds = (sheet || viewport).getBoundingClientRect();
      anchor.current = {
        sheet, x: event.clientX, y: event.clientY,
        fractionX: (event.clientX - bounds.left) / bounds.width,
        fractionY: (event.clientY - bounds.top) / bounds.height,
        zoom: next,
      };
      setZoom(next);
    }

    viewport.addEventListener('wheel', wheel, { passive: false });
    viewport.addEventListener('scroll', save, { passive: true });
    window.addEventListener('pagehide', save);
    return () => {
      save();
      anchor.current = null;
      viewport.removeEventListener('wheel', wheel);
      viewport.removeEventListener('scroll', save);
      window.removeEventListener('pagehide', save);
    };
  }, [ref, id, ready, setZoom]);

  useLayoutEffect(() => {
    const viewport = ref.current;
    if (!ready || !viewport) return;
    if (!restored.current) {
      const saved = position.current;
      if (saved?.zoom >= 0.5 && saved.zoom <= 3 && saved.zoom !== zoom) return;
      viewport.scrollTo({ left: saved?.left ?? 0, top: saved?.top ?? 0, behavior: 'instant' });
      restored.current = true;
    }
    const pending = anchor.current;
    if (pending) {
      anchor.current = null;
      if (pending.sheet?.isConnected) {
        const bounds = pending.sheet.getBoundingClientRect();
        viewport.scrollBy({
          left: bounds.left + bounds.width * pending.fractionX - pending.x,
          top: bounds.top + bounds.height * pending.fractionY - pending.y,
          behavior: 'instant',
        });
      }
    }
    try {
      localStorage.setItem('folio.readingPosition.' + id, JSON.stringify({
        zoom, top: viewport.scrollTop, left: viewport.scrollLeft,
      }));
    } catch { /* Storage may be unavailable. */ }
  }, [ref, id, ready, zoom]);
}
