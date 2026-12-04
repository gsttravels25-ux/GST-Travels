import {json,readJSON,HttpError} from '../shared/http.js';
import {MAX_DOCUMENT_BYTES,MAX_DOCUMENT_REQUEST,documentKinds,documentTypes,guestKey,documentIdValid} from '../shared/documents.js';

const text=(value,name,max)=>{if(typeof value!=='string'||value.trim().length>max||/[\u0000-\u001f]/.test(value))throw new HttpError(`Invalid ${name}.`);return value.trim()};
const metadata=row=>({id:row.id,guestName:row.guest_name,phone:row.phone,bookingId:row.booking_id,title:row.title,kind:row.kind,filename:row.filename,mime:row.mime,size:row.byte_size,createdAt:row.created_at});
const sameDocument=(row,p,hash)=>row.content_hash===hash&&row.guest_name===p.guestName&&row.phone===p.phone&&row.booking_id===p.bookingId&&row.title===p.title&&row.kind===p.kind&&row.filename===p.filename&&row.mime===p.mime;

export function validateDocument(body){
 if(!body||typeof body!=='object'||Array.isArray(body)||!documentIdValid(body.id))throw new HttpError('Invalid document.');
 const guestName=text(body.guestName,'customer name',100);if(guestName.length<2)throw new HttpError('Enter the customer name before saving the document.');
 const title=text(body.title,'document title',150),filename=text(body.filename,'filename',150),phone=text(body.phone,'phone number',40);
 if(!title||!filename||!documentKinds.includes(body.kind)||!documentTypes.includes(body.mime))throw new HttpError('Choose a title, document type, and a JPEG, PNG or PDF file.');
 const bookingId=body.bookingId||null;if(bookingId&&!documentIdValid(bookingId))throw new HttpError('Invalid reservation.');
 if(typeof body.base64!=='string'||!body.base64.length||body.base64.length>Math.ceil(MAX_DOCUMENT_BYTES/3)*4)throw new HttpError('Choose a document no larger than 3 MB.',413);
 if(body.base64.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(body.base64))throw new HttpError('The document data is invalid.');
 let bytes;try{const decoded=atob(body.base64);bytes=Uint8Array.from(decoded,c=>c.charCodeAt(0))}catch{throw new HttpError('The document data is invalid.')}
 if(!bytes.length||bytes.length>MAX_DOCUMENT_BYTES)throw new HttpError('Choose a document no larger than 3 MB.',413);
 const starts=prefix=>prefix.every((byte,i)=>bytes[i]===byte);
 const valid=body.mime==='image/jpeg'?starts([255,216,255]):body.mime==='image/png'?starts([137,80,78,71,13,10,26,10]):starts([37,80,68,70,45]);
 if(!valid)throw new HttpError('The file contents do not match its format. Upload a JPEG, PNG or PDF.');
 return {id:body.id,guestName,phone,bookingId,title,kind:body.kind,filename,mime:body.mime,bytes};
}

