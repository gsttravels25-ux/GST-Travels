import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readApiResponse} from '../shared/api-response.js';

test('empty and invalid successful responses cannot be mistaken for a confirmed upload',async()=>{
 for(const body of ['','   ','<html>Proxy error</html>','{"ok":','null','[]','"ok"']){
  await assert.rejects(readApiResponse(new Response(body),'save the PDF'),error=>{assert.match(error.message,/HTTP 200/);assert.match(error.message,/could not be confirmed/);assert.doesNotMatch(error.message,/Unexpected end|Unexpected token|<html>/);return true});
 }
});
test('empty or HTML server failures show their HTTP status instead of a JSON parser error',async()=>{
 for(const status of [500,502,503,504])for(const body of ['','<html>Internal server error</html>'])await assert.rejects(readApiResponse(new Response(body,{status}),'save the PDF'),new RegExp(`document service.*HTTP ${status}`));
});
test('structured application errors remain actionable and plaintext upload rejections report the limit',async()=>{
 await assert.rejects(readApiResponse(new Response(JSON.stringify({error:'Apply the document migration first.'}),{status:503}),'save the PDF'),/Apply the document migration first/);
 await assert.rejects(readApiResponse(new Response('Request too large',{status:413}),'save the PDF'),/too large.*HTTP 413/);
 for(const status of [401,403,404])await assert.rejects(readApiResponse(new Response('',{status})),new RegExp(`HTTP ${status}`));
});
test('truncated response streams report an interrupted upload response',async()=>{
 const response=new Response(new ReadableStream({start(controller){controller.error(Error('connection interrupted'))}}));
 await assert.rejects(readApiResponse(response,'save the PDF'),/response was interrupted.*save the PDF/);
});
test('a complete successful upload response is returned without changing its confirmation ID',async()=>{
 const data={ok:true,document:{id:crypto.randomUUID()}};assert.deepEqual(await readApiResponse(new Response(JSON.stringify(data)),'save the PDF'),data);
});
