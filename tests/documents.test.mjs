import {test} from 'node:test';
import assert from 'node:assert/strict';
import {documentMatchesGuest} from '../shared/documents.js';

test('document selection accepts normalized name substrings of at least two characters',()=>{
 const document={guestName:'Saravana Kumar',phone:''};
 for(const name of ['sa','RA','vana','Kumar','  SARAVANA   KUMAR  ','ＳＡ'])assert.equal(documentMatchesGuest(document,name),true,name);
 for(const name of ['',' ','s','s a','unrelated'])assert.equal(documentMatchesGuest(document,name),false,name);
});

test('partial name matches retain phone checks when both phone numbers are provided',()=>{
 const document={guestName:'saravana',phone:'9876543210'};
 for(const phone of ['','9876543210','+91 98765 43210'])assert.equal(documentMatchesGuest(document,'sa',phone),true,phone);
 for(const phone of ['1111111111','98765'])assert.equal(documentMatchesGuest(document,'sa',phone),false,phone);
 assert.equal(documentMatchesGuest({...document,phone:''},'sa','1111111111'),true);
 assert.equal(documentMatchesGuest({...document,phone:'+91 98765 43210'},'sa','9876543210'),true);
});
