import {cache,scan} from './FindText';
import React,{useEffect,useState} from 'react';
import {BookOpen,Download,Languages,Sparkles,X} from 'lucide-react';
import {api,apiUrl,deviceMode} from '../api';
import {folioLocal} from '../folioLocal';
import {downloadNote,getOfflineDraft} from '../offline';
import './ReadingTools.css';

function localPageSummary(text) {
  const lines = [...new Set(text.split(/[\n。！？]+/).map(line=>line.trim()).filter(Boolean))];
  const substantive = lines.filter(line=>line.length>=12);
  return (substantive.length ? substantive : lines).slice(0,5)
    .map(line=>'• '+line.slice(0,220)).join('\n');
}

export default function ReadingTools({note,doc,pdf,page,workerUrl,spread,setSpread,onSync,showToast}){
  const [panel,setPanel]=useState('');
  const [term,setTerm]=useState('');
  const [status,setStatus]=useState('');
  const [reading,setReading]=useState('');
  const [output,setOutput]=useState('');
  const [busy,setBusy]=useState(false);
  const [saved,save]=useState([]);
  const [available,setAvailable]=useState(false);
  const [overview,summarize]=useState(null);
  useEffect(()=>{
    getOfflineDraft(note.id).then(state=>setAvailable(!!state));
    try{save(JSON.parse(localStorage.getItem('folio.vocabulary')||'[]'));}catch{}
  },[note.id]);
  useEffect(()=>{
    if(panel!=='overview'&&panel!=='language')return;
    const abort=new AbortController();
    let timer;
    function load(){
      fetch(apiUrl('/api/page-overview?'+new URLSearchParams({id:note.id,page})),{signal:abort.signal})
        .then(r=>r.json()).then(data=>{
          if(abort.signal.aborted)return;
          summarize(data);
          if(data.pending===1||(!data.summary&&data.pending==null))timer=setTimeout(load,5000);
        }).catch(()=>{if(!abort.signal.aborted)summarize({unavailable:true});});
    }
    const localOverview=panel==='overview' && deviceMode();
    if(panel==='overview'){summarize(null);if(!localOverview)load();}
    if(panel==='language'||localOverview){
      const current=doc.pages[page];
      const local=[current?.docText,current?.freeText,...(current?.textBoxes||[]).map(t=>t.text),...(current?.stickyNotes||[]).map(t=>t.text)].filter(Boolean);
      setReading(local.join('\n'));
      setStatus('正在读取本页…');
      async function readPage(){
        const parts=[...local];
        const signal=abort.signal;
        async function recognize(source,id){
          const language=localOverview?'zh':'ja';
          const key=note.id+':'+language+':'+id;
          let text=await cache(key);
          if(text==null && !signal.aborted){
            text=await scan(source,language,signal);
            await cache(key,text);
          }
          if(text)parts.push(text);
        }
        try{
          if(current?.type==='pdf' && pdf){
            const num=current.pdfPageIndex??0;
            const sheet=await pdf.getPage(num+1);
            const content=await sheet.getTextContent();
            const native=content.items.map(item=>item.str+(item.hasEOL?'\n':'')).join('').trim();
            if(native)parts.unshift(native);
            if(!signal.aborted)setReading(parts.join('\n'));
            if(native.length<40 || (await sheet.getOperatorList()).fnArray.some(op=>[82,85,86,87,88].includes(op))){
              await recognize(sheet,'pdf:'+pdf.fingerprints[0]+':'+(doc.pdfRevision||'')+':'+num);
            }
          }
          for(const image of current?.images||[]){
            if(signal.aborted)return;
            const img=new Image();
            img.crossOrigin='anonymous';
            img.src=api.getAssetUrl(note.id,image.assetFile);
            await img.decode();
            await recognize(img,'image:'+image.assetFile);
          }
          if(!signal.aborted)setStatus(parts.length?'':'本页未识别到文字');
        }catch{
          if(!signal.aborted)setStatus('部分文字读取失败，可重新打开查词面板重试');
        }finally{
          if(!signal.aborted){
            const text=parts.join('\n');
            setReading(text);
            if(localOverview) summarize({summary:localPageSummary(text),pending:0});
          }
        }
      }
      timer=setTimeout(readPage,160);
    }
    return ()=>{clearTimeout(timer);abort.abort();};
  },[panel,note.id,page,pdf,doc.pdfRevision]);
  function open(next){
    if(next==='language'){
      const selection=window.getSelection()?.toString().trim();
      const input=document.activeElement;
      const selected=input?.selectionStart!=null?input.value.slice(input.selectionStart,input.selectionEnd).trim():'';
      if(selected||selection)setTerm((selected||selection).slice(0,200));
      setOutput('');
    }
    setPanel(panel===next?'':next);
  }
  async function lookup(e){
    e.preventDefault();
    if(!term.trim())return;
    setBusy(true);
    const requested=term.trim();
    try{
      if(deviceMode()){
        const {found}=await folioLocal.lookup({term:requested});
        if(!found)setOutput('本机词典未收录，可打开在线词典。');
        return;
      }
      const r=await fetch(apiUrl('/api/japanese'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({term:requested})});
      setOutput((await r.json()).definition||'本地模型不可用，可在词典中查阅读音及释义。');
    }catch{setOutput('本地查询暂不可用。');}
    finally{setBusy(false);}
  }
  function saveWord(){
    if(!term.trim())return;
    const next=[term.trim(),...saved.filter(w=>w!==term.trim())].slice(0,200);
    localStorage.setItem('folio.vocabulary',JSON.stringify(next));save(next);
  }
  async function download(){
    setBusy(true);
    try{await downloadNote(api,note,workerUrl);setAvailable(true);showToast('已下载离线文稿','success');}
    catch(e){showToast(e.message,'error');}
    finally{setBusy(false);}
  }
  return <>
    {pdf&&<button className={'btn-icon '+(spread?'active':'')} title={spread?'单页阅读':'双页阅读'} onClick={()=>setSpread(!spread)}><BookOpen size={18}/></button>}
    <button className="btn-icon" title="当页概述" onClick={()=>open('overview')}><Sparkles size={18}/></button>
    <button className="btn-icon" title="日语查词" onPointerDown={e=>e.preventDefault()} onClick={()=>open('language')}><Languages size={18}/></button>
    <button className="btn-icon" title="离线文稿" onClick={()=>open('offline')}><Download size={18}/></button>
    {panel&&<section className="reading-tools" aria-label="阅读工具">
      <header><strong>{panel==='overview'?'第 '+(page+1)+' 页概述':panel==='language'?'日语查词 · 第 '+(page+1)+' 页':'离线文稿'}</strong><button title="关闭" onClick={()=>setPanel('')}><X size={17}/></button></header>
      {panel==='overview'&&<>
        <small>{overview?.mode==='ai'?'本地 AI 概述':overview?.summary?'原文要点':''}</small>
        <p>{overview?.summary||(overview?.unavailable?'索引服务暂不可用':overview?.pending===2?'本页 OCR 待重试':overview?.pending===0?'本页没有可提取的文字':'正在读取文字索引…')}</p>
      </>}
      {panel==='language'&&<>
        {status&&<small>{status}</small>}
        {reading&&<textarea key={page} aria-label="本页文字，选中词语即可查询" readOnly value={reading} onSelect={e=>{
          const selection=e.target.value.slice(e.target.selectionStart,e.target.selectionEnd).trim();
          if(selection){setTerm(selection.slice(0,200));setOutput('');}
        }}/>}
        <form onSubmit={lookup}><input aria-label="日语词语" placeholder="选中上方文字或输入词语" value={term} onChange={e=>{setTerm(e.target.value);setOutput('');}} maxLength={200}/><button disabled={busy||!term.trim()}>查询</button></form>
        {output&&<p>{output}</p>}
        <div className="reading-actions"><button disabled={!term.trim()} onClick={saveWord}>收藏生词</button>
        {term.trim()&&<a href={'https://jisho.org/search/'+encodeURIComponent(term.trim())} target="_blank" rel="noreferrer">打开词典</a>}
        {term.trim()&&<a href={'https://translate.google.com/?sl=ja&tl=zh-CN&text='+encodeURIComponent(term.trim())+'&op=translate'} target="_blank" rel="noreferrer">在线中译</a>}</div>
        {saved.length>0&&<details><summary>生词本 · {saved.length}</summary>{saved.map(w=><button key={w} onClick={()=>{setTerm(w);setOutput('');}}>{w}</button>)}</details>}
      </>}
      {panel==='offline'&&<>
        <p>{available?'已在此设备保存。离线批注随当前浏览器配置保存。':'下载 PDF、图片和批注后，可在此设备离线打开。'}</p>
        <div className="reading-actions"><button disabled={busy} onClick={download}>{busy?'下载中…':available?'更新下载':'下载此文稿'}</button>
        {available&&<button onClick={onSync}>同步离线批注</button>}</div>
      </>}
    </section>}
  </>;
}




