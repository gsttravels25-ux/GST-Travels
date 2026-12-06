import {test} from 'node:test';
import assert from 'node:assert/strict';
import {filterStays,paginateStays} from '../shared/stays.js';

const bookings=[
 {id:'reservation',guest:'Saravana',phone:'9876543210',reference:'PHONE-101',room:'G01',status:'Confirmed'},
 {id:'check-in',guest:'Saravana',phone:'9876543210',reference:'WALK-102',room:'G02',status:'Checked in'},
 {id:'check-out',guest:'Saravana',phone:'9876543210',reference:'PAST-103',room:'G03',status:'Checked out'},
 {id:'cancelled',guest:'Saravana',phone:'9876543210',reference:'OLD-104',room:'G04',status:'Cancelled'}
];

test('the same guest has separate reservation, check-in, checkout and cancellation records',()=>{
 assert.deepEqual(filterStays(bookings,'Confirmed').map(booking=>booking.id),['reservation']);
 assert.deepEqual(filterStays(bookings,'Checked in').map(booking=>booking.id),['check-in']);
 assert.deepEqual(filterStays(bookings,'Checked out').map(booking=>booking.id),['check-out']);
 assert.deepEqual(filterStays(bookings,'Cancelled').map(booking=>booking.id),['cancelled']);
});

test('guest, phone, reference and renamed-room searches stay within the selected category',()=>{
 const roomLabel=id=>id==='G02'?'Garden Suite':id;
 for(const query of ['  SARAVANA  ','987654','walk-102','garden suite'])assert.deepEqual(filterStays(bookings,'Checked in',query,roomLabel).map(booking=>booking.id),['check-in']);
 assert.deepEqual(filterStays(bookings,'Confirmed','garden suite',roomLabel),[]);
 assert.deepEqual(filterStays(bookings,'Checked in','PAST-103'),[]);
 assert.deepEqual(filterStays(bookings,'Checked out','missing guest'),[]);
});

test('changing a stay status moves its record to the corresponding view without losing history',()=>{
 const reservation={...bookings[0]};
 reservation.status='Checked in';
 assert.deepEqual(filterStays([reservation],'Confirmed'),[]);
 assert.deepEqual(filterStays([reservation],'Checked in').map(booking=>booking.id),['reservation']);
 reservation.status='Checked out';
 assert.deepEqual(filterStays([reservation],'Checked in'),[]);
 assert.equal(filterStays([reservation],'Checked out')[0].reference,'PHONE-101');
 assert.equal(bookings[0].status,'Confirmed');
});

test('checkout lists show 10 or 20 stays per page without skipping or repeating records',()=>{
 const stays=Array.from({length:25},(_,index)=>({...bookings[2],id:String(index+1)}));
 const pages=[1,2,3].map(page=>paginateStays(stays,page,10));
 assert.deepEqual(pages.map(page=>page.rows.length),[10,10,5]);
 assert.deepEqual(pages.flatMap(page=>page.rows.map(stay=>stay.id)),stays.map(stay=>stay.id));
 assert.equal(pages[1].start,11);assert.equal(pages[1].end,20);assert.equal(pages[2].totalPages,3);
 const first=paginateStays(stays,1,20),last=paginateStays(stays,2,20);
 assert.equal(first.rows.length,20);assert.equal(last.rows.length,5);assert.equal(last.start,21);assert.equal(last.end,25);assert.equal(last.totalPages,2);
});

test('checkout pagination handles exact page boundaries, empty searches and a shrinking final page',()=>{
 const stays=Array.from({length:20},(_,index)=>({...bookings[2],id:String(index+1)}));
 assert.equal(paginateStays(stays,2,10).totalPages,2);
 const empty=paginateStays([],3,10);assert.deepEqual(empty.rows,[]);assert.equal(empty.page,1);assert.equal(empty.totalPages,1);assert.equal(empty.start,0);assert.equal(empty.end,0);
 const filtered=filterStays(stays,'Checked out','PAST-103').slice(0,4),page=paginateStays(filtered,3,10);
 assert.equal(page.page,1);assert.equal(page.rows.length,4);assert.equal(page.start,1);assert.equal(page.end,4);
});
