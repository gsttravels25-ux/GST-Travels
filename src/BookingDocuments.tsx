import {useEffect,useRef,useState} from 'react';
import {FolderOpen,LoaderCircle,ScanLine,Upload} from 'lucide-react';
import {readApiResponse} from '../shared/api-response.js';
import {documentMatchesGuest} from '../shared/documents.js';
import DocumentCapture from './DocumentCapture';
import {DocumentList} from './Documents';
import type {GuestDocument} from './document-types';

type Props={guestName:string;phone:string;documentIds:string[];required:boolean;disabled:boolean;onChange:(ids:string[])=>void;onCaptureChange:(open:boolean)=>void};
export default function BookingDocuments({guestName,phone,documentIds,required,disabled,onChange,onCaptureChange}:Props){
 const [records,setRecords]=useState<Record<string,GuestDocument>>({}),[matches,setMatches]=useState<GuestDocument[]>([]),[loading,setLoading]=useState(false),[error,setError]=useState(''),[selectionError,setSelectionError]=useState(''),[hasMore,setHasMore]=useState(false),[offset,setOffset]=useState(0),[refresh,setRefresh]=useState(0);
 const [captureSource,setCaptureSource]=useState<string|null>(null),[pairing,setPairing]=useState('');
 const opener=useRef<HTMLElement|null>(null);
 const query=guestName.trim(),selection=documentIds.join(','),selected=documentIds.map(id=>records[id]).filter((document):document is GuestDocument=>!!document);
 const canUse=(document:GuestDocument)=>documentMatchesGuest(document,guestName,phone);
 useEffect(()=>{setMatches([]);setOffset(0);setHasMore(false);setError('')},[query]);
 useEffect(()=>{
  if(!selection){setSelectionError('');return}
  const controller=new AbortController();setSelectionError('');
  (async()=>{try{const response=await fetch('/api/documents?ids='+encodeURIComponent(selection),{signal:controller.signal});const data=await readApiResponse(response,'load documents assigned to this entry');if(!Array.isArray(data.documents))throw Error('The saved documents could not be loaded.');setRecords(current=>({...current,...Object.fromEntries(data.documents.map((document:GuestDocument)=>[document.id,document]))}));if(data.documents.length!==documentIds.length)setSelectionError('One of the selected documents is no longer available. Select another document before saving.')}catch(e){if(!controller.signal.aborted)setSelectionError(e instanceof Error?e.message:'Unable to load entry documents.')}})();
  return()=>controller.abort();
 },[selection]);
 useEffect(()=>{
  const controller=new AbortController();if(query.length<2){setLoading(false);return}setLoading(true);setError('');
  const timer=setTimeout(async()=>{try{const response=await fetch(`/api/documents?q=${encodeURIComponent(query)}&limit=10&offset=${offset}`,{signal:controller.signal});const data=await readApiResponse(response,'find previous customer documents');if(!Array.isArray(data.documents))throw Error('The document search returned an invalid list.');setMatches(current=>offset?[...current,...data.documents]:data.documents);setHasMore(data.hasMore);setRecords(current=>({...current,...Object.fromEntries(data.documents.map((document:GuestDocument)=>[document.id,document]))}));}catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'Unable to find documents.')}finally{if(!controller.signal.aborted)setLoading(false)}},300);
  return()=>{clearTimeout(timer);controller.abort()};
 },[query,offset,refresh]);
 function toggle(id:string){onChange(documentIds.includes(id)?documentIds.filter(value=>value!==id):[...documentIds,id])}
 function open(source:string){opener.current=document.activeElement as HTMLElement;setCaptureSource(source);onCaptureChange(true)}
 function close(){setCaptureSource(null);onCaptureChange(false)}
 function attached(document:GuestDocument){setRecords(current=>({...current,[document.id]:document}));if(!documentIds.includes(document.id))onChange([...documentIds,document.id]);setRefresh(value=>value+1)}
 const uploadDisabled=disabled||query.length<2||documentIds.length>=20;
 return <section className="guest-documents booking-documents" aria-label="Documents assigned to this entry"><div className="guest-documents-heading"><FolderOpen size={19}/><h3>Entry documents {required&&<span className="document-required">Required for check-in</span>}</h3></div><p>{documentIds.length?`${documentIds.length} document${documentIds.length===1?'':'s'} selected for this entry.`:'Upload a new document or choose an earlier document for this guest.'} {required&&!documentIds.length?'Attach at least one document to save this checked-in entry.':'Document assignments are saved with the reservation.'}</p><div className="actions booking-document-actions"><button type="button" className="btn" disabled={uploadDisabled} onClick={()=>open('Upload file')}><Upload size={16}/> Upload &amp; attach</button><button type="button" className="btn" disabled={uploadDisabled} onClick={()=>open('Scan from scanner')}><ScanLine size={16}/> Scan &amp; attach</button></div>{query.length<2&&<p>Enter the guest name first to upload or find documents.</p>}{selectionError&&<p role="alert" className="document-error-text">{selectionError}</p>}{selected.length>0&&<div className="booking-selected-documents"><h4>Selected for this entry</h4><DocumentList documents={selected} selectedIds={documentIds} onSelect={toggle} disabled={disabled} canSelect={canUse}/></div>}{documentIds.length>selected.length&&!selectionError&&<p role="status">Loading selected documents…</p>}{query.length>=2&&<div className="booking-previous-documents"><h4>Previous documents for this customer</h4><p>Choose the matching document after checking the name and phone number.</p>{error&&<p role="alert" className="document-error-text">{error}</p>}<DocumentList documents={matches.filter(document=>!documentIds.includes(document.id))} selectedIds={documentIds} onSelect={id=>{if(documentIds.length<20)toggle(id)}} disabled={disabled||documentIds.length>=20} canSelect={canUse}/>{loading?<p role="status"><LoaderCircle size={15} className="spin"/> Looking for documents…</p>:!error&&!matches.filter(document=>!documentIds.includes(document.id)).length&&<p>No other saved documents match this name.</p>}{hasMore&&!loading&&<button type="button" className="btn" disabled={disabled} onClick={()=>setOffset(value=>value+10)}>Show more documents</button>}</div>}<p className="booking-document-note">Uploaded files remain in the customer document library. Saving this entry assigns the selected documents to this stay.</p>{captureSource&&<DocumentCapture bookings={[]} returnFocusTo={opener.current} initialSource={captureSource} initialGuestName={guestName} initialPhone={phone} lockCustomer pairing={pairing} onPairingChange={setPairing} onClose={close} onSaved={attached}/>}</section>
}
