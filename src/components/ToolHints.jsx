import React,{useEffect,useState,useLayoutEffect,useRef} from 'react'
import {createPortal} from 'react-dom'
export default function ToolHints(){
 const [tip,show]=useState(null),ref=useRef(null)
 useLayoutEffect(()=>{
   if(!tip)return
   const el=ref.current,half=el.offsetWidth/2
   const center=Math.max(half+6,Math.min(document.documentElement.clientWidth-half-6,tip.x))
   el.style.left=center+'px'
   el.style.setProperty('--arrow',(tip.x-center)+'px')
 },[tip])
 useEffect(()=>{
  let timer,current,original
  function clear(){
   clearTimeout(timer)
   if(current&&original&&!current.title)current.title=original
   current=null;show(null)
  }
  function enter(e){
   const b=e.target.closest?.('.editor-shell button,.sticky-format button,.sticky-format select,.sticky-format input')
   if(e.type==='focusin' && !b?.matches(':focus-visible'))return
   if(!b || b===current || !b.title || e.pointerType==='touch')return
   clear();current=b;original=b.title
   if(!b.getAttribute('aria-label'))b.setAttribute('aria-label',original)
   b.removeAttribute('title')
   timer=setTimeout(()=>{
    if(!b.isConnected)return clear()
    const r=b.getBoundingClientRect(),below=r.top<66
    const scale=document.documentElement.getBoundingClientRect().width/document.documentElement.offsetWidth||1
    const x=r.left+r.width/2
    show({text:original,x:x/scale,y:(below?r.bottom+9:r.top-9)/scale,below,arrow:(r.left+r.width/2-x)/scale})
   },360)
  }
  function leave(e){if(current&&(!(e.relatedTarget instanceof Node)||!current.contains(e.relatedTarget)))clear()}
  const entries={pointerover:enter,focusin:enter,pointerout:leave,focusout:leave,pointerdown:clear,keydown:clear,scroll:clear}
  for(const [k,v] of Object.entries(entries))document.addEventListener(k,v,true)
  return ()=>{clear();for(const [k,v] of Object.entries(entries))document.removeEventListener(k,v,true)}
 },[])
 return tip&&createPortal(<div ref={ref} role="tooltip" className={'folio-tip '+(tip.below?'below':'above')} style={{top:tip.y,left:tip.x,'--arrow':tip.arrow+'px'}}>{tip.text}</div>,document.body)
}

