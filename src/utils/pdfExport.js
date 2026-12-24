import { PDFDocument, rgb } from 'pdf-lib';
import { api } from '../api';
import { STICKY_COLORS } from '../constants';
import { drawShapesLayer, drawStrokesLayer, isDarkColor } from './paperCanvas';

function hexToRgb(hex) {
  const clean = (hex || '#FFFFFF').replace('#', '');
  if (clean.length !== 6) return rgb(1, 1, 1);
  return rgb(
    parseInt(clean.slice(0, 2), 16) / 255,
    parseInt(clean.slice(2, 4), 16) / 255,
    parseInt(clean.slice(4, 6), 16) / 255
  );
}

function wrapText(ctx, text, maxWidth) {
  const lines = [];
  const paragraphs = String(text || '').split('\n');
  for (const para of paragraphs) {
    if (!para) {
      lines.push('');
      continue;
    }
    let current = '';
    for (const ch of para) {
      const test = current + ch;
      if (ctx.measureText(test).width > maxWidth && current) {
        lines.push(current);
        current = ch;
      } else {
        current = test;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function drawBlankPaperToPdf(outPage, page) {
  const w = Number(page.width) || 612;
  const h = Number(page.height) || 792;
  const bg = page.paperColor || '#FFFFFF';
  const dark = isDarkColor(bg);
  outPage.drawRectangle({
    x: 0,
    y: 0,
    width: w,
    height: h,
    color: hexToRgb(bg),
  });

  const spacing = Number(page.lineSpacing) || 28;
  const lineColor = dark ? rgb(1, 1, 1) : rgb(0.24, 0.32, 0.44);
  const lineOpacity = dark ? 0.14 : 0.16;

  if (page.paperType === 'lined') {
    for (let yTop = spacing * 2; yTop < h - 16; yTop += spacing) {
      const y = h - yTop;
      outPage.drawLine({
        start: { x: 0, y },
        end: { x: w, y },
        thickness: 0.7,
        color: lineColor,
        opacity: lineOpacity,
      });
    }
    outPage.drawLine({
      start: { x: 56, y: 0 },
      end: { x: 56, y: h },
      thickness: 0.9,
      color: dark ? rgb(1, 0.45, 0.45) : rgb(0.9, 0.35, 0.35),
      opacity: dark ? 0.22 : 0.28,
    });
  } else if (page.paperType === 'grid') {
    for (let x = spacing; x < w; x += spacing) {
      outPage.drawLine({
        start: { x, y: 0 },
        end: { x, y: h },
        thickness: 0.6,
        color: lineColor,
        opacity: lineOpacity,
      });
    }
    for (let yTop = spacing; yTop < h; yTop += spacing) {
      const y = h - yTop;
      outPage.drawLine({
        start: { x: 0, y },
        end: { x: w, y },
        thickness: 0.6,
        color: lineColor,
        opacity: lineOpacity,
      });
    }
  } else if (page.paperType === 'dotted') {
    const dotSpacing = Math.max(36, Number(page.lineSpacing) || 38);
    const dotOpacity = dark ? 0.28 : 0.32;
    for (let yTop = dotSpacing; yTop < h - 8; yTop += dotSpacing) {
      const y = h - yTop;
      for (let x = dotSpacing; x < w - 8; x += dotSpacing) {
        outPage.drawCircle({
          x,
          y,
          size: 1.9,
          color: lineColor,
          opacity: dotOpacity,
        });
      }
    }
  }
}

async function renderAnnotationsOverlayPng(noteId, page, fontFamily = 'Noto Sans SC') {
  const fontStack = `"${fontFamily}", "Noto Sans SC", "Microsoft YaHei", sans-serif`;
  const hasAnnotations =
    Boolean(page.docText) ||
    (page.strokes && page.strokes.length > 0) ||
    (page.shapes && page.shapes.length > 0) ||
    (page.textBoxes && page.textBoxes.length > 0) ||
    (page.stickyNotes && page.stickyNotes.length > 0) ||
    (page.images && page.images.length > 0);
  if (!hasAnnotations) return null;

  const w = Number(page.width) || 612;
  const h = Number(page.height) || 792;
  const scale = 2.5;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(scale, 0, 0, scale, 0, 0);

  // 0. Free-typing document body text (docMode notes)
  if (page.docText) {
    ctx.save();
    const typingSize = Number(page.typingSize) || 18;
    const typingStack = page.typingFamily && page.typingFamily !== 'var(--font-sans)'
      ? `"${page.typingFamily}", ${fontStack}`
      : fontStack;
    ctx.font = `${typingSize}px ${typingStack}`;
    ctx.fillStyle = '#181A1F';
    ctx.textBaseline = 'top';
    const docMaxW = Math.min(720, Math.max(240, w - 96));
    const startX = Math.max(48, (w - docMaxW) / 2);
    const lineHeight = Math.round(typingSize * 1.72);
    const lines = wrapText(ctx, page.docText, docMaxW);
    lines.forEach((line, i) => {
      const y = 110 + i * lineHeight;
      if (y < h - 32) ctx.fillText(line, startX, y);
    });
    ctx.restore();
  }

  // 1. Images
  for (const imgAnn of page.images || []) {
    try {
      const img = await loadImage(api.getAssetUrl(noteId, imgAnn.assetFile));
      ctx.drawImage(img, imgAnn.x, imgAnn.y, imgAnn.w, imgAnn.h);
    } catch {
      // Skip missing asset gracefully
    }
  }

  // 2. Vector ink, highlighter & geometric shapes
  drawStrokesLayer(ctx, page.strokes || []);
  drawShapesLayer(ctx, page.shapes || []);

  // 3. Text boxes (rendered natively with system Chinese fonts — avoids WinAnsi crash in pdf-lib!)
  for (const tb of page.textBoxes || []) {
    if (!tb.text) continue;
    const fontSize = Number(tb.fontSize) || 15;
    const tbFontStack = tb.fontFamily ? `"${tb.fontFamily}", ${fontStack}` : fontStack;
    const fontStyle = `${tb.italic ? 'italic ' : ''}${tb.bold ? 'bold ' : ''}${fontSize}px ${tbFontStack}`;
    ctx.save();
    ctx.font = fontStyle;
    ctx.fillStyle = tb.color || '#1C1C1E';
    ctx.textBaseline = 'top';
    const padX = 6;
    const padY = 4;
    const lines = wrapText(ctx, tb.text, Math.max(20, tb.w - padX * 2));
    const lineHeight = fontSize * 1.4;
    lines.forEach((line, i) => {
      const y = tb.y + padY + i * lineHeight;
      if (y < tb.y + tb.h + lineHeight) {
        ctx.fillText(line, tb.x + padX, y);
      }
    });
    ctx.restore();
  }

  // 4. Sticky notes
  for (const sn of page.stickyNotes || []) {
    const palette = STICKY_COLORS.find((c) => c.id === sn.color) || STICKY_COLORS[0];
    ctx.save();
    ctx.fillStyle=palette.bg;
    ctx.fillRect(sn.x,sn.y,sn.w,sn.h);
    ctx.beginPath();ctx.rect(sn.x,sn.y,sn.w,sn.h);ctx.clip()
    const size=sn.size||(sn.version===2?17:13),left=sn.x+8+(sn.indent||0),w=Math.max(1,sn.w-16-(sn.indent||0))
    ctx.font=(sn.italic?'italic ':'')+(sn.bold?'bold ':'')+size+'px '+(sn.code?'Consolas,monospace':sn.family?JSON.stringify(sn.family)+','+fontStack:fontStack)
    ctx.fillStyle=sn.ink||'#181c25';ctx.textBaseline='top'
    const height=size*(sn.leading||1.45)
    wrapText(ctx,sn.text,w).forEach((line,i)=>{
      const width=ctx.measureText(line).width
      const x=left+(sn.align==='center'?(w-width)/2:sn.align==='right'?w-width:0)
      const y=sn.y+8+i*height+(height-size)/2
      ctx.fillText(line,x,y)
      if(sn.underline)ctx.fillRect(x,y+size+1,width,1)
    })
    ctx.restore();
  }

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) return null;
  return new Uint8Array(await blob.arrayBuffer());
}

export async function exportNoteToPdf(note, doc, fontFamily = 'Noto Sans SC') {
  const outDoc = await PDFDocument.create();
  let srcDoc = null;

  if (note.hasSourcePdf && doc.pages.some((p) => p.type === 'pdf')) {
    const res = await fetch(api.getSourcePdfUrl(note.id, note.updatedAt));
    if (!res.ok) throw new Error('无法读取原始 PDF 底图');
    const srcBytes = await res.arrayBuffer();
    srcDoc = await PDFDocument.load(srcBytes, { ignoreEncryption: true });
  }

  for (const page of doc.pages) {
    let outPage;
    if (page.type === 'pdf' && srcDoc && (page.pdfPageIndex??0)<srcDoc.getPageCount()) {
      const idx = Math.max(0, Math.min(srcDoc.getPageCount() - 1, page.pdfPageIndex ?? 0));
      const [copied] = await outDoc.copyPages(srcDoc, [idx]);
      outPage = outDoc.addPage(copied);
    } else {
      const w = Number(page.width) || 612;
      const h = Number(page.height) || 792;
      outPage = outDoc.addPage([w, h]);
      drawBlankPaperToPdf(outPage, page);
    }

    const overlayBytes = await renderAnnotationsOverlayPng(note.id, page, fontFamily);
    if (overlayBytes) {
      const pngImage = await outDoc.embedPng(overlayBytes);
      const { width, height } = outPage.getSize();
      outPage.drawImage(pngImage, {
        x: 0,
        y: 0,
        width,
        height,
      });
    }
  }

  const pdfBytes = await outDoc.save();
  const blob = new Blob([pdfBytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${note.title.replace(/[\\/:*?"<>|]/g, '_')}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

