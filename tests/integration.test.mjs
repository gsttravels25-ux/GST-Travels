import {test,before,after} from 'node:test';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {Miniflare} from 'miniflare';
import {createHandler} from '../server/handler.mjs';
import {hashPassword,makeSession,parseSession,sessionCookie} from '../server/security.mjs';
import {rooms,nights} from '../shared/hotel.js';
import {handleDocuments} from '../worker/documents.js';
import {PDFDocument} from 'pdf-lib';
import {mergeDocuments} from '../shared/document-pdf.js';
import {createLocalApiServer} from '../scripts/local-http.mjs';
let mf,db,settings,handler;
const secret='test-only-worker-secret-'.repeat(3);const password='TestOnlyPassword!2026';
const base={guest:'Test guest',phone:'',room:'G01',checkIn:'2027-01-01',checkOut:'2027-01-03',guests:2,source:'Walk-in',reference:'',status:'Confirmed',total:2400,paid:400,notes:''};
async function worker(path,body){return mf.dispatchFetch('https://worker.test'+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+secret,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});}
async function post(b){return worker('/hotel',{action:'booking',booking:b});}
const legacyId='11111111-1111-4111-8111-111111111111';
before(async()=>{mf=new Miniflare({modules:true,modulesRules:[{type:'ESModule',include:['**/*.js'],fallthrough:true}],scriptPath:fileURLToPath(new URL('../worker/index.js',import.meta.url)),modulesRoot:fileURLToPath(new URL('..',import.meta.url)),compatibilityDate:'2026-08-01',bindings:{WORKER_API_SECRET:secret},d1Databases:['DB','EMPTY'],r2Buckets:['DOCUMENTS']});db=await mf.getD1Database('DB');
 const migrations=new URL('../worker/migrations/',import.meta.url);
 for(const name of (await readdir(migrations)).filter(n=>n.endsWith('.sql')).sort()){
  const sql=await readFile(new URL(name,migrations),'utf8');
  for(const stmt of sql.split(/;\s*(?=CREATE|INSERT|$)/).map(s=>s.trim()).filter(Boolean))await db.prepare(stmt).run();
  if(name==='0001_initial.sql')await db.prepare('INSERT INTO bookings(id,data,updated) VALUES(?,?,?)').bind(legacyId,JSON.stringify({...base,id:legacyId,room:'301',guest:'Legacy guest',status:'Checked out'}),'2026-01-01T10:00:00.000Z').run();
 }
 settings={APP_ORIGIN:'https://hotel.test',WORKER_API_URL:'https://worker.test',WORKER_API_SECRET:secret,SESSION_SECRET:'test-only-session-'.repeat(4),ADMIN_USERNAME:'admin',ADMIN_PASSWORD_HASH:await hashPassword(password)};handler=createHandler({env:settings,fetcher:(url,init)=>mf.dispatchFetch(url,init)});});
