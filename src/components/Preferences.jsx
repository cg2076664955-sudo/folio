import {Choice} from './RoundMenus'
import React,{useEffect,useRef,useState} from 'react'
import {X,ChevronRight} from 'lucide-react'
import {api} from '../api'

export default function Preferences({close,theme,onToggleTheme,onOpenFontModal,onOpenSyncModal,onTriggerLocalPdf}){
 const ref=useRef(null)
 const [tab,go]=useState('打字')
 const [fonts,setFonts]=useState(['Segoe UI','Microsoft YaHei','Noto Sans SC','Arial','Georgia','Consolas'])
 const [family,setFamily]=useState(localStorage.getItem('typing.family')||'Segoe UI')
 const [size,setSize]=useState(localStorage.getItem('typing.size')||'14')
 useEffect(()=>{
   const el=ref.current
   el.showModal()
   api.getFonts().then(r=>setFonts(f=>[...new Set([...f,...(r.fonts||[])])])).catch(()=>{})
   return ()=>el.close()
 },[])
 const link=(title,action)=><button className="pref-line" onClick={()=>{close();action()}}>{title}<ChevronRight size={17}/></button>
 return <dialog className="preferences" ref={ref} onCancel={close} aria-label="设置" onClick={e=>{if(e.target===ref.current)close()}}>
  <div className="pref-layout">
   <nav>{['偏好设置','打字','连接器','帮助'].map(t=><button key={t} aria-pressed={tab===t} onClick={()=>go(t)}>{t}</button>)}</nav>
   <section><header>{tab}<button className="btn-icon" title="关闭设置" onClick={close}><X size={22}/></button></header>
    {tab==='打字'&&<>
     <h4>默认字体样式</h4>
     <div className="pref-box">
      <div className="pref-line">字体<Choice label="字体" value={family} options={fonts} change={v=>{setFamily(v);localStorage.setItem('typing.family',v)}}/></div>
      <div className="pref-line">大小<Choice label="大小" value={size} options={[12,14,15,18,22,26,32]} change={v=>{setSize(String(v));localStorage.setItem('typing.size',v)}}/></div>
     </div><p>用于此设备上新建的文本框和文档正文。</p>
    </>}
    {tab==='偏好设置'&&<><h4>外观</h4><div className="pref-box">
      <button className="pref-line" onClick={onToggleTheme}>深色模式<span className="pref-switch" data-on={theme==='dark'}/></button>
      {link('界面字体与显示大小',onOpenFontModal)}</div></>}
    {tab==='连接器'&&<><h4>导入笔记</h4><div className="pref-box">{link('OneDrive 导入设置',onOpenSyncModal)}{link('导入本地 PDF',onTriggerLocalPdf)}</div></>}
    {tab==='帮助'&&<><h4>编辑快捷键</h4><div className="pref-box">{[['保存','Ctrl + S'],['撤销','Ctrl + Z'],['粘贴图片','Ctrl + V'],['关闭工具菜单','Esc']].map(([t,k])=><div key={t} className="pref-line">{t}<kbd>{k}</kbd></div>)}</div></>}
   </section>
  </div>
 </dialog>
}
