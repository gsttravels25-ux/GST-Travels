import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

export const SCANNER_PORT=17891;
export function scannerOrigin(value){
 const url=new URL(value);if(url.origin!==value||url.username||url.password||!(url.protocol==='https:'||url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname)))throw Error('Use an exact HTTPS app origin, or an HTTP localhost origin.');return url.origin;
}
export async function runWindowsScanner(payload){
 if(process.platform!=='win32')throw Error('The scanner helper requires Windows and a WIA scanner driver.');
 const script=await readFile(new URL('./windows-scan.ps1',import.meta.url),'utf8');
 return new Promise((resolve,reject)=>{
  // Only trusted bundled code is passed to PowerShell. Device IDs are JSON on stdin.
  const child=spawn('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,stdio:['pipe','pipe','pipe']});
  let output='',error='',size=0,settled=false;
  const finish=(failure,value)=>{if(settled)return;settled=true;clearTimeout(timer);failure?reject(failure):resolve(value)};
  const timer=setTimeout(()=>{child.kill();finish(Error('The scanner took too long. Check the device before scanning again.'))},120000);
  child.stdout.on('data',chunk=>{size+=chunk.length;if(size>4*1024*1024+16384){child.kill();finish(Error('The scan is too large. Try grayscale or a lower scan resolution.'));return}output+=chunk.toString('utf8')});
  child.stderr.on('data',chunk=>{error+=chunk.toString('utf8').slice(0,2000)});
  child.on('error',()=>finish(Error('Windows PowerShell could not start. Check the scanner helper installation.')));
  child.on('close',code=>{try{const result=JSON.parse(output.trim().replace(/^\uFEFF/,''));if(code!==0||result.error)finish(Error(result.error||'Windows could not scan the document.'));else finish(null,result)}catch{finish(Error(error?'Windows could not access the scanner. Check its WIA driver and Windows Image Acquisition service.':'The scanner returned an invalid response.'))}});
  child.stdin.on('error',()=>{});child.stdin.end(JSON.stringify(payload));
 });
}

export function createScannerHandler({origin,token,runner=runWindowsScanner,port=SCANNER_PORT}){
 const allowed=scannerOrigin(origin);if(!token||token.length<32)throw Error('A scanner pairing code is required.');
 let busy=false;
 return async(request,response)=>{
  const reply=(status,data)=>{response.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});response.end(JSON.stringify(data))};
  if(!['127.0.0.1:'+port,'localhost:'+port].includes(request.headers.host)||request.headers.origin!==allowed){reply(403,{error:'This app origin is not allowed by the scanner helper. Start it with the correct --origin.'});return}
  response.setHeader('Access-Control-Allow-Origin',allowed);response.setHeader('Vary','Origin');
  response.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS');response.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type');
  const path=request.url;
  if(!['/devices','/scan'].includes(path)){reply(404,{error:'Not found.'});return}
  if(request.method==='OPTIONS'){response.writeHead(204);response.end();return}
  const supplied=Buffer.from(request.headers.authorization||''),expected=Buffer.from('Bearer '+token);
  if(supplied.length!==expected.length||!timingSafeEqual(supplied,expected)){reply(401,{error:'The scanner pairing code is incorrect. Copy the code from the helper terminal.'});return}
  if(path==='/devices'&&request.method!=='GET'||path==='/scan'&&request.method!=='POST'){reply(405,{error:'Method not allowed.'});return}
  if(busy){reply(409,{error:'The scanner is busy. Wait for the current request to finish.'});return}
  let claimed=false;
  try{
   let payload={mode:'devices'};
   if(path==='/scan'){
    if(!request.headers['content-type']?.startsWith('application/json')){reply(415,{error:'Send application/json.'});return}
    const chunks=[];let length=0;for await(const chunk of request){length+=chunk.length;if(length>4096){reply(413,{error:'Scanner request too large.'});return}chunks.push(chunk)}
    let data;try{data=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{reply(400,{error:'Invalid scanner request.'});return}
    if(!data||typeof data.deviceId!=='string'||!data.deviceId||data.deviceId.length>1000||!['Color','Grayscale'].includes(data.color)){reply(400,{error:'Select a scanner and color mode.'});return}
    payload={mode:'scan',deviceId:data.deviceId,color:data.color};
   }
   if(busy){reply(409,{error:'The scanner is busy. Wait for the current request to finish.'});return}
   busy=true;claimed=true;reply(200,await runner(payload));
  }catch(error){reply(503,{error:error.message||'The scanner could not complete the request.'})}finally{if(claimed)busy=false}
 };
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 try{
  const args=process.argv.slice(2),index=args.indexOf('--origin');
  const origin=scannerOrigin(index<0?'http://localhost:5173':args[index+1]);
  if(process.platform!=='win32')throw Error('This scanner helper runs on Windows only.');
  const token=randomBytes(24).toString('hex');
  const server=createServer(createScannerHandler({origin,token}));
  server.on('error',error=>{console.error(error.code==='EADDRINUSE'?'The scanner helper is already running on port '+SCANNER_PORT:error.message);process.exitCode=1});
  server.listen(SCANNER_PORT,'127.0.0.1',()=>{console.log('Hotel Surya scanner helper');console.log('Allowed app: '+origin);console.log('Pairing code: '+token);console.log('Keep this terminal open. Paste the code into Documents, then choose Detect scanners.');console.log('Press Ctrl+C to stop the helper.')});
 }catch(error){console.error(error.message);process.exitCode=1}
}