after(async()=>{await mf?.dispose()});
test('inventory exactly matches five-floor layout',()=>{assert.equal(rooms.length,18);assert.equal(rooms.filter(r=>r.type==='Double').length,15);assert.equal(rooms.filter(r=>r.type==='Triple').length,3);assert.deepEqual([0,1,2,3,4].map(f=>rooms.filter(r=>r.floor===f).length),[4,4,4,4,2]);});
test('strict dates and leap year',()=>{assert.throws(()=>nights('2027-02-30','2027-03-03'));assert.throws(()=>nights('2027-01-02','2027-01-02'));assert.equal(nights('2028-02-28','2028-03-01').length,2);});
test('worker rejects direct access without secret',async()=>{assert.equal((await mf.dispatchFetch('https://worker.test/hotel')).status,401)});
test('save, overlap rejection, adjacent dates, cancellation and rebooking',async()=>{const r=await post(base);assert.equal(r.status,200);const {id}=await r.json();const duplicate=await post(base);assert.equal(duplicate.status,409,await duplicate.text());const adjacent=await post({...base,checkIn:'2027-01-03',checkOut:'2027-01-04'});assert.equal(adjacent.status,200);assert.equal((await post({...base,id,status:'Cancelled'})).status,200);assert.equal((await post(base)).status,200);});
test('simultaneous competing bookings cannot both succeed',async()=>{const rs=await Promise.all([post({...base,room:'G02'}),post({...base,room:'G02'})]);assert.deepEqual(rs.map(r=>r.status).sort(),[200,409]);});
test('failed edit rolls back booking data and original inventory',async()=>{const a=await (await post({...base,room:'101',guest:'Original A'})).json();await post({...base,room:'102',guest:'B'});assert.equal((await post({...base,id:a.id,room:'102',guest:'Edited A'})).status,409);const {bookings}=await (await worker('/hotel')).json();assert.equal(bookings.find(b=>b.id===a.id).guest,'Original A');assert.equal((await post({...base,room:'101'})).status,409);});
test('checked-out booking releases room inventory',async()=>{const a=await (await post({...base,room:'103'})).json();assert.equal((await post({...base,id:a.id,room:'103',status:'Checked out'})).status,200);assert.equal((await post({...base,room:'103'})).status,200);});
test('long stay uses bounded query count and saves',async()=>{assert.equal((await post({...base,room:'401',checkIn:'2028-01-01',checkOut:'2029-01-01'})).status,400);assert.equal((await post({...base,room:'401',checkIn:'2027-01-01',checkOut:'2028-01-01'})).status,200);});
test('server validates guest capacity, negative/overpaid amounts and dates',async()=>{for(const change of [{guests:3},{paid:3000},{total:-1},{checkIn:'2027-02-30'},{room:'fake'},{source:'unknown'}]){const r=await post({...base,...change});assert.equal(r.status,400,JSON.stringify(change)+': '+await r.text())}});
test('room settings persist and duplicate labels are rejected',async()=>{let r=await worker('/hotel',{action:'settings',settings:{rooms:{G01:{name:'Ground 1',rate:1200,housekeeping:'Cleaning'}}}});assert.equal(r.status,200);let data=await (await worker('/hotel')).json();assert.equal(data.settings.rooms.G01.name,'Ground 1');r=await worker('/hotel',{action:'settings',settings:{rooms:{G01:{name:'G02',rate:1200,housekeeping:'Ready'}}}});assert.equal(r.status,400);});
function req(path,body,cookie,origin=settings.APP_ORIGIN){return new Request(settings.APP_ORIGIN+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'Content-Type':'application/json',Origin:origin}),...(cookie?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});}
test('unauthenticated Netlify API is blocked',async()=>{assert.equal((await handler(req('/api/hotel'),{ip:'unauth'})).status,401)});
test('login, signed session, data access, logout revokes copied cookie',async()=>{const login=await handler(req('/api/login',{username:'admin',password}),{ip:'valid-login'});assert.equal(login.status,200,await login.clone().text());const cookie=login.headers.get('Set-Cookie').split(';')[0];assert.match(login.headers.get('Set-Cookie'),/HttpOnly/);assert.match(login.headers.get('Set-Cookie'),/Secure/);assert.match(login.headers.get('Set-Cookie'),/SameSite=Strict/);assert.equal((await handler(req('/api/session',undefined,cookie))).status,200);assert.equal((await handler(req('/api/hotel',undefined,cookie))).status,200);assert.equal((await handler(req('/api/logout',{},cookie))).status,200);assert.equal((await handler(req('/api/hotel',undefined,cookie))).status,401);});
test('bad password and cross-site login are rejected',async()=>{assert.equal((await handler(req('/api/login',{username:'admin',password:'wrong'}),{ip:'bad-password'})).status,401);assert.equal((await handler(req('/api/login',{username:'admin',password},undefined,'https://evil.test'),{ip:'csrf'})).status,403);});
test('login attempts are limited across serverless instances',async()=>{for(let i=0;i<10;i++)assert.equal((await worker('/internal/login-attempt',{key:'test-login-limiter-key'})).status,200);assert.equal((await worker('/internal/login-attempt',{key:'test-login-limiter-key'})).status,429);});
test('session token tampering, expiry and password change invalidate session',()=>{const now=Date.now();const s=makeSession(settings,now);assert.ok(parseSession(s.token,settings,now));assert.equal(parseSession(s.token+'x',settings,now),null);assert.equal(parseSession(s.token,settings,now+13*3600000),null);assert.equal(parseSession(s.token,{...settings,ADMIN_PASSWORD_HASH:'changed'},now),null);assert.match(sessionCookie(s.token,settings),/^__Host-surya_session=/);});
test('missing server configuration fails closed',async()=>{const h=createHandler({env:{}});assert.equal((await h(req('/api/session'))).status,503);});
test('Netlify setup errors name all missing variables without exposing configured values',async()=>{
 const required=['APP_ORIGIN','WORKER_API_URL','WORKER_API_SECRET','SESSION_SECRET','ADMIN_USERNAME','ADMIN_PASSWORD_HASH'];
 const empty=await createHandler({env:{}})(req('/api/session'));assert.equal(empty.status,503);const all=await empty.json();for(const key of required)assert.ok(all.error.includes(key));
 for(const key of required){
  const env={...settings,[key]:'  '},response=await createHandler({env})(req('/api/session'));assert.equal(response.status,503);
  const {error}=await response.json();assert.ok(error.includes('Missing Netlify environment variables: '+key+'.'));assert.match(error,/Functions scope.*redeploy/);
  for(const name of ['WORKER_API_SECRET','SESSION_SECRET','ADMIN_PASSWORD_HASH'])if(name!==key)assert.ok(!error.includes(settings[name]));
 }
});

