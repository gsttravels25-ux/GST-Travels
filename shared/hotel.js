export const floors = ['Ground floor','First floor','Second floor','Third floor','Fourth floor'];
export const rooms = floors.flatMap((_,f)=>Array.from({length:f===4?2:4},(_,i)=>({id:f===0?`G0${i+1}`:`${f}0${i+1}`,floor:f,type:(f===1&&i===3)||(f===2&&i>=2)?'Triple':'Double'})));
export const channels=['Walk-in','Phone','Direct website','MakeMyTrip','Goibibo','Booking.com','Agoda','Expedia','Airbnb','Cleartrip','Yatra','Trip.com','Traveloka','Tiket.com'];
export const statuses=['Confirmed','Checked in','Checked out','Cancelled'];
export function validDate(s){return typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;}
export function nights(start,end){if(!validDate(start)||!validDate(end)||end<=start)throw Error('Choose valid dates, with check-out after check-in.');const count=(Date.parse(end)-Date.parse(start))/86400000;if(count>365)throw Error('Maximum stay is 365 nights.');return Array.from({length:count},(_,i)=>new Date(Date.parse(start)+i*86400000).toISOString().slice(0,10));}
export const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
