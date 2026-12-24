import {useEffect, useState} from 'react';

export default function useReadingPointer(scrollRef, noteId, loading, tool, spread, zoom) {
  const [page, setPage] = useState(null);

  useEffect(() => {
    setPage(null);
  }, [noteId]);

  useEffect(() => {
    const viewport = scrollRef.current;
    if (loading || !viewport) return;
    let point;
    let drag;
    let frame;
    let timer;
    let candidate;
    const hand = tool === 'hand';
    viewport.classList.toggle('reading-hand', hand);

    function locate() {
      frame = null;
      if (!point) return;
      const target = document.elementFromPoint(point.x, point.y);
      const sheet = target?.closest('[data-page-index]');
      if (!sheet || !viewport.contains(sheet)) return;
      const index = Number(sheet.dataset.pageIndex);
      if (index === candidate) return;
      candidate = index;
      clearTimeout(timer);
      // Ignore pages crossed briefly on the way to the toolbar.
      timer = setTimeout(() => setPage(index), 110);
    }
    function onScroll() {
      if (!point) setPage(null);
      else schedule();
    }
    function schedule() {
      if (!frame) frame = setTimeout(locate, 16);
    }
    function move(event) {
      if (event.pointerType !== 'mouse') return;
      point = {x:event.clientX, y:event.clientY};
      if (drag && drag.id === event.pointerId) {
        if (!(event.buttons & 1)) return release();
        viewport.scrollLeft = drag.left + drag.x - point.x;
        viewport.scrollTop = drag.top + drag.y - point.y;
      }
      schedule();
    }
    function down(event) {
      if (event.pointerType !== 'mouse' || event.button !== 0) return;
      move(event);
      const sheet = event.target.closest('[data-page-index]');
      if (sheet) {
        clearTimeout(timer);
        candidate = Number(sheet.dataset.pageIndex);
        setPage(candidate);
      }
      if (!hand || event.target.closest('button,a,select,input')) return;
      event.preventDefault();
      event.stopPropagation();
      viewport.setPointerCapture(event.pointerId);
      drag = {id:event.pointerId, x:point.x, y:point.y, left:viewport.scrollLeft, top:viewport.scrollTop};
      viewport.classList.add('reading-grab');
    }
    function release(event) {
      if (!drag || (event?.pointerId != null && event.pointerId !== drag.id)) return;
      const id = drag.id;
      drag = null;
      viewport.classList.remove('reading-grab');
      if (viewport.hasPointerCapture(id)) viewport.releasePointerCapture(id);
      schedule();
    }
    function leave() {
      if (drag) return;
      point = null;
      candidate = null;
      clearTimeout(timer);
    }
    const handlers = {pointerdown:down, pointermove:move, pointerenter:move, pointerleave:leave,
      pointerup:release, pointercancel:release, lostpointercapture:release, scroll:onScroll};
    for (const [name, handler] of Object.entries(handlers)) {
      viewport.addEventListener(name, handler, name === 'pointerdown');
    }
    window.addEventListener('blur', release);
    return () => {
      for (const [name, handler] of Object.entries(handlers)) {
        viewport.removeEventListener(name, handler, name === 'pointerdown');
      }
      window.removeEventListener('blur', release);
      release();
      clearTimeout(frame);
      clearTimeout(timer);
      viewport.classList.remove('reading-hand');
    };
  }, [scrollRef, noteId, loading, tool, spread, zoom]);
  return page;
}


