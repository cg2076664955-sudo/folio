import React, { useEffect, useState } from 'react';
import { Util } from 'pdfjs-dist';

const normalize = text => text.normalize('NFKC').replace(/\s+/g, '').toLowerCase();

export default function SearchHighlight({ hit, pdf, page, width, height }) {
  const [located, setLocated] = useState(null);
  const pageNumber = (page.pdfPageIndex ?? 0) + 1;

  useEffect(() => {
    if (!hit || !pdf || page.type !== 'pdf') return;
    let cancelled = false;

    async function locate() {
      const sheet = await pdf.getPage(pageNumber);
      const viewport = sheet.getViewport({ scale: 1 });
      const { items } = await sheet.getTextContent();
      const term = normalize(hit.match || hit.query);
      const runs = [];
      let text = '';
      for (const item of items) {
        if (!item.str) continue;
        const start = text.length;
        text += normalize(item.str);
        runs.push({ item, start, end: text.length });
      }

      const boxes = [];
      for (let index = term ? text.indexOf(term) : -1; index >= 0 && boxes.length < 300;
        index = text.indexOf(term, index + term.length)) {
        for (const { item, start, end } of runs) {
          if (start >= index + term.length) break;
          if (end <= index || end === start) continue;
          const matrix = Util.transform(viewport.transform, item.transform);
          const angle = Math.atan2(matrix[1], matrix[0]);
          const size = Math.hypot(matrix[2], matrix[3]);
          const offset = item.width * (Math.max(start, index) - start) / (end - start);
          const length = item.width * (Math.min(end, index + term.length) - Math.max(start, index)) / (end - start);
          boxes.push({
            x: matrix[4] + Math.cos(angle) * offset,
            y: matrix[5] + Math.sin(angle) * offset,
            angle, size, length,
          });
        }
      }
      if (!cancelled) setLocated({ hit, pdf, pageNumber, viewport, boxes });
    }

    locate().catch(() => {});
    return () => { cancelled = true; };
  }, [hit, pdf, page.type, pageNumber]);

  if (!hit) return null;
  const match = located?.hit === hit && located.pdf === pdf && located.pageNumber === pageNumber ? located : null;
  const scale = match ? Math.min(width / match.viewport.width, height / match.viewport.height) : 1;
  return <div className="folio-search-highlight">
    {match?.boxes.length ? match.boxes.map((box, index) => (
      <span key={index} style={{
        left: box.x * scale, top: box.y * scale,
        width: box.length * scale, height: box.size * scale,
        transform: 'rotate(' + box.angle + 'rad) translateY(-85%)',
      }} />
    )) : <div className="folio-search-excerpt">
      {hit.before}<mark>{hit.match || hit.query}</mark>{hit.after}
    </div>}
  </div>;
}