const payment=(bookingId,amount=100,extra={})=>({id:crypto.randomUUID(),bookingId,kind:'Payment',amount,method:'UPI',paidOn:'2026-01-02',reference:'test-receipt',notes:'Test transaction',...extra});
const pay=p=>worker('/hotel',{action:'payment',payment:p});
async function newStay(extra={}){const response=await post({...base,room:'302',status:'Checked out',...extra});assert.equal(response.status,200,await response.clone().text());return (await response.json()).id;}
async function hotel(){return (await worker('/hotel')).json();}

test('payment migration preserves existing paid amounts as undated opening balances',async()=>{
 const data=await hotel(),entry=data.payments.find(p=>p.bookingId===legacyId);
 assert.equal(data.bookings.find(b=>b.id===legacyId).paid,400);assert.equal(entry.kind,'Opening balance');assert.equal(entry.amount,400);assert.equal(entry.method,'Unspecified');assert.equal(entry.paidOn,null);
});
test('initial, partial and final payments plus refunds persist in history and derived balances',async()=>{
 const id=await newStay();let data=await hotel();assert.equal(data.payments.filter(p=>p.bookingId===id).length,1);
 const partial=payment(id,500.25);assert.equal((await pay(partial)).status,200);
 data=await hotel();assert.equal(data.bookings.find(b=>b.id===id).paid,900.25);
 assert.equal((await pay(payment(id,1499.75,{method:'Card'}))).status,200);
 assert.equal((await hotel()).bookings.find(b=>b.id===id).paid,2400);
 assert.equal((await pay(payment(id,200.15,{kind:'Refund',method:'Cash'}))).status,200);
 data=await hotel();assert.equal(data.bookings.find(b=>b.id===id).paid,2199.85);
 const entries=data.payments.filter(p=>p.bookingId===id);assert.equal(entries.length,4);assert.equal(entries.find(p=>p.kind==='Refund').amount,-200.15);assert.equal(entries.find(p=>p.id===partial.id).reference,'test-receipt');
});
test('payment validation rejects invalid amounts, methods, dates and reservation IDs',async()=>{
 const id=await newStay();for(const extra of [{amount:0},{amount:-10},{amount:0.001},{amount:'10'},{method:'Cheque'},{kind:'Other'},{paidOn:'2026-02-30'},{paidOn:'2099-01-01'},{bookingId:'fake'},{reference:123},{notes:'a'.repeat(2001)}]){const r=await pay(payment(id,100,extra));assert.equal(r.status,400,JSON.stringify(extra)+': '+await r.text())}
 assert.equal((await pay(payment(crypto.randomUUID()))).status,404);assert.equal((await hotel()).bookings.find(b=>b.id===id).paid,400);
});
test('overpayments and excessive refunds fail without adding history',async()=>{
 const id=await newStay();assert.equal((await pay(payment(id,2000.01))).status,409);assert.equal((await pay(payment(id,400.01,{kind:'Refund'}))).status,409);
 const data=await hotel();assert.equal(data.bookings.find(b=>b.id===id).paid,400);assert.equal(data.payments.filter(p=>p.bookingId===id).length,1);
});
test('retries and concurrent retries record a payment only once',async()=>{
 const id=await newStay(),p=payment(id,1500);const results=await Promise.all([pay(p),pay(p)]);assert.deepEqual(results.map(r=>r.status),[200,200]);
 assert.equal((await pay(p)).status,200);assert.equal((await pay({...p,amount:1400})).status,409);
 const data=await hotel();assert.equal(data.payments.filter(entry=>entry.id===p.id).length,1);assert.equal(data.bookings.find(b=>b.id===id).paid,1900);
});
test('simultaneous different payments cannot exceed the remaining balance',async()=>{
 const id=await newStay();const results=await Promise.all([pay(payment(id,1500)),pay(payment(id,1500))]);assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);assert.equal((await hotel()).bookings.find(b=>b.id===id).paid,1900);
});
test('reservation edits cannot replace the payment ledger or save stale paid amounts',async()=>{
 const id=await newStay(),b=(await hotel()).bookings.find(b=>b.id===id);
 assert.equal((await post({...b,paid:500})).status,409);assert.equal((await pay(payment(id,500))).status,200);assert.equal((await post({...b,guest:'Stale edit'})).status,409);
 const current=(await hotel()).bookings.find(b=>b.id===id);assert.equal((await post({...current,guest:'Updated guest',room:'303',total:2600})).status,200);
 const data=await hotel();assert.equal(data.bookings.find(b=>b.id===id).paid,900);assert.equal(data.payments.filter(p=>p.bookingId===id)[0].guest,base.guest);
});
test('cancelled reservations retain history and accept refunds only',async()=>{
 const id=await newStay(),b=(await hotel()).bookings.find(b=>b.id===id);assert.equal((await post({...b,status:'Cancelled'})).status,200);
 assert.equal((await pay(payment(id,100))).status,409);assert.equal((await pay(payment(id,400,{kind:'Refund'}))).status,200);
 const data=await hotel();assert.equal(data.bookings.find(b=>b.id===id).paid,0);assert.equal(data.payments.filter(p=>p.bookingId===id).length,2);
});
test('competing total reductions and payments always leave a valid balance',async()=>{
 const id=await newStay(),b=(await hotel()).bookings.find(b=>b.id===id);
 const results=await Promise.all([post({...b,total:600}),pay(payment(id,1000))]);
 assert.ok(results.some(r=>r.status===409));const current=(await hotel()).bookings.find(b=>b.id===id);assert.ok(current.total>=current.paid);
});
test('a failed overlapping booking rolls back its initial payment too',async()=>{
 await newStay({room:'304',status:'Confirmed'});const count=(await hotel()).payments.length;
 assert.equal((await post({...base,room:'304',paid:100})).status,409);assert.equal((await hotel()).payments.length,count);
});
test('payments use the authenticated API and reject cross-site writes',async()=>{
 const id=await newStay(),body={action:'payment',payment:payment(id)};
 assert.equal((await handler(req('/api/hotel',body))).status,401);
 const login=await handler(req('/api/login',{username:'admin',password}),{ip:'payment-login'}),cookie=login.headers.get('Set-Cookie').split(';')[0];
 assert.equal((await handler(req('/api/hotel',body,cookie,'https://evil.test'))).status,403);
 assert.equal((await handler(req('/api/hotel',body,cookie))).status,200);const data=await (await handler(req('/api/hotel',undefined,cookie))).json();assert.ok(data.payments.some(p=>p.id===body.payment.id));
});

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aL5sAAAAASUVORK5CYII=','base64');
const doc=(extra={})=>({id:crypto.randomUUID(),guestName:'Document Test Guest',phone:'1234567890',bookingId:null,title:'ID front',kind:'Identity document',filename:'scan.png',mime:'image/png',base64:png.toString('base64'),...extra});

