import React, { useEffect } from 'react';
import { X } from 'lucide-react';

export default function ConfirmModal({
  title,
  message,
  confirmText = '删除',
  cancelText = '取消',
  danger = true,
  onConfirm,
  onCancel,
}) {
  useEffect(() => {
    function onKeyDown(e) {
      if (e.key === 'Escape') onCancel();
      if (e.key === 'Enter') onConfirm();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onConfirm, onCancel]);

  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div className="nb-confirm-panel" onClick={(e) => e.stopPropagation()}>
        <div className="nb-confirm-head">
          <h3 className="nb-confirm-title">{title}</h3>
          <button className="btn-icon" onClick={onCancel} aria-label="关闭">
            <X size={18} strokeWidth={1.8} />
          </button>
        </div>
        <div className="nb-confirm-body">{message}</div>
        <div className="nb-confirm-actions">
          <button type="button" className="btn-cancel-blue" onClick={onCancel}>
            {cancelText}
          </button>
          <button
            type="button"
            className={danger ? 'btn-coral-danger' : 'btn btn-primary'}
            onClick={onConfirm}
          >
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  );
}
