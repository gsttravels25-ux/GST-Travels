import http from 'node:http';
import {createLocalHandler} from './local-handler.mjs';
import {json,HttpError} from '../shared/http.js';
import {MAX_DOCUMENT_REQUEST} from '../shared/documents.js';

function readBody(request,max){
 if(Number(request.headers['content-length']||0)>max){request.resume();return Promise.reject(new HttpError('The upload request is too large. Documents support a final PDF up to 3 MB.',413))}
 return new Promise((resolve,reject)=>{
  let chunks=[],length=0,settled=false;
  request.on('data',chunk=>{
   // Keep draining after a limit error so the HTTP error response can be delivered.
   if(settled)return;length+=chunk.length;
   if(length>max){settled=true;chunks=[];reject(new HttpError('The upload request is too large. Documents support a final PDF up to 3 MB.',413));return}
   chunks.push(chunk);
  });
  request.once('end',()=>{if(!settled){settled=true;resolve(Buffer.concat(chunks))}});
  request.once('error',error=>{if(!settled){settled=true;reject(error)}});
  request.once('aborted',()=>{if(!settled){settled=true;reject(new HttpError('The upload was interrupted. Retry with the document form still open.',400))}});
 });
}

export function createLocalApiServer({handler=createLocalHandler()}={}){
 return http.createServer(async(request,response)=>{
  try{
   const url=new URL(request.url,'http://127.0.0.1:8788');
   const body=await readBody(request,url.pathname==='/api/documents'?MAX_DOCUMENT_REQUEST:65536);
   const webRequest=new Request(url,{method:request.method,headers:request.headers,...(['GET','HEAD'].includes(request.method)?{}:{body})});
   const result=await handler(webRequest,{ip:request.socket.remoteAddress});
   // Read before sending headers so a failed response stream produces a JSON error.
   const bytes=Buffer.from(await result.arrayBuffer()),headers=Object.fromEntries(result.headers);
   delete headers['transfer-encoding'];headers['content-length']=String(bytes.length);
   response.writeHead(result.status,headers);response.end(bytes);
  }catch(error){
   if(response.destroyed)return;
   const result=json({error:error instanceof HttpError?error.message:'The local API could not complete the request. Restart npm run dev and retry.'},error instanceof HttpError?error.status:500);
   response.writeHead(result.status,Object.fromEntries(result.headers));response.end(await result.text());
  }
 });
}