test('documents upload to private storage, search by customer name and download unchanged',async()=>{
 const input=doc();let response=await worker('/documents',input);assert.equal(response.status,200,await response.clone().text());const saved=(await response.json()).document;assert.equal(saved.guestName,input.guestName);assert.equal(saved.size,png.length);assert.equal(saved.base64,undefined);assert.equal(saved.storageKey,undefined);
 const search=await (await worker('/documents?q='+encodeURIComponent('  DOCUMENT   test '))).json();assert.ok(search.documents.some(d=>d.id===input.id));
 response=await worker(`/documents/${input.id}/file`);assert.equal(response.status,200);assert.equal(response.headers.get('Content-Type'),'image/png');assert.match(response.headers.get('Cache-Control'),/no-store/);assert.match(response.headers.get('Content-Disposition'),/^attachment;/);assert.deepEqual(Buffer.from(await response.arrayBuffer()),png);
});
test('name search treats wildcard characters literally and keeps same-name guests distinguishable',async()=>{
 const first=doc({guestName:'Same % Guest',phone:'11111'}),second=doc({guestName:'Same % Guest',phone:'22222'}),other=doc({guestName:'Same Other Guest'});
 for(const input of [first,second,other])assert.equal((await worker('/documents',input)).status,200);
 const result=await (await worker('/documents?q='+encodeURIComponent('Same %'))).json();assert.deepEqual(result.documents.map(d=>d.phone).sort(),['11111','22222']);
});
test('document uploads validate names, sizes, file contents and metadata',async()=>{
 for(const change of [{guestName:''},{guestName:'x'},{guestName:'bad\nname'},{filename:'bad\r\nfile.png'},{id:'invalid'},{bookingId:'invalid'},{kind:'Unknown'},{mime:'text/html'},{base64:'not base64'},{base64:'AA=='},{base64:Buffer.from('<html>bad</html>').toString('base64')},{title:''}]){const response=await worker('/documents',doc(change));assert.equal(response.status,400,JSON.stringify(change)+': '+await response.text())}
 assert.equal((await worker('/documents',doc({bookingId:crypto.randomUUID()}))).status,404);
 const large=Buffer.alloc(3*1024*1024+1);png.copy(large);assert.equal((await worker('/documents',doc({base64:large.toString('base64')}))).status,413);
});
test('document retries and simultaneous retries create one saved record',async()=>{
 const input=doc({guestName:'Retry Document Guest'}),results=await Promise.all([worker('/documents',input),worker('/documents',input)]);assert.deepEqual(results.map(r=>r.status),[200,200]);assert.equal((await worker('/documents',input)).status,200);assert.equal((await worker('/documents',{...input,title:'Changed title'})).status,409);
 const result=await (await worker('/documents?q=Retry%20Document')).json();assert.equal(result.documents.length,1);
});
test('document search pagination is bounded and downloadable files require valid IDs',async()=>{
 const result=await (await worker('/documents?limit=1')).json();assert.equal(result.documents.length,1);assert.equal(result.hasMore,true);const next=await (await worker('/documents?limit=1&offset=1')).json();assert.notEqual(next.documents[0].id,result.documents[0].id);
 assert.equal((await worker('/documents?offset=0.5')).status,400);assert.equal((await worker('/documents/fake/file')).status,404);assert.equal((await worker(`/documents/${crypto.randomUUID()}/file`)).status,404);
});
test('the document library returns separate pages of 10 or 20 documents for browsing and customer searches',async()=>{
 const ids=[];
 for(let index=0;index<21;index++){
  const input=doc({guestName:'Page Limit Guest',title:'Library document '+(index+1)}),response=await worker('/documents',input);
  assert.equal(response.status,200,await response.clone().text());ids.push(input.id);
 }
 const orders=[];
 for(const [limit,lengths] of [[10,[10,10,1]],[20,[20,1]]]){
  const browsing=await (await worker('/documents?limit='+limit)).json();assert.equal(browsing.documents.length,limit);assert.equal(browsing.hasMore,true);
  const found=[];
  for(let page=0;page<lengths.length;page++){
   const result=await (await worker(`/documents?q=page%20limit%20guest&limit=${limit}&offset=${page*limit}`)).json();
   assert.equal(result.documents.length,lengths[page]);assert.equal(result.hasMore,page<lengths.length-1);found.push(...result.documents.map(document=>document.id));
  }
  assert.deepEqual([...found].sort(),[...ids].sort());orders.push(found);
 }
 assert.deepEqual(orders[0],orders[1]);
 const empty=await (await worker('/documents?q=page%20limit%20guest&limit=10&offset=30')).json();assert.deepEqual(empty.documents,[]);assert.equal(empty.hasMore,false);
});

