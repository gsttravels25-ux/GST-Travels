import {json,readJSON,HttpError} from '../shared/http.js';
import {verifyPassword,makeSession,parseSession,cookieName,sessionCookie,readCookie,loginKey} from './security.mjs';
import {MAX_DOCUMENT_REQUEST} from '../shared/documents.js';
const requiredSettings=['APP_ORIGIN','WORKER_API_URL','WORKER_API_SECRET','SESSION_SECRET','ADMIN_USERNAME','ADMIN_PASSWORD_HASH'];
export function readSettings(env){
 const missing=requiredSettings.filter(key=>typeof env[key]!=='string'||!env[key].trim());
 if(missing.length)throw new HttpError('Server setup is incomplete. Missing Netlify environment variables: '+missing.join(', ')+'. Add them for this deploy context with Functions scope, then redeploy.',503);
 const s=Object.fromEntries(requiredSettings.map(key=>[key,env[key]]));
s.APP_ORIGIN=s.APP_ORIGIN.replace(/\/$/,'');s.WORKER_API_URL=s.WORKER_API_URL.replace(/\/$/,'');const origin=new URL(s.APP_ORIGIN);const worker=new URL(s.WORKER_API_URL);if(origin.origin!==s.APP_ORIGIN||worker.origin!==s.WORKER_API_URL)throw new HttpError('Use only the origin, without paths, for APP_ORIGIN and WORKER_API_URL.',503);const localOrigin=['localhost','127.0.0.1'].includes(origin.hostname);const localWorker=['localhost','127.0.0.1'].includes(worker.hostname);if((origin.protocol!=='https:'&&!localOrigin)||(worker.protocol!=='https:'&&!localWorker)||(!localOrigin&&localWorker)||s.SESSION_SECRET.length<32||s.WORKER_API_SECRET.length<32||!/^scrypt:[0-9a-f]{32}:[0-9a-f]{128}$/.test(s.ADMIN_PASSWORD_HASH))throw new HttpError('Server security configuration is invalid.',503);return s;}
export function createHandler({env=process.env,fetcher=fetch}={}){return async function handler(request,context={}){try{
 const s=readSettings(env);const url=new URL(request.url),path=url.pathname;
 if(!['GET','POST'].includes(request.method))return json({error:'Method not allowed.'},405,{'Allow':'GET, POST'});
 const documentPath=path==='/api/documents'||/^\/api\/documents\/[0-9a-f-]{36}\/file$/i.test(path);
 if(!documentPath&&!['/api/session','/api/login','/api/logout','/api/hotel','/api/channel-manager'].includes(path))return json({error:'Not found.'},404);
 if(request.method==='POST'&&request.headers.get('origin')!==s.APP_ORIGIN)return json({error:'Request origin does not match APP_ORIGIN.'},403);
 async function worker(route,body,raw=false){let response;try{response=await fetcher(s.WORKER_API_URL+route,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+s.WORKER_API_SECRET,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(route.startsWith('/documents')?30000:12000),redirect:'error'});}catch{throw new HttpError('Cannot reach the Cloudflare Worker. Check WORKER_API_URL and deployment.',502);}if(response.ok&&raw)return response;let result;try{result=await response.json();}catch{throw new HttpError('Cloudflare returned an invalid response.',502);}if(!response.ok){if(response.status===401)throw new HttpError('The Worker secret does not match Netlify. Check configuration.',503);throw new HttpError(result.error||'Worker request failed.',response.status);}return result;}
 if(path==='/api/login'){
  if(request.method!=='POST')return json({error:'Use POST.'},405);
  const body=await readJSON(request,4096);
  await worker('/internal/login-attempt',{key:loginKey(context.ip,s)});
  const passwordOK=await verifyPassword(body.password,s.ADMIN_PASSWORD_HASH);
  if(body.username!==s.ADMIN_USERNAME||!passwordOK)return json({error:'Incorrect username or password.'},401);
  const session=makeSession(s);await worker('/internal/session-create',session.payload);
  return json({authenticated:true,username:s.ADMIN_USERNAME},200,{'Set-Cookie':sessionCookie(session.token,s)});
 }
 const session=parseSession(readCookie(request,cookieName(s)),s);
 if(path==='/api/logout'){
  if(request.method!=='POST')return json({error:'Use POST.'},405);
  if(session)await worker('/internal/session-delete',{id:session.id});
  return json({ok:true},200,{'Set-Cookie':sessionCookie('',s,true)});
 }
 if(!session)return json({error:'Please sign in.',authenticated:false},401);
 const valid=await worker('/internal/session-check',{id:session.id});if(!valid.valid)return json({error:'Your session has expired. Please sign in.',authenticated:false},401,{'Set-Cookie':sessionCookie('',s,true)});
 if(path==='/api/session'&&request.method==='GET')return json({authenticated:true,username:s.ADMIN_USERNAME});
 if(documentPath){
  if(request.method==='POST'&&path!=='/api/documents')return json({error:'Use GET to download a document.'},405);
  const route=path.slice(4)+(request.method==='GET'?url.search:'');
  if(path.endsWith('/file'))return await worker(route,undefined,true);
  return json(await worker(route,request.method==='POST'?await readJSON(request,MAX_DOCUMENT_REQUEST):undefined));
 }
 if(path==='/api/hotel')return json(await worker('/hotel',request.method==='POST'?await readJSON(request):undefined));
 if(path==='/api/channel-manager')return json(await worker('/channel-manager'+(request.method==='GET'?url.search:''),request.method==='POST'?await readJSON(request):undefined));
 return json({error:'Not found.'},404);
 }catch(e){return json({error:e instanceof HttpError?e.message:'Request could not be completed.'},e instanceof HttpError?e.status:500);}};}
