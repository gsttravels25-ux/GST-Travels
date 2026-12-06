import {test,before,beforeEach,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {Miniflare} from 'miniflare';
import {filterStays} from '../shared/stays.js';
import {today} from '../shared/hotel.js';

let mf,db;const secret='channel-manager-tests-only-secret-'.repeat(3);
const mapping={externalRoomTypeId:'double',name:'Double rooms',roomIds:['G01','G02'],rate:1200};
const reservation=(extra={})=>({deliveryId:crypto.randomUUID(),reservationId:'OTA-123',propertyId:'hotel-surya',updatedAt:'2029-01-01T10:00:00Z',action:'upsert',guest:'Channel guest',phone:'9876543210',roomTypeId:'double',roomCount:1,checkIn:'2030-01-01',checkOut:'2030-01-03',guests:2,total:2400,currency:'INR',notes:'',...extra});
async function worker(path,body,token=secret){return mf.dispatchFetch('https://worker.test'+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});}
async function hotel(){return (await worker('/hotel')).json()}
async function manager(partner='Traveloka'){return (await worker('/channel-manager?partner='+encodeURIComponent(partner)+'&start=2030-01-01')).json()}
async function saveConfig(partner='Traveloka',mappings=[mapping],propertyId='hotel-surya'){const response=await worker('/channel-manager',{action:'save-connection',partner,propertyId,mappings});assert.equal(response.status,200,await response.clone().text());return response.json()}
async function importEvent(event=reservation(),partner='Traveloka'){const response=await worker('/channel-manager',{action:'import-event',partner,event});assert.equal(response.status,200,await response.clone().text());return (await response.json()).event}
async function enable(partner='Traveloka'){
 await saveConfig(partner);const key=await (await worker('/channel-manager',{action:'rotate-key',partner})).json();
 const response=await worker('/channel-manager',{action:'toggle-receiver',partner,accepting:true});assert.equal(response.status,200,await response.clone().text());return key.secret;
}
before(async()=>{
 mf=new Miniflare({modules:true,modulesRules:[{type:'ESModule',include:['**/*.js'],fallthrough:true}],scriptPath:fileURLToPath(new URL('../worker/index.js',import.meta.url)),modulesRoot:fileURLToPath(new URL('..',import.meta.url)),compatibilityDate:'2026-08-01',bindings:{WORKER_API_SECRET:secret},d1Databases:['DB'],r2Buckets:['DOCUMENTS']});db=await mf.getD1Database('DB');
 const folder=new URL('../worker/migrations/',import.meta.url);for(const file of (await readdir(folder)).filter(name=>name.endsWith('.sql')).sort()){const sql=await readFile(new URL(file,folder),'utf8');for(const stmt of sql.split(/;\s*(?=CREATE|INSERT|$)/).map(value=>value.trim()).filter(Boolean))await db.prepare(stmt).run()}
});
beforeEach(async()=>{for(const table of ['payments','occupied','guest_documents','bookings','channel_reservations','channel_events','channel_connections','channel_sync_queue','preferences'])await db.prepare('DELETE FROM '+table).run()});
after(async()=>{await mf?.dispose()});

test('connection settings persist and invalid mappings cannot replace them',async()=>{
 await saveConfig();let data=await manager();assert.equal(data.connections[0].propertyId,'hotel-surya');assert.deepEqual(data.connections[0].mappings,[mapping]);assert.equal(data.connections[0].accepting,false);
 for(const change of [{partner:'Unknown'},{propertyId:''},{mappings:[{...mapping,roomIds:['fake']}]},{mappings:[mapping,mapping]},{mappings:[{...mapping,rate:-1}]}]){const response=await worker('/channel-manager',{action:'save-connection',partner:'Traveloka',propertyId:'hotel-surya',mappings:[mapping],...change});assert.equal(response.status,400)}
 data=await manager();assert.deepEqual(data.connections[0].mappings,[mapping]);
});