test('documents remain protected by admin sessions and origin checks, including binary files',async()=>{
 const input=doc({guestName:'Authenticated Document Guest'});assert.equal((await worker('/documents',input)).status,200);
 for(const path of ['/api/documents',`/api/documents/${input.id}/file`])assert.equal((await handler(req(path))).status,401);
 assert.equal((await mf.dispatchFetch('https://worker.test/documents')).status,401);
 const login=await handler(req('/api/login',{username:'admin',password}),{ip:'document-login'}),cookie=login.headers.get('Set-Cookie').split(';')[0];
 assert.equal((await handler(req('/api/documents',doc(),cookie,'https://evil.test'))).status,403);
 const bytes=Buffer.alloc(3*1024*1024);png.copy(bytes);const maximum=doc({guestName:'Maximum Upload Guest',base64:bytes.toString('base64')});
 const upload=await handler(req('/api/documents',maximum,cookie));assert.equal(upload.status,200,await upload.clone().text());
 const download=await handler(req(`/api/documents/${maximum.id}/file`,undefined,cookie));assert.equal(download.status,200);assert.deepEqual(Buffer.from(await download.arrayBuffer()),bytes);
 const search=await (await handler(req('/api/documents?q=Authenticated%20Document',undefined,cookie))).json();assert.ok(search.documents.some(d=>d.id===input.id));
});
test('document setup errors identify a missing migration or private bucket',async()=>{
 const empty=await mf.getD1Database('EMPTY');const missingSchema=await handleDocuments(new Request('https://worker.test/documents'),{DB:empty,DOCUMENTS:{}});assert.equal(missingSchema.status,503);assert.match((await missingSchema.json()).error,/0003_guest_documents/);
 const missingBucket=await handleDocuments(new Request('https://worker.test/documents',{method:'POST'}),{DB:db});assert.equal(missingBucket.status,503);assert.match((await missingBucket.json()).error,/DOCUMENTS R2 bucket/);
});

