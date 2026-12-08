import {cents} from './payments.js';

export const reportTheme={green:'#205747',ink:'#193b35',gold:'#b99150',cream:'#f6f7f4',pale:'#eaf0e9',muted:'#627969',border:'#dce4da',white:'#ffffff'};
const column=(key,label,width,type='text')=>({key,label,width,type});
const sum=(rows,key)=>rows.reduce((total,row)=>total+cents(row[key]),0)/100;

export function bookingReport(entries,roomLabel,options={}){
 const rows=entries.map(b=>({...b,room:roomLabel(b.room),balance:(cents(b.total)-cents(b.paid))/100}));
 return {
  title:options.title||'Guest stay register',filename:options.filename||'hotel-surya-guest-stays',details:options.details||'All guest stays',
  columns:[column('guest','Guest',24),column('phone','Phone',20),column('room','Room',12),column('checkIn','Check-in',15,'date'),column('checkOut','Check-out',15,'date'),column('guests','Guests',10,'number'),column('source','Source',18),column('status','Status',17),column('total','Total INR',17,'money'),column('paid','Paid INR',17,'money'),column('balance','Balance INR',17,'money'),column('reference','Reference',24)],
  rows,summary:[{label:'Stays',value:rows.length},{label:'Stay total INR',value:sum(rows,'total')},{label:'Net paid INR',value:sum(rows,'paid')},{label:'Balance INR',value:sum(rows,'balance')}]
 };
}

export function paymentReport(entries,roomLabel,details='All payment history'){
 const rows=entries.map(p=>({...p,room:roomLabel(p.room),paidOn:p.paidOn||'Unknown'}));
 return {title:'Payment history',filename:'hotel-surya-payment-history',details,
  columns:[column('id','Payment ID',25),column('bookingId','Reservation ID',25),column('paidOn','Payment date',17,'date'),column('guest','Guest',24),column('room','Room',12),column('kind','Type',19),column('method','Method',18),column('amount','Amount INR',18,'money'),column('reference','Reference',24),column('notes','Notes',38),column('createdAt','Recorded at',25,'timestamp')],
  rows,summary:[{label:'Transactions',value:rows.length},{label:'Payments INR',value:sum(rows.filter(p=>p.kind==='Payment'),'amount')},{label:'Refunds INR',value:sum(rows.filter(p=>p.kind==='Refund'),'amount')},{label:'Net INR',value:sum(rows,'amount')}]
 };
}

export function reportCsvRows(report){return [report.columns.map(c=>c.label),...report.rows.map(row=>report.columns.map(c=>row[c.key]??''))]}

export function generatedLabel(date=new Date()){
 return new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:true}).format(date)+' IST';
}
