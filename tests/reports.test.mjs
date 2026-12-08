import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {inflateRawSync} from 'node:zlib';
import {PDFDocument,PDFArray,decodePDFRawStream} from 'pdf-lib';
import {bookingReport,paymentReport,reportCsvRows} from '../shared/reports.js';
import {createReportExcel} from '../shared/report-excel.js';
import {createReportPdf} from '../shared/report-pdf.js';
import {csvText} from '../shared/csv.js';
import {filterStays,paginateStays} from '../shared/stays.js';

const booking={id:'11111111-1111-4111-8111-111111111111',guest:'आरव शर्मा',phone:'+91 0012345678',room:'G01',checkIn:'2026-12-08',checkOut:'2026-12-10',guests:2,source:'Booking.com',status:'Checked out',total:100.30,paid:50.10,reference:'=HYPERLINK("https://example.com")'};
const payment={id:'22222222-2222-4222-8222-222222222222',bookingId:booking.id,guest:booking.guest,room:'G01',kind:'Refund',method:'Cash',amount:-20.05,paidOn:'2026-12-08',reference:booking.reference,notes:'First line\nSecond line',createdAt:'2026-12-08T10:00:00Z'};
const label=id=>'Surya '+id;
const generatedAt=new Date('2026-12-08T10:00:00Z');
const fonts=await Promise.all(['NotoSans-Regular','NotoSans-Bold','NotoSansDevanagari-Regular','NotoSansDevanagari-Bold'].map(name=>readFile(new URL(`../public/fonts/${name}.ttf`,import.meta.url))));

// Read the actual saved OOXML package without depending on the export library.
function unzip(bytes){
 const buffer=Buffer.from(bytes),end=buffer.lastIndexOf(Buffer.from([0x50,0x4b,0x05,0x06]));
 assert.ok(end>=0,'valid ZIP end directory');
 let offset=buffer.readUInt32LE(end+16);const files={};
 while(buffer.readUInt32LE(offset)===0x02014b50){
  const method=buffer.readUInt16LE(offset+10),size=buffer.readUInt32LE(offset+20),nameLength=buffer.readUInt16LE(offset+28),extraLength=buffer.readUInt16LE(offset+30),commentLength=buffer.readUInt16LE(offset+32),local=buffer.readUInt32LE(offset+42);
  const name=buffer.subarray(offset+46,offset+46+nameLength).toString();
  const start=local+30+buffer.readUInt16LE(local+26)+buffer.readUInt16LE(local+28),data=buffer.subarray(start,start+size);
  files[name]=(method===8?inflateRawSync(data):data).toString();offset+=46+nameLength+extraLength+commentLength;
 }
 return files;
}
function pageOperators(page){
 const contents=page.node.Contents();
 const streams=contents instanceof PDFArray?contents.asArray().map(ref=>page.doc.context.lookup(ref)):[contents];
 return streams.map(stream=>Buffer.from(decodePDFRawStream(stream).decode()).toString()).join('\n');
}

test('stay exports include all filtered records across checkout pages with exact paise balances',()=>{
 const entries=[...Array.from({length:25},(_,i)=>({...booking,id:String(i)})),{...booking,status:'Confirmed',guest:'Different guest'}];
 const matches=filterStays(entries,'Checked out','शर्मा',label);
 assert.equal(paginateStays(matches,1,10).rows.length,10);
 const report=bookingReport(matches,label,{title:'Check-outs',filename:'hotel-surya-checkouts',details:'Check-outs · Search: शर्मा'});
 assert.equal(report.rows.length,25);assert.equal(report.rows[0].balance,50.2);assert.equal(report.rows[0].room,'Surya G01');assert.equal(report.summary[3].value,1255);
 const csv=csvText(reportCsvRows(report));assert.ok(csv.includes("'=HYPERLINK"));assert.ok(csv.includes(booking.guest));
});

