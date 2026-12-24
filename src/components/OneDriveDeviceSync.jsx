import React, {useRef,useState} from 'react';
import {CapacitorHttp} from '@capacitor/core';
import {deviceMode} from '../api';
import {createIPadSyncStore} from '../deviceLibrary';
import {createOneDriveClient} from '../oneDriveClient.mjs';
import {syncNotes} from '../oneDriveSync.mjs';
import * as snapshot from '../syncSnapshot.mjs';
import NoteSyncConflict from './NoteSyncConflict';

async function desktopEndpoint(action,body) {
  const response=await fetch('/api/device-sync/'+action,{
    method:'POST',
    headers:{'Content-Type':'application/json','X-Folio-Device-Sync':'1'},
    body:JSON.stringify(body)
  });
  const data=await response.json();
  if(!response.ok) throw Error(data.error || '电脑版同步接口不可用');
  return data;
}

function desktopStore() {
  async function read(id) {
    const record=await desktopEndpoint('snapshot',{id});
    if(!record) return null;
    const files=Object.fromEntries(await Promise.all(snapshot.referencedFiles(record.note,record.doc).map(async name=>{
      const response=await fetch('/api/notes/'+encodeURIComponent(id)+'/'+name.split('/').map(encodeURIComponent).join('/'));
      if(!response.ok) throw Error('附件读取失败');
      return [name,await snapshot.encodeBlob(await response.blob())];
    })));
    return snapshot.rehash({id,...record,files});
  }

  return {
    read,rehash:snapshot.rehash,
    listIds:async()=>{
      const response=await fetch('/api/library');
      if(!response.ok) throw Error('文稿库读取失败');
      return (await response.json()).notes.map(note=>note.id);
    },
    getBaseline:id=>localStorage.getItem('folio.sync.baseline.'+id),
    setBaseline:(id,revision)=>localStorage.setItem('folio.sync.baseline.'+id,revision),
    async apply(version,expected) {
      const current=await read(version.id);
      if((current?.hash ?? null)!==expected) throw Error('文稿已更改，请重新同步');
      await desktopEndpoint('apply',{version,expectedNote:current?.note ?? null,expectedDoc:current?.doc ?? null});
      this.setBaseline(version.id,version.revision);
    }
  };
}

export default function OneDriveDeviceSync({onClose,onRefresh}) {
  const ipad=deviceMode();
  const client=useRef(null);
  if(!client.current) client.current=createOneDriveClient(
    ipad ? request=>CapacitorHttp.request({...request,connectTimeout:15000,readTimeout:120000}) :
      request=>desktopEndpoint('request',request)
  );
  const [connected,setConnected]=useState(false);
  const [busy,setBusy]=useState(false);
  const [code,setCode]=useState(null);
  const [conflict,setConflict]=useState(null);
  const [message,setMessage]=useState('');
  const controller=useRef(null);
  const choose=useRef(null);

  async function run() {
    if(busy) return;
    setBusy(true);
    setMessage('');
    try {
      if(!connected){
        controller.current=new AbortController();
        await client.current.connect(setCode,controller.current.signal);
        setConnected(true);
        setCode(null);
      }
      const result=await syncNotes({
        remote:client.current,local:ipad?createIPadSyncStore(snapshot):desktopStore(),
        deviceKind:ipad?'ipad':'desktop',
        conflictChoice:conflict=>new Promise(resolve=>{
          choose.current=resolve;
          setConflict(conflict);
        })
      });
      await onRefresh();
      setMessage(result.skipped.length ? result.skipped.length+' 份文稿仍有待处理的版本' : '同步完成');
    } catch(error) {
      setMessage(error.message);
      if(error.status===401) setConnected(false);
    } finally {
      controller.current=null;
      setBusy(false);
      setCode(null);
    }
  }

  function finishChoice(choice) {
    setConflict(null);
    choose.current?.(choice);
    choose.current=null;
  }

  return <>
    <div className="modal-backdrop">
      <section className="modal-panel" role="dialog" aria-modal={!conflict} aria-label="OneDrive 双向同步">
        <header className="modal-header"><h3>OneDrive 双向同步</h3></header>
        <div className="modal-body">
          {code && <p><a href={code.url} target="_blank" rel="noreferrer">打开 Microsoft 登录页面</a>，输入设备代码 <strong>{code.code}</strong>。</p>}
          {message && <p role="status">{message}</p>}
          {busy && !code && !message && <p role="status">正在检查文稿版本…</p>}
        </div>
        <div className="modal-footer">
          {code && <button className="btn" onClick={()=>controller.current?.abort()}>取消登录</button>}
          <button className="btn" disabled={busy} onClick={onClose}>关闭</button>
          <button className="btn btn-primary" disabled={busy} onClick={run}>{connected?'立即同步':'连接并同步'}</button>
        </div>
      </section>
    </div>
    <NoteSyncConflict conflict={conflict} onResolve={finishChoice} onClose={()=>finishChoice(null)}/>
  </>;
}
