import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomFillSync} from 'node:crypto';
import {deflateSync} from 'node:zlib';
import {PDFDocument,PDFName,PDFString,degrees,rgb} from 'pdf-lib';
import {mergeDocuments} from '../shared/document-pdf.js';
import {validateSelection,pdfFilename,MAX_SOURCE_BYTES,MAX_MERGE_FILES} from '../shared/document-files.js';
import {MAX_DOCUMENT_BYTES} from '../shared/documents.js';

function crc32(bytes){let crc=0xffffffff;for(const byte of bytes){crc^=byte;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}return (crc^0xffffffff)>>>0;}
function chunk(type,data){const header=Buffer.alloc(4),crc=Buffer.alloc(4);header.writeUInt32BE(data.length);const body=Buffer.concat([Buffer.from(type),data]);crc.writeUInt32BE(crc32(body));return Buffer.concat([header,body,crc]);}
function png(width=24,height=48,noise=false){
 const header=Buffer.alloc(13);header.writeUInt32BE(width);header.writeUInt32BE(height,4);header[8]=8;header[9]=2;
 const pixels=Buffer.alloc(height*(width*3+1),128);if(noise)randomFillSync(pixels);for(let y=0;y<height;y++)pixels[y*(width*3+1)]=0;
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]);
}
async function pdfFile(name,sizes=[[200,300]],rotation=0){const pdf=await PDFDocument.create();for(const [width,height] of sizes){const page=pdf.addPage([width,height]);page.drawRectangle({x:10,y:10,width:20,height:30,color:rgb(0,0,1)});page.setRotation(degrees(rotation))}return new File([await pdf.save({addDefaultPage:false})],name,{type:'application/pdf'});}

