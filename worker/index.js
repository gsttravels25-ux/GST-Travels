import {json,readJSON,HttpError} from '../shared/http.js';
import {validateSettings,validatePayment,validateChannelPages} from './validation.js';
import {handleDocuments} from './documents.js';
import {bookingQuery,saveBooking} from './bookings.js';
import {handleChannelManager,handleChannelGateway} from './channel-manager.js';
import {queueInventoryUpdates} from '../shared/channel-manager.js';
async function secretEquals(a,b){const encode=new TextEncoder();const [ha,hb]=await Promise.all([crypto.subtle.digest('SHA-256',encode.encode(a)),crypto.subtle.digest('SHA-256',encode.encode(b))]);const x=new Uint8Array(ha),y=new Uint8Array(hb);let diff=0;for(let i=0;i<x.length;i++)diff|=x[i]^y[i];return diff===0;}
const keyValid=k=>typeof k==='string'&&/^[a-zA-Z0-9_-]{16,128}$/.test(k);
const paymentRecord=r=>({id:r.id,bookingId:r.booking,amount:r.amount_cents/100,kind:r.kind,method:r.method,paidOn:r.paid_on,reference:r.reference,notes:r.notes,guest:r.guest,room:r.room,createdAt:r.created_at});
const samePayment=(r,p)=>r.booking===p.bookingId&&r.amount_cents===p.amountCents&&r.kind===p.kind&&r.method===p.method&&r.paid_on===p.paidOn&&r.reference===p.reference&&r.notes===p.notes;
export default {
async fetch(request,env){try{
 if(new URL(request.url).pathname.startsWith('/channel-gateway/'))return handleChannelGateway(request,env);
 if(!env.DB||!env.WORKER_API_SECRET||env.WORKER_API_SECRET.length<32)return json({error:'Worker setup is incomplete.'},503);
 if(!await secretEquals(request.headers.get('Authorization')||'',`Bearer ${env.WORKER_API_SECRET}`))return json({error:'Unauthorized.'},401);
 const db=env.DB;const path=new URL(request.url).pathname;const now=Date.now();
 if(path==='/channel-manager')return handleChannelManager(request,env);
 if(path==='/documents'||path.startsWith('/documents/'))return handleDocuments(request,env);
 if(path==='/health'&&request.method==='GET'){await db.prepare('SELECT id FROM preferences LIMIT 1').all();return json({ok:true,database:true});}
 if(path==='/hotel'&&request.method==='GET'){
  const [b,s,p,c]=await db.batch([db.prepare(bookingQuery+' ORDER BY b.updated DESC'),db.prepare('SELECT data FROM preferences WHERE id=?').bind('hotel'),db.prepare('SELECT * FROM payments ORDER BY COALESCE(paid_on,substr(created_at,1,10)) DESC,created_at DESC,id DESC'),db.prepare('SELECT data FROM preferences WHERE id=?').bind('channel-pages')]);
  return json({bookings:b.results.map(r=>({...JSON.parse(r.data),paid:r.paid_cents/100})),settings:s.results[0]?JSON.parse(s.results[0].data):{rooms:{}},payments:p.results.map(paymentRecord),channelPages:c.results[0]?JSON.parse(c.results[0].data):{}});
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
 if(body.action==='channel-pages'){
  const {partner,pages}=validateChannelPages(body),value=JSON.stringify(pages),key='$.'+JSON.stringify(partner);
  await db.prepare('INSERT INTO preferences(id,data) VALUES(?,json_object(?,json(?))) ON CONFLICT(id) DO UPDATE SET data=json_set(data,?,json(?))').bind('channel-pages',partner,value,key,value).run();
  return json({ok:true,partner,pages});
 }
 if(body.action==='settings'){const settings=validateSettings(body.settings);await db.batch([db.prepare('INSERT INTO preferences(id,data) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').bind('hotel',JSON.stringify(settings)),queueInventoryUpdates(db,new Date().toISOString())]);return json({ok:true});}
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
 return json(await saveBooking(db,body.booking));
}catch(e){if(String(e?.message).includes('payment_balance_limit'))return json({error:'The amount exceeds the current balance available for this payment or refund. Refresh and check the amount.'},409);if(String(e?.message).includes('payment_cancelled'))return json({error:'Cancelled reservations can only receive refunds.'},409);if(String(e?.message).includes('booking_below_paid'))return json({error:'The total cannot be less than the amount already paid. Record a refund first.'},409);if(String(e?.message).includes('UNIQUE constraint failed: occupied'))return json({error:'This room already has a booking for these dates. Choose another room.'},409);if(e instanceof HttpError)return json({error:e.message},e.status);if(e instanceof Error&&e.message.startsWith('Choose valid dates')||e instanceof Error&&e.message.startsWith('Maximum stay'))return json({error:e.message},400);return json({error:'Database operation failed. Check the Worker binding and migrations.'},503);}}
};
