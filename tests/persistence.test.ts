import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {OperationGate,SnapshotStore,persistenceConfig} from '../packages/engine/src/persistence.ts';
test('snapshot selection, retention, recovery and invalid latest fail closed',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'va-dumps-'));
 try{
 const config=persistenceConfig({PERSISTENCE_MODE:'manual',PERSISTENCE_DIRECTORY:directory,PERSISTENCE_ALLOW_INIT:'true',PERSISTENCE_RETENTION:'2'});
 const declaration={schemaVersion:1,collections:['items']};
 const store=new SnapshotStore(config,declaration,'example');
 const seed={items:[{id:1}],sessions:[]};
 await store.restore(seed);
 const current={items:[{id:2}],sessions:[{token:'private'}]};
 await store.save(()=>current,true);
 assert.equal(await store.dirty(()=>current),false);
 current.items.push({id:3});assert.equal(await store.dirty(()=>current),true);
 await store.save(()=>current,true);assert.equal((await store.list()).length,2);
 const restored=new SnapshotStore(config,declaration,'example');
 assert.deepEqual(await restored.restore(seed),{items:current.items,sessions:[]});
 const latest=(await store.list())[0];await writeFile(join(directory,latest),'{');
 await assert.rejects(()=>new SnapshotStore(config,declaration,'example').restore(seed));
 }finally{await rm(directory,{recursive:true,force:true})}
});
test('capture drains logical operations and blocks new admission only until copy',async()=>{
 const gate=new OperationGate(),events:string[]=[];let release!:()=>void;
 const wait=new Promise<void>(resolve=>{release=resolve});
 const first=gate.run(async()=>{events.push('begin');await wait;events.push('end')});
 const copy=gate.snapshot(()=>{events.push('copy');return events.slice()});
 const next=gate.run(()=>{events.push('next')});
 await Promise.resolve();assert.deepEqual(events,['begin']);release();
 assert.deepEqual(await copy,['begin','end','copy']);await Promise.all([first,next]);assert.deepEqual(events,['begin','end','copy','next']);
});
test('ephemeral default and explicit initialization',async()=>{
 assert.equal(persistenceConfig({}).mode,'ephemeral');
 const directory=await mkdtemp(join(tmpdir(),'va-empty-'));
 try{const store=new SnapshotStore(persistenceConfig({PERSISTENCE_MODE:'manual',PERSISTENCE_DIRECTORY:directory}),{schemaVersion:1,collections:['items']},'example');await assert.rejects(()=>store.restore({items:[]}));}finally{await rm(directory,{recursive:true,force:true})}
});
