import {documentTypes} from './documents.js';

export const MAX_MERGE_FILES=20;
export const MAX_MERGE_PAGES=100;
export const MAX_SOURCE_BYTES=10*1024*1024;
export const MAX_SELECTION_BYTES=30*1024*1024;

export function sourceMime(file){
 const extension=file.name.split('.').pop()?.toLowerCase();
 return file.type||({jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',pdf:'application/pdf'})[extension];
}

export function validateSelection(files){
 if(!files.length)throw Error('Choose at least one PDF or image.');
 if(files.length>MAX_MERGE_FILES)throw Error(`Choose up to ${MAX_MERGE_FILES} files for one PDF.`);
 for(const file of files){
  if(!documentTypes.includes(sourceMime(file)))throw Error(`“${file.name}” is not a supported file. Choose JPEG, PNG or PDF files.`);
  if(!file.size||file.size>MAX_SOURCE_BYTES)throw Error(`“${file.name}” must be between 1 byte and 10 MB.`);
 }
 if(files.reduce((sum,file)=>sum+file.size,0)>MAX_SELECTION_BYTES)throw Error('The selected files exceed 30 MB. Choose fewer or smaller files.');
}

export function pdfFilename(title){
 const name=title.trim().replace(/[\u0000-\u001f<>:"/\\|?*]/g,'-').replace(/\.pdf$/i,'').slice(0,140).trim()||'customer-document';
 return name+'.pdf';
}
