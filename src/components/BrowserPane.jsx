import React,{useState,useRef} from 'react'
import {Globe,X,Plus,ArrowRight,ExternalLink,RotateCw,ChevronLeft,ChevronRight,Maximize2,Minimize2,House} from 'lucide-react'
import './BrowserPane.css'
const sites=[['中文百科','https://zh.wikipedia.org/wiki/Wikipedia:首页'],['English','https://en.wikipedia.org/wiki/Main_Page'],['日本語','https://ja.wikipedia.org/wiki/メインページ'],['维基词典','https://zh.wiktionary.org/wiki/Wiktionary:首页']]
const blank=id=>({id,urls:[''],pos:0,reload:0})
export default function BrowserPane({close}){
 const [tabs,set]=useState([blank(0)]),[current,choose]=useState(0),[wide,expand]=useState(false),[width,resize]=useState(44)
 const serial=useRef(0),[warning,warn]=useState('')
 const tab=tabs.find(t=>t.id===current),url=tab.urls[tab.pos]
 function patch(obj){set(old=>old.map(t=>t.id===current?{...t,...obj}:t));warn('')}
 function go(value){
  let text=value.trim()
  if(!text)return
  if(!/^https:\/\//i.test(text)){
    if(/^[a-z][\w+.-]*:/i.test(text))return warn('仅支持 HTTPS 网页')
    text=/^[^\s/]+\.[a-z]{2,}(\/|$)/i.test(text)?'https://'+text:'https://zh.wikipedia.org/w/index.php?search='+encodeURIComponent(text)
  }
  try{
   const u=new URL(text)
   if(u.protocol!=='https:'||u.username||u.password)throw Error()
   patch({urls:[...tab.urls.slice(0,tab.pos+1),u.href],pos:tab.pos+1})
  }catch{warn('请输入有效的 HTTPS 网址')}
 }
 function add(){const id=++serial.current;set([...tabs,blank(id)]);choose(id);warn('')}
 function remove(id){
   const rest=tabs.filter(t=>t.id!==id)
   if(!rest.length)return close()
   if(id===current)choose(rest.at(-1).id)
   set(rest);warn('')
 }
 const btn=(Icon,title,fn,disabled=false)=><button type="button" title={title} aria-label={title} onClick={fn} disabled={disabled}><Icon size={16}/></button>
 const links=sites.map(([label,href])=><button key={label} onClick={()=>go(href)}>{label}</button>)
 return <aside className={'webpane'+(wide?' webwide':'')} style={{'--pane':width+'%'}} aria-label="资料浏览器">
  <div className="webdrag" onPointerDown={e=>e.currentTarget.setPointerCapture(e.pointerId)} onPointerMove={e=>{if(!e.currentTarget.hasPointerCapture(e.pointerId))return;const scale=document.documentElement.getBoundingClientRect().width/document.documentElement.offsetWidth||1;resize(Math.max(30,Math.min(68,100-(e.clientX/scale)/(innerWidth/scale)*100)))}}/>
  <div className="webtools"><div className="webtabs">{tabs.map(t=>{
   const link=t.urls[t.pos],name=link?new URL(link).hostname:'新标签页'
   return <div key={t.id} className={t.id===current?'selected':''}><button title={name} onClick={()=>{choose(t.id);warn('')}}><Globe size={15}/><span>{name}</span></button>{btn(X,'关闭标签页',()=>remove(t.id))}</div>
  })}{btn(Plus,'新建标签页',add)}</div></div>
  <form className="webaddress" onSubmit={e=>{e.preventDefault();go(e.currentTarget.elements.address.value)}}>
   {btn(ChevronLeft,'上一个输入的网址',()=>patch({pos:tab.pos-1}),!tab.pos)}
   {btn(ChevronRight,'下一个输入的网址',()=>patch({pos:tab.pos+1}),tab.pos===tab.urls.length-1)}
   {btn(RotateCw,'刷新',()=>patch({reload:tab.reload+1}),!url)}
   <input key={current+':'+tab.pos+url} name="address" defaultValue={url} aria-label="网址或百科关键词" placeholder="输入网址或搜索中文维基百科" onFocus={e=>e.target.select()} autoComplete="off"/>
   <button title="前往"><ArrowRight size={16}/></button>
   {btn(ExternalLink,'用系统浏览器打开输入的网址',()=>window.open(url,'_blank','noopener,noreferrer'),!url)}
   <div className="webactions">{btn(wide?Minimize2:Maximize2,wide?'恢复分栏':'展开浏览器',()=>expand(!wide))}{btn(X,'关闭浏览器',close)}</div>
  </form>
  {warning&&<small>{warning}</small>}
  {url?<div className="weblinks">{links}</div>:<div className="webstart"><Globe size={36} strokeWidth={1.35}/><h2>资料浏览器</h2><p>在笔记旁查阅维基百科和词典</p><div>{links}</div></div>}
  {tabs.map(t=>t.urls[t.pos]&&<iframe hidden={current!==t.id} key={t.id+'-'+t.reload} title="网页内容" src={t.urls[t.pos]} referrerPolicy="no-referrer" sandbox="allow-scripts allow-forms allow-same-origin"/>)}
  {url&&<small>网站限制嵌入时，可用右上角 ↗ 打开输入的网址。</small>}
 </aside>
}
