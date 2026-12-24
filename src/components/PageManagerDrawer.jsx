import React, { useState } from 'react';
import {
  Plus,
  X,
  ArrowUp,
  ArrowDown,
  Copy,
  Trash2,
} from 'lucide-react';
import { PAPER_COLORS, PAPER_TYPES } from '../constants';

export default function PageManagerDrawer({
  pages,
  activePageIndex,
  onJumpToPage,
  onInsertPage,
  onDeletePage,
  onMovePage,
  onDuplicatePage,
  onChangePageTemplate,
  onClose,
}) {
  const [paperType, setPaperType] = useState('lined');
  const [paperColor, setPaperColor] = useState('#FFFFFF');

  const activePage = pages[activePageIndex];

  return (
    <aside className="page-drawer">
      <div className="page-drawer-header">
        <span>页面管理（{pages.length}）</span>
        <button className="btn-icon" onClick={onClose} title="收起页面栏">
          <X size={16} />
        </button>
      </div>

      <div className="page-drawer-add">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 4 }}>
          {PAPER_TYPES.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`template-card ${paperType === t.id ? 'active' : ''}`}
              style={{ padding: '4px 2px', fontSize: 11 }}
              onClick={() => setPaperType(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="color-swatch-row" style={{ gap: 6 }}>
          {PAPER_COLORS.map((c) => (
            <button
              key={c.id}
              type="button"
              className={`color-swatch ${paperColor === c.value ? 'active' : ''}`}
              style={{ width: 20, height: 20, background: c.value }}
              title={c.label}
              onClick={() => setPaperColor(c.value)}
            />
          ))}
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            className="btn btn-primary"
            style={{ flex: 1, height: 30, fontSize: 12 }}
            onClick={() =>
              onInsertPage(activePageIndex + 1, {
                paperType,
                paperColor,
                lineSpacing: 28,
              })
            }
          >
            <Plus size={14} />
            插入当前页后
          </button>
          <button
            className="btn"
            style={{ height: 30, fontSize: 12, padding: '0 8px' }}
            onClick={() =>
              onInsertPage(pages.length, {
                paperType,
                paperColor,
                lineSpacing: 28,
              })
            }
          >
            末尾
          </button>
        </div>

        {activePage?.type === 'blank' && (
          <button
            className="btn"
            style={{ height: 28, fontSize: 11.5 }}
            onClick={() =>
              onChangePageTemplate(activePageIndex, {
                paperType,
                paperColor,
              })
            }
          >
            将当前空白页切换为此纸张
          </button>
        )}
      </div>

      <div className="page-drawer-list">
        {pages.map((page, idx) => {
          const isPdf = page.type === 'pdf';
          const annCount =
            (page.strokes?.length || 0) +
            (page.textBoxes?.length || 0) +
            (page.stickyNotes?.length || 0) +
            (page.images?.length || 0);
          return (
            <div
              key={page.id}
              className={`page-thumb-item ${idx === activePageIndex ? 'active' : ''}`}
              onClick={() => onJumpToPage(idx)}
            >
              <div
                className={`page-thumb-box ${!isPdf ? page.paperType || 'blank' : ''}`}
                style={{
                  backgroundColor: isPdf ? '#FFFFFF' : page.paperColor || '#FFFFFF',
                  color: !isPdf && page.paperColor === '#222428' ? '#ddd' : '#666',
                }}
              >
                <span>{isPdf ? `PDF 第 ${(page.pdfPageIndex ?? 0) + 1} 页` : '纸张页'}</span>
                {annCount > 0 && (
                  <span
                    style={{
                      position: 'absolute',
                      right: 5,
                      bottom: 4,
                      fontSize: 9.5,
                      background: 'rgba(43,138,226,0.14)',
                      color: '#2B8AE2',
                      padding: '1px 5px',
                      borderRadius: 6,
                    }}
                  >
                    {annCount} 处批注
                  </span>
                )}
              </div>
              <div className="page-thumb-footer">
                <span>第 {idx + 1} 页</span>
                <div className="page-thumb-actions" onClick={(e) => e.stopPropagation()}>
                  <button
                    title="上移"
                    disabled={idx === 0}
                    onClick={() => onMovePage(idx, idx - 1)}
                  >
                    <ArrowUp size={13} />
                  </button>
                  <button
                    title="下移"
                    disabled={idx === pages.length - 1}
                    onClick={() => onMovePage(idx, idx + 1)}
                  >
                    <ArrowDown size={13} />
                  </button>
                  <button title="复制此页" onClick={() => onDuplicatePage(idx)}>
                    <Copy size={13} />
                  </button>
                  <button
                    className="del"
                    title="删除此页"
                    disabled={pages.length <= 1}
                    onClick={() => onDeletePage(idx)}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
}
