import {useEffect,useId,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {Download,LoaderCircle,RefreshCw,X} from 'lucide-react';
import {readApiResponse} from '../shared/api-response.js';
import type {GuestDocument} from './document-types';

export default function DocumentPreview({document,onClose}:{document:GuestDocument;onClose:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null),titleId=useId();
 const [url,setUrl]=useState(''),[error,setError]=useState(''),[loading,setLoading]=useState(true),[retry,setRetry]=useState(0);
 useEffect(()=>{
  const element=dialog.current,opener=window.document.activeElement as HTMLElement|null;
  element?.showModal();
  return()=>{element?.close();opener?.focus()};
 },[]);
 useEffect(()=>{
  const controller=new AbortController();let objectUrl='';
  setLoading(true);setError('');setUrl('');
  (async()=>{try{
   const response=await fetch(`/api/documents/${document.id}/file`,{signal:controller.signal});
   if(!response.ok)await readApiResponse(response,'preview the document');
   const file=await response.blob();if(controller.signal.aborted)return;
   if(!file.size)throw Error('The saved document is empty. Try another document.');
   if(!['application/pdf','image/jpeg','image/png'].includes(file.type))throw Error('This file cannot be previewed. Download it to view it.');
   objectUrl=URL.createObjectURL(file);setUrl(objectUrl);
  }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'Unable to preview this document.')}
  finally{if(!controller.signal.aborted)setLoading(false)}})();
  return()=>{controller.abort();if(objectUrl)URL.revokeObjectURL(objectUrl)};
 },[document.id,retry]);
 return createPortal(<dialog ref={dialog} className="document-viewer" aria-modal="true" aria-labelledby={titleId} onClose={e=>{e.stopPropagation();if(!e.currentTarget.open)onClose()}} onCancel={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();if(e.target===e.currentTarget)onClose()}}>
  <div className="modal-head"><div><p className="eyebrow">DOCUMENT PREVIEW</p><h2 id={titleId}>{document.title}</h2><p className="document-viewer-guest">{document.guestName}{document.phone&&` · ${document.phone}`}</p></div><button type="button" className="icon" aria-label="Close document preview" onClick={onClose}><X/></button></div>
  <div className="document-viewer-body" aria-busy={loading}>
   {loading?<p className="document-viewer-message" role="status"><LoaderCircle size={20} className="spin"/> Loading document…</p>:error?<div className="document-viewer-message"><p className="error" role="alert">{error}</p><button type="button" className="btn" onClick={()=>setRetry(value=>value+1)}><RefreshCw size={16}/> Try again</button></div>:url&&(document.mime==='application/pdf'?<iframe src={url} title={`Preview of ${document.title} for ${document.guestName}`}/>:<img src={url} alt={`${document.title} for ${document.guestName}`} onError={()=>setError('The image could not be displayed. Download it to view it.')}/>)}
  </div>
  <div className="modal-foot"><p>Preview unavailable? Download the file to view it.</p><a className="btn" href={url||`/api/documents/${document.id}/file`} download={document.filename}><Download size={16}/> Download</a><button type="button" className="btn primary" onClick={onClose}>Close</button></div>
 </dialog>,window.document.body);
}
