import {rooms,channels,statuses,nights,validDate,today} from '../shared/hotel.js';
import {paymentMethods,cents} from '../shared/payments.js';
import {HttpError} from '../shared/http.js';
import {documentIdValid} from '../shared/documents.js';
export function validateDocumentIds(ids){if(!Array.isArray(ids)||ids.length>20||ids.some(id=>!documentIdValid(id))||new Set(ids).size!==ids.length)throw new HttpError('Choose up to 20 different saved documents for this entry.');return [...ids];}
const text=(v,name,max=2000)=>{if(typeof v!=='string'||v.length>max)throw new HttpError(`Invalid ${name}.`);return v.trim();};
export function validateChannelPages(body){
 if(!body||!channels.slice(3).includes(body.partner)||!Array.isArray(body.pages)||body.pages.length>20)throw new HttpError('Choose a booking partner and up to 20 pages.');
 const ids=new Set(),pages=body.pages.map(page=>{
  if(!page||!documentIdValid(page.id)||ids.has(page.id))throw new HttpError('Choose different valid pages for this partner.');
  ids.add(page.id);const title=text(page.title,'page name',100),address=text(page.url,'page URL',2048);
  if(!title||/[\u0000-\u001f]/.test(title+address))throw new HttpError('Enter a page name and a valid website URL.');
  let url;try{url=new URL(address)}catch{throw new HttpError('Enter a full website URL, starting with https://.');}
  if(!['https:','http:'].includes(url.protocol)||url.username||url.password)throw new HttpError('Use an HTTP or HTTPS website URL without login credentials.');
  return {id:page.id,title,url:url.href};
 });
 return {partner:body.partner,pages};
}
export function validatePayment(p){
 if(!p||typeof p!=='object'||Array.isArray(p))throw new HttpError('Invalid payment.');
 for(const key of ['id','bookingId'])if(typeof p[key]!=='string'||!/^[0-9a-f-]{36}$/.test(p[key]))throw new HttpError('Invalid payment or reservation ID.');
 if(!['Payment','Refund'].includes(p.kind)||!paymentMethods.includes(p.method))throw new HttpError('Choose a valid transaction type and payment method.');
 if(!Number.isFinite(p.amount)||p.amount<=0||p.amount>100000000||Math.abs(cents(p.amount)-p.amount*100)>0.0001)throw new HttpError('Enter an amount greater than zero with at most two decimal places.');
 if(!validDate(p.paidOn)||p.paidOn>today())throw new HttpError('Choose a valid payment date, no later than today.');
 return {id:p.id,bookingId:p.bookingId,kind:p.kind,method:p.method,amountCents:cents(p.amount)*(p.kind==='Refund'?-1:1),paidOn:p.paidOn,reference:text(p.reference,'payment reference',200),notes:text(p.notes,'payment notes',2000)};
}
export function validateBooking(b){if(!b||typeof b!=='object'||Array.isArray(b))throw new HttpError('Invalid booking.');const room=rooms.find(r=>r.id===b.room);if(!room||!channels.includes(b.source)||!statuses.includes(b.status))throw new HttpError('Invalid room, source or status.');const guest=text(b.guest,'guest name',100);if(!guest)throw new HttpError('Enter a guest name.');const dates=nights(b.checkIn,b.checkOut);if(!Number.isInteger(b.guests)||b.guests<1||b.guests>(room.type==='Triple'?3:2))throw new HttpError('Guest count exceeds room capacity.');for(const k of ['total','paid'])if(!Number.isFinite(b[k])||b[k]<0||b[k]>100000000||Math.abs(Math.round(b[k]*100)-b[k]*100)>0.0001)throw new HttpError('Amounts must be non-negative, with at most two decimal places.');if(b.paid>b.total)throw new HttpError('Amount paid cannot exceed the total.');if(b.id!==undefined&&(typeof b.id!=='string'||!/^[0-9a-f-]{36}$/.test(b.id)))throw new HttpError('Invalid booking ID.');return {booking:{...(b.id?{id:b.id}:{}),guest,phone:text(b.phone,'phone',40),room:b.room,checkIn:b.checkIn,checkOut:b.checkOut,guests:b.guests,source:b.source,reference:text(b.reference,'reference',200),status:b.status,total:b.total,paid:b.paid,notes:text(b.notes,'notes')},dates};}
export function validateSettings(s){if(!s||typeof s.rooms!=='object'||Array.isArray(s.rooms)||!s.rooms)throw new HttpError('Invalid settings.');const result={rooms:{}};const names=new Set();for(const room of rooms){const r=s.rooms[room.id];if(r===undefined){if(names.has(room.id.toLowerCase()))throw new HttpError('Room names must be unique.');names.add(room.id.toLowerCase());continue;}const name=text(r.name,'room name',30);if(!name||!['Ready','Cleaning','Maintenance'].includes(r.housekeeping)||!Number.isFinite(r.rate)||r.rate<0||r.rate>10000000)throw new HttpError('Invalid room settings.');if(names.has(name.toLowerCase()))throw new HttpError('Room names must be unique.');names.add(name.toLowerCase());result.rooms[room.id]={name,rate:r.rate,housekeeping:r.housekeeping};}return result;}
