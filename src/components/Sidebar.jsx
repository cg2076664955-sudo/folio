import React,{useEffect,useRef,useState} from 'react'
import {Globe,PanelLeft,ChevronLeft,ChevronRight,ChevronDown,Search,Plus,Settings,SquarePen,House,LayoutGrid,CloudDownload,FileUp,Folder,MoreHorizontal,Sun,Moon} from 'lucide-react'
import Preferences from './Preferences'
import Study from './Study'
import './Navigation.css'
export function NotabilityLogoIcon({size=21}){return <img src="/folio-jelly-128.png" width={size} height={size} alt=""/>}
const read=(k,d)=>{try{return JSON.parse(localStorage.getItem(k))??d}catch{return d}}
export default function Sidebar(p){
 const {library,activeView,activeNoteId,onGoHome,onGoAllNotes,onSelectFolder,onSelectUnfiled,onOpenNote,onOpenContextMenu,onTriggerLocalPdf,onOpenSyncModal,onCreateBlankNote,onCollapse,onOpenCreateFolder,onToggleTheme,theme}=p
 const [visits,record]=useState(()=>read('folio.visits',[]))
 const [menu,popup]=useState(''),[settings,configure]=useState(false),[filter,search]=useState(''),[folders,expand]=useState(true)
 const [more,showMore]=useState(false)
 const [name,rename]=useState(()=>localStorage.getItem('folio.profile')||'本地用户')
 const [history,track]=useState({items:[],i:-1})
 const root=useRef(null)
 const route=activeNoteId?'note:'+activeNoteId:activeView.type+':'+(activeView.id||'')
 useEffect(()=>{
  track(h=>h.items[h.i]===route?h:{items:[...h.items.slice(0,h.i+1),route],i:h.i+1})
  if(activeNoteId)record(old=>{
   const next=[{id:activeNoteId,time:Date.now()},...old.filter(v=>v.id!==activeNoteId)].slice(0,80)
   localStorage.setItem('folio.visits',JSON.stringify(next));return next
  })
  popup('');search('')
 },[route])
 useEffect(()=>{
  function close(e){if(!root.current?.contains(e.target)||e.key==='Escape'){popup('');search('')}}
  document.addEventListener('pointerdown',close);document.addEventListener('keydown',close)
  return ()=>{document.removeEventListener('pointerdown',close);document.removeEventListener('keydown',close)}
 },[])
 const roots=library.subjects.filter(s=>!library.dividers.some(d=>d.id===s.dividerId))
 const byId=id=>library.notes.find(n=>n.id===id)
 function travel(step){
   const i=history.i+step,[type,id]=history.items[i].split(':')
   track({...history,i})
   if(type==='note'&&byId(id))onOpenNote(byId(id))
   else if(type==='folder'&&library.subjects.some(s=>s.id===id))onSelectFolder(id)
   else if(type==='all')onGoAllNotes()
   else if(type==='unfiled')onSelectUnfiled()
   else onGoHome()
 }
 const recent=visits.map(v=>byId(v.id)).filter(Boolean)
 const ordered=[...recent,...library.notes.filter(n=>!recent.includes(n)).sort((a,b)=>Date.parse(b.updatedAt)-Date.parse(a.updatedAt))]
 const visible=menu==='搜索'&&filter?ordered.filter(n=>n.title.toLowerCase().includes(filter.toLowerCase())):ordered.slice(0,5)
 const menus={
  文件:[['新建笔记',onCreateBlankNote],['新建文件夹',onOpenCreateFolder],['导入 PDF',onTriggerLocalPdf],['OneDrive 导入',onOpenSyncModal]],
  编辑:[['按标题查找',()=>popup('搜索')],['编辑个人信息',()=>popup('个人')],['字体与显示',p.onOpenFontModal]],
  视图:[['主页',onGoHome],['全部笔记',onGoAllNotes],[theme==='dark'?'浅色模式':'深色模式',onToggleTheme]],
  帮助:[['使用说明',()=>popup('说明')],['设置',()=>configure(true)]]
 }
 const icon=(I,title,fn,disabled=false)=><button className="nv-icon" title={title} aria-label={title} disabled={disabled} onClick={fn}><I/></button>
 const toggle=k=>popup(menu===k?'':k)
 const row=(I,label,fn,on)=><button className={'nv-row '+(on?'current':'')} onClick={fn}><I/>{label}</button>
 function folder(s){
  return <div className="nv-item" key={s.id} onContextMenu={e=>onOpenContextMenu(e,'subject',s)}>
   <button className={'nv-row '+(!activeNoteId&&activeView.id===s.id?'current':'')} onClick={()=>onSelectFolder(s.id)}><Folder style={{color:s.color||'inherit'}}/><span>{s.name}</span><small>{library.notes.filter(n=>n.subjectId===s.id).length}</small></button>
   {icon(MoreHorizontal,'管理文件夹',e=>onOpenContextMenu(e,'subject',s))}
  </div>
 }
 return <aside className="nb-sidebar nv" ref={root} onClick={e=>{if(!e.target.closest('.nv-tool,.nv-popup,.nv-user,.nv-brand,.nv-query'))popup('')}}>
  <div className="nv-tool">{icon(PanelLeft,'收起侧栏',onCollapse)}{icon(ChevronLeft,'后退',()=>travel(-1),history.i<=0)}{icon(ChevronRight,'前进',()=>travel(1),history.i+1>=history.items.length)}
    {Object.keys(menus).map(k=><button key={k} aria-expanded={menu===k} onClick={()=>toggle(k)}>{k}</button>)}
  </div>
  {menus[menu]&&<div className="nv-popup" style={{right:menu==='文件'?70:10}}>{menus[menu].map(([k,fn])=><button key={k} onClick={()=>{popup('');fn()}}>{k}</button>)}</div>}
  {menu==='说明'&&<div className="nv-popup">点击放大镜按标题搜索。主页底部可搜索全文。文稿中按 Ctrl + F 查找。点击左下角头像修改昵称。</div>}
  <div className="nv-brand"><button onClick={()=>{popup('');onGoHome()}}><NotabilityLogoIcon size={24}/>Folio</button>
   {icon(Globe,'资料浏览器',p.toggleBrowser)}{icon(CloudDownload,'OneDrive 导入',onOpenSyncModal)}{icon(Search,'按标题搜索',()=>{search('');toggle('搜索')})}
  </div>
  {menu==='搜索'&&<input className="nv-query" autoFocus placeholder="按标题搜索" value={filter} onChange={e=>search(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&visible[0])onOpenNote(visible[0])}}/>}
  <div className="nv-scroll">
   {(menu!=='搜索'||!filter)&&<>
    {row(SquarePen,'新建笔记',onCreateBlankNote)}
    {row(House,'主页',onGoHome,route==='home:')}
    {row(LayoutGrid,'全部笔记',onGoAllNotes,route==='all:')}
    {row(FileUp,'导入文件',onTriggerLocalPdf)}
    <div className="nv-heading"><button onClick={()=>expand(!folders)}>文件夹 {folders?<ChevronDown/>:<ChevronRight/>}</button>{icon(Plus,'新建文件夹',onOpenCreateFolder)}</div>
    {folders&&<>
     {row(Folder,'未归类',onSelectUnfiled,route==='unfiled:')}
     {(more||roots.slice(4).some(s=>activeView.id===s.id)?roots:roots.slice(0,4)).map(folder)}
     {roots.length>4&&!roots.slice(4).some(s=>activeView.id===s.id)&&<button className="nv-row nv-more" onClick={()=>showMore(!more)}>{more?<ChevronDown/>:<MoreHorizontal/>}{more?'收起':'另有 '+(roots.length-4)+' 个文件夹'}</button>}
     {library.dividers.map(d=><div key={d.id} onContextMenu={e=>onOpenContextMenu(e,'divider',d)}>
      {row(d.collapsed?ChevronRight:ChevronDown,d.name,()=>p.onToggleDivider(d))}
      {!d.collapsed&&<div style={{paddingLeft:12}}>{library.subjects.filter(s=>s.dividerId===d.id).map(folder)}</div>}
     </div>)}
    </>}
   </>}
   <div className="nv-heading">{menu==='搜索'&&filter?'搜索结果':'最近'}</div>
   {visible.map(n=><div className="nv-item" key={n.id} onContextMenu={e=>onOpenContextMenu(e,'note',n)}>
    <button className={'nv-row '+(n.id===activeNoteId?'current':'')} title={n.title} onClick={()=>onOpenNote(n)}><span>{n.title}</span></button>
    {icon(MoreHorizontal,'更多操作',e=>onOpenContextMenu(e,'note',n))}
   </div>)}
   {!visible.length&&<small>{filter?'未找到匹配的笔记':'暂无浏览记录'}</small>}
  </div>
  <Study notes={ordered} visits={visits} open={onOpenNote}/>
  <div className="nv-user"><button onClick={()=>toggle('个人')}><i>{Array.from(name)[0]}</i><span>{name}</span></button>
    {icon(theme==='dark'?Sun:Moon,'切换主题',onToggleTheme)}{icon(Settings,'设置',()=>{popup('');configure(true)})}
  </div>
  {menu==='个人'&&<form className="nv-popup nv-profile" onSubmit={e=>{e.preventDefault();const v=e.target.nickname.value.trim();if(v){localStorage.setItem('folio.profile',v);rename(v);popup('')}}}>
   <strong>个人信息</strong><small>本机昵称 · {library.notes.length} 份笔记</small><input autoFocus name="nickname" defaultValue={name} maxLength={26} required/><button>保存</button>
  </form>}
  {settings&&<Preferences {...p} close={()=>configure(false)}/>}
 </aside>
}




