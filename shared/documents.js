export const MAX_DOCUMENT_BYTES=3*1024*1024;
export const MAX_DOCUMENT_REQUEST=4*1024*1024+16384;
export const documentKinds=['Identity document','Registration form','Receipt','Other'];
export const documentTypes=['image/jpeg','image/png','application/pdf'];
export const guestKey=name=>name.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
export const documentIdValid=id=>typeof id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
export function documentMatchesGuest(document,name,phone=''){
 const query=guestKey(name);
 if(query.length<2||!guestKey(document.guestName).includes(query))return false;
 const saved=(document.phone||'').replace(/\D/g,''),current=phone.replace(/\D/g,'');
 return !saved||!current||saved===current||(Math.min(saved.length,current.length)>=10&&(saved.endsWith(current)||current.endsWith(saved)));
}
