export function isDarkColor(hex) {
  if (!hex || typeof hex !== 'string') return false;
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 < 128;
}

export function drawPaperTemplate(ctx, page, width, height) {
  const bg = page.paperColor || '#FFFFFF';
  const dark = isDarkColor(bg);
  const lineColor = dark ? 'rgba(255,255,255,0.13)' : 'rgba(100, 116, 139, 0.16)';
  const marginColor = dark ? 'rgba(255,110,110,0.22)' : 'rgba(239, 68, 68, 0.22)';
  const dotColor = dark ? 'rgba(255,255,255,0.3)' : 'rgba(164, 174, 190, 0.72)';
  const spacing = Number(page.lineSpacing) || 28;
  const type = page.paperType || 'blank';

  ctx.save();
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  if (type === 'lined') {
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 0.8;
    const topStart = spacing * 2;
    ctx.beginPath();
    for (let y = topStart; y < height - 16; y += spacing) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();

    ctx.strokeStyle = marginColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(56, 0);
    ctx.lineTo(56, height);
    ctx.stroke();
  } else if (type === 'grid') {
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    for (let x = spacing; x < width; x += spacing) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    for (let y = spacing; y < height; y += spacing) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();
  } else if (type === 'dotted') {
    const dotSpacing = Math.max(36, Number(page.lineSpacing) || 38);
    ctx.fillStyle = dotColor;
    const r = 2.05;
    for (let y = dotSpacing; y < height - 4; y += dotSpacing) {
      for (let x = dotSpacing; x < width - 4; x += dotSpacing) {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

export function drawStroke(ctx, stroke) {
  const pts = stroke.points;
  if (!pts || pts.length === 0) return;

  ctx.save();
  const isHighlighter = stroke.tool === 'highlighter';
  ctx.globalCompositeOperation = isHighlighter ? 'multiply' : 'source-over';
  ctx.globalAlpha = isHighlighter ? (stroke.opacity ?? 0.36) : (stroke.opacity ?? 1);
  ctx.strokeStyle = stroke.color || '#181A1F';
  ctx.fillStyle = stroke.color || '#181A1F';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const baseWidth = Number(stroke.width) || (isHighlighter ? 16 : 2.5);
  const lineStyle = stroke.lineStyle || 'solid';
  if (!isHighlighter || lineStyle !== 'solid') {
    if (lineStyle === 'dashed') {
      ctx.setLineDash([Math.max(6, baseWidth * 2.4), Math.max(5, baseWidth * 2)]);
    } else if (lineStyle === 'dotted') {
      ctx.setLineDash([0.5, Math.max(5, baseWidth * 2.2)]);
    } else {
      ctx.setLineDash([]);
    }
  } else {
    ctx.setLineDash([]);
  }

  if (pts.length === 1) {
    const p = pts[0];
    const pressure = p.p ?? 0.5;
    const radius = isHighlighter
      ? baseWidth / 2
      : Math.max(0.5, (baseWidth * (0.45 + pressure * 0.9)) / 2);
    ctx.beginPath();
    ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  if (isHighlighter) {
    ctx.lineWidth = baseWidth;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length - 1; i += 1) {
      const midX = (pts[i].x + pts[i + 1].x) / 2;
      const midY = (pts[i].y + pts[i + 1].y) / 2;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
    ctx.restore();
    return;
  }

  // Pressure-sensitive pen stroke using smooth quadratic midpoint segments (only for solid strokes)
  let hasVariablePressure = false;
  if (lineStyle === 'solid') {
    for (let i = 0; i < pts.length; i += 1) {
      if (pts[i].p !== undefined && Math.abs(pts[i].p - 0.5) > 0.04) {
        hasVariablePressure = true;
        break;
      }
    }
  }

  if (!hasVariablePressure) {
    ctx.lineWidth = baseWidth;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length - 1; i += 1) {
      const midX = (pts[i].x + pts[i + 1].x) / 2;
      const midY = (pts[i].y + pts[i + 1].y) / 2;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
    ctx.restore();
    return;
  }

  for (let i = 0; i < pts.length - 1; i += 1) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const pressure = ((p0.p ?? 0.5) + (p1.p ?? 0.5)) / 2;
    ctx.lineWidth = Math.max(0.6, baseWidth * (0.4 + pressure * 1.05));
    ctx.beginPath();
    if (i === 0) {
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo((p0.x + p1.x) / 2, (p0.y + p1.y) / 2);
    } else {
      const prev = pts[i - 1];
      ctx.moveTo((prev.x + p0.x) / 2, (prev.y + p0.y) / 2);
      ctx.quadraticCurveTo(p0.x, p0.y, (p0.x + p1.x) / 2, (p0.y + p1.y) / 2);
    }
    ctx.stroke();
  }
  const secondLast = pts[pts.length - 2];
  const last = pts[pts.length - 1];
  ctx.lineWidth = Math.max(0.6, baseWidth * (0.4 + (last.p ?? 0.5) * 1.05));
  ctx.beginPath();
  ctx.moveTo((secondLast.x + last.x) / 2, (secondLast.y + last.y) / 2);
  ctx.lineTo(last.x, last.y);
  ctx.stroke();

  ctx.restore();
}

export function drawStrokesLayer(ctx, strokes) {
  if (!strokes || !strokes.length) return;
  for (const s of strokes) {
    if (s.tool === 'highlighter') drawStroke(ctx, s);
  }
  for (const s of strokes) {
    if (s.tool !== 'highlighter') drawStroke(ctx, s);
  }
}

/* Shapes Support */
export function getShapeVertices(shape) {
  const { x1, y1, x2, y2, type } = shape;
  const minX = Math.min(x1, x2);
  const maxX = Math.max(x1, x2);
  const minY = Math.min(y1, y2);
  const maxY = Math.max(y1, y2);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const rx = Math.max(1, (maxX - minX) / 2);
  const ry = Math.max(1, (maxY - minY) / 2);

  if (type === 'rect') {
    return [
      { x: minX, y: minY },
      { x: maxX, y: minY },
      { x: maxX, y: maxY },
      { x: minX, y: maxY },
    ];
  }
  if (type === 'triangle') {
    return [
      { x: cx, y: minY },
      { x: maxX, y: maxY },
      { x: minX, y: maxY },
    ];
  }
  if (type === 'diamond') {
    return [
      { x: cx, y: minY },
      { x: maxX, y: cy },
      { x: cx, y: maxY },
      { x: minX, y: cy },
    ];
  }
  if (type === 'hexagon') {
    const pts = [];
    for (let i = 0; i < 6; i += 1) {
      const a = (Math.PI / 3) * i - Math.PI / 2;
      pts.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry });
    }
    return pts;
  }
  if (type === 'star') {
    const pts = [];
    for (let i = 0; i < 10; i += 1) {
      const a = (Math.PI / 5) * i - Math.PI / 2;
      const factor = i % 2 === 0 ? 1 : 0.42;
      pts.push({ x: cx + Math.cos(a) * rx * factor, y: cy + Math.sin(a) * ry * factor });
    }
    return pts;
  }
  return [];
}

export function drawShape(ctx, shape) {
  if (!shape) return;
  const { type, x1, y1, x2, y2 } = shape;
  const color = shape.color || '#181A1F';
  const strokeWidth = Number(shape.strokeWidth) || 2;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = shape.fill || 'transparent';
  ctx.lineWidth = strokeWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (type === 'line') {
    ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();ctx.restore();return;
  }
  if (type === 'arrow') {
    // Clean rounded connector arrow matching Notability's elbow/straight arrow icon
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 1) {
      ctx.restore();
      return;
    }
    const angle = Math.atan2(dy, dx);
    const headLen = Math.min(18, Math.max(8, strokeWidth * 4 + 4));
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (type === 'circle') {
    const cx = (x1 + x2) / 2;
    const cy = (y1 + y2) / 2;
    const rx = Math.abs(x2 - x1) / 2;
    const ry = Math.abs(y2 - y1) / 2;
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
    if (shape.fill && shape.fill !== 'transparent') ctx.fill();
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (type === 'rect') {
    const minX = Math.min(x1, x2);
    const minY = Math.min(y1, y2);
    const w = Math.abs(x2 - x1);
    const h = Math.abs(y2 - y1);
    const r = Math.min(6, w / 4, h / 4);
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(minX, minY, w, h, r);
    } else {
      ctx.rect(minX, minY, w, h);
    }
    if (shape.fill && shape.fill !== 'transparent') ctx.fill();
    ctx.stroke();
    ctx.restore();
    return;
  }

  const verts = getShapeVertices(shape);
  if (verts.length > 0) {
    ctx.beginPath();
    ctx.moveTo(verts[0].x, verts[0].y);
    for (let i = 1; i < verts.length; i += 1) {
      ctx.lineTo(verts[i].x, verts[i].y);
    }
    ctx.closePath();
    if (shape.fill && shape.fill !== 'transparent') ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

export function drawShapesLayer(ctx, shapes) {
  if (!shapes || !shapes.length) return;
  for (const s of shapes) {
    drawShape(ctx, s);
  }
}

export function getShapeBounds(shape) {
  const pad = (Number(shape.strokeWidth) || 2) / 2 + 2;
  return {
    minX: Math.min(shape.x1, shape.x2) - pad,
    minY: Math.min(shape.y1, shape.y2) - pad,
    maxX: Math.max(shape.x1, shape.x2) + pad,
    maxY: Math.max(shape.y1, shape.y2) + pad,
  };
}

export function hitTestShape(shape, x, y, radius = 10) {
  const thresh = radius + (Number(shape.strokeWidth) || 2) / 2;
  const threshSq = thresh * thresh;

  if (shape.type === 'arrow'||shape.type==='line') {
    return pointToSegmentDistSq(x, y, shape.x1, shape.y1, shape.x2, shape.y2) <= threshSq;
  }
  if (shape.type === 'circle') {
    const cx = (shape.x1 + shape.x2) / 2;
    const cy = (shape.y1 + shape.y2) / 2;
    const rx = Math.max(1, Math.abs(shape.x2 - shape.x1) / 2);
    const ry = Math.max(1, Math.abs(shape.y2 - shape.y1) / 2);
    const nx = (x - cx) / rx;
    const ny = (y - cy) / ry;
    const d = Math.hypot(nx, ny);
    const tol = thresh / Math.min(rx, ry);
    return Math.abs(d - 1) <= Math.max(0.18, tol);
  }
  const verts = getShapeVertices(shape);
  if (verts.length < 2) return false;
  for (let i = 0; i < verts.length; i += 1) {
    const a = verts[i];
    const b = verts[(i + 1) % verts.length];
    if (pointToSegmentDistSq(x, y, a.x, a.y, b.x, b.y) <= threshSq) {
      return true;
    }
  }
  return false;
}

export function getStrokeBounds(stroke) {
  const pts = stroke.points || [];
  if (!pts.length) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const pad = (Number(stroke.width) || 3) / 2;
  return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
}

export function getCombinedBounds(strokes = [], shapes = []) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const s of strokes) {
    const b = getStrokeBounds(s);
    if (b.minX < minX) minX = b.minX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.maxY > maxY) maxY = b.maxY;
  }
  for (const sh of shapes) {
    const b = getShapeBounds(sh);
    if (b.minX < minX) minX = b.minX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.maxY > maxY) maxY = b.maxY;
  }
  if (!Number.isFinite(minX)) return null;
  return { minX, minY, maxX, maxY };
}

export function pointToSegmentDistSq(px, py, ax, ay, bx, by) {
  const abx = bx - ax;
  const aby = by - ay;
  const apx = px - ax;
  const apy = py - ay;
  const abLenSq = abx * abx + aby * aby;
  let t = abLenSq === 0 ? 0 : (apx * abx + apy * aby) / abLenSq;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + t * abx;
  const cy = ay + t * aby;
  const dx = px - cx;
  const dy = py - cy;
  return dx * dx + dy * dy;
}

export function hitTestStroke(stroke, x, y, radius = 10) {
  const pts = stroke.points || [];
  if (!pts.length) return false;
  const thresh = radius + (Number(stroke.width) || 3) / 2;
  const threshSq = thresh * thresh;
  if (pts.length === 1) {
    const dx = x - pts[0].x;
    const dy = y - pts[0].y;
    return dx * dx + dy * dy <= threshSq;
  }
  for (let i = 0; i < pts.length - 1; i += 1) {
    if (pointToSegmentDistSq(x, y, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y) <= threshSq) {
      return true;
    }
  }
  return false;
}

export function pointInPolygon(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}
