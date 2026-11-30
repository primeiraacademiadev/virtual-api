import {readFileSync,readdirSync,existsSync,statSync} from 'node:fs';
import {resolve,dirname,relative,sep} from 'node:path';
const root=process.cwd(), excluded=new Set(['.git','node_modules','dist','coverage']);
function walk(dir){
 return readdirSync(dir,{withFileTypes:true}).flatMap(entry=>{
  if(excluded.has(entry.name)||entry.isSymbolicLink())return [];
  const path=resolve(dir,entry.name);
  return entry.isDirectory()?walk(path):entry.name.endsWith('.md')?[path]:[];
 });
}
const errors=[];let checked=0;
for(const file of walk(root)){
 let fence=null;
 for(const [index,line] of readFileSync(file,'utf8').split(/\r?\n/).entries()){
  const boundary=/^\s{0,3}(\x60{3,}|~{3,})/.exec(line);
  if(boundary){const marker=boundary[1];if(!fence)fence=marker;else if(marker[0]===fence[0]&&marker.length>=fence.length)fence=null;continue;}
  if(fence)continue;
  for(const match of line.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)){
   const target=match[1];
   if(target.startsWith('#')||/^[a-z][a-z0-9+.-]*:/i.test(target)||target.startsWith('//'))continue;
   try{
    const decoded=decodeURIComponent(target.split(/[?#]/,1)[0]);if(!decoded)continue;
    const path=resolve(dirname(file),decoded),rel=relative(root,path);checked++;
    if(rel==='..'||rel.startsWith('..'+sep)||!existsSync(path)||!(statSync(path).isFile()||statSync(path).isDirectory()))errors.push(relative(root,file)+':'+(index+1)+' -> '+target);
   }catch{errors.push(relative(root,file)+':'+(index+1)+' -> '+target);}
  }
 }
}
if(errors.length){console.error(errors.join('\n'));process.exitCode=1;}
else console.log('Documentation: '+checked+' local inline links verified');
