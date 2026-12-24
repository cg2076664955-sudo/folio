import {DatabaseSync} from 'node:sqlite'
import {createCanvas,loadImage} from '@napi-rs/canvas'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import {recognize} from './ocr.mjs'
import fs from 'node:fs/promises'
import path from 'node:path'
import {createRequire} from 'node:module'
const dist=path.dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'))
const root=process.argv[2],db=new DatabaseSync(path.join(root,'fulltext.sqlite'))
db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;
CREATE TABLE IF NOT EXISTS pages(id TEXT,n INTEGER,body TEXT,extra TEXT,pending INTEGER,idx INTEGER,PRIMARY KEY(id,n));
CREATE TABLE IF NOT EXISTS docs(id TEXT PRIMARY KEY,stamp TEXT,version TEXT);
CREATE TABLE IF NOT EXISTS assets(id TEXT,name TEXT,body TEXT,PRIMARY KEY(id,name));`)
const sql=s=>db.prepare(s),run=(s,...a)=>sql(s).run(...a)
const clean=s=>String(s||'').normalize('NFKC').replace(/\s+/g,'')
const wait=ms=>new Promise(r=>setTimeout(r,ms))
const json=async f=>JSON.parse(await fs.readFile(f,'utf8'))
const dir=id=>path.join(root,'notes',id)
const failed=new Set()
let notes=[],ready=false,busy=true,processed=0
process.on('disconnect',()=>process.exit())
process.on('message',({key,q,offset})=>{
 try{
 const hits=[],term=clean(q).toLowerCase(),start=Math.max(0,Number(offset)||0)
 let total=0
 function add(n,i,text,k){
   if(total++<start||hits.length>=50)return
   hits.push({id:n.id,title:n.title,page:i,before:text.slice(Math.max(0,k-24),k),match:text.slice(k,k+term.length),after:text.slice(k+term.length,k+term.length+42)})
 }
 if(term)for(const n of notes){
  const title=clean(n.title),at=title.toLowerCase().indexOf(term)
  if(at>=0)add(n,null,title,at)
  for(const row of sql('SELECT n,body,extra FROM pages WHERE id=? ORDER BY n').iterate(n.id)){
    for(const text of [row.body,row.extra]){
      const k=text.toLowerCase().indexOf(term)
      if(k>=0){add(n,row.n,text,k);break}
    }
  }
 }
 const stats=sql('SELECT count(*) AS pages,count(case when pending=1 then 1 end) AS pending,count(case when pending=2 then 1 end) AS skipped FROM pages').get()
 process.send({key,hits,total,...stats,docs:notes.length,processed,busy,ready,errors:failed.size})
 }catch{process.send({key,error:'全文索引暂不可用'})}
})
async function openPdf(id){
 const data=new Uint8Array(await fs.readFile(path.join(dir(id),'source.pdf')))
 return pdfjs.getDocument({data,cMapUrl:path.join(dist,'cmaps')+path.sep,cMapPacked:true,standardFontDataUrl:path.join(dist,'standard_fonts')+path.sep,verbosity:0,isEvalSupported:false}).promise
}
const insert=sql('INSERT OR REPLACE INTO pages VALUES(?,?,?,?,?,?)')
const getRows=sql('SELECT idx,body,pending FROM pages WHERE id=? ORDER BY n')
const ops=new Set(['paintImageXObject','paintInlineImageXObject','paintImageXObjectRepeat','paintInlineImageXObjectGroup','paintImageMaskXObject'].map(k=>pdfjs.OPS[k]))
async function recognizeImage(image){
 const bytes=image.toBuffer('image/png')
 const parts=[]
 let lastErr=null
 for(const lang of ['zh','ja']){
   try{const text=await recognize(bytes,lang);if(text)parts.push(clean(text))}
   catch(e){lastErr=e}
 }
 if(!parts.length&&lastErr)throw lastErr
 return parts.join(' ')
}
async function index(n){
 const id=n.id,file=path.join(dir(id),'doc.json')
 const stamp=String((await fs.stat(file)).mtimeMs),version=n.hasSourcePdf?String(n.pdfRevision||n.sourceHash||'initial'):'none'
 const prev=sql('SELECT * FROM docs WHERE id=?').get(id)
 if(prev?.stamp===stamp&&prev.version===version)return
 const doc=await json(file),local=doc.pages||[]
 let pdf,rows=[]
 try{
  if(n.hasSourcePdf&&(prev?.version!==version||!prev)){
    pdf=await openPdf(id)
    for(let i=0;i<pdf.numPages;i++){
      let body='',pending=1
      try{
       const p=await pdf.getPage(i+1)
       body=clean((await p.getTextContent()).items.map(x=>x.str).join(''))
       pending=Number(body.length<40||(await p.getOperatorList()).fnArray.some(op=>ops.has(op)))
       p.cleanup()
      }catch{}
      rows.push({body,pending})
      if(i%5===0)await wait(2)
    }
  }
  const existing=getRows.all(id)
  const layout=local.length?[...local]:(rows.length?rows:existing).map((_,i)=>({type:'pdf',pdfPageIndex:i}))
  if(local.length&&rows.length){
    const seen=new Set(local.filter(p=>p.type==='pdf').map(p=>p.pdfPageIndex))
    rows.forEach((_,i)=>{if(!seen.has(i)&&n.pdfRevision!==doc.pdfRevision)layout.push({type:'pdf',pdfPageIndex:i})})
  }
  const output=[]
  for(let i=0;i<layout.length;i++){
   const p=layout[i],texts=[p.docText,p.freeText,...(p.textBoxes||[]).map(t=>t.text),...(p.stickyNotes||[]).map(t=>t.text)]
   for(const img of p.images||[]){
    const name=img.assetFile
    if(!name||path.basename(name)!==name)continue
    let cached=sql('SELECT body FROM assets WHERE id=? AND name=?').get(id,name)
    if(!cached){
      const source=await loadImage(await fs.readFile(path.join(dir(id),'assets',name)))
      const scale=Math.min(2,1900/Math.max(source.width,source.height))
      const c=createCanvas(Math.ceil(source.width*scale),Math.ceil(source.height*scale))
      const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(source,0,0,c.width,c.height)
      cached={body:await recognizeImage(c)}
      run('INSERT OR REPLACE INTO assets VALUES(?,?,?)',id,name,cached.body)
    }
    texts.push(cached.body)
   }
   const base=p.type==='pdf'?(rows.length?rows[p.pdfPageIndex]:existing.find(r=>r.idx===p.pdfPageIndex)):null
   output.push([id,i,base?.body||'',texts.map(clean).join(' '),base?.pending||0,p.type==='pdf'?p.pdfPageIndex:-1])
  }
  db.exec('BEGIN')
  try{
   run('DELETE FROM pages WHERE id=?',id)
   for(const r of output)insert.run(...r)
   run('INSERT OR REPLACE INTO docs VALUES(?,?,?)',id,stamp,version)
   db.exec('COMMIT')
  }catch(e){db.exec('ROLLBACK');throw e}
 }finally{await pdf?.destroy()}
}
async function refresh(){
 notes=(await json(path.join(root,'library.json'))).notes.filter(n=>/^[a-zA-Z0-9_-]+$/.test(n.id))
 const ids=new Set(notes.map(n=>n.id))
 for(const {id} of sql('SELECT id FROM docs').all())if(!ids.has(id))for(const table of ['pages','docs','assets'])run('DELETE FROM '+table+' WHERE id=?',id)
 processed=0
 for(const n of notes){
  try{await index(n);failed.delete(n.id)}catch(e){failed.add(n.id);console.warn(n.id,e.message)}
  processed++
 }
 ready=true
}
async function loop(){
 let last=0,retry=0
 for(;;){
  try{
   if(Date.now()-retry>600000){run("UPDATE pages SET pending=1 WHERE pending=2");retry=Date.now()}if(Date.now()-last>15000){await refresh();last=Date.now()}
   const job=sql('SELECT id FROM pages WHERE pending=1 ORDER BY rowid LIMIT 1').get()
   if(!job){busy=false;await wait(4000);continue}
   busy=true
   const id=job.id
   let pdf
   try{
    pdf=await openPdf(id)
    for(const {n,body,idx} of sql('SELECT n,body,idx FROM pages WHERE pending=1 AND id=? ORDER BY n LIMIT 12').all(id)){
     try{
      const p=await pdf.getPage(idx+1),v=p.getViewport({scale:1}),viewport=p.getViewport({scale:Math.min(3,1900/Math.max(v.width,v.height))})
      const c=createCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height))
      const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height)
      await p.render({canvasContext:ctx,viewport}).promise
      const text=await recognizeImage(c)
      run('UPDATE pages SET body=?,pending=0 WHERE id=? AND n=?',body+' '+text,id,n)
      p.cleanup()
     }catch(e){run('UPDATE pages SET pending=2 WHERE id=? AND n=?',id,n);console.warn(id,n,e.message)}
     await wait(50)
     if(Date.now()-last>15000)break
    }
   }catch{run('UPDATE pages SET pending=2 WHERE id=?',id)}
   finally{await pdf?.destroy()}
  }catch{await wait(5000)}
 }
}
loop()