test('a combined PDF saves as one customer document and downloads with all pages intact',async()=>{
 const source=await PDFDocument.create();source.addPage([200,300]);source.addPage([400,200]);
 const pdf=new File([await source.save()],'registration.pdf',{type:'application/pdf'}),image=new File([await readFile(new URL('./fixtures/merge-landscape.jpg',import.meta.url))],'scan.jpg',{type:'image/jpeg'});
 const merged=await mergeDocuments([pdf,image],{title:'Complete customer file'});
 const input=doc({guestName:'Merged Document Guest',title:'Complete customer file',filename:'Complete customer file.pdf',mime:'application/pdf',base64:Buffer.from(merged.bytes).toString('base64')});
 const login=await handler(req('/api/login',{username:'admin',password}),{ip:'merged-document-login'}),cookie=login.headers.get('Set-Cookie').split(';')[0];
 for(let retry=0;retry<2;retry++){const uploaded=await handler(req('/api/documents',input,cookie));assert.equal(uploaded.status,200,await uploaded.clone().text());assert.equal((await uploaded.json()).document.mime,'application/pdf');}
 const found=await (await handler(req('/api/documents?q=Merged%20Document',undefined,cookie))).json();assert.equal(found.documents.length,1);
 const response=await handler(req(`/api/documents/${input.id}/file`,undefined,cookie));assert.equal(response.status,200);assert.equal(response.headers.get('Content-Type'),'application/pdf');
 const bytes=new Uint8Array(await response.arrayBuffer());assert.deepEqual(bytes,merged.bytes);const downloaded=await PDFDocument.load(bytes);assert.equal(downloaded.getPageCount(),3);assert.deepEqual(downloaded.getPages().slice(0,2).map(page=>page.getSize()),[{width:200,height:300},{width:400,height:200}]);
});

test('a maximum-size customer document saves through the local HTTP API and private Worker',async()=>{
 const server=createLocalApiServer({handler});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const origin='http://127.0.0.1:'+server.address().port;
  const login=await handler(req('/api/login',{username:'admin',password}),{ip:'http-document-login'}),cookie=login.headers.get('Set-Cookie').split(';')[0];
  const bytes=Buffer.alloc(3*1024*1024);png.copy(bytes);const input=doc({guestName:'HTTP Upload Guest',base64:bytes.toString('base64')});
  const response=await fetch(origin+'/api/documents',{method:'POST',headers:{'Content-Type':'application/json',Origin:settings.APP_ORIGIN,Cookie:cookie},body:JSON.stringify(input)});
  assert.equal(response.status,200,await response.clone().text());assert.equal((await response.json()).document.id,input.id);
  const downloaded=await fetch(origin+`/api/documents/${input.id}/file`,{headers:{Cookie:cookie}});assert.equal(downloaded.status,200);assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()),bytes);
 }finally{await new Promise(resolve=>server.close(resolve))}
});

const entryBase={...base,guest:'Entry guest',phone:'9876543210',paid:0,status:'Checked in',checkIn:'2029-01-01',checkOut:'2029-01-02'};
async function entryDocument(extra={}){const input=doc({guestName:entryBase.guest,phone:entryBase.phone,...extra});const response=await worker('/documents',input);assert.equal(response.status,200,await response.clone().text());return input.id;}
test('check-in requires a selected document before any booking or inventory is saved',async()=>{
 const response=await post(entryBase);assert.equal(response.status,400);assert.match((await response.json()).error,/Attach at least one/);
 const available=await post({...entryBase,status:'Confirmed'});assert.equal(available.status,200);
 const id=(await available.json()).id;const before=(await hotel()).bookings.find(b=>b.id===id);
 assert.equal((await post({...before,status:'Checked in'})).status,400);assert.equal((await hotel()).bookings.find(b=>b.id===id).status,'Confirmed');
});
test('a document is saved with each check-in entry and can be retrieved by reservation after reopening',async()=>{
 const documentId=await entryDocument();const response=await post({...entryBase,room:'G02',documentIds:[documentId]});assert.equal(response.status,200,await response.clone().text());const id=(await response.json()).id;
 const reopened=(await hotel()).bookings.find(b=>b.id===id);assert.deepEqual(reopened.documentIds,[documentId]);assert.equal(reopened.status,'Checked in');
 const linked=await (await worker('/documents?bookingId='+id)).json();assert.deepEqual(linked.documents.map(d=>d.id),[documentId]);
 const selected=await (await worker('/documents?ids='+documentId)).json();assert.equal(selected.documents[0].id,documentId);assert.equal((await worker(`/documents/${documentId}/file`)).status,200);
});
test('existing reservations attach documents on check-in and retain them through older edits and checkout',async()=>{
 const created=await post({...entryBase,room:'G03',status:'Confirmed'}),id=(await created.json()).id,documentId=await entryDocument();
 assert.equal((await post({...entryBase,id,room:'G03',documentIds:[documentId]})).status,200);
 const current=(await hotel()).bookings.find(b=>b.id===id);const {documentIds,...olderClient}=current;
 assert.equal((await post({...olderClient,notes:'Updated without a documentIds field'})).status,200);assert.deepEqual((await hotel()).bookings.find(b=>b.id===id).documentIds,[documentId]);
 assert.equal((await post({...current,documentIds:[]})).status,400);
 assert.equal((await post({...olderClient,status:'Checked out'})).status,200);assert.deepEqual((await hotel()).bookings.find(b=>b.id===id).documentIds,[documentId]);
});
test('one previous customer document can be explicitly reused for multiple stays',async()=>{
 const documentId=await entryDocument(),ids=[];
 for(const checkIn of ['2029-03-01','2029-04-01']){const checkOut=checkIn.slice(0,8)+'02';const response=await post({...entryBase,room:'101',checkIn,checkOut,documentIds:[documentId]});assert.equal(response.status,200);ids.push((await response.json()).id);}
 for(const id of ids){const data=await (await worker('/documents?bookingId='+id)).json();assert.equal(data.documents.length,1);assert.equal(data.documents[0].id,documentId)}
 const stored=await db.prepare('SELECT COUNT(*) AS count FROM guest_documents WHERE id=?').bind(documentId).first();assert.equal(stored.count,1);
});
test('a two-character guest name can find and reuse a previous document at check-in',async()=>{
 const documentId=await entryDocument({guestName:'saravana'});
 const search=await (await worker('/documents?q=sa')).json();assert.ok(search.documents.some(d=>d.id===documentId));
 const entry={...entryBase,guest:'sa',phone:'',room:'202',documentIds:[documentId]};
 const wrongPhone=await post({...entry,phone:'1111111111'});assert.equal(wrongPhone.status,400);assert.match((await wrongPhone.json()).error,/match the guest name and phone/);
 const response=await post(entry);assert.equal(response.status,200,await response.clone().text());const id=(await response.json()).id;
 const reopened=(await hotel()).bookings.find(b=>b.id===id);assert.equal(reopened.guest,'sa');assert.deepEqual(reopened.documentIds,[documentId]);
 const linked=await (await worker('/documents?bookingId='+id)).json();assert.deepEqual(linked.documents.map(d=>d.id),[documentId]);
});

