import {test} from 'node:test';
import assert from 'node:assert/strict';
import {csvText} from '../shared/csv.js';

test('payment CSV preserves signed refunds and protects guest fields from spreadsheet formulas',()=>{
 const csv=csvText([['Guest','Amount INR','Notes'],['Test guest',-200.15,'Receipt "A", refund'],[' =1+1',100,'line one\nline two']]);
 assert.ok(csv.startsWith('\uFEFF'));assert.ok(csv.includes('"-200.15"'));assert.ok(csv.includes('"Receipt ""A"", refund"'));assert.ok(csv.includes('"\' =1+1"'));assert.ok(csv.includes('"line one\nline two"'));
 for(const field of ['+SUM(1,2)','@SUM(1,2)','-SUM(1,2)','\t=1+1'])assert.ok(csvText([[field]]).includes('"\''+field+'"'));
});
