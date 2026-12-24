import {StyleMenu,ColorMenu} from './RoundMenus'
import React,{useState,useRef,useLayoutEffect} from 'react'
import {createPortal} from 'react-dom'
import {Bold,Italic,Underline,AlignLeft,AlignCenter,AlignRight,List,Indent,ArrowUpDown,Smile,Link,Trash2,FileCode,Check} from 'lucide-react'

export default function StickyCard({note:n,selected,enabled,palette,zoom:z,select,patch,remove,drag}){
 const [edit,setEdit]=useState(false), [picker,setPicker]=useState('')
 const ref=useRef(null),field=useRef(null),bar=useRef(null)
 const [pos,place]=useState(null)
 useLayoutEffect(()=>{if(!selected||!enabled){setEdit(false);setPicker('')}},[selected,enabled])
 const showing=edit&&selected&&enabled
 useLayoutEffect(()=>{
   if(!showing)return
   function update(){
     const r=ref.current.getBoundingClientRect(),b=bar.current.getBoundingClientRect()
     const scale=document.documentElement.getBoundingClientRect().width/document.documentElement.offsetWidth||1
     const left=Math.max(8,Math.min(innerWidth-b.width-8,r.left-b.width*.48))
     const y=r.top-b.height-8
     place({left:left/scale,top:(y>=55?y:(r.bottom+8+b.height<innerHeight-105?r.bottom+8:Math.max(55,r.top-b.height-8)))/scale,visibility:r.bottom<45||r.top>innerHeight?'hidden':'visible'})
   }
   update();window.addEventListener('resize',update);document.addEventListener('scroll',update,true)
   return ()=>{window.removeEventListener('resize',update);document.removeEventListener('scroll',update,true)}
 },[showing,n.x,n.y,n.h,z,picker])
 const align=n.align||'left',Align={left:AlignLeft,center:AlignCenter,right:AlignRight}[align]
 const toggle=k=>patch({[k]:!n[k]})
 function button(label,Icon,fn,pressed){return <button type="button" title={label} aria-pressed={pressed} onMouseDown={e=>e.preventDefault()} onClick={fn}><Icon size={17}/></button>}
 function insert(text){
   const f=field.current,a=f.selectionStart
   patch({text:(n.text||'').slice(0,a)+text+(n.text||'').slice(f.selectionEnd)})
   setPicker('');requestAnimationFrame(()=>{f.focus();f.setSelectionRange(a+text.length,a+text.length)})
 }
 const size=n.size|| (n.version===2?17:13)
 return <div ref={ref} className={'folio-sticky'+(selected?' chosen':'')} style={{left:n.x*z,top:n.y*z,width:n.w*z,height:n.h*z,background:palette.bg,pointerEvents:enabled?'auto':'none'}}
   onClick={e=>e.stopPropagation()} onPointerDown={e=>{e.stopPropagation();select()}}>
   <textarea ref={field} value={n.text||''} aria-label="便签正文" placeholder="添加文本"
     onKeyDown={e=>{if(e.key==="Escape"&&!e.nativeEvent.isComposing){e.currentTarget.blur();setEdit(false);setPicker("")}}} onFocus={()=>{select();setEdit(true)}} onClick={()=>setEdit(true)}
     onChange={e=>patch({text:e.target.value})}
     style={{fontFamily:n.code?'Consolas,monospace':n.family||'inherit',fontSize:size*z,color:n.ink||'#181c25',fontWeight:n.bold?700:400,fontStyle:n.italic?'italic':'normal',textDecoration:n.underline?'underline':'none',lineHeight:n.leading||1.45,textAlign:align,padding:8*z,paddingLeft:(8+(n.indent||0))*z}}/>
   <div className="sticky-move" title="拖动便签" onPointerDown={e=>{select();drag(e,'move')}}/>
   {selected&&['left','right'].map(side=><div key={side} className={'sticky-grab '+side} title="调整宽度" onPointerDown={e=>drag(e,side)}/>)}
   {selected&&<div className="sticky-grab corner" title="调整大小" onPointerDown={e=>drag(e,'resize')}/>}
   {showing&&createPortal(<div ref={bar} className="sticky-format" style={pos||{visibility:'hidden'}} onPointerDown={e=>e.stopPropagation()} onClick={e=>e.stopPropagation()}>
     <div className="format-row" role="toolbar" aria-label="整张便签格式">
      <ColorMenu value={n.ink||'#181c25'} change={ink=>patch({ink})} onOpen={()=>setPicker('')}/>
      <StyleMenu note={n} size={size} patch={patch} onOpen={()=>setPicker('')}/>
      {button('加粗',Bold,()=>toggle('bold'),!!n.bold)}
      {button('斜体',Italic,()=>toggle('italic'),!!n.italic)}
      {button('下划线',Underline,()=>toggle('underline'),!!n.underline)}
      {button('切换对齐方式',Align,()=>patch({align:{left:'center',center:'right',right:'left'}[align]}))}
      {button('切换行距',ArrowUpDown,()=>patch({leading:n.leading===1.8?1.2:n.leading===1.2?1.45:1.8}))}
      {button('项目符号',List,()=>patch({text:(n.text||'').split('\n').map(l=>(n.text||'').startsWith('• ')?l.replace(/^• /,''):'• '+l).join('\n')}))}
      {button('缩进',Indent,()=>patch({indent:((n.indent||0)+16)%48}))}
      {button('等宽字体',FileCode,()=>toggle('code'),!!n.code)}
      {button('插入表情',Smile,()=>setPicker(picker==='emoji'?'':'emoji'))}
      {button('插入网址',Link,()=>setPicker(picker==='url'?'':'url'))}
      {button('删除便签',Trash2,remove)}
     </div>
     {picker==='emoji'&&<div className="format-row">{['👍','💡','✅','⭐','📌','🙂','❤️'].map(x=><button key={x} onClick={()=>insert(x)}>{x}</button>)}</div>}
     {picker==='url'&&<form className="format-row fo-link" noValidate autoComplete="off" onSubmit={e=>{e.preventDefault();const input=e.currentTarget.elements.address;if(!input.validity.valid){input.setAttribute("aria-invalid","true");input.focus();return}insert(input.value)}}><input type="url" aria-label="网址" onInput={e=>e.target.removeAttribute("aria-invalid")} required name="address" placeholder="https://" autoFocus/><span role="alert">请输入完整网址</span><button title="插入"><Check size={16}/></button></form>}
   </div>,document.body)}
 </div>
}



