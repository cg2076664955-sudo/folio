import React, { useEffect, useMemo, useState } from 'react';
import { Check, Loader2, Search, Type, X } from 'lucide-react';
import { api } from '../api';

const CURATED_LABELS = {
  'Noto Sans SC': '思源黑体（推荐）',
  'Microsoft YaHei': '微软雅黑',
  'Microsoft YaHei UI': '微软雅黑 UI',
  DengXian: '等线',
  'Noto Serif SC': '思源宋体',
  SimHei: '黑体',
  'Segoe UI Variable Text': 'Win11 默认',
};

const SCALE_PRESETS = [
  { value: 92, label: '紧凑', desc: '92%' },
  { value: 100, label: '标准', desc: '100%' },
  { value: 108, label: '舒适', desc: '108%' },
  { value: 116, label: '大字', desc: '116%' },
];

export default function FontSettingsModal({
  currentFont,
  currentScale,
  onPreviewChange,
  onSave,
  onCancel,
}) {
  const [selectedFont, setSelectedFont] = useState(currentFont || 'Noto Sans SC');
  const [selectedScale, setSelectedScale] = useState(currentScale || 100);
  const [fonts, setFonts] = useState(Object.keys(CURATED_LABELS));
  const [recommended, setRecommended] = useState(Object.keys(CURATED_LABELS));
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');

  useEffect(() => {
    let cancelled = false;
    api
      .getFonts()
      .then((res) => {
        if (cancelled) return;
        if (Array.isArray(res?.fonts) && res.fonts.length > 0) setFonts(res.fonts);
        if (Array.isArray(res?.recommended) && res.recommended.length > 0) {
          setRecommended(res.recommended);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function pickFont(font) {
    setSelectedFont(font);
    onPreviewChange(font, selectedScale);
  }

  function pickScale(scale) {
    setSelectedScale(scale);
    onPreviewChange(selectedFont, scale);
  }

  const filteredFonts = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return fonts;
    return fonts.filter((f) => {
      const label = CURATED_LABELS[f] || '';
      return f.toLowerCase().includes(q) || label.toLowerCase().includes(q);
    });
  }, [fonts, query]);

  const previewFamily = `"${selectedFont}", "Noto Sans SC", "Microsoft YaHei", sans-serif`;

  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div
        className="modal-panel"
        style={{ maxWidth: 620 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h3 className="modal-title">
            <Type size={18} color="#3574F8" />
            字体库与显示大小
          </h3>
          <button className="btn-icon" onClick={onCancel} aria-label="关闭">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body" style={{ gap: 16 }}>
          {/* Live Preview Card */}
          <div className="font-preview-box" style={{ fontFamily: previewFamily }}>
            <div className="font-preview-date">12月24日星期四</div>
            <div className="font-preview-row">
              <span className="nb-folder-dot" style={{ background: '#A81856' }} />
              <span style={{ fontWeight: 600 }}>新文件夹</span>
              <span style={{ color: 'var(--text-muted)' }}>·</span>
              <span>Assignment Planner</span>
            </div>
            <div className="font-preview-body">
              当前预览字体：<b>{selectedFont}</b>（缩放 {selectedScale}%）— 记笔记、导入 PDF 与整理知识点。
            </div>
          </div>

          {/* UI Scale Selector */}
          <div>
            <div className="field-label">界面缩放 / 字号大小</div>
            <div className="font-scale-row">
              {SCALE_PRESETS.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  className={`font-scale-btn ${selectedScale === p.value ? 'active' : ''}`}
                  onClick={() => pickScale(p.value)}
                >
                  <span>{p.label}</span>
                  <span className="font-scale-sub">{p.desc}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Curated Recommended Fonts */}
          <div>
            <div className="field-label">常用推荐中文字体</div>
            <div className="font-rec-grid">
              {recommended.map((name) => {
                const active = selectedFont === name;
                return (
                  <button
                    key={name}
                    type="button"
                    className={`font-option-card ${active ? 'active' : ''}`}
                    onClick={() => pickFont(name)}
                    style={{ fontFamily: `"${name}", "Noto Sans SC", sans-serif` }}
                  >
                    <div className="font-opt-top">
                      <span className="font-opt-name">{CURATED_LABELS[name] || name}</span>
                      {active && <Check size={15} color="#3574F8" strokeWidth={2.5} />}
                    </div>
                    <div className="font-opt-sample">新文件夹 · 笔记 Aa123</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Full Local System Font Library */}
          <div>
            <div className="field-label" style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>全部本机已安装字体（{filteredFonts.length}）</span>
              {loading && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 400 }}>
                  <Loader2 size={12} className="spin" /> 正在扫描…
                </span>
              )}
            </div>
            <div style={{ position: 'relative', marginBottom: 10 }}>
              <Search
                size={15}
                style={{
                  position: 'absolute',
                  left: 11,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--text-muted)',
                  pointerEvents: 'none',
                }}
              />
              <input
                className="text-input"
                style={{ paddingLeft: 34 }}
                placeholder="搜索字体名称，例如：YaHei、Noto、宋体、DengXian…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>

            <div className="font-list-scroll">
              {filteredFonts.map((name) => {
                const active = selectedFont === name;
                return (
                  <button
                    key={name}
                    type="button"
                    className={`font-list-item ${active ? 'active' : ''}`}
                    onClick={() => pickFont(name)}
                  >
                    <span
                      className="font-list-name"
                      style={{ fontFamily: `"${name}", "Noto Sans SC", sans-serif` }}
                    >
                      {name}
                    </span>
                    <span
                      className="font-list-sample"
                      style={{ fontFamily: `"${name}", "Noto Sans SC", sans-serif` }}
                    >
                      笔记预览 Aa123
                    </span>
                    {active && <Check size={15} color="#3574F8" strokeWidth={2.5} />}
                  </button>
                );
              })}
              {!loading && filteredFonts.length === 0 && (
                <div style={{ textAlign: 'center', padding: 20, color: 'var(--text-muted)', fontSize: 13 }}>
                  没有找到匹配的字体
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn" onClick={onCancel}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onSave(selectedFont, selectedScale)}
          >
            保存设置
          </button>
        </div>
      </div>
    </div>
  );
}
