import {test,afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {generateImage} from '../ui/provider.js';
const originalFetch=globalThis.fetch;
afterEach(()=>{globalThis.fetch=originalFetch});
const config={baseUrl:'https://provider.example/v1',key:'test-key',model:'image-model',protocol:'chat'};
const children=Array.from({length:5},(_,i)=>'data:image/png;base64,'+Buffer.from('child'+i).toString('base64'));
const layout='data:image/png;base64,bGF5b3V0',transfer='data:image/png;base64,dHJhbnNmZXI=';
test('all five identity photos precede layout and migration in a single chat request',async()=>{
 let calls=0;
 globalThis.fetch=async(url,opts)=>{calls++;const parts=JSON.parse(opts.body).messages[0].content;assert.deepEqual(parts.filter(p=>p.type==='image_url').map(p=>p.image_url.url),[...children,layout,transfer]);assert.match(parts[0].text,/第 1–5 张为同一个孩子的真实身份参考；第 6 张仅为版面风格参考/);assert.match(parts[0].text,/不拼接或平均成新面孔/);assert.match(parts[0].text,/最后一张图片是迁移参考图/);return Response.json({data:[{b64_json:'aGVsbG8='}]})};
 await generateImage(config,children,layout,{transferReference:transfer,transferCategories:['clothing']});assert.equal(calls,1);
});
test('multipart image endpoint receives five identities plus the layout reference',async()=>{
 globalThis.fetch=async(url,opts)=>{if(String(url).startsWith('data:'))return originalFetch(url,opts);assert.match(url,/images\/edits$/);assert.equal(opts.body.getAll('image[]').length,6);assert.match(opts.body.get('prompt'),/第 6 张仅为版面风格参考/);return Response.json({data:[{b64_json:'aGVsbG8='}]})};
 await generateImage({...config,protocol:'edits'},children,layout);
});
test('identity count in prompt follows actual input; overflow fails before a paid request',async()=>{
 globalThis.fetch=async(url,opts)=>{assert.match(JSON.parse(opts.body).messages[0].content[0].text,/第 1–2 张为同一个孩子的真实身份参考；第 3 张仅为版面风格参考/);return Response.json({data:[{b64_json:'aGVsbG8='}]})};
 await generateImage(config,children.slice(0,2),layout);
 globalThis.fetch=()=>{throw Error('must not request')};assert.throws(()=>generateImage(config,[...children,children[0]],layout),/1–5/);
});
