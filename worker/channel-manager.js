import {json,readJSON,HttpError} from '../shared/http.js';
import {rooms,nights,today,validDate} from '../shared/hotel.js';
import {channelPartners,validateChannelConnection,validateChannelEvent} from '../shared/channel-manager.js';
import {saveBooking,bookingQuery} from './bookings.js';

const hash=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),byte=>byte.toString(16).padStart(2,'0')).join('');
const parse=fn=>{try{return fn()}catch(error){throw new HttpError(error.message)}};
const partnerValid=partner=>channelPartners.some(item=>item.partner===partner);
const publicConnection=row=>({partner:row.partner,propertyId:row.property_id,mappings:JSON.parse(row.mappings),accepting:!!row.accepting,keyConfigured:!!row.secret_hash,updatedAt:row.updated_at});
const publicEvent=row=>({id:row.id,partner:row.partner,reservationId:row.reservation_id,action:row.action,state:row.state,message:row.message,bookingId:row.booking_id,receivedAt:row.received_at,processedAt:row.processed_at,origin:row.origin,payload:JSON.parse(row.payload)});
const eventById=(db,id)=>db.prepare('SELECT * FROM channel_events WHERE id=?').bind(id).first();
const connectionByPartner=(db,partner)=>db.prepare('SELECT * FROM channel_connections WHERE partner=?').bind(partner).first();
const reservationById=(db,event)=>db.prepare('SELECT * FROM channel_reservations WHERE partner=? AND property_id=? AND reservation_id=?').bind(event.partner,event.property_id,event.reservation_id).first();
async function setEvent(db,id,state,message,bookingId=null){await db.prepare("UPDATE channel_events SET state=?,message=?,booking_id=?,processed_at=? WHERE id=? AND state IN ('Pending','Needs review')").bind(state,message,bookingId,new Date().toISOString(),id).run();return publicEvent(await eventById(db,id));}
async function bookingIdFor(event){const key=await hash(JSON.stringify([event.partner,event.property_id,event.reservation_id]));return `${key.slice(0,8)}-${key.slice(8,12)}-5${key.slice(13,16)}-a${key.slice(17,20)}-${key.slice(20,32)}`;}

