import {PDFDocument,PDFName,PDFDict,PageSizes,EncryptedPDFError} from 'pdf-lib';
import {MAX_DOCUMENT_BYTES} from './documents.js';
import {MAX_MERGE_PAGES,sourceMime,validateSelection} from './document-files.js';
const encryptedMessage=new EncryptedPDFError().message;

function enforceOutputSize(bytes){
 if(bytes.length>MAX_DOCUMENT_BYTES)throw Error('The combined PDF is larger than 3 MB. Remove some files or use smaller PDFs/images, then save again.');
}

/**
 * Combine files locally. PDFs keep their page sizes; images fit whole A4 pages.
 * @param {File[]} files
 * @param {{title?:string, normalizeImage?:(file:File)=>Promise<{bytes:Uint8Array,mime:string}>, onProgress?:(current:number,total:number)=>void}} [options]
 */
export async function mergeDocuments(files,options={}){
 const {title='',normalizeImage,onProgress=(current,total)=>{}}=options;
 validateSelection(files);
 const output=await PDFDocument.create();
 if(title)output.setTitle(title);
 output.setCreator('Hotel Surya');
 for(let index=0;index<files.length;index++){
  const file=files[index],mime=sourceMime(file);
  onProgress(index+1,files.length);
  if(mime==='application/pdf'){
   const bytes=new Uint8Array(await file.arrayBuffer());let input;
   try{input=await PDFDocument.load(bytes,{updateMetadata:false,throwOnInvalidObject:true})}
   catch(error){if(error instanceof EncryptedPDFError||error?.message===encryptedMessage)throw Error(`“${file.name}” is password-protected. Choose an unlocked PDF.`);throw Error(`“${file.name}” could not be read as a PDF. Choose a valid PDF file.`)}
   if(input.getPageCount()===0)throw Error(`“${file.name}” has no pages.`);
   if(output.getPageCount()+input.getPageCount()>MAX_MERGE_PAGES)throw Error(`Choose no more than ${MAX_MERGE_PAGES} pages for one document.`);
   // A single PDF is kept byte-for-byte, including any forms or signatures.
   if(files.length===1){enforceOutputSize(bytes);return {bytes,pageCount:input.getPageCount()}}
   const formData=input.catalog.lookupMaybe(PDFName.of('AcroForm'),PDFDict);
   if(formData?.has(PDFName.of('XFA'))||input.getForm().getFields().length)throw Error(`“${file.name}” contains interactive form fields. Export a standard PDF copy before combining it with other files.`);
   const pages=await output.copyPages(input,input.getPageIndices());
   for(const page of pages)output.addPage(page);
  }else{
   if(output.getPageCount()>=MAX_MERGE_PAGES)throw Error(`Choose no more than ${MAX_MERGE_PAGES} pages for one document.`);
   let image;
   try{
    const prepared=normalizeImage?await normalizeImage(file):{bytes:new Uint8Array(await file.arrayBuffer()),mime};
    image=prepared.mime==='image/jpeg'?await output.embedJpg(prepared.bytes):await output.embedPng(prepared.bytes);
   }catch{throw Error(`“${file.name}” could not be read as an image. Choose a valid JPEG or PNG.`)}
   const [short,long]=PageSizes.A4;
   const [width,height]=image.width>image.height?[long,short]:[short,long];
   const page=output.addPage([width,height]),margin=18;
   const scale=Math.min((width-2*margin)/image.width,(height-2*margin)/image.height);
   page.drawImage(image,{x:(width-image.width*scale)/2,y:(height-image.height*scale)/2,width:image.width*scale,height:image.height*scale});
  }
 }
 const bytes=await output.save({useObjectStreams:true});
 enforceOutputSize(bytes);
 return {bytes,pageCount:output.getPageCount()};
}
