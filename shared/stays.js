export const stayViews=[
 {id:'check-ins',label:'Check-ins',status:'Checked in',description:'Guests who have checked in and have not yet checked out.',emptyTitle:'No checked-in guests',emptyMessage:'Check in a guest or open a reservation and change its status to Checked in.'},
 {id:'reservations',label:'Reservations',status:'Confirmed',description:'Confirmed bookings waiting for check-in.',emptyTitle:'No confirmed reservations',emptyMessage:'Add a reservation for an upcoming guest stay.'},
 {id:'check-outs',label:'Check-outs',status:'Checked out',description:'Completed stays and guest checkout history.',emptyTitle:'No checked-out stays',emptyMessage:'Stays appear here after their status is changed to Checked out.'},
 {id:'cancelled',label:'Cancelled',status:'Cancelled',description:'Cancelled bookings kept for your records.',emptyTitle:'No cancelled bookings',emptyMessage:'Bookings appear here when their status is changed to Cancelled.'}
];

export function filterStays(bookings,status,query='',roomLabel=id=>id){
 const search=query.trim().toLowerCase();
 return bookings.filter(booking=>booking.status===status&&[booking.guest,booking.phone,booking.reference,roomLabel(booking.room)].join(' ').toLowerCase().includes(search));
}

export function paginateStays(stays,page=1,pageSize=10){
 const total=stays.length,totalPages=Math.max(1,Math.ceil(total/pageSize));
 const currentPage=Math.max(1,Math.min(page,totalPages)),offset=(currentPage-1)*pageSize;
 return {rows:stays.slice(offset,offset+pageSize),page:currentPage,totalPages,total,start:total?offset+1:0,end:Math.min(offset+pageSize,total)};
}
