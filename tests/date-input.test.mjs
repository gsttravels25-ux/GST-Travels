import {test} from 'node:test';
import assert from 'node:assert/strict';
import {formatDateInput,parseDateInput,dateInputError} from '../shared/date-input.js';
import {nights} from '../shared/hotel.js';

test('ambiguous dates always use day/month/year and preserve stored stay dates',()=>{
 assert.equal(formatDateInput('2026-12-07'),'07/12/2026');
 assert.equal(parseDateInput('07/12/2026'),'2026-12-07');
 assert.equal(parseDateInput('12/07/2026'),'2026-07-12');
 assert.equal(parseDateInput('07122026'),'2026-12-07');
 assert.equal(parseDateInput(' 7/12/2026 '),'2026-12-07');
 const start=parseDateInput('31/12/2026'),end=parseDateInput('02/01/2027');
 assert.equal(nights(start,end).length,2);
 for(const iso of ['2026-01-02','2026-12-07','2028-02-29'])assert.equal(parseDateInput(formatDateInput(iso)),iso);
});

test('invalid dates, impossible leap days and incomplete edits are rejected',()=>{
 for(const value of ['',null,'07/','07/12/26','2026-12-07','31/04/2026','29/02/2027','00/12/2026','12/13/2026','01/01/0000','abc'])assert.equal(parseDateInput(value),'',String(value));
 assert.equal(parseDateInput('29/02/2028'),'2028-02-29');
 assert.equal(formatDateInput('2026-02-30'),'');
 assert.match(dateInputError('31/04/2026'),/valid date/);
 assert.equal(dateInputError(''), '');assert.match(dateInputError('',{required:true}),/DD\/MM\/YYYY/);
});

test('checkout minimums use ISO ordering while errors display day-first dates',()=>{
 assert.equal(dateInputError('08/12/2026',{min:'2026-12-08'}),'');
 assert.match(dateInputError('07/12/2026',{min:'2026-12-08'}),/on or after 08\/12\/2026/);
 assert.match(dateInputError('12/07/2026',{min:'2026-12-08'}),/on or after/);
 assert.match(dateInputError('03/01/2027',{max:'2027-01-02'}),/on or before 02\/01\/2027/);
 assert.equal(dateInputError('29/02/2028',{min:'2028-02-28',max:'2028-03-01'}),'');
});
