import React,{useMemo,useState} from 'react'
import {Sparkles,Check,ArrowUpRight,ChevronDown,ChevronUp} from 'lucide-react'

// Rank related notes by TF-IDF similarity to the recent reading history.
function rank(notes,visits){
 const df=new Map()
 const vectors=notes.map(n=>{
  const words=n.title.toLowerCase().match(/[a-z]+|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu)||[]
  const tokens=[...words,...words.slice(1).map((w,i)=>words[i]+w)]
  const v=new Map()
  for(const t of tokens)v.set(t,(v.get(t)||0)+1)
  for(const t of v.keys())df.set(t,(df.get(t)||0)+1)
  return v
 })
 for(const v of vectors){
  let norm=0
  for(const [t,c] of v){const x=c*Math.log(1+notes.length/df.get(t));norm+=x*x;v.set(t,x)}
  for(const [t,x] of v)v.set(t,x/Math.sqrt(norm))
 }
 const history=visits.map(v=>notes.findIndex(n=>n.id===v.id)).filter(i=>i>=0).slice(0,5)
 if(!history.length)history.push(0)
 const related=notes.slice(1).map((note,i)=>{
  let score=0
  history.forEach((j,k)=>{
   if(i+1===j)return
   let similarity=note.subjectId&&notes[j].subjectId===note.subjectId?.35:0
   for(const [t,c] of vectors[i+1])similarity+=c*(vectors[j].get(t)||0)
   score+=similarity/(1+k)
  })
  return {note,score}
 }).sort((a,b)=>b.score-a.score)
 const review=visits.slice(1).reverse().map(v=>notes.find(n=>n.id===v.id)).find(Boolean)||notes.find(n=>n.starred&&n!==notes[0])
 const next=related.find(r=>r.note!==review)||related[0]
 const picks=[[notes[0],'回忆三个要点'],[next?.note,next?.score>0?'对照阅读':'快速浏览'],[review||related.find(r=>r!==next)?.note,'合上笔记自测']]
 return picks.filter(([n],i)=>n&&picks.findIndex(([m])=>m===n)===i)
}
export default function Study({notes,visits,open}){
 const key='folio.study.'+new Date().toLocaleDateString()
 const [done,save]=useState(()=>{try{return JSON.parse(localStorage.getItem(key)||'[]')}catch{return []}})
 const [fold,set]=useState(()=>localStorage.getItem('folio.fold')==='1')
  const tasks=useMemo(()=>{
  const ranked=rank(notes,visits)
  if(!done.length)return ranked
  try{
   const saved=JSON.parse(localStorage.getItem(key+'.plan')||'[]')
   const frozen=saved.map(([id,action])=>[notes.find(n=>n.id===id),action]).filter(([n])=>n)
   return [...frozen,...ranked.filter(([n])=>!frozen.some(([m])=>n.id===m.id))].slice(0,3)
  }catch{return ranked}
 },[notes,visits,done,key])
 const count=tasks.filter(([n])=>done.includes(n.id)).length
 return <section className="nv-study">
  <button className="nv-study-title" title="根据最近浏览、标题相似度和文件夹在本机推荐" onClick={()=>{localStorage.setItem('folio.fold',fold?'0':'1');set(!fold)}}>
   <Sparkles/>今日学习建议<small>{count}/{tasks.length}</small>{fold?<ChevronUp/>:<ChevronDown/>}
  </button>
  {!fold&&<><div className="nv-track"><div style={{width:100*count/(tasks.length||1)+'%'}}/></div>
  {!tasks.length&&<small>添加笔记后生成复习建议</small>}
  {tasks.map(([n,action])=><div className="nv-task" key={n.id}>
   <button aria-label={action+'完成状态'} aria-pressed={done.includes(n.id)} onClick={()=>{
    const list=done.includes(n.id)?done.filter(id=>id!==n.id):[...done,n.id]
    localStorage.setItem(key+'.plan',JSON.stringify(tasks.map(([n,a])=>[n.id,a])));save(list);localStorage.setItem(key,JSON.stringify(list))
   }}>{done.includes(n.id)&&<Check/>}</button>
   <button title={n.title} onClick={()=>open(n)}><span>{action} · {n.title}</span><ArrowUpRight/></button>
  </div>)}</>}
 </section>
}


