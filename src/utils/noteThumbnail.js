import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { api } from '../api';
import { drawPaperTemplate } from './paperCanvas';
import { renderAnnotationsOverlayPng } from './pdfExport';

let queue = Promise.resolve();

export function queueThumbnail(note, signal) {
  const job = queue.then(() => {
    if (!signal.aborted) return createThumbnail(note, signal);
  });
  queue = job.catch(() => {});
  return job;
}

async function createThumbnail(note, signal) {
  const doc = await api.getDoc(note.id);
  if (signal.aborted) return;
  const page = doc.pages?.[0];
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  let task;
  try {
    if (note.hasSourcePdf) {
      pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
      task = pdfjs.getDocument({ url: api.getSourcePdfUrl(note.id, doc.pdfRevision || note.updatedAt) });
      const pdf = await task.promise;
      if (signal.aborted) return;
      const number = Math.min(pdf.numPages, (page?.pdfPageIndex ?? 0) + 1);
      const sheet = await pdf.getPage(number);
      const base = sheet.getViewport({ scale: 1 });
      const viewport = sheet.getViewport({ scale: 320 / Math.max(base.width, base.height) });
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));
      await sheet.render({ canvasContext: context, viewport }).promise;
    } else {
      if (!page) return;
      const width = Number(page.width) || 612;
      const height = Number(page.height) || 792;
      const scale = 320 / Math.max(width, height);
      canvas.width = Math.max(1, Math.ceil(width * scale));
      canvas.height = Math.max(1, Math.ceil(height * scale));
      context.save();
      context.scale(scale, scale);
      drawPaperTemplate(context, page, width, height);
      context.restore();
    }

    if (signal.aborted) return;
    if (page) {
      const scale = canvas.width / (Number(page.width) || 612);
      const overlay = await renderAnnotationsOverlayPng(note.id, page, undefined, scale);
      if (overlay) {
        const bitmap = await createImageBitmap(new Blob([overlay], { type: 'image/png' }));
        try { context.drawImage(bitmap, 0, 0, canvas.width, canvas.height); }
        finally { bitmap.close(); }
      }
    }
    if (signal.aborted) return;
    const url = canvas.toDataURL('image/png');
    await api.uploadThumbnail(note.id, url);
    return url;
  } finally {
    await task?.destroy().catch(() => {});
    canvas.width = canvas.height = 0;
  }
}