export async function processChannelEvent(db,id){
 const row=await eventById(db,id);if(!row)throw new HttpError('Booking update not found.',404);
 if(['Imported','Ignored'].includes(row.state))return publicEvent(row);
 const payload=JSON.parse(row.payload),bookingId=await bookingIdFor(row),linked=await reservationById(db,row);
 if(linked&&row.revision<linked.revision)return setEvent(db,id,'Ignored','An older update was skipped.',linked.booking_id);
 if(linked&&row.revision===linked.revision){
  if(row.payload_hash===linked.payload_hash)return setEvent(db,id,'Ignored','This reservation version was already applied.',linked.booking_id);
  return setEvent(db,id,'Needs review','Two different updates have the same timestamp. Confirm the latest reservation with the partner.',linked.booking_id);
 }
 const reservationCommand=db.prepare('INSERT INTO channel_reservations(partner,property_id,reservation_id,booking_id,revision,payload_hash) VALUES(?,?,?,?,?,?) ON CONFLICT(partner,property_id,reservation_id) DO UPDATE SET revision=excluded.revision,payload_hash=excluded.payload_hash').bind(row.partner,row.property_id,row.reservation_id,bookingId,row.revision,row.payload_hash);
 try{
  const connection=await connectionByPartner(db,row.partner);
  if(!connection||connection.property_id!==row.property_id)throw new HttpError('The event property ID does not match the saved partner connection.');
  const stored=await db.prepare(bookingQuery+' WHERE b.id=?').bind(bookingId).first(),previous=stored?{...JSON.parse(stored.data),paid:stored.paid_cents/100}:null;
  if(payload.action==='cancel'&&!previous){
   await db.batch([reservationCommand,db.prepare("UPDATE channel_events SET state='Ignored',message=?,processed_at=? WHERE id=?").bind('Cancellation recorded. The reservation had not been imported.',new Date().toISOString(),id)]);
   return publicEvent(await eventById(db,id));
  }
  if(payload.action==='cancel'&&['Checked in','Checked out'].includes(previous.status))throw new HttpError('This guest has already checked in or out. Review the cancellation before changing the stay.');
  if(payload.action==='upsert'&&previous?.status==='Cancelled')throw new HttpError('This reservation is cancelled in Guest stays. Review it before reinstating the partner booking.');
  let booking;
  if(payload.action==='cancel')booking={...previous,status:'Cancelled'};
  else{
   if(payload.roomCount!==1)throw new HttpError('Multi-room reservations need review. Split this reservation into individual stays before importing.');
   const mapping=JSON.parse(connection.mappings).find(item=>item.externalRoomTypeId===payload.roomTypeId);
   if(!mapping)throw new HttpError('Map partner room type '+payload.roomTypeId+' before retrying this booking.');
   const occupied=await db.prepare('SELECT DISTINCT room FROM occupied WHERE room IN (SELECT value FROM json_each(?)) AND date>=? AND date<? AND booking<>?').bind(JSON.stringify(mapping.roomIds),payload.checkIn,payload.checkOut,bookingId).all();
   const used=new Set(occupied.results.map(item=>item.room)),preferences=await db.prepare('SELECT data FROM preferences WHERE id=?').bind('hotel').first(),settings=preferences?JSON.parse(preferences.data):{rooms:{}};
   const candidates=previous?[previous.room,...mapping.roomIds.filter(room=>room!==previous.room)]:mapping.roomIds;
   const room=candidates.find(id=>mapping.roomIds.includes(id)&&!used.has(id)&&(settings.rooms[id]?.housekeeping||'Ready')==='Ready'&&payload.guests<=(rooms.find(item=>item.id===id)?.type==='Triple'?3:2));
   if(!room)throw new HttpError('No mapped room is available for these dates and this guest count. Resolve the room conflict, then retry.');
   if(previous&&['Checked in','Checked out'].includes(previous.status)&&room!==previous.room)throw new HttpError('This update would move a guest who has already checked in or out. Review the room change first.');
   booking={...(previous||{}),guest:payload.guest,phone:payload.phone,room,checkIn:payload.checkIn,checkOut:payload.checkOut,guests:payload.guests,source:row.partner,reference:row.reservation_id,status:previous?.status||'Confirmed',total:payload.total,paid:previous?.paid||0,notes:previous?.notes||payload.notes,documentIds:previous?.documentIds||[]};
  }
  const message=payload.action==='cancel'?'Cancellation applied to Guest stays.':'Reservation saved in room '+booking.room+'.';
  await saveBooking(db,booking,{newId:bookingId,before:[reservationCommand],after:[db.prepare("UPDATE channel_events SET state='Imported',message=?,booking_id=?,processed_at=? WHERE id=?").bind(message,bookingId,new Date().toISOString(),id)]});
  return publicEvent(await eventById(db,id));
 }catch(error){
  const message=String(error?.message||'');
  if(message.includes('channel_stale_revision')||message.includes('channel_duplicate_revision'))return setEvent(db,id,'Ignored','A newer or identical reservation version was already applied.',bookingId);
  const reason=error instanceof HttpError?error.message:message.includes('UNIQUE constraint failed: occupied')?'The mapped room was reserved by another stay. Resolve the conflict, then retry.':message.includes('booking_below_paid')?'The updated total is below the recorded payments. Review the amount and payment history.':message.includes('channel_conflicting_revision')?'Different updates have the same timestamp. Confirm the latest version with the partner.':'The booking could not be applied. Review the details and retry.';
  return setEvent(db,id,'Needs review',reason,linked?.booking_id||null);
 }
}

export async function receiveChannelEvent(db,partner,body,origin='Adapter'){
 const payload=parse(()=>validateChannelEvent(body)),connection=await connectionByPartner(db,partner);
 if(!connection||connection.property_id!==payload.propertyId)throw new HttpError('The property ID does not match this partner connection.');
 const {deliveryId,...content}=payload,payloadHash=await hash(JSON.stringify(content));
 await db.prepare("INSERT INTO channel_events(id,partner,property_id,delivery_id,reservation_id,revision,action,payload,payload_hash,origin,state,received_at) VALUES(?,?,?,?,?,?,?,?,?,?,'Pending',?) ON CONFLICT(partner,property_id,delivery_id) DO NOTHING").bind(crypto.randomUUID(),partner,payload.propertyId,deliveryId,payload.reservationId,payload.updatedAt,payload.action,JSON.stringify(payload),payloadHash,origin,new Date().toISOString()).run();
 const row=await db.prepare('SELECT * FROM channel_events WHERE partner=? AND property_id=? AND delivery_id=?').bind(partner,payload.propertyId,deliveryId).first();
 if(row.payload_hash!==payloadHash)throw new HttpError('This delivery ID was already used with different booking details.',409);
 return row.state==='Pending'?processChannelEvent(db,row.id):publicEvent(row);
}

