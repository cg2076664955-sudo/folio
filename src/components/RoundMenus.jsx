import React,{useEffect,useLayoutEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {ChevronDown,Check,Clock,ChevronLeft,Pipette} from 'lucide-react'
import {api} from '../api'
import '../styles/menus.css'

function Menu({label,trigger,children,kind='',className='',onOpen}){
 const anchor=useRef(null),panel=useRef(null)
 const [open,setOpen]=useState(false)
 const close=()=>setOpen(false)
 useLayoutEffect(()=>{
  if(!open)return
  const a=anchor.current,p=panel.current
  function position(){
   const scale=document.documentElement.getBoundingClientRect().width/document.documentElement.offsetWidth||1
   const rawA=a.getBoundingClientRect(),rawB=p.getBoundingClientRect()
   const r={left:rawA.left/scale,top:rawA.top/scale,bottom:rawA.bottom/scale,width:rawA.width/scale}
   const b={width:rawB.width/scale,height:rawB.height/scale}
   const vw=innerWidth/scale,vh=innerHeight/scale
   const left=Math.max(8,Math.min(vw-b.width-8,r.left+(kind==='palette'?r.width/2-b.width/2:0)))
   const above=r.bottom+b.height+16>vh&&r.top>vh-r.bottom
   const top=above?r.top-b.height-10:r.bottom+10
   p.style.left=left+'px'
   p.style.top=Math.max(8,Math.min(vh-b.height-8,top))+'px'
   p.style.setProperty('--tip-x',Math.min(b.width-22,Math.max(22,r.left+r.width/2-left))+'px')
   p.dataset.side=above?'up':'down'
  }
  position()
  const observer=new ResizeObserver(position)
  observer.observe(p);observer.observe(a)
  function outside(e){if(!p.contains(e.target)&&!a.contains(e.target))close()}
  function keys(e){
   if(p.querySelector('.fo-panel'))return
   if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();close();a.focus({preventScroll:true})}
   if(['ArrowDown','ArrowUp'].includes(e.key)&&e.target.tagName!=='INPUT'){
    e.preventDefault();e.stopPropagation()
    const list=[...p.querySelectorAll('button:not(:disabled)')]
    const i=list.indexOf(document.activeElement)
    list[(i+(e.key==='ArrowDown'?1:-1)+list.length)%list.length]?.focus()
   }
  }
  document.addEventListener('pointerdown',outside,true);document.addEventListener('focusin',outside,true)
  window.addEventListener('keydown',keys,true);window.addEventListener('resize',position);document.addEventListener('scroll',position,true)
  if(a.matches(':focus-visible'))p.querySelector('button[aria-pressed=true],button,input')?.focus({preventScroll:true})
  return ()=>{observer.disconnect();document.removeEventListener('pointerdown',outside,true);document.removeEventListener('focusin',outside,true);window.removeEventListener('keydown',keys,true);window.removeEventListener('resize',position);document.removeEventListener('scroll',position,true)}
 },[open,kind])
 return <>
  <button type="button" className={'fo-trigger '+className} ref={anchor} aria-label={label} aria-expanded={open} aria-haspopup="dialog" onClick={e=>{e.stopPropagation();if(!open)onOpen?.();setOpen(!open)}}>{trigger}</button>
  {open&&createPortal(<div className={'fo-panel '+kind} role="dialog" aria-label={label} ref={panel} onClick={e=>e.stopPropagation()} onPointerDown={e=>e.stopPropagation()}>
    <div className="fo-content">{children(close)}</div>
  </div>,anchor.current.closest('.fo-panel,dialog')||document.body)}
 </>
}
export function Choice({value,options,label,change,icon}){
 return <Menu label={label} className={icon?'fo-icon':'fo-field'} trigger={icon||<><span>{value}</span><ChevronDown size={15}/></>}>
  {close=>options.map(item=>{
    const [v,name]=Array.isArray(item)?item:[item,item]
    const active=String(v)===String(value)
    return <button type="button" className="fo-option" key={v} aria-pressed={active} onClick={()=>{change(v);close()}}>{name}{active&&<Check size={16}/>}</button>
  })}
 </Menu>
}
const styles=[['大标题',32],['标题1',26],['标题2',21],['标题3',18],['正文',14],['图注',12]]
const sizes=[10,11,12,13,14,15,16,17,18,20,21,22,24,26,28,32,36,40,48,56,64,72]
export function StyleMenu({note,size,patch,onOpen}){
 const [fonts,setFonts]=useState(['Segoe UI','Microsoft YaHei','Arial','Georgia','Consolas'])
 const style=note.styleName||styles.find(s=>s[1]===size)?.[0]||'正文'
 return <Menu label="文字样式" kind="type-panel" className="fo-body" trigger={<>{style==='正文'?'Body':style}<ChevronDown size={15}/></>} onOpen={()=>{onOpen();api.getFonts().then(r=>setFonts(f=>[...new Set([...f,...(r.fonts||[])])])).catch(()=>{})}}>
  {close=><>
   <div className="fo-presets">{styles.map(([name,n])=><button type="button" key={name} aria-pressed={style===name} onClick={()=>{patch({styleName:name,size:n});close()}}>{name}</button>)}</div>
   <div className="fo-fonts"><Choice label="字体" options={fonts} value={note.code?'Consolas':note.family||'默认字体'} change={family=>patch({family,code:false})}/>
   <Choice label="字号" options={sizes} value={size} change={size=>patch({size,styleName:style})}/></div>
  </>}
 </Menu>
}
const colors=['#e24f41','#eea035','#ffec60','#59c562','#2e7548','#5dc3da','#4896fb','#1928cf','#eb32c4','#971cbe','#5c308d','#906739','#000000','#98999b','#dadada','#ffffff']
function Mixer({value,apply,back}){
 const [hex,edit]=useState(value)
 const valid=/^#[0-9a-f]{6}$/i.test(hex)
 const rgb=(valid?hex:value).slice(1).match(/../g).map(c=>parseInt(c,16))
  async function sample(){
  try{const result=await new window.EyeDropper().open();edit(result.sRGBHex)}catch{}
 }
 function adjust(i,v){rgb[i]=Number(v);edit('#'+rgb.map(n=>n.toString(16).padStart(2,'0')).join(''))}
 return <div className="fo-mixer">
  <div className="fo-heading"><button type="button" aria-label="返回色板" onClick={back}><ChevronLeft size={18}/></button>自定义颜色<i style={{background:valid?hex:value}}/></div>
  {rgb.map((c,i)=><label key={i}>{'RGB'[i]}<input type="range" min="0" max="255" value={c} onChange={e=>adjust(i,e.target.value)}/>{c}</label>)}
  <div className="fo-hex">{window.EyeDropper&&<button type="button" aria-label="屏幕取色" onClick={sample}><Pipette size={16}/></button>}<input aria-label="十六进制颜色" value={hex} maxLength={7} onChange={e=>edit(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&valid)apply(hex)}}/><button type="button" disabled={!valid} onClick={()=>apply(hex)}>完成</button></div>
 </div>
}
export function ColorMenu({value,change,wheel=false,onOpen}){
 const [custom,setCustom]=useState(wheel)
 const [recent,remember]=useState([])
 return <Menu label={wheel?'自定义颜色':'文字颜色'} kind="palette" className="fo-color" onOpen={()=>{
  onOpen?.();setCustom(wheel)
  try{remember(JSON.parse(localStorage.getItem('folio.recentInk')||'[]'))}catch{}
 }} trigger={<i className={wheel?'fo-wheel':''} style={wheel?{}:{background:value}}/>}>
 {close=>{
  function apply(c){
   try{localStorage.setItem('folio.recentInk',JSON.stringify([c,...recent.filter(x=>x!==c)].slice(0,7)))}catch{}
   change(c);close()
  }
  const dot=(c,i)=><button type="button" key={i} aria-label={c||'未使用'} disabled={!c} style={{background:c}} onClick={()=>apply(c)}>{c===value&&<Check size={15}/>}</button>
  return custom?<Mixer value={value} apply={apply} back={()=>wheel?close():setCustom(false)}/>:<>
   <div className="fo-heading">颜色<button type="button" className="fo-wheel" aria-label="自定义颜色" onClick={()=>setCustom(true)}/></div>
   <div className="fo-dots recent"><Clock size={24} strokeWidth={1.35}/>{Array.from({length:7},(_,i)=>dot(recent[i],i))}</div>
   <div className="fo-dots">{colors.map(dot)}</div>
  </>
 }}
 </Menu>
}



