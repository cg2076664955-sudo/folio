import React,{useEffect,useRef,useState} from 'react'
import {Search,X,ChevronRight,ChevronLeft} from 'lucide-react'
import {apiUrl} from '../api'
import './LibrarySearch.css'
export default function LibrarySearch({library,onOpenNote}){
 const [q,type]=useState(''),[open,show]=useState(false),[result,set]=useState(null),[offset,move]=useState(0)
 const [overContent,setOverContent]=useState(false)
 const barRef=useRef(null)
 useEffect(()=>{
  const bar=barRef.current
  const root=bar?.closest('.home-view')
  const scroller=root?.querySelector('.home-scroll')
  if(!bar||!scroller)return
  let raf=0
  function check(){
   raf=0
   const b=bar.getBoundingClientRect()
   const blocks=scroller.querySelectorAll('.home-sync-banner,.home-status-bar,.recent-line,.home-template-card,.home-quick-chip,.home-section-title,.day-rule,.home-date-row')
   let hit=false
   for(const el of blocks){
    const r=el.getBoundingClientRect()
    if(r.bottom>b.top+4&&r.top<b.bottom-4&&r.right>b.left+6&&r.left<b.right-6){hit=true;break}
   }
   setOverContent(hit)
  }
  function schedule(){if(!raf)raf=requestAnimationFrame(check)}
  check()
  scroller.addEventListener('scroll',schedule,{passive:true})
  window.addEventListener('resize',schedule)
  const observer=new ResizeObserver(schedule)
  observer.observe(scroller)
  return ()=>{if(raf)cancelAnimationFrame(raf);scroller.removeEventListener('scroll',schedule);window.removeEventListener('resize',schedule);observer.disconnect()}
 },[library.notes.length])
 useEffect(()=>{
  if(!open)return
  const ac=new AbortController()
  let timer
  async function search(){
   try{
    const r=await fetch(apiUrl('/api/fulltext'),{method:'POST',headers:{'X-Folio-Search':'1','Content-Type':'application/json'},body:JSON.stringify({q,offset}),signal:ac.signal})
    const data=await r.json()
    if(!ac.signal.aborted)set(data)
   }catch{if(!ac.signal.aborted)set({error:'暂时无法连接索引服务'})}
   if(!ac.signal.aborted)timer=setTimeout(search,6000)
  }
  timer=setTimeout(search,200)
  return ()=>{clearTimeout(timer);ac.abort()}
 },[open,q,offset])
 function choose(hit){
  const note=library.notes.find(n=>n.id===hit.id)
  if(note)onOpenNote({...note,searchPage:hit.page, searchHit:{...hit, query:q.trim()}})
 }
 const hits=result?.hits||[]
 return <div onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))show(false)}} onKeyDown={e=>{if(e.key==='Escape')show(false)}}>
  {open&&<section className="library-search" tabIndex={-1} onMouseDown={e=>e.preventDefault()}>
   <header><strong>{q.trim()?'全文搜索 · '+(result?.total??'…')+' 条结果':'搜索全部笔记'}</strong>
    <button aria-label="关闭搜索" onClick={()=>show(false)}><X size={17}/></button></header>
   <small>{!result?'正在查找…':result.error||('已检查 '+result.processed+' / '+result.docs+' 份文稿 · 已收录 '+result.pages+' 页'+(result.pending?' · 待识别 '+result.pending+' 页':'')+(result.errors||result.skipped?' · '+result.errors+' 份文稿、'+result.skipped+' 页待重试':''))}</small>
   <div className="ls-list">
    {hits.map(h=><button key={h.id+':'+h.page} onClick={()=>choose(h)}>
      <span><b>{h.title}</b><em>{h.page==null?'标题':'第 '+(h.page+1)+' 页'}</em></span>
      <div>{h.before}<mark>{h.match}</mark>{h.after}</div>
    </button>)}
    {q.trim()&&result?.total===0&&<p>{result.pending||!result.ready?'已收录内容中暂未找到，后台仍在识别。':'未找到匹配的内容。'}</p>}
   </div>
   {(offset>0||result?.total>50)&&<header><button disabled={!offset} onClick={()=>move(offset-50)}><ChevronLeft size={18}/></button>{offset+1} – {offset+hits.length}<button disabled={offset+50>=(result?.total||0)} onClick={()=>move(offset+50)}><ChevronRight size={18}/></button></header>}
  </section>}
  <form ref={barRef} className="local-find" data-over-content={overContent?'true':'false'} data-active={open||Boolean(q)?'true':'false'} onSubmit={e=>{e.preventDefault();if(open&&hits.length)choose(hits[0]);else show(true)}}>
   <Search size={20}/><input type="search" autoComplete="off" aria-label="搜索全部笔记" placeholder="搜索全部笔记、PDF 和截图" value={q} maxLength={200} onFocus={()=>show(true)} onClick={()=>show(true)} onChange={e=>{type(e.target.value);set(null);move(0);show(true)}}/>
   <button aria-label="打开第一条结果" disabled={!q.trim()}><ChevronRight size={20}/></button>
  </form>
 </div>
}