export async function channelInventory(db,connection,start=today(),days=7){
 if(!validDate(start)||!Number.isInteger(days)||days<1||days>31)throw new HttpError('Choose a valid inventory date and 1 to 31 days.');
 const end=new Date(start+'T12:00:00Z');end.setUTCDate(end.getUTCDate()+days);const dates=nights(start,end.toISOString().slice(0,10));
 const [occupied,preferences,queue]=await db.batch([db.prepare('SELECT room,date FROM occupied WHERE date>=? AND date<?').bind(start,end.toISOString().slice(0,10)),db.prepare('SELECT data FROM preferences WHERE id=?').bind('hotel'),db.prepare('SELECT * FROM channel_sync_queue WHERE partner=?').bind(connection.partner)]);
 const used=new Set(occupied.results.map(item=>item.room+'|'+item.date)),settings=preferences.results[0]?JSON.parse(preferences.results[0].data):{rooms:{}};
 const inventory=JSON.parse(connection.mappings).flatMap(mapping=>dates.map(date=>({date,roomTypeId:mapping.externalRoomTypeId,name:mapping.name,rate:mapping.rate,total:mapping.roomIds.length,available:mapping.roomIds.filter(id=>!used.has(id+'|'+date)&&(settings.rooms[id]?.housekeeping||'Ready')==='Ready').length})));
 return {contract:'hotel-surya-adapter-v1',partner:connection.partner,propertyId:connection.property_id,currency:'INR',revision:queue.results[0]?.revision||0,inventory};
}

function channelError(error){
 if(error instanceof HttpError)return json({error:error.message},error.status);
 if(String(error?.message).includes('no such table: channel_'))return json({error:'Apply the 0004_channel_manager.sql database migration to finish channel manager setup.'},503);
 return json({error:'The channel manager could not complete the request. Retry after checking the database setup.'},503);
}

export async function handleChannelManager(request,env){try{
 const db=env.DB,url=new URL(request.url);
 if(request.method==='GET'){
  const partner=url.searchParams.get('partner')||'',limit=Number(url.searchParams.get('limit')||10),offset=Number(url.searchParams.get('offset')||0);
  if(partner&&!partnerValid(partner)||![10,20].includes(limit)||!Number.isInteger(offset)||offset<0||offset>100000)throw new HttpError('Choose a valid partner and page.');
  const [connections,events,count,queue,stats]=await db.batch([db.prepare('SELECT * FROM channel_connections ORDER BY partner'),db.prepare('SELECT * FROM channel_events WHERE (?=\'\' OR partner=?) ORDER BY received_at DESC,id DESC LIMIT ? OFFSET ?').bind(partner,partner,limit,offset),db.prepare('SELECT COUNT(*) AS count FROM channel_events WHERE (?=\'\' OR partner=?)').bind(partner,partner),db.prepare('SELECT * FROM channel_sync_queue'),db.prepare("SELECT COUNT(*) AS total,SUM(state='Needs review') AS review,SUM(state='Imported') AS imported FROM channel_events")]);
  const connection=connections.results.find(item=>item.partner===partner);
  return json({connections:connections.results.map(publicConnection),events:events.results.map(publicEvent),totalEvents:count.results[0].count,queue:queue.results.map(row=>({partner:row.partner,revision:row.revision,acknowledgedRevision:row.acknowledged_revision,updatedAt:row.updated_at,acknowledgedAt:row.acknowledged_at})),stats:stats.results[0],gatewayUrl:connection?url.origin+'/channel-gateway/'+channelPartners.find(item=>item.partner===partner).slug:'',inventory:connection?await channelInventory(db,connection,url.searchParams.get('start')||today()):null});
 }
 if(request.method!=='POST')throw new HttpError('Use GET or POST.',405);
 const body=await readJSON(request),now=new Date().toISOString();
 if(!body||typeof body!=='object'||Array.isArray(body))throw new HttpError('Send a channel manager action.');
 if(body.action==='save-connection'){
  const config=parse(()=>validateChannelConnection(body));
  await db.batch([db.prepare('INSERT INTO channel_connections(partner,property_id,mappings,updated_at) VALUES(?,?,?,?) ON CONFLICT(partner) DO UPDATE SET accepting=CASE WHEN property_id<>excluded.property_id OR json_array_length(excluded.mappings)=0 THEN 0 ELSE accepting END,secret_hash=CASE WHEN property_id<>excluded.property_id THEN NULL ELSE secret_hash END,property_id=excluded.property_id,mappings=excluded.mappings,updated_at=excluded.updated_at').bind(config.partner,config.propertyId,JSON.stringify(config.mappings),now),db.prepare('INSERT INTO channel_sync_queue(partner,updated_at) VALUES(?,?) ON CONFLICT(partner) DO UPDATE SET revision=revision+1,updated_at=excluded.updated_at').bind(config.partner,now)]);
  return json({ok:true,connection:publicConnection(await connectionByPartner(db,config.partner))});
 }
 if(body.action==='import-event'){
  if(!partnerValid(body.partner))throw new HttpError('Choose a valid booking partner.');
  return json({ok:true,event:await receiveChannelEvent(db,body.partner,body.event,'Admin')});
 }
 if(body.action==='retry-event'){
  const event=await eventById(db,body.eventId||'');if(!event)throw new HttpError('Booking update not found.',404);
  return json({ok:true,event:await processChannelEvent(db,event.id)});
 }
 if(!partnerValid(body.partner))throw new HttpError('Choose a valid booking partner.');
 const connection=await connectionByPartner(db,body.partner);if(!connection)throw new HttpError('Save this partner connection first.');
 if(body.action==='rotate-key'){
  const secret=Array.from(crypto.getRandomValues(new Uint8Array(32)),byte=>byte.toString(16).padStart(2,'0')).join('');
  await db.prepare('UPDATE channel_connections SET secret_hash=?,updated_at=? WHERE partner=?').bind(await hash(secret),now,body.partner).run();
  return json({ok:true,secret});
 }
 if(body.action==='toggle-receiver'){
  if(typeof body.accepting!=='boolean')throw new HttpError('Choose whether to accept adapter traffic.');
  if(body.accepting&&(!connection.secret_hash||!JSON.parse(connection.mappings).length))throw new HttpError('Map rooms and generate an integration key before enabling the adapter receiver.');
  await db.prepare('UPDATE channel_connections SET accepting=?,updated_at=? WHERE partner=?').bind(body.accepting?1:0,now,body.partner).run();return json({ok:true});
 }
 throw new HttpError('Unknown channel manager action.');
}catch(error){return channelError(error)}}