test('invalid, missing or different-customer document assignments are rejected',async()=>{
 const documentId=await entryDocument();
 for(const documentIds of [null,'bad',[null],['fake'],[documentId,documentId],Array.from({length:21},()=>crypto.randomUUID())]){const response=await post({...entryBase,room:'102',documentIds});assert.equal(response.status,400)}
 assert.equal((await post({...entryBase,room:'102',documentIds:[crypto.randomUUID()]})).status,400);
 const otherName=await entryDocument({guestName:'Different customer'}),otherPhone=await entryDocument({phone:'1111111111'});
 for(const wrong of [otherName,otherPhone]){const response=await post({...entryBase,room:'102',documentIds:[wrong]});assert.equal(response.status,400);assert.match((await response.json()).error,/match the guest name and phone/)}
 const correct=await post({...entryBase,room:'102',guest:'  ENTRY  GUEST ',phone:'+91 98765 43210',documentIds:[documentId]});assert.equal(correct.status,200,await correct.clone().text());
});
test('a conflicting entry edit rolls back both the document assignment and room changes',async()=>{
 const first=await entryDocument(),second=await entryDocument();
 const response=await post({...entryBase,room:'103',documentIds:[first]}),id=(await response.json()).id;
 assert.equal((await post({...entryBase,room:'104',documentIds:[first]})).status,200);
 assert.equal((await post({...entryBase,id,room:'104',documentIds:[second]})).status,409);
 const original=(await hotel()).bookings.find(b=>b.id===id);assert.equal(original.room,'103');assert.deepEqual(original.documentIds,[first]);
 const linked=await (await worker('/documents?bookingId='+id)).json();assert.deepEqual(linked.documents.map(d=>d.id),[first]);
});
test('a confirmed entry can change its attachment selection while cancelled entries retain their history',async()=>{
 const first=await entryDocument(),second=await entryDocument();const created=await post({...entryBase,room:'201',status:'Confirmed',documentIds:[first]}),id=(await created.json()).id;
 assert.equal((await post({...entryBase,id,room:'201',status:'Confirmed',documentIds:[second]})).status,200);
 assert.equal((await post({...entryBase,id,room:'201',status:'Cancelled',documentIds:[second]})).status,200);
 const linked=await (await worker('/documents?bookingId='+id)).json();assert.deepEqual(linked.documents.map(d=>d.id),[second]);assert.equal((await worker(`/documents/${first}/file`)).status,200);
});
test('entry attachment filters remain authenticated and reject malformed selections',async()=>{
 assert.equal((await handler(req('/api/documents?bookingId='+crypto.randomUUID()))).status,401);
 for(const path of ['/documents?ids=fake','/documents?bookingId=fake','/documents?ids='+Array.from({length:21},()=>crypto.randomUUID()).join(',')])assert.equal((await worker(path)).status,400);
});

