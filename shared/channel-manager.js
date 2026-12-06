import {channels,rooms,nights,validDate} from './hotel.js';

const setupLinks={
 'MakeMyTrip':'https://ingommt.freshdesk.com/support/solutions/folders/81000143618',
 'Goibibo':'https://ingommt.freshdesk.com/support/solutions/folders/81000143618',
 'Booking.com':'https://connect.booking.com/',
 'Agoda':'https://developer.agoda.com/supply',
 'Expedia':'https://developers.expediagroup.com/supply/lodging',
 'Airbnb':'https://developer.airbnb.com/',
 'Cleartrip':'https://www.cleartrip.com/faq/api/',
 'Yatra':'https://partner.yatra.com/',
 'Trip.com':'https://connect.trip.com/',
 'Traveloka':'https://developer.connect.traveloka.com/',
 'Tiket.com':'https://tix.tiket.com/en/help-center/property-details/channel-manager'
};
export const channelPartners=channels.slice(3).map(partner=>({partner,slug:partner.toLowerCase().replace(/[^a-z0-9]+/g,'-'),setupUrl:setupLinks[partner]}));
export const queueInventoryUpdates=(db,now)=>db.prepare('UPDATE channel_sync_queue SET revision=revision+1,updated_at=?').bind(now);

const field=(value,name,max=100)=>{
 if(typeof value!=='string'||value.trim().length>max||/[\u0000-\u001f]/.test(value))throw Error(`Enter a valid ${name}.`);
 return value.trim();
};
export function validateChannelConnection(body){
 if(!body||!channelPartners.some(item=>item.partner===body.partner))throw Error('Choose a valid booking partner.');
 const propertyId=field(body.propertyId,'partner property ID');if(!propertyId)throw Error('Enter the property ID supplied by this partner.');
 if(!Array.isArray(body.mappings)||body.mappings.length>18)throw Error('Choose up to 18 room mappings.');
 const externalIds=new Set(),mappedRooms=new Set();
 const mappings=body.mappings.map(mapping=>{
  if(!mapping||typeof mapping!=='object')throw Error('Choose valid room mappings.');
  const externalRoomTypeId=field(mapping.externalRoomTypeId,'partner room type ID'),name=field(mapping.name,'room type name');
  if(!externalRoomTypeId||!name||externalIds.has(externalRoomTypeId))throw Error('Each mapping needs a name and a different partner room type ID.');
  externalIds.add(externalRoomTypeId);
  if(!Array.isArray(mapping.roomIds)||!mapping.roomIds.length||mapping.roomIds.some(id=>!rooms.some(room=>room.id===id)||mappedRooms.has(id))||new Set(mapping.roomIds).size!==mapping.roomIds.length)throw Error('Map each hotel room once per partner and select at least one room per room type.');
  mapping.roomIds.forEach(id=>mappedRooms.add(id));
  if(!Number.isFinite(mapping.rate)||mapping.rate<0||mapping.rate>10000000||Math.abs(mapping.rate*100-Math.round(mapping.rate*100))>0.0001)throw Error('Enter a non-negative INR rate with up to two decimal places.');
  return {externalRoomTypeId,name,roomIds:[...mapping.roomIds],rate:mapping.rate};
 });
 return {partner:body.partner,propertyId,mappings};
}

export function validateChannelEvent(body){
 if(!body||typeof body!=='object'||Array.isArray(body)||!['upsert','cancel'].includes(body.action))throw Error('Choose an upsert or cancel reservation event.');
 const propertyId=field(body.propertyId,'property ID'),deliveryId=field(body.deliveryId,'delivery ID'),reservationId=field(body.reservationId,'reservation ID');
 if(!propertyId||!deliveryId||!reservationId)throw Error('Include the property ID, delivery ID and reservation ID.');
 if(typeof body.updatedAt!=='string'||!validDate(body.updatedAt.slice(0,10))||!/^\d{4}-\d{2}-\d{2}T/.test(body.updatedAt)||!/(Z|[+-]\d{2}:\d{2})$/.test(body.updatedAt)||!Number.isFinite(Date.parse(body.updatedAt)))throw Error('Include a valid updatedAt timestamp with a time zone.');
 const event={propertyId,deliveryId,reservationId,updatedAt:new Date(body.updatedAt).toISOString(),action:body.action};
 if(body.action==='cancel')return event;
 if(body.currency!=='INR')throw Error('Only INR reservations can be imported. Convert and verify other currencies before importing.');
 const guest=field(body.guest,'guest name'),phone=field(body.phone??'','phone number',40),roomTypeId=field(body.roomTypeId,'partner room type ID'),notes=field(body.notes??'','booking notes',2000);
 if(!guest||!roomTypeId)throw Error('Include the guest name and partner room type ID.');
 nights(body.checkIn,body.checkOut);
 if(!Number.isInteger(body.guests)||body.guests<1||body.guests>100||!Number.isInteger(body.roomCount??1)||(body.roomCount??1)<1||(body.roomCount??1)>18)throw Error('Include valid guest and room counts.');
 if(!Number.isFinite(body.total)||body.total<0||body.total>100000000||Math.abs(body.total*100-Math.round(body.total*100))>0.0001)throw Error('Include a valid total amount in INR.');
 return {...event,guest,phone,roomTypeId,notes,checkIn:body.checkIn,checkOut:body.checkOut,guests:body.guests,roomCount:body.roomCount??1,total:body.total,currency:'INR'};
}
