import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizePreferences,createPreferenceStore,saveInDirectory,saveWithPicker,writeImageFile,TONES,synthesizeTone} from '../ui/workbench-preferences.js';

const image=new Blob(['image bytes'],{type:'image/png'});
function fileHandle(name='image.png',fail=false){const events=[];return {name,events,async createWritable(){events.push('open');return {async write(blob){events.push(await blob.text());if(fail)throw new Error('disk full')},async close(){events.push('close')},async abort(){events.push('abort')}}}}}

test('saved preferences validate obsolete values and keep valid zero volume',()=>{
  assert.deepEqual(normalizePreferences({tone:'gone',volume:9,downloadMode:'bad'}),{tone:'glass',volume:1,downloadMode:'browser'});
  assert.equal(normalizePreferences({tone:'custom',volume:0,downloadMode:'folder'}).volume,0);
  assert.equal(normalizePreferences({volume:NaN}).volume,.55);
});
test('directory download renews permission before fetching or writing and avoids an existing file',async()=>{
  const events=[],handle=fileHandle(),directory={
    async queryPermission(o){assert.equal(o.mode,'readwrite');events.push('query');return 'prompt'},
    async requestPermission(){events.push('grant');return 'granted'},
    async getFileHandle(name,options){events.push([name,options?.create||false]);if(name==='photo.png')return {};if(!options)throw Object.assign(new Error(),{name:'NotFoundError'});return handle}
  };
  const name=await saveInDirectory(directory,'photo.png',async()=>{events.push('fetch');return image});
  assert.equal(name,'photo_1.png');assert.deepEqual(events.slice(0,3),['query','grant','fetch']);
  assert.deepEqual(handle.events,['open','image bytes','close']);
  assert.equal(events.some(x=>Array.isArray(x)&&x[0]==='photo.png'&&x[1]),false);
});
test('denied folder access never fetches an image or creates a file',async()=>{
  const directory={async queryPermission(){return 'denied'},async requestPermission(){return 'denied'},async getFileHandle(){assert.fail('must not touch disk')}};
  await assert.rejects(saveInDirectory(directory,'image.png',()=>assert.fail('must not fetch')),/写入权限/);
});
test('save-as opens picker before image retrieval and reports success only after close',async()=>{
  const events=[],handle=fileHandle('chosen.webp');
  const filename=await saveWithPicker(async options=>{events.push('picker');assert.equal(options.suggestedName,'image.webp');assert.deepEqual(options.types[0].accept,{'image/webp':['.webp']});return handle},'image.webp',async()=>{events.push('fetch');return image});
  assert.equal(filename,'chosen.webp');assert.deepEqual(events,['picker','fetch']);assert.equal(handle.events.at(-1),'close');
});
test('cancelled native picker never retrieves or writes a result',async()=>{
  await assert.rejects(saveWithPicker(async()=>{throw Object.assign(new Error(),{name:'AbortError'})},'image.png',()=>assert.fail('fetch after cancellation')),error=>error.name==='AbortError');
});
test('failed file writes abort rather than claim successful save; empty images are rejected',async()=>{
  const handle=fileHandle('x',true);await assert.rejects(writeImageFile(handle,image),/disk full/);assert.deepEqual(handle.events,['open','image bytes','abort']);
  await assert.rejects(writeImageFile(fileHandle(),new Blob()),/为空/);
});
test('five built-in tones schedule bounded audio and honor volume',()=>{
  for(const tone of TONES){const volumes=[],frequencies=[];const context={currentTime:2,destination:{},createOscillator(){return {frequency:{set value(x){frequencies.push(x)}},connect(){},start(){},stop(){}}},createGain(){return {gain:{setValueAtTime(){},linearRampToValueAtTime(value){volumes.push(value)},exponentialRampToValueAtTime(){}},connect(){}}}};
    synthesizeTone(context,tone.id,0);assert.equal(frequencies.length,tone.notes.length);assert.ok(volumes.every(x=>x===0));
  }assert.equal(TONES.length,5);
});
test('custom audio blobs and directory handles round-trip through their own local store',async()=>{
  const values=new Map();
  const idb={open(name){assert.equal(name,'portrait-preferences');const request={result:{transaction(_store,mode){const tx={objectStore(){return {get(key){const r={};queueMicrotask(()=>{r.result=values.get(key);r.onsuccess()});return r},put(value,key){values.set(key,value)}}}};if(mode==='readwrite')queueMicrotask(()=>tx.oncomplete());return tx}}};queueMicrotask(()=>request.onsuccess());return request}};
  const store=createPreferenceStore(idb),sound={name:'ding.wav',blob:new Blob(['wav'])},directory={name:'成片'};
  await store.set('customSound',sound);await store.set('directory',directory);
  assert.equal(await (await store.get('customSound')).blob.text(),'wav');assert.equal(await store.get('directory'),directory);
});