test('payment reports preserve refunds and unknown opening dates without inventing receipts',()=>{
 const report=paymentReport([payment,{...payment,id:'opening-1',kind:'Opening balance',method:'Unknown',amount:50.10,paidOn:null}],label);
 assert.equal(report.rows[1].paidOn,'Unknown');assert.equal(report.rows[0].amount,-20.05);
 assert.deepEqual(report.summary.map(item=>item.value),[2,0,-20.05,30.05]);
 assert.ok(csvText(reportCsvRows(report)).includes('"-20.05"'));
});

test('real XLSX files retain Unicode, text identifiers, numeric amounts, dates and safe literal references',async()=>{
 const blob=await createReportExcel(bookingReport([booking],label),generatedAt);
 const files=unzip(await blob.arrayBuffer()),sheet=files['xl/worksheets/sheet1.xml'],strings=files['xl/sharedStrings.xml'];
 assert.ok(files['[Content_Types].xml']);assert.match(strings,/HOTEL SURYA/);assert.ok(strings.includes(booking.guest));assert.ok(strings.includes(booking.phone));assert.match(strings,/HYPERLINK/);
 assert.doesNotMatch(sheet,/<f[\s>]/);assert.match(sheet,/<c r="B7"[^>]*t="s"/);assert.match(sheet,/<c r="I7"[^>]*><v>100\.3<\/v>/);assert.match(sheet,/<c r="K7"[^>]*><v>50\.2<\/v>/);
 assert.match(sheet,/<pane[^>]*ySplit="6"/);assert.match(files['xl/styles.xml'],/205747/i);assert.match(files['xl/styles.xml'],/dd mmm yyyy/);
 const refundFiles=unzip(await (await createReportExcel(paymentReport([payment],label),generatedAt)).arrayBuffer());
 assert.match(refundFiles['xl/worksheets/sheet1.xml'],/<c r="H7"[^>]*><v>-20\.05<\/v>/);
 assert.match(refundFiles['xl/styles.xml'],/IST/);
});

test('large Excel exports retain every record when compression switches to a worker',async()=>{
 const entries=Array.from({length:2500},(_,i)=>({...booking,guest:'Guest '+i,reference:'Reservation '+i}));
 const files=unzip(await (await createReportExcel(bookingReport(entries,label),generatedAt)).arrayBuffer());
 assert.match(files['xl/worksheets/sheet1.xml'],/<row r="2506"/);assert.match(files['xl/sharedStrings.xml'],/Guest 2499/);
});

test('branded landscape PDFs paginate complete guest registers and repeat their table and footer',async()=>{
 const report=bookingReport(Array.from({length:50},(_,i)=>({...booking,reference:'HS-'+i})),label);
 const bytes=await createReportPdf(report,{fonts,generatedAt}),pdf=await PDFDocument.load(bytes);
 assert.equal(pdf.getTitle(),'Hotel Surya - Guest stay register');assert.equal(pdf.getAuthor(),'Hotel Surya');assert.ok(pdf.getPageCount()>1);
 for(const page of pdf.getPages()){
  assert.ok(page.getWidth()>page.getHeight());
  const operators=pageOperators(page);assert.match(operators,/ rg/);assert.ok((operators.match(/ Tj/g)||[]).length>20,'page includes its header, table and footer');
 }
});

test('long multiline payment notes span pages and empty exports remain valid PDFs',async()=>{
 const report=paymentReport([{...payment,notes:'Long payment note. '.repeat(400)}],label);
 const pdf=await PDFDocument.load(await createReportPdf(report,{fonts,generatedAt}));assert.ok(pdf.getPageCount()>1);
 const empty=await PDFDocument.load(await createReportPdf(bookingReport([],label),{fonts,generatedAt}));assert.equal(empty.getPageCount(),1);
});

test('unsupported PDF characters give an actionable error while Excel retains the original text',async()=>{
 const report=bookingReport([{...booking,guest:'客人'}],label);
 await assert.rejects(createReportPdf(report,{fonts,generatedAt}),/Choose Export Excel to preserve all text/);
 const files=unzip(await (await createReportExcel(report,generatedAt)).arrayBuffer());assert.ok(files['xl/sharedStrings.xml'].includes('客人'));
});