test('the adapter receiver requires a scoped integration key and can be paused or rotated',async()=>{
 assert.equal((await worker('/channel-manager',undefined,'bad')).status,401);await saveConfig();
 assert.equal((await worker('/channel-manager',{action:'toggle-receiver',partner:'Traveloka',accepting:true})).status,400);
 const key=await enable();assert.equal((await worker('/channel-gateway/traveloka',undefined,'bad')).status,401);
 assert.equal((await worker('/channel-gateway/agoda',undefined,key)).status,401);
 let data=await manager();assert.equal(data.connections[0].keyConfigured,true);assert.ok(!JSON.stringify(data).includes(key));assert.equal(data.connections[0].secret_hash,undefined);
 const stored=await db.prepare('SELECT secret_hash FROM channel_connections WHERE partner=?').bind('Traveloka').first();assert.notEqual(stored.secret_hash,key);
 await worker('/channel-manager',{action:'toggle-receiver',partner:'Traveloka',accepting:false});assert.equal((await worker('/channel-gateway/traveloka',undefined,key)).status,503);
 const changed=await (await worker('/channel-manager',{action:'rotate-key',partner:'Traveloka'})).json();assert.notEqual(changed.secret,key);assert.equal((await worker('/channel-gateway/traveloka',undefined,key)).status,401);
 await saveConfig('Traveloka',[mapping],'different-property');data=await manager();assert.equal(data.connections[0].keyConfigured,false);assert.equal(data.connections[0].accepting,false);
});

test('an adapter reservation automatically appears in Guest stays and reduces shared inventory',async()=>{
 const key=await enable();await saveConfig('Agoda');const event=reservation();
 const response=await worker('/channel-gateway/traveloka',event,key);assert.equal(response.status,200,await response.clone().text());assert.equal((await response.json()).event.state,'Imported');
 const data=await hotel(),stays=filterStays(data.bookings,'Confirmed');assert.equal(stays.length,1);assert.equal(stays[0].source,'Traveloka');assert.equal(stays[0].reference,event.reservationId);assert.equal(stays[0].paid,0);
 const inventory=await (await worker('/channel-gateway/traveloka?start=2030-01-01&days=3',undefined,key)).json();assert.deepEqual(inventory.inventory.map(item=>item.available),[1,1,2]);
 const other=await manager('Agoda');assert.equal(other.inventory.inventory[0].available,1);assert.ok(other.queue.find(item=>item.partner==='Agoda').revision>1);
});

test('duplicate and concurrent deliveries cannot create duplicate bookings or payments',async()=>{
 const key=await enable(),event=reservation();const responses=await Promise.all(Array.from({length:4},()=>worker('/channel-gateway/traveloka',event,key)));
 for(const response of responses){assert.equal(response.status,200);assert.equal((await response.json()).event.state,'Imported')}
 const repeated=await importEvent({...event,deliveryId:crypto.randomUUID()});assert.equal(repeated.state,'Ignored');assert.equal((await hotel()).bookings.length,1);assert.equal((await hotel()).payments.length,0);
 assert.equal((await worker('/channel-gateway/traveloka',{...event,total:3000},key)).status,409);
});

test('modifications retain the same stay and recorded payments, while older updates are ignored',async()=>{
 await saveConfig();const first=await importEvent(),booking=(await hotel()).bookings[0];
 const payment={id:crypto.randomUUID(),bookingId:booking.id,kind:'Payment',amount:400,method:'Cash',paidOn:today(),reference:'receipt',notes:''};assert.equal((await worker('/hotel',{action:'payment',payment})).status,200);
 const modified=await importEvent(reservation({updatedAt:'2029-01-02T10:00:00Z',checkOut:'2030-01-04',total:3600}));assert.equal(modified.state,'Imported');assert.equal(modified.bookingId,first.bookingId);
 const current=(await hotel()).bookings[0];assert.equal(current.total,3600);assert.equal(current.paid,400);assert.equal(current.checkOut,'2030-01-04');assert.equal((await hotel()).bookings.length,1);
 const stale=await importEvent(reservation({updatedAt:'2028-01-01T10:00:00Z'}));assert.equal(stale.state,'Ignored');assert.equal((await hotel()).bookings[0].total,3600);
 const conflict=await importEvent(reservation({updatedAt:'2029-01-02T10:00:00Z',total:2000}));assert.equal(conflict.state,'Needs review');assert.equal((await hotel()).bookings[0].total,3600);
});

