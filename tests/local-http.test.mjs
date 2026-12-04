import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {request as httpRequest} from 'node:http';
import {createLocalApiServer} from '../scripts/local-http.mjs';
import {MAX_DOCUMENT_REQUEST} from '../shared/documents.js';
import {readApiResponse} from '../shared/api-response.js';

let server,url,calls=0;
before(async()=>{
 server=createLocalApiServer({handler:async request=>{
  calls++;
  if(request.headers.get('x-test-error'))throw Error('Test server failure');
  if(request.headers.get('x-test-stream-error'))return new Response(new ReadableStream({start(controller){controller.error(Error('Broken response stream'))}}));
  const data=await request.json();return new Response(JSON.stringify({ok:true,bytes:data.content.length}),{headers:{'Content-Type':'application/json'}});
 }});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));url='http://127.0.0.1:'+server.address().port;
});
after(()=>new Promise(resolve=>server.close(resolve)));
const post=(path,body,headers={})=>fetch(url+path,{method:'POST',headers:{'Content-Type':'application/json',...headers},body});

test('the local document endpoint accepts the full base64 payload for a 3 MB PDF',async()=>{
 const content='A'.repeat(4*1024*1024),response=await post('/api/documents',JSON.stringify({content}));assert.equal(response.status,200);assert.deepEqual(await readApiResponse(response),{ok:true,bytes:content.length});
});
test('oversized uploads return JSON errors over HTTP, including chunked requests',async()=>{
 const beforeCalls=calls;const response=await post('/api/documents','A'.repeat(MAX_DOCUMENT_REQUEST+1));assert.equal(response.status,413);assert.match(response.headers.get('Content-Type'),/application\/json/);assert.match((await response.json()).error,/too large/);
 const result=await new Promise((resolve,reject)=>{
  const request=httpRequest(url+'/api/documents',{method:'POST',headers:{'Content-Type':'application/json','Transfer-Encoding':'chunked'}},response=>{let body='';response.setEncoding('utf8');response.on('data',chunk=>{body+=chunk});response.on('end',()=>resolve({status:response.statusCode,body}))});request.on('error',reject);request.write('A'.repeat(MAX_DOCUMENT_REQUEST));request.end('AAAA');
 });
 assert.equal(result.status,413);assert.match(JSON.parse(result.body).error,/too large/);assert.equal(calls,beforeCalls);
});
test('ordinary local endpoints retain the smaller request limit and the API remains usable after rejection',async()=>{
 assert.equal((await post('/api/hotel',JSON.stringify({content:'A'.repeat(70000)}))).status,413);
 const response=await post('/api/documents?test=query',JSON.stringify({content:'accepted'}));assert.equal(response.status,200);assert.equal((await response.json()).bytes,8);
});
test('handler and response-stream failures produce JSON before any headers are sent',async()=>{
 for(const header of ['x-test-error','x-test-stream-error']){
  const response=await post('/api/documents',JSON.stringify({content:'test'}),{[header]:'1'});assert.equal(response.status,500);assert.match(response.headers.get('Content-Type'),/application\/json/);assert.match((await response.json()).error,/local API could not complete/);
 }
});
