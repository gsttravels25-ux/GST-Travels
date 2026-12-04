import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {createServer,request as httpRequest} from 'node:http';
import {createScannerHandler,scannerOrigin} from '../scripts/scanner-service.mjs';
let server,bridge,url,port,run;
const origin='http://localhost:5173',token='test-only-scanner-pairing-code-123456789';
before(async()=>{server=createServer((request,response)=>bridge(request,response));await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));port=server.address().port;url='http://127.0.0.1:'+port;bridge=createScannerHandler({origin,token,port,runner:payload=>run(payload)});});
after(()=>new Promise(resolve=>server.close(resolve)));
function request(path,body,options={}){return fetch(url+path,{method:body===undefined?'GET':'POST',...options,headers:{Origin:origin,Authorization:'Bearer '+token,...(body===undefined?{}:{'Content-Type':'application/json'}),...options.headers},...(body===undefined?{}:{body:JSON.stringify(body)})});}
function rawStatus(host){return new Promise((resolve,reject)=>{const req=httpRequest(url+'/devices',{headers:{Host:host,Origin:origin,Authorization:'Bearer '+token}},response=>{response.resume();resolve(response.statusCode)});req.on('error',reject);req.end()})}

test('scanner helper only accepts exact HTTPS or local development origins',()=>{
 assert.equal(scannerOrigin(origin),origin);assert.equal(scannerOrigin('https://hotel.example'),'https://hotel.example');for(const invalid of ['http://hotel.example','https://hotel.example/path','https://hotel.example/','null'])assert.throws(()=>scannerOrigin(invalid));
});
test('scanner discovery requires both an allowed origin and pairing code',async()=>{
 let calls=0;run=async()=>{calls++;return {devices:[{id:'device-one',name:'Test scanner'}]}};
 assert.equal((await request('/devices',undefined,{headers:{Origin:'https://evil.test'}})).status,403);
 assert.equal(await rawStatus('evil.test:'+port),403);
 assert.equal((await request('/devices',undefined,{headers:{Authorization:'Bearer wrong'}})).status,401);assert.equal(calls,0);
 const response=await request('/devices');assert.equal(response.status,200);assert.equal(response.headers.get('Access-Control-Allow-Origin'),origin);assert.deepEqual((await response.json()).devices,[{id:'device-one',name:'Test scanner'}]);assert.equal(calls,1);
});
test('scanner CORS preflight is restricted to the configured app',async()=>{
 const response=await request('/scan',undefined,{method:'OPTIONS',headers:{Authorization:''}});assert.equal(response.status,204);assert.equal(response.headers.get('Access-Control-Allow-Origin'),origin);assert.match(response.headers.get('Access-Control-Allow-Headers'),/Authorization/);
 assert.equal((await request('/scan',undefined,{method:'OPTIONS',headers:{Origin:'https://evil.test'}})).status,403);
});
test('scanner IDs are passed as data and unsupported commands cannot start hardware',async()=>{
 const calls=[];run=async payload=>{calls.push(payload);return {filename:'scan.jpg',mime:'image/jpeg',base64:'/9j/AA=='}};
 for(const body of [{deviceId:'',color:'Color'},{deviceId:'one',color:'Unknown'},null])assert.equal((await request('/scan',body)).status,400);
 assert.equal((await request('/scan')).status,405);assert.equal((await request('/arbitrary',{})).status,404);assert.equal(calls.length,0);
 const deviceId="device-' ; Write-Output unsafe";assert.equal((await request('/scan',{deviceId,color:'Grayscale'})).status,200);assert.deepEqual(calls,[{mode:'scan',deviceId,color:'Grayscale'}]);
});
test('scanner rejects competing requests and recovers after a device error',async()=>{
 let release,started;const active=new Promise(resolve=>{started=resolve});run=async()=>{started();return await new Promise(resolve=>{release=resolve})};
 const first=request('/scan',{deviceId:'one',color:'Color'});await active;
 assert.equal((await request('/scan',{deviceId:'one',color:'Color'})).status,409);assert.equal((await request('/devices')).status,409);
 release({filename:'scan.jpg',mime:'image/jpeg',base64:'/9j/AA=='});assert.equal((await first).status,200);
 run=async()=>{throw Error('Scanner has no paper.')};assert.equal((await request('/scan',{deviceId:'one',color:'Color'})).status,503);
 run=async()=>({devices:[]});const response=await request('/devices');assert.equal(response.status,200);assert.deepEqual((await response.json()).devices,[]);
});