test('cancellations release inventory and retain the stay; early cancellations prevent stale resurrection',async()=>{
 await saveConfig();await importEvent();const cancelled=await importEvent(reservation({action:'cancel',updatedAt:'2029-02-01T10:00:00Z'}));assert.equal(cancelled.state,'Imported');assert.equal(filterStays((await hotel()).bookings,'Cancelled').length,1);assert.equal((await manager()).inventory.inventory[0].available,2);
 const early=await importEvent(reservation({action:'cancel',reservationId:'OTA-EARLY',updatedAt:'2029-03-01T10:00:00Z'}));assert.equal(early.state,'Ignored');
 const older=await importEvent(reservation({reservationId:'OTA-EARLY'}));assert.equal(older.state,'Ignored');assert.equal((await hotel()).bookings.length,1);
});

test('unmapped rooms and multi-room bookings wait for review and can be retried after mapping',async()=>{
 await saveConfig();const pending=await importEvent(reservation({roomTypeId:'new-type'}));assert.equal(pending.state,'Needs review');assert.equal((await hotel()).bookings.length,0);
 await saveConfig('Traveloka',[{...mapping,externalRoomTypeId:'new-type'}]);const retried=await worker('/channel-manager',{action:'retry-event',eventId:pending.id});assert.equal((await retried.json()).event.state,'Imported');
 const multi=await importEvent(reservation({reservationId:'MULTI',roomTypeId:'new-type',roomCount:2}));assert.equal(multi.state,'Needs review');assert.equal((await hotel()).bookings.length,1);
});

test('room conflicts roll back the reservation revision and become retryable',async()=>{
 await saveConfig('Traveloka',[{...mapping,roomIds:['G01']}]);const first=await importEvent();
 const blocked={guest:'Another guest',phone:'',room:'G01',checkIn:'2030-01-05',checkOut:'2030-01-07',guests:1,source:'Walk-in',reference:'',status:'Confirmed',total:2000,paid:0,notes:''};const occupied=await (await worker('/hotel',{action:'booking',booking:blocked})).json();
 const failed=await importEvent(reservation({updatedAt:'2029-01-03T10:00:00Z',checkIn:'2030-01-05',checkOut:'2030-01-07'}));assert.equal(failed.state,'Needs review');assert.equal((await hotel()).bookings.find(item=>item.id===first.bookingId).checkIn,'2030-01-01');
 const revision=await db.prepare('SELECT revision FROM channel_reservations WHERE reservation_id=?').bind('OTA-123').first();assert.equal(revision.revision,'2029-01-01T10:00:00.000Z');
 assert.equal((await worker('/hotel',{action:'booking',booking:{...blocked,id:occupied.id,status:'Cancelled'}})).status,200);
 const retry=await (await worker('/channel-manager',{action:'retry-event',eventId:failed.id})).json();assert.equal(retry.event.state,'Imported');assert.equal((await hotel()).bookings.find(item=>item.id===first.bookingId).checkIn,'2030-01-05');
});

test('inventory acknowledgements cannot clear newer changes, and housekeeping affects availability',async()=>{
 const key=await enable();const first=await (await worker('/channel-gateway/traveloka?start=2030-01-01',undefined,key)).json();await importEvent();
 assert.equal((await worker('/channel-gateway/traveloka',{action:'ack',propertyId:'hotel-surya',revision:first.revision},key)).status,200);
 let data=await manager();assert.ok(data.queue[0].revision>data.queue[0].acknowledgedRevision);
 assert.equal((await worker('/channel-gateway/traveloka',{action:'ack',propertyId:'hotel-surya',revision:99999},key)).status,409);
 const settings={rooms:{G02:{name:'G02',rate:1200,housekeeping:'Cleaning'}}};assert.equal((await worker('/hotel',{action:'settings',settings})).status,200);
 data=await manager();assert.equal(data.inventory.inventory[0].available,0);
 assert.equal((await worker('/channel-gateway/traveloka',{action:'ack',propertyId:'hotel-surya',revision:data.queue[0].revision},key)).status,200);
 const current=(await manager()).queue[0];assert.equal(current.revision,current.acknowledgedRevision);
});

