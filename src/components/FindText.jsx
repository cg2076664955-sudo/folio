import React,{useEffect,useMemo,useState,useRef} from 'react'
import {Search,X,ChevronDown,ChevronUp} from 'lucide-react'
import {api,apiUrl,deviceMode} from '../api'
import {folioLocal} from '../folioLocal'
import './FindText.css'

let database
export async function cache(key,value){
 try{
  const db=await (database ||= new Promise((resolve,reject)=>{
   const r=indexedDB.open('folio-search',1)
   r.onupgradeneeded=()=>r.result.createObjectStore('text')
   r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)
  }))
  return await new Promise((resolve,reject)=>{
    const s=db.transaction('text',value==null?'readonly':'readwrite').objectStore('text')
    const r=value==null?s.get(key):s.put(value,key)
    r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)
  })
 }catch{return null}
}
export async function scan(source,lang,signal){
 const c=document.createElement('canvas')
 const pdf=!!source.getViewport
 const {width,height}=pdf?source.getViewport({scale:1}):source
 const scale=Math.min(2200/Math.max(width,height),pdf?3:2)
 c.width=Math.ceil(width*scale);c.height=Math.ceil(height*scale)
 const ctx=c.getContext('2d',{alpha:false})
 ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height)
 if(pdf)await source.render({canvasContext:ctx,viewport:source.getViewport({scale})}).promise
 else ctx.drawImage(source,0,0,c.width,c.height)
 if(deviceMode()){
  const image=c.toDataURL('image/png').split(',')[1];
  c.width=c.height=0;
  signal?.throwIfAborted();
  return (await folioLocal.recognize({image,language:lang})).text;
 }
 const body=await new Promise(r=>c.toBlob(r))
 c.width=c.height=0
 const res=await fetch(apiUrl('/api/ocr?lang='+lang),{method:'POST',headers:{'X-Folio-OCR':'1'},body,signal})
 if(!res.ok)throw Error('OCR')
 return (await res.json()).text
}
const clean=s=>s.normalize('NFKC').replace(/\s+/g,'').toLowerCase()
export default function FindText({note,doc,pdf,jump}){
 const [open,toggle]=useState(false),[query,type]=useState(''),[lang,language]=useState('zh')
 const [texts,set]=useState({}),[stat,update]=useState(''),[index,select]=useState(0),[retry,again]=useState(0)
 const input=useRef(null)
 const plan=JSON.stringify(doc.pages.map(p=>[p.type==='pdf'?p.pdfPageIndex:null,(p.images||[]).map(i=>i.assetFile)]))
 useEffect(()=>{
   function keys(e){
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='f'){
     e.preventDefault();toggle(true);requestAnimationFrame(()=>input.current?.select())
    }else if(open&&e.key==='Escape'){e.stopImmediatePropagation();toggle(false)}
   }
   window.addEventListener('keydown',keys,true);return ()=>window.removeEventListener('keydown',keys,true)
 },[open])
 useEffect(()=>{
  if(!open)return
  const controller=new AbortController(),signal=controller.signal
  const pages=JSON.parse(plan),all={},jobs=[]
  async function run(){
   set({});let failures=0
   for(let i=0;i<pages.length&&!signal.aborted;i++){
    const [num,images]=pages[i];all[i]=''
    if(num!=null&&pdf&&num<pdf.numPages){
     try{
      const key=note.id+':native:'+pdf.fingerprints[0]+':'+(doc.pdfRevision||'')+':'+num
      let entry=await cache(key);if(!entry){const page=await pdf.getPage(num+1)
      const content=await page.getTextContent()
      all[i]=content.items.map(x=>x.str).join(' ')
      entry={text:all[i],image:clean(all[i]).length<50 || (await page.getOperatorList()).fnArray.some(op=>[82,85,86,87,88].includes(op))};await cache(key,entry);page.cleanup?.()}all[i]=entry.text;if(entry.image){
       jobs.push([i,'pdf:'+pdf.fingerprints[0]+':'+(doc.pdfRevision||'')+':'+num,()=>pdf.getPage(num+1)])
      }
     }catch{jobs.push([i,'fallback:'+pdf.fingerprints[0]+':'+doc.pdfRevision+':'+num,()=>pdf.getPage(num+1)])}
    }
    for(const name of images)jobs.push([i,'image:'+name,async()=>{
      const img=new Image();img.crossOrigin='anonymous';img.src=api.getAssetUrl(note.id,name);await img.decode();return img
    }])
    if(!signal.aborted && (i%5===0||i===pages.length-1)){set({...all});update('提取文字 '+(i+1)+' / '+pages.length)}
   }
   for(let j=0;j<jobs.length&&!signal.aborted;j++){
     const [i,id,get]=jobs[j],key=note.id+':'+lang+':'+id
     update('识别图片 '+(j+1)+' / '+jobs.length)
     try{
       let text=await cache(key)
       if(text==null){
         if(signal.aborted)return
         const source=await get();text=await scan(source,lang,signal);source.cleanup?.()
         await cache(key,text)
       }
       if(signal.aborted)return
       all[i]+=' '+text;set({...all})
     }catch{failures++}
   }
   if(!signal.aborted)update(failures?failures+' 项识别失败':'识别完成')
  }
  run()
  return ()=>controller.abort()
 },[open,plan,pdf,lang,retry,doc.pdfRevision])
 const hits=useMemo(()=>{
  const term=clean(query)
  if(!term)return []
  return doc.pages.flatMap((p,i)=>{
    const text=clean([texts[i]||'',p.docText||'',p.freeText||'',...(p.textBoxes||[]).map(t=>t.text),...(p.stickyNotes||[]).map(t=>t.text)].join(' '))
    const k=text.indexOf(term)
    return k<0?[]:[{i,before:text.slice(Math.max(0,k-14),k),match:text.slice(k,k+term.length),after:text.slice(k+term.length,k+term.length+26)}]
  })
 },[query,texts,doc.pages])
 function go(i){if(hits.length){const n=(i+hits.length)%hits.length;select(n);jump(hits[n].i)}}
 return <>
  <button className={'btn-icon '+(open?'active':'')} title="文稿内查找 (Ctrl+F)" onClick={()=>toggle(!open)}><Search size={19}/></button>
  {open&&<section className="folio-find" onClick={e=>e.stopPropagation()}>
    <header><strong>文稿内查找</strong><button title="关闭查找" onClick={()=>toggle(false)}><X size={17}/></button></header>
    <div className="ff-input"><Search size={16}/><input ref={input} autoFocus placeholder="搜索正文、截图和便签" value={query} onChange={e=>{type(e.target.value);select(-1)}} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing)go(index<0?0:index+(e.shiftKey?-1:1))}}/>
    <button title="上一页结果" disabled={!hits.length} onClick={()=>go(index<0?hits.length-1:index-1)}><ChevronUp size={16}/></button>
    <button title="下一页结果" disabled={!hits.length} onClick={()=>go(index+1)}><ChevronDown size={16}/></button></div>
    <header><small>{stat}</small>{stat.includes('失败')&&<button onClick={()=>again(retry+1)}>重试</button>}
      <div>{[['zh','中文'],['ja','日文']].map(([id,label])=><button key={id} aria-pressed={lang===id} onClick={()=>language(id)}>{label}</button>)}</div>
    </header>
    {query&&<small>匹配 {hits.length} 页</small>}
    <div className="ff-results">{hits.map((h,n)=><button key={h.i} aria-pressed={index===n} onClick={()=>go(n)}><b>第 {h.i+1} 页</b><br/>{h.before}<mark>{h.match}</mark>{h.after}</button>)}</div>
  </section>}
 </>
}