test('mixed images and multipage PDFs merge in selection order without losing PDF page sizes or rotation',async()=>{
 const portrait=new File([png()],'front.png',{type:'image/png'}),pdf=await pdfFile('registration.pdf',[[200,300],[420,210]],90),landscape=new File([await readFile(new URL('./fixtures/merge-landscape.jpg',import.meta.url))],'back.jpg',{type:'image/jpeg'});
 const progress=[];const result=await mergeDocuments([portrait,pdf,landscape],{title:'Customer documents',onProgress:(current,total)=>progress.push([current,total])});
 const merged=await PDFDocument.load(result.bytes);assert.equal(result.pageCount,4);assert.equal(merged.getPageCount(),4);assert.equal(merged.getTitle(),'Customer documents');
 const pages=merged.getPages();assert.ok(pages[0].getHeight()>pages[0].getWidth());assert.deepEqual(pages[1].getSize(),{width:200,height:300});assert.deepEqual(pages[2].getSize(),{width:420,height:210});assert.equal(pages[1].getRotation().angle,90);assert.equal(pages[2].getRotation().angle,90);assert.ok(pages[3].getWidth()>pages[3].getHeight());assert.deepEqual(progress,[[1,3],[2,3],[3,3]]);
});
test('multiple PDFs preserve every page in the chosen file order',async()=>{
 const first=await pdfFile('first.pdf',[[250,200],[260,200]]),second=await pdfFile('second.pdf',[[270,200]]);
 const result=await mergeDocuments([second,first]);const merged=await PDFDocument.load(result.bytes);assert.deepEqual(merged.getPages().map(page=>page.getWidth()),[270,250,260]);
});
test('one image becomes a real PDF and prepared image orientation determines its page orientation',async()=>{
 const image=new File([png()],'scan.PNG');const jpeg=await readFile(new URL('./fixtures/merge-landscape.jpg',import.meta.url));let normalized=0;
 const result=await mergeDocuments([image],{normalizeImage:async file=>{assert.equal(file,image);normalized++;return {bytes:jpeg,mime:'image/jpeg'}}});
 assert.equal(normalized,1);const merged=await PDFDocument.load(result.bytes);assert.equal(merged.getPageCount(),1);assert.ok(merged.getPage(0).getWidth()>merged.getPage(0).getHeight());assert.ok(Buffer.from(result.bytes).subarray(0,5).equals(Buffer.from('%PDF-')));
});
test('a single PDF remains unchanged, including completed interactive forms',async()=>{
 const input=await PDFDocument.create(),page=input.addPage();const field=input.getForm().createTextField('customer');field.setText('Test guest');field.addToPage(page);const bytes=await input.save();
 const result=await mergeDocuments([new File([bytes],'form.pdf',{type:'application/pdf'})]);assert.deepEqual(result.bytes,bytes);assert.equal((await PDFDocument.load(result.bytes)).getForm().getTextField('customer').getText(),'Test guest');
});
test('mixed uploads report unreadable, encrypted and interactive PDFs by filename',async()=>{
 const image=new File([png()],'image.png',{type:'image/png'});
 await assert.rejects(mergeDocuments([new File(['broken'],'broken.pdf',{type:'application/pdf'}),image]),/broken\.pdf.*valid PDF/);
 await assert.rejects(mergeDocuments([new File(['broken'],'broken.png',{type:'image/png'})]),/broken\.png.*valid JPEG or PNG/);
 const encrypted=await PDFDocument.create();encrypted.addPage();encrypted.context.trailerInfo.Encrypt=encrypted.context.register(encrypted.context.obj({Filter:'Standard'}));const protectedFile=new File([await encrypted.save()],'protected.pdf',{type:'application/pdf'});await assert.rejects(mergeDocuments([protectedFile]),/protected\.pdf.*password-protected/);
 const formPdf=await PDFDocument.create(),page=formPdf.addPage();formPdf.getForm().createTextField('guest').addToPage(page);const formFile=new File([await formPdf.save()],'form.pdf',{type:'application/pdf'});await assert.rejects(mergeDocuments([formFile,image]),/form\.pdf.*interactive form fields/);
 const xfaPdf=await PDFDocument.create();xfaPdf.addPage();xfaPdf.catalog.set(PDFName.of('AcroForm'),xfaPdf.context.obj({XFA:PDFString.of('test')}));const xfaFile=new File([await xfaPdf.save({updateFieldAppearances:false})],'xfa.pdf',{type:'application/pdf'});await assert.rejects(mergeDocuments([xfaFile,image]),/xfa\.pdf.*interactive form fields/);
});
test('selection limits reject empty, unsupported and excessive input before preparing a PDF',()=>{
 const file={name:'page.png',type:'image/png',size:100};assert.throws(()=>validateSelection([]),/at least one/);assert.throws(()=>validateSelection(Array(MAX_MERGE_FILES+1).fill(file)),/20 files/);assert.throws(()=>validateSelection([{...file,size:MAX_SOURCE_BYTES+1}]),/10 MB/);assert.throws(()=>validateSelection([{...file,size:0}]),/between 1 byte/);assert.throws(()=>validateSelection([{...file,type:'text/html'}]),/supported file/);assert.throws(()=>validateSelection(Array(4).fill({...file,size:8*1024*1024})),/30 MB/);
});
test('empty PDFs, too many pages and oversized combined output are rejected',async()=>{
 await assert.rejects(mergeDocuments([await pdfFile('empty.pdf',[])]),/empty\.pdf.*no pages/);
 await assert.rejects(mergeDocuments([await pdfFile('huge.pdf',Array(101).fill([100,100]))]),/100 pages/);
 const large=new File([png(1024,1024,true)],'large.png',{type:'image/png'});assert.ok(large.size>MAX_DOCUMENT_BYTES);await assert.rejects(mergeDocuments([large]),/combined PDF is larger than 3 MB/);
});
test('merged PDF filenames preserve customer titles and remove invalid filename characters',()=>{
 assert.equal(pdfFilename('Customer documents'),'Customer documents.pdf');assert.equal(pdfFilename('ID front.PDF'),'ID front.pdf');assert.equal(pdfFilename('ID/front:back'),'ID-front-back.pdf');assert.equal(pdfFilename('  '),'customer-document.pdf');assert.ok(pdfFilename('x'.repeat(150)).length<=150);
});