test('invalid events are rejected before creating stays or reservation history',async()=>{
 await saveConfig();for(const extra of [{currency:'USD'},{updatedAt:'2029-02-31T10:00:00Z'},{updatedAt:'bad'},{total:-1},{checkOut:'2030-01-01'},{guest:''},{guests:0},{propertyId:'wrong'}]){const response=await worker('/channel-manager',{action:'import-event',partner:'Traveloka',event:reservation(extra)});assert.equal(response.status,400,await response.clone().text())}
 assert.equal((await hotel()).bookings.length,0);assert.equal((await manager()).totalEvents,0);
});

test('partner updates preserve check-in documents and cannot cancel an occupied stay',async()=>{
 await saveConfig();await importEvent();const booking=(await hotel()).bookings[0],documentId=crypto.randomUUID();
 const document={id:documentId,guestName:booking.guest,phone:booking.phone,bookingId:booking.id,title:'Guest ID',kind:'Identity document',filename:'id.png',mime:'image/png',base64:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aL5sAAAAASUVORK5CYII='};
 assert.equal((await worker('/documents',document)).status,200);
 assert.equal((await worker('/hotel',{action:'booking',booking:{...booking,status:'Checked in',documentIds:[documentId]}})).status,200);
 const changed=await importEvent(reservation({updatedAt:'2029-01-02T10:00:00Z',total:3000}));assert.equal(changed.state,'Imported');
 let current=(await hotel()).bookings[0];assert.equal(current.status,'Checked in');assert.deepEqual(current.documentIds,[documentId]);assert.equal(current.total,3000);
 const cancelled=await importEvent(reservation({action:'cancel',updatedAt:'2029-01-03T10:00:00Z'}));assert.equal(cancelled.state,'Needs review');
 current=(await hotel()).bookings[0];assert.equal(current.status,'Checked in');assert.equal((await manager()).inventory.inventory[0].available,1);
 assert.equal((await worker('/hotel',{action:'booking',booking:{...current,status:'Checked out'}})).status,200);
 const checkout=await importEvent(reservation({action:'cancel',updatedAt:'2029-01-04T10:00:00Z'}));assert.equal(checkout.state,'Needs review');assert.equal((await hotel()).bookings[0].status,'Checked out');
});

test('concurrent reservation revisions keep the newest update on the same stay',async()=>{
 const key=await enable();
 const responses=await Promise.all([
  worker('/channel-gateway/traveloka',reservation({updatedAt:'2029-01-03T10:00:00Z',total:3000}),key),
  worker('/channel-gateway/traveloka',reservation({updatedAt:'2029-01-02T10:00:00Z',total:2000}),key),
  worker('/channel-gateway/traveloka',reservation({updatedAt:'2029-01-01T10:00:00Z',total:1000}),key)
 ]);
 for(const response of responses){assert.equal(response.status,200);assert.ok(['Imported','Ignored'].includes((await response.json()).event.state))}
 const data=await hotel();assert.equal(data.bookings.length,1);assert.equal(data.bookings[0].total,3000);assert.equal(data.payments.length,0);
});

test('activity uses separate 10 or 20 item pages and can be filtered by partner',async()=>{
 await saveConfig();await saveConfig('Agoda');const ids=[];
 for(let index=0;index<21;index++){const event=await importEvent(reservation({action:'cancel',reservationId:'CANCEL-'+index}));ids.push(event.id)}
 await importEvent(reservation({action:'cancel',reservationId:'OTHER-PARTNER'}),'Agoda');
 for(const limit of [10,20]){
  const found=[];
  for(let offset=0;offset<21;offset+=limit){const response=await worker(`/channel-manager?partner=Traveloka&limit=${limit}&offset=${offset}`);assert.equal(response.status,200);const page=await response.json();assert.equal(page.totalEvents,21);assert.equal(page.events.length,Math.min(limit,21-offset));found.push(...page.events.map(event=>event.id))}
  assert.deepEqual([...found].sort(),[...ids].sort());
 }
 assert.equal((await worker('/channel-manager?limit=100')).status,400);
 assert.equal((await worker('/channel-manager?offset=-1')).status,400);
});
