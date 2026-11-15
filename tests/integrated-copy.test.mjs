import {test,afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {generateImage} from '../ui/provider.js';
const realFetch=globalThis.fetch;
afterEach(()=>{globalThis.fetch=realFetch});
test('one image request creates photography, copy and layout together without a text-model call',async()=>{
 const calls=[];
 globalThis.fetch=async(url,options)=>{calls.push(url);const body=JSON.parse(options.body);assert.equal(body.model,'image-model');const prompt=body.messages[0].content[0].text;assert.match(prompt,/在本次生图中同时自动创作/);assert.match(prompt,/中文主标题/);assert.match(prompt,/短副标题/);assert.match(prompt,/不遮挡人物/);assert.match(prompt,/不要推测具体姓名、年龄数字、日期/);return Response.json({data:[{b64_json:'aGVsbG8='}]})};
 assert.equal(await generateImage({baseUrl:'https://provider.example/v1',key:'test-secret',model:'image-model',protocol:'chat'},['data:image/png;base64,aGVsbG8='],'data:image/png;base64,aGVsbG8='),'data:image/png;base64,aGVsbG8=');
 assert.deepEqual(calls,['https://provider.example/v1/chat/completions']);
});
test('single generation entry preserves existing post-generation copy editing',()=>{
 const html=readFileSync(new URL('../ui/index.html',import.meta.url),'utf8');
 const app=readFileSync(new URL('../ui/app.js',import.meta.url),'utf8');
 assert.doesNotMatch(html,/id="(?:openCopy|copyWriter|textModel|textProtocol)"/);
 assert.doesNotMatch(app,/generateCopy|copyController/);
 assert.match(html,/id="copyDesignButton"/);
 assert.match(html,/id="designHeadline"/);
 assert.match(app,/buildCopyInstruction\(values\)/);
});