export async function handleChannelGateway(request,env){try{
 if(!env.DB)throw new HttpError('Channel manager database is unavailable.',503);
 const url=new URL(request.url),slug=url.pathname.split('/')[2],partner=channelPartners.find(item=>item.slug===slug)?.partner;
 if(!partner||url.pathname!=='/channel-gateway/'+slug)throw new HttpError('Channel endpoint not found.',404);
 const connection=await connectionByPartner(env.DB,partner),authorization=request.headers.get('Authorization')||'',token=authorization.startsWith('Bearer ')?authorization.slice(7):'';
 if(!connection?.secret_hash||token.length!==64)throw new HttpError('Invalid integration key.',401);
 const digest=await hash(token);let mismatch=0;for(let index=0;index<digest.length;index++)mismatch|=digest.charCodeAt(index)^connection.secret_hash.charCodeAt(index);
 if(mismatch)throw new HttpError('Invalid integration key.',401);
 if(!connection.accepting)throw new HttpError('This partner adapter receiver is paused.',503);
 if(request.method==='GET')return json(await channelInventory(env.DB,connection,url.searchParams.get('start')||today(),Number(url.searchParams.get('days')||7)));
 if(request.method!=='POST')throw new HttpError('Use GET or POST.',405);
 const body=await readJSON(request);
 if(!body||typeof body!=='object'||Array.isArray(body))throw new HttpError('Send a reservation event or inventory acknowledgement.');
 if(body.action==='ack'){
  if(body.propertyId!==connection.property_id||!Number.isInteger(body.revision)||body.revision<1)throw new HttpError('Include the matching property ID and inventory revision.');
  const current=await env.DB.prepare('SELECT * FROM channel_sync_queue WHERE partner=?').bind(partner).first();
  if(body.revision>current.revision)throw new HttpError('This inventory revision has not been generated.',409);
  await env.DB.prepare('UPDATE channel_sync_queue SET acknowledged_revision=MAX(acknowledged_revision,?),acknowledged_at=? WHERE partner=?').bind(body.revision,new Date().toISOString(),partner).run();return json({ok:true});
 }
 return json({ok:true,event:await receiveChannelEvent(env.DB,partner,body)});
}catch(error){return channelError(error)}}
