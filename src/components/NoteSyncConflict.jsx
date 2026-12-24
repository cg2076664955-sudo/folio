import React from 'react';

export default function NoteSyncConflict({ conflict, onResolve, onClose, busy = false, error = '' }) {
  if (!conflict) return null;
  const { ipad, desktop } = conflict;
  const title = ipad?.note?.title || desktop?.note?.title || '未命名笔记';
  const status = version => {
    if (!version || version.deleted) return '已删除';
    const time = new Date(version.note?.updatedAt);
    return Number.isFinite(time.getTime()) ? time.toLocaleString() : '有未同步修改';
  };
  const canKeepBoth = ipad && desktop && !ipad.deleted && !desktop.deleted;
  return (
    <div className="modal-backdrop">
      <section className="modal-panel" role="dialog" aria-modal="true" aria-labelledby="sync-conflict-title">
        <header className="modal-header">
          <h2 id="sync-conflict-title">选择要保留的版本</h2>
        </header>
        <div className="modal-body">
          <p>「{title}」在两台设备上都有修改。</p>
          <p>iPad · {status(ipad)}</p>
          <p>电脑 · {status(desktop)}</p>
          {error && <p role="alert">{error}</p>}
        </div>
        <div className="modal-footer" style={{flexWrap:'wrap'}}>
          <button className="btn" disabled={busy} onClick={onClose}>稍后处理</button>
          <button className="btn" disabled={busy} onClick={() => onResolve('ipad')}>保留 iPad 版</button>
          <button className="btn" disabled={busy} onClick={() => onResolve('desktop')}>保留电脑版</button>
          {canKeepBoth && <button className="btn btn-primary" disabled={busy}
            onClick={() => onResolve('both')}>两份都保留</button>}
        </div>
      </section>
    </div>
  );
}
