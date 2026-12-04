import {json,readJSON,HttpError} from '../shared/http.js';
import {validateBooking,validateSettings,validatePayment,validateDocumentIds} from './validation.js';
import {today} from '../shared/hotel.js';
import {cents} from '../shared/payments.js';
import {handleDocuments} from './documents.js';
import {documentMatchesGuest} from '../shared/documents.js';
async function secretEquals(a,b){const encode=new TextEncoder();const [ha,hb]=await Promise.all([crypto.subtle.digest('SHA-256',encode.encode(a)),crypto.subtle.digest('SHA-256',encode.encode(b))]);const x=new Uint8Array(ha),y=new Uint8Array(hb);let diff=0;for(let i=0;i<x.length;i++)diff|=x[i]^y[i];return diff===0;}
const keyValid=k=>typeof k==='string'&&/^[a-zA-Z0-9_-]{16,128}$/.test(k);
const bookingQuery='SELECT b.data, COALESCE((SELECT SUM(amount_cents) FROM payments WHERE booking=b.id),0) AS paid_cents FROM bookings b';
const paymentRecord=r=>({id:r.id,bookingId:r.booking,amount:r.amount_cents/100,kind:r.kind,method:r.method,paidOn:r.paid_on,reference:r.reference,notes:r.notes,guest:r.guest,room:r.room,createdAt:r.created_at});
const samePayment=(r,p)=>r.booking===p.bookingId&&r.amount_cents===p.amountCents&&r.kind===p.kind&&r.method===p.method&&r.paid_on===p.paidOn&&r.reference===p.reference&&r.notes===p.notes;
export default {
async fetch(request,env){try{
 if(!env.DB||!env.WORKER_API_SECRET||env.WORKER_API_SECRET.length<32)return json({error:'Worker setup is incomplete.'},503);
 if(!await secretEquals(request.headers.get('Authorization')||'',`Bearer ${env.WORKER_API_SECRET}`))return json({error:'Unauthorized.'},401);
 const db=env.DB;const path=new URL(request.url).pathname;const now=Date.now();
 if(path==='/documents'||path.startsWith('/documents/'))return handleDocuments(request,env);
 if(path==='/health'&&request.method==='GET'){await db.prepare('SELECT id FROM preferences LIMIT 1').all();return json({ok:true,database:true});}
 if(path==='/hotel'&&request.method==='GET'){
  const [b,s,p]=await db.batch([db.prepare(bookingQuery+' ORDER BY b.updated DESC'),db.prepare('SELECT data FROM preferences WHERE id=?').bind('hotel'),db.prepare('SELECT * FROM payments ORDER BY COALESCE(paid_on,substr(created_at,1,10)) DESC,created_at DESC,id DESC')]);
  return json({bookings:b.results.map(r=>({...JSON.parse(r.data),paid:r.paid_cents/100})),settings:s.results[0]?JSON.parse(s.results[0].data):{rooms:{}},payments:p.results.map(paymentRecord)});
 }
 if(request.method!=='POST')return json({error:'Not found.'},404);
 const body=await readJSON(request);
 if(path==='/internal/login-attempt'){
  if(!keyValid(body.key))throw new HttpError('Invalid limiter key.');
  const row=await db.prepare('INSERT INTO login_limits(key,attempts,expires) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET attempts=CASE WHEN expires<=? THEN 1 ELSE attempts+1 END, expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END RETURNING attempts,expires').bind(body.key,now+900000,now,now).first();
  await db.prepare('DELETE FROM login_limits WHERE expires<?').bind(now-900000).run();
  return row.attempts>10?json({error:'Too many login attempts. Try again in 15 minutes.'},429,{'Retry-After':String(Math.max(1,Math.ceil((row.expires-now)/1000)))}):json({ok:true});
 }
 if(path==='/internal/session-create'){
  if(!keyValid(body.id)||!Number.isInteger(body.expires)||body.expires<=now||body.expires>now+13*3600000)throw new HttpError('Invalid session.');
  await db.batch([db.prepare('DELETE FROM sessions WHERE expires<=?').bind(now),db.prepare('INSERT INTO sessions(id,expires) VALUES(?,?)').bind(body.id,body.expires)]);return json({ok:true});
 }
 if(path==='/internal/session-check'){
  if(!keyValid(body.id))return json({valid:false});const r=await db.prepare('SELECT expires FROM sessions WHERE id=?').bind(body.id).first();return json({valid:!!r&&r.expires>now});
 }
 if(path==='/internal/session-delete'){
  if(!keyValid(body.id))throw new HttpError('Invalid session.');await db.prepare('DELETE FROM sessions WHERE id=?').bind(body.id).run();return json({ok:true});
 }

 if(path!=='/hotel')return json({error:'Not found.'},404);
 if(body.action==='settings'){const settings=validateSettings(body.settings);await db.prepare('INSERT INTO preferences(id,data) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').bind('hotel',JSON.stringify(settings)).run();return json({ok:true});}
 if(body.action==='payment'){
  const p=validatePayment(body.payment);
  const previous=await db.prepare('SELECT * FROM payments WHERE id=?').bind(p.id).first();
  if(previous){if(!samePayment(previous,p))throw new HttpError('This payment reference was already used. Reopen the form and try again.',409);return json({ok:true,id:p.id});}
  if(!await db.prepare('SELECT id FROM bookings WHERE id=?').bind(p.bookingId).first())throw new HttpError('Reservation not found.',404);
  // The balance trigger runs inside this atomic insert; concurrent payments cannot overpay a stay.
  await db.prepare(`INSERT INTO payments(id,booking,amount_cents,kind,method,paid_on,reference,notes,guest,room,created_at)
    SELECT ?,id,?,?,?,?,?,?,json_extract(data,'$.guest'),json_extract(data,'$.room'),? FROM bookings
    WHERE id=? AND NOT EXISTS(SELECT 1 FROM payments WHERE id=?)`).bind(p.id,p.amountCents,p.kind,p.method,p.paidOn,p.reference,p.notes,new Date().toISOString(),p.bookingId,p.id).run();
  const saved=await db.prepare('SELECT * FROM payments WHERE id=?').bind(p.id).first();
  if(!saved||!samePayment(saved,p))throw new HttpError('The payment could not be saved with these details. Refresh and retry.',409);
  return json({ok:true,id:p.id});
 }
 if(body.action!=='booking')throw new HttpError('Unknown action.');
 const {booking:b,dates}=validateBooking(body.booking);
 let previousBooking;
 if(b.id){const existing=await db.prepare(bookingQuery+' WHERE b.id=?').bind(b.id).first();if(!existing)throw new HttpError('Booking not found.',404);if(cents(b.paid)!==existing.paid_cents)throw new HttpError('The paid balance has changed. Refresh the reservation and use Payments to record payments or refunds.',409);previousBooking=JSON.parse(existing.data);}
 const documentIds=validateDocumentIds(body.booking.documentIds===undefined?previousBooking?.documentIds||[]:body.booking.documentIds);
 if(b.status==='Checked in'&&!documentIds.length)throw new HttpError('Attach at least one customer document before saving a checked-in entry.');
 if(documentIds.length){
  const found=await db.prepare('SELECT id,guest_name,phone FROM guest_documents WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(documentIds)).all();
  if(found.results.length!==documentIds.length)throw new HttpError('A selected document could not be found. Upload it or select another saved document.');
  if(found.results.some(d=>!documentMatchesGuest({guestName:d.guest_name,phone:d.phone},b.guest,b.phone)))throw new HttpError('Selected documents must match the guest name and phone number on this entry.');
 }
 b.documentIds=documentIds;
 const id=b.id||crypto.randomUUID();const record={...b,id,paid:0};const timestamp=new Date().toISOString();
 // D1 batch is transactional. A conflicting room/night rolls back the entire edit.
 const commands=[db.prepare('DELETE FROM occupied WHERE booking=?').bind(id),db.prepare('INSERT INTO bookings(id,data,updated) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,updated=excluded.updated').bind(id,JSON.stringify(record),timestamp)];
 if(!b.id&&b.paid>0)commands.push(db.prepare('INSERT INTO payments(id,booking,amount_cents,kind,method,paid_on,notes,guest,room,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(),id,cents(b.paid),'Payment','Unspecified',today(),'Initial payment entered when creating the reservation.',b.guest,b.room,timestamp));
 if(['Confirmed','Checked in'].includes(b.status))commands.push(db.prepare('INSERT INTO occupied(room,date,booking) SELECT ?,value,? FROM json_each(?)').bind(b.room,id,JSON.stringify(dates)));
 await db.batch(commands);return json({ok:true,id});
}catch(e){if(String(e?.message).includes('payment_balance_limit'))return json({error:'The amount exceeds the current balance available for this payment or refund. Refresh and check the amount.'},409);if(String(e?.message).includes('payment_cancelled'))return json({error:'Cancelled reservations can only receive refunds.'},409);if(String(e?.message).includes('booking_below_paid'))return json({error:'The total cannot be less than the amount already paid. Record a refund first.'},409);if(String(e?.message).includes('UNIQUE constraint failed: occupied'))return json({error:'This room already has a booking for these dates. Choose another room.'},409);if(e instanceof HttpError)return json({error:e.message},e.status);if(e instanceof Error&&e.message.startsWith('Choose valid dates')||e instanceof Error&&e.message.startsWith('Maximum stay'))return json({error:e.message},400);return json({error:'Database operation failed. Check the Worker binding and migrations.'},503);}}
};