export async function handleDocuments(request,env){
 try{
  const url=new URL(request.url),db=env.DB;
  if(url.pathname==='/documents'&&request.method==='GET'){
   const query=guestKey((url.searchParams.get('q')||'').slice(0,150));
   const limit=Math.min(50,Math.max(1,Number(url.searchParams.get('limit'))||25));
   const offset=Math.max(0,Math.min(100000,Number(url.searchParams.get('offset'))||0));
   if(!Number.isInteger(limit)||!Number.isInteger(offset))throw new HttpError('Invalid document search.');
   const ids=url.searchParams.get('ids'),bookingId=url.searchParams.get('bookingId');
   let result;
   if(ids!==null){
    const values=ids?ids.split(','):[];
    if(values.length>20||values.some(id=>!documentIdValid(id)))throw new HttpError('Invalid document selection.');
    result=await db.prepare('SELECT * FROM guest_documents WHERE id IN (SELECT value FROM json_each(?)) ORDER BY created_at DESC,id DESC').bind(JSON.stringify(values)).all();
    return json({documents:result.results.map(metadata),hasMore:false});
   }
   if(bookingId!==null){
    if(!documentIdValid(bookingId))throw new HttpError('Invalid reservation.');
    result=await db.prepare("SELECT d.* FROM guest_documents d WHERE d.booking_id=? OR d.id IN (SELECT value FROM bookings b,json_each(b.data,'$.documentIds') WHERE b.id=?) ORDER BY d.created_at DESC,d.id DESC").bind(bookingId,bookingId).all();
    return json({documents:result.results.map(metadata),hasMore:false});
   }
   result=await db.prepare('SELECT * FROM guest_documents WHERE instr(guest_key,?)>0 ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?').bind(query,limit+1,offset).all();
   return json({documents:result.results.slice(0,limit).map(metadata),hasMore:result.results.length>limit});
  }
  if(!env.DOCUMENTS)throw new HttpError('Document storage is not configured. Add the private DOCUMENTS R2 bucket binding to the Worker.',503);
  if(url.pathname==='/documents'&&request.method==='POST'){
   const p=validateDocument(await readJSON(request,MAX_DOCUMENT_REQUEST));
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',p.bytes)),byte=>byte.toString(16).padStart(2,'0')).join('');
   const previous=await db.prepare('SELECT * FROM guest_documents WHERE id=?').bind(p.id).first();
   if(previous){if(!sameDocument(previous,p,hash))throw new HttpError('This upload was already saved with different details. Choose the file again to create another document.',409);return json({ok:true,document:metadata(previous)});}
   if(p.bookingId&&!await db.prepare('SELECT id FROM bookings WHERE id=?').bind(p.bookingId).first())throw new HttpError('Reservation not found.',404);
   const key=`guest-documents/${p.id}/${hash}`,createdAt=new Date().toISOString();
   await env.DOCUMENTS.put(key,p.bytes,{httpMetadata:{contentType:p.mime}});
   await db.prepare('INSERT INTO guest_documents(id,guest_name,guest_key,phone,booking_id,title,kind,filename,mime,byte_size,content_hash,storage_key,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING').bind(p.id,p.guestName,guestKey(p.guestName),p.phone,p.bookingId,p.title,p.kind,p.filename,p.mime,p.bytes.length,hash,key,createdAt).run();
   const saved=await db.prepare('SELECT * FROM guest_documents WHERE id=?').bind(p.id).first();
   if(!sameDocument(saved,p,hash)){if(saved.storage_key!==key)await env.DOCUMENTS.delete(key);throw new HttpError('Another upload already used this document ID. Select the file again and retry.',409);}
   return json({ok:true,document:metadata(saved)});
  }
  const match=url.pathname.match(/^\/documents\/([^/]+)\/file$/);
  if(match&&request.method==='GET'){
   if(!documentIdValid(match[1]))throw new HttpError('Document not found.',404);
   const row=await db.prepare('SELECT * FROM guest_documents WHERE id=?').bind(match[1]).first();if(!row)throw new HttpError('Document not found.',404);
   const file=await env.DOCUMENTS.get(row.storage_key);if(!file)throw new HttpError('The saved document file could not be found. Contact the property administrator.',404);
   return new Response(file.body,{headers:{'Content-Type':row.mime,'Content-Length':String(row.byte_size),'Content-Disposition':`attachment; filename="document.${row.mime==='application/pdf'?'pdf':row.mime==='image/png'?'png':'jpg'}"; filename*=UTF-8''${encodeURIComponent(row.filename).replace(/['()*]/g,char=>'%'+char.charCodeAt(0).toString(16))}`,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"}});
  }
  return json({error:'Not found.'},404);
 }catch(error){
  if(error instanceof HttpError)return json({error:error.message},error.status);
  if(String(error?.message).includes('no such table: guest_documents'))return json({error:'The document database migration has not been applied. Apply 0003_guest_documents.sql before using Documents.'},503);
  return json({error:'Document storage could not complete the request. Check the private R2 binding and database migrations.'},503);
 }
}