test('partner pages save independently, reopen and survive edits to another partner or room settings',async()=>{
 const first={id:crypto.randomUUID(),title:'Property listing',url:'https://example.test/property'},second={id:crypto.randomUUID(),title:'Partner dashboard',url:'https://example.test/dashboard'};
 const responses=await Promise.all([worker('/hotel',{action:'channel-pages',partner:'MakeMyTrip',pages:[first]}),worker('/hotel',{action:'channel-pages',partner:'Booking.com',pages:[second]})]);
 for(const response of responses)assert.equal(response.status,200,await response.clone().text());
 let data=await hotel();assert.deepEqual(data.channelPages.MakeMyTrip,[first]);assert.deepEqual(data.channelPages['Booking.com'],[second]);
 const edited={...second,title:'Updated dashboard',url:'https://example.test/new-dashboard'};
 assert.equal((await worker('/hotel',{action:'channel-pages',partner:'Booking.com',pages:[edited]})).status,200);
 assert.equal((await worker('/hotel',{action:'settings',settings:data.settings})).status,200);
 data=await hotel();assert.deepEqual(data.channelPages.MakeMyTrip,[first]);assert.deepEqual(data.channelPages['Booking.com'],[edited]);
 assert.equal(data.settings.rooms.G01.name,'Ground 1');
});

test('partner page validation rejects invalid partners, duplicate pages and unsafe links without replacing saved pages',async()=>{
 const page={id:crypto.randomUUID(),title:'Property page',url:'https://example.test/listing'},before=(await hotel()).channelPages;
 const changes=[{partner:'Walk-in'},{partner:'Unknown'},{pages:null},{pages:[null]},{pages:[page,page]},{pages:[{...page,id:'invalid'}]},{pages:[{...page,title:''}]},{pages:[{...page,title:'bad\nname'}]},{pages:[{...page,url:'not a URL'}]},{pages:[{...page,url:'javascript:alert(1)'}]},{pages:[{...page,url:'data:text/html,test'}]},{pages:[{...page,url:'https://username:password@example.test/'}]},{pages:Array.from({length:21},()=>({...page,id:crypto.randomUUID()}))}];
 for(const change of changes){const response=await worker('/hotel',{action:'channel-pages',partner:'MakeMyTrip',pages:[page],...change});assert.equal(response.status,400,await response.clone().text());}
 assert.deepEqual((await hotel()).channelPages,before);
});

test('partner pages require an administrator session and reject cross-site writes',async()=>{
 const page={id:crypto.randomUUID(),title:'Agoda property',url:'https://example.test/agoda'},body={action:'channel-pages',partner:'Agoda',pages:[page]};
 assert.equal((await handler(req('/api/hotel',body))).status,401);
 const login=await handler(req('/api/login',{username:'admin',password}),{ip:'partner-pages-login'}),cookie=login.headers.get('Set-Cookie').split(';')[0];
 assert.equal((await handler(req('/api/hotel',body,cookie,'https://evil.test'))).status,403);
 const saved=await handler(req('/api/hotel',body,cookie));assert.equal(saved.status,200,await saved.clone().text());
 const reopened=await (await handler(req('/api/hotel',undefined,cookie))).json();assert.deepEqual(reopened.channelPages.Agoda,[page]);
});

test('channel manager requires a live administrator session and same-origin writes',async()=>{
 const body={action:'save-connection',partner:'Traveloka',propertyId:'manager-integration',mappings:[{externalRoomTypeId:'double',name:'Double rooms',roomIds:['G01'],rate:1200}]};
 assert.equal((await handler(req('/api/channel-manager'))).status,401);
 assert.equal((await handler(req('/api/channel-manager',body))).status,401);
 const login=await handler(req('/api/login',{username:'admin',password}),{ip:'channel-manager-login'}),cookie=login.headers.get('Set-Cookie').split(';')[0];
 assert.equal((await handler(req('/api/channel-manager',body,cookie,'https://evil.test'))).status,403);
 const saved=await handler(req('/api/channel-manager',body,cookie));assert.equal(saved.status,200,await saved.clone().text());
 const snapshot=await (await handler(req('/api/channel-manager?partner=Traveloka&limit=10',undefined,cookie))).json();assert.equal(snapshot.connections[0].propertyId,'manager-integration');assert.equal(snapshot.inventory.partner,'Traveloka');
 await handler(req('/api/logout',{},cookie));assert.equal((await handler(req('/api/channel-manager',undefined,cookie))).status,401);
});
