import assert from 'node:assert/strict';
import {loadHistory,saveHistory} from '../ui/history.js';

let rows=[];
globalThis.indexedDB={open(){
  const request={result:{transaction(_name,mode){
    const tx={objectStore(){return {
      clear(){rows=[]},
      put(value){rows.push(value)},
      getAll(){const result={};queueMicrotask(()=>{result.result=[...rows];result.onsuccess()});return result}
    }}};
    if(mode==='readwrite')queueMicrotask(()=>tx.oncomplete());
    return tx;
  }}};
  queueMicrotask(()=>request.onsuccess());
  return request;
}};

const originalBlob=new Blob(['first original'],{type:'image/jpeg'});
await saveHistory([{id:'new',number:2,created:2,kind:'原图生图',blob:new Blob(['result']),originalBlob},{id:'old',number:1,created:1,kind:'生成',blob:new Blob(['legacy'])}]);
delete rows[1].originalBlob;
const [recent,legacy]=await loadHistory();
assert.equal(await recent.originalBlob.text(),'first original');
assert.equal(legacy.originalBlob,undefined);
console.log('Comparison original persists beside its result; legacy history remains readable.');
