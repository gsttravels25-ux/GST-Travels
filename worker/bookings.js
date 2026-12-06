import {validateBooking,validateDocumentIds} from './validation.js';
import {today} from '../shared/hotel.js';
import {cents} from '../shared/payments.js';
import {documentMatchesGuest} from '../shared/documents.js';
import {HttpError} from '../shared/http.js';
import {queueInventoryUpdates} from '../shared/channel-manager.js';
export const bookingQuery='SELECT b.data, COALESCE((SELECT SUM(amount_cents) FROM payments WHERE booking=b.id),0) AS paid_cents FROM bookings b';
export async function saveBooking(db,input,{newId,before=[],after=[]}={}){
 const {booking:b,dates}=validateBooking(input);
 let previousBooking;
 if(b.id){const existing=await db.prepare(bookingQuery+' WHERE b.id=?').bind(b.id).first();if(!existing)throw new HttpError('Booking not found.',404);if(cents(b.paid)!==existing.paid_cents)throw new HttpError('The paid balance has changed. Refresh the reservation and use Payments to record payments or refunds.',409);previousBooking=JSON.parse(existing.data);}
 const documentIds=validateDocumentIds(input.documentIds===undefined?previousBooking?.documentIds||[]:input.documentIds);
 if(b.status==='Checked in'&&!documentIds.length)throw new HttpError('Attach at least one customer document before saving a checked-in entry.');
 if(documentIds.length){
  const found=await db.prepare('SELECT id,guest_name,phone FROM guest_documents WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(documentIds)).all();
  if(found.results.length!==documentIds.length)throw new HttpError('A selected document could not be found. Upload it or select another saved document.');
  if(found.results.some(d=>!documentMatchesGuest({guestName:d.guest_name,phone:d.phone},b.guest,b.phone)))throw new HttpError('Selected documents must match the guest name and phone number on this entry.');
 }
 b.documentIds=documentIds;
 const id=b.id||newId||crypto.randomUUID();const record={...b,id,paid:0};const timestamp=new Date().toISOString();
 // D1 batch is transactional. A conflicting room/night rolls back the entire edit.
 const commands=[...before,db.prepare('DELETE FROM occupied WHERE booking=?').bind(id),db.prepare('INSERT INTO bookings(id,data,updated) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,updated=excluded.updated').bind(id,JSON.stringify(record),timestamp)];
 if(!b.id&&b.paid>0)commands.push(db.prepare('INSERT INTO payments(id,booking,amount_cents,kind,method,paid_on,notes,guest,room,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(),id,cents(b.paid),'Payment','Unspecified',today(),'Initial payment entered when creating the reservation.',b.guest,b.room,timestamp));
 if(['Confirmed','Checked in'].includes(b.status))commands.push(db.prepare('INSERT INTO occupied(room,date,booking) SELECT ?,value,? FROM json_each(?)').bind(b.room,id,JSON.stringify(dates)));
 commands.push(queueInventoryUpdates(db,timestamp),...after);
 await db.batch(commands);return {ok:true,id};
}
