import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
const read=path=>JSON.parse(readFileSync(path,'utf8'));
const root=read('package.json'),version=root.version,lock=read('package-lock.json');
assert.match(version,/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/,'Stable SemVer required');
assert.equal(lock.version,version);assert.equal(lock.packages[''].version,version);
for(const dir of readdirSync('packages',{withFileTypes:true}).filter(x=>x.isDirectory())){
 const path='packages/'+dir.name,pkg=read(path+'/package.json');
 assert.equal(pkg.version,version,path+' version mismatch');
 assert.equal(lock.packages[path].version,version,path+' lockfile mismatch');
}
if(process.argv[2])assert.equal(process.argv[2],'v'+version,'Tag must match workspace versions');
const changelog=readFileSync('CHANGELOG.md','utf8');
assert.ok(changelog.includes('## ['+version+']'),'Missing changelog entry');
console.log(version);
