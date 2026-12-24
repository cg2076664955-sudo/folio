import React, { useEffect, useState } from 'react';
import {
  CloudDownload,
  FolderOpen,
  RefreshCw,
  X,
  CheckCircle2,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import { api } from '../api';
import { formatRelativeTime } from '../constants';

export default function OneDriveSyncModal({ drive, config, onClose, onSynced, showToast, onOpenDeviceSync }) {
  const [folderPath, setFolderPath] = useState(config?.oneDrivePath || '');
  const [updateMode, setUpdateMode] = useState('preserve_annotations');
  const [preview, setPreview] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  async function runPreview(target) {
    const p = (target ?? folderPath).trim();
    if (!p) {
      setError('请输入或选择 OneDrive 中的 Notability 文件夹路径');
      setPreview(null);
      return;
    }
    setScanning(true);
    setError('');
    setResult(null);
    try {
      const data = await api.previewOneDrive(p);
      setPreview(data);
      if (!data.exists && data.error) {
        setError(data.error);
      }
    } catch (err) {
      setError(err.message);
      setPreview(null);
    } finally {
      setScanning(false);
    }
  }

  useEffect(() => {
    if (config?.oneDrivePath) {
      runPreview(config.oneDrivePath);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [enabled,setEnabled]=useState(!!config.autoImport);
  const [saving,setSaving]=useState(false);
  async function toggle(){
    setSaving(true);
    try{
      const cfg=await api.updateConfig({autoImport:!enabled,...(!enabled?{oneDrivePath:folderPath.trim()}:{})});
      setEnabled(cfg.autoImport);
      onSynced({config:cfg});
    }catch(err){showToast(err.message,'error')}finally{setSaving(false)}
  }
  useEffect(()=>{
    if(drive?.checkedAt && enabled && !syncing && folderPath===drive.path){
      let live=true;
      api.previewOneDrive(folderPath).then(data=>{if(live)setPreview(data)}).catch(()=>{});
      return ()=>{live=false};
    }
  },[drive?.checkedAt,enabled,folderPath,drive?.path,syncing]);

  async function handlePickFolder() {
    try {
      const res = await api.pickFolder();
      if (!res.canceled && res.path) {
        setFolderPath(res.path);
        onSynced({config:await api.updateConfig({oneDrivePath:res.path,autoImport:false})});setEnabled(false);
        await runPreview(res.path);
      }
    } catch (err) {
      showToast(err.message || '打开文件夹选择器失败', 'error');
    }
  }

  async function handleSync() {
    const p = folderPath.trim();
    if (!p) return;
    setSyncing(true);
    setError('');
    try {
      const res = await api.syncOneDrive(p, updateMode);
      setResult(res);
      onSynced(res);
      showToast(
        `导入完成：新增 ${res.imported} 份，更新 ${res.updated} 份`,
        'success'
      );
      await runPreview(p);
      setResult(res);
    } catch (err) {
      setError(err.message || '导入失败');
      showToast(err.message || '导入失败', 'error');
    } finally {
      setSyncing(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          {onOpenDeviceSync && <button className="btn btn-soft-gray" onClick={onOpenDeviceSync}>双向同步</button>}
          <h3 className="modal-title">
            <CloudDownload size={18} color="#3574F8" />
            OneDrive 导入
          </h3>
          <button className="btn-icon" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <section style={{background:'var(--bg-input)',borderRadius:14,padding:'14px 16px'}}>
            <div style={{display:'flex',alignItems:'center',justifyContent:'space-between'}}>
              <strong>后台自动导入</strong>
              <button type="button" aria-label="后台自动导入" role="switch" aria-checked={enabled} className="pref-switch" style={{border:0,cursor:"pointer"}} data-on={enabled} onClick={toggle} disabled={saving||(!enabled&&!folderPath.trim())}><span/></button>
            </div>
            <div style={{fontSize:13,lineHeight:1.65,color:'var(--text-secondary)',marginTop:6}}>
              每分钟检查一次。自动添加新 PDF，更新已有底图并保留本地批注。正在编辑的笔记重新打开后显示新版。<br/>
              {enabled?(drive?.running?'正在检查…':drive?.problem|| (drive?.checkedAt?'上次检查 '+new Date(drive.checkedAt).toLocaleTimeString():'等待首次检查')):'已暂停'}
            </div>
          </section>
          <div>
            <label className="field-label">本地 OneDrive Notability 备份文件夹</label>
            <div className="input-row">
              <input
                className="text-input"
                value={folderPath}
                onChange={(e) => setFolderPath(e.target.value)}
                placeholder="例如：C:\Users\你的用户名\OneDrive\Notability"
              />
              <button className="btn" onClick={handlePickFolder} type="button">
                <FolderOpen size={15} />
                浏览
              </button>
              <button
                className="btn"
                onClick={() => runPreview(folderPath)}
                disabled={scanning}
                type="button"
                title="重新扫描文件夹"
              >
                {scanning ? <Loader2 size={15} className="spin" /> : <RefreshCw size={15} />}
                扫描
              </button>
            </div>
            {config?.lastSyncAt && (
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 6 }}>
                上次导入：{formatRelativeTime(config.lastSyncAt)}
              </div>
            )}
          </div>

          {error && (
            <div className="alert-box error" style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
              <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{error}</span>
            </div>
          )}

          {result && (
            <div className="alert-box success" style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
              <CheckCircle2 size={15} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>
                本次导入完成：新增 <b>{result.imported}</b> 份，更新 <b>{result.updated}</b> 份，跳过未变化{' '}
                <b>{result.skipped}</b> 份
                {result.subjectsCreated > 0 ? `，新建主题 ${result.subjectsCreated} 个` : ''}。
                {result.errors?.length > 0 ? `（${result.errors.length} 个文件失败）` : ''}
              </span>
            </div>
          )}

          {preview?.exists && (
            <>
              <div className="sync-stats">
                <div className="stat-box">
                  <div className="stat-num new">{preview.newFiles.length}</div>
                  <div className="stat-label">新增 PDF</div>
                </div>
                <div className="stat-box">
                  <div className="stat-num upd">{preview.updatedFiles.length}</div>
                  <div className="stat-label">有更新 PDF</div>
                </div>
                <div className="stat-box">
                  <div className="stat-num skip">{preview.unchangedCount}</div>
                  <div className="stat-label">未变化</div>
                </div>
              </div>

              {preview.subjectsDetected.length > 0 && (
                <div>
                  <div className="field-label">识别到的子文件夹 / 主题（{preview.subjectsDetected.length}）</div>
                  <div className="chip-list">
                    {preview.subjectsDetected.map((s) => (
                      <span className="chip" key={s}>
                        {s}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <div className="field-label">本次手动导入遇到更新时如何处理？</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <label
                    className={`radio-card ${updateMode === 'preserve_annotations' ? 'selected' : ''}`}
                    onClick={() => setUpdateMode('preserve_annotations')}
                  >
                    <input
                      type="radio"
                      name="updateMode"
                      checked={updateMode === 'preserve_annotations'}
                      onChange={() => setUpdateMode('preserve_annotations')}
                      style={{ marginTop: 3 }}
                    />
                    <div>
                      <div className="radio-card-title">保留电脑本地批注，仅更新底图 PDF（推荐）</div>
                      <div className="radio-card-desc">
                        不会覆盖你在电脑上新增的手写、荧光笔、文本框、便签和插图，新增页面自动追加。
                      </div>
                    </div>
                  </label>
                  <label
                    className={`radio-card ${updateMode === 'copy_new' ? 'selected' : ''}`}
                    onClick={() => setUpdateMode('copy_new')}
                  >
                    <input
                      type="radio"
                      name="updateMode"
                      checked={updateMode === 'copy_new'}
                      onChange={() => setUpdateMode('copy_new')}
                      style={{ marginTop: 3 }}
                    />
                    <div>
                      <div className="radio-card-title">另存为新副本，不改动旧笔记</div>
                      <div className="radio-card-desc">
                        保留旧版本原样，为更新的 PDF 新建一份带日期后缀的副本。
                      </div>
                    </div>
                  </label>
                </div>
              </div>

              {(preview.newFiles.length > 0 || preview.updatedFiles.length > 0) && (
                <div>
                  <div className="field-label">待处理文件预览（最多显示 12 个）</div>
                  <div
                    style={{
                      maxHeight: 130,
                      overflowY: 'auto',
                      border: '1px solid var(--border-subtle)',
                      borderRadius: 8,
                      padding: '6px 10px',
                      fontSize: 12,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                    }}
                  >
                    {[...preview.newFiles.map((f) => ({ ...f, kind: '新增' })), ...preview.updatedFiles.map((f) => ({ ...f, kind: '更新' }))]
                      .slice(0, 12)
                      .map((item) => (
                        <div
                          key={`${item.kind}_${item.relPath}`}
                          style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}
                        >
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {item.relPath}
                          </span>
                          <span
                            style={{
                              color: item.kind === '新增' ? 'var(--accent)' : 'var(--warning)',
                              flexShrink: 0,
                              fontWeight: 600,
                            }}
                          >
                            {item.kind}
                          </span>
                        </div>
                      ))}
                  </div>
                </div>
              )}
            </>
          )}

          <div className="alert-box info">
            所有导入的 PDF 都会独立复制到软件本地的 <code>data/</code> 目录。以后你在本地编辑不会回写覆盖 OneDrive，iPad 备份也不会弄丢电脑批注。
          </div>
        </div>

        <div className="modal-footer">
          <button className="btn" onClick={onClose}>
            关闭
          </button>
          <button
            className="btn btn-primary"
            onClick={handleSync}
            disabled={syncing || scanning || !folderPath.trim()}
          >
            {syncing ? <Loader2 size={15} className="spin" /> : <CloudDownload size={15} />}
            {syncing ? '正在导入…' : '开始一键导入'}
          </button>
        </div>
      </div>
    </div>
  );
}

