import {spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {createInterface} from 'node:readline'
let worker,idle
function start(){
 const proc=spawn('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',fileURLToPath(new URL('./recognize.ps1',import.meta.url))],{windowsHide:true})
 const lines=createInterface({input:proc.stdout})
 proc.stderr.resume()
 proc.stdin.on('error',()=>{})
 function stop(){if(worker?.proc===proc)worker=null;lines.close()}
 proc.once('exit',stop);proc.once('error',stop)
 return {proc,lines}
}
export function recognize(bytes,lang){
 clearTimeout(idle)
 const {proc,lines}=worker ||= start()
 return new Promise((resolve,reject)=>{
   const timeout=setTimeout(()=>{proc.kill();finish()},30000)
   function finish(line=''){
     clearTimeout(timeout);lines.off('line',finish);lines.off('close',finish)
     idle=setTimeout(()=>proc.stdin.end(),90000)
     if(line.startsWith('OK '))resolve(Buffer.from(line.slice(3),'base64').toString())
     else reject(Error(line||'OCR unavailable'))
   }
   lines.once('line',finish);lines.once('close',finish)
   proc.stdin.write(lang+' '+bytes.toString('base64')+'\n')
 })
}
