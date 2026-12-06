import {useEffect,useState} from 'react';
import {ChevronLeft,ChevronRight,Download,Eye,FileText,FolderOpen,LoaderCircle,Plus,RefreshCw,ScanLine,Search,Upload,X} from 'lucide-react';
import {readApiResponse} from '../shared/api-response.js';
import DocumentCapture from './DocumentCapture';
import DocumentPreview from './DocumentPreview';
import type {GuestDocument} from './document-types';
import type {Booking} from './App';

const sizeLabel=(bytes:number)=>bytes<1024*1024?`${Math.ceil(bytes/1024)} KB`:`${(bytes/1024/1024).toFixed(1)} MB`;
const dateLabel=(date:string)=>new Date(date).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
async function downloadDocument(document:GuestDocument){const response=await fetch(`/api/documents/${document.id}/file`);if(!response.ok)await readApiResponse(response,'download the document');const url=URL.createObjectURL(await response.blob());const link=window.document.createElement('a');link.href=url;link.download=document.filename;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}

export function DocumentList({documents,selectedIds=[],onSelect,canSelect=()=>true,disabled=false}:{documents:GuestDocument[];selectedIds?:string[];onSelect?:(id:string)=>void;canSelect?:(document:GuestDocument)=>boolean;disabled?:boolean}){
 const [busy,setBusy]=useState(''),[error,setError]=useState(''),[preview,setPreview]=useState<GuestDocument|null>(null);
 async function download(document:GuestDocument){setBusy(document.id);setError('');try{await downloadDocument(document)}catch(e){setError(e instanceof Error?e.message:'Download failed.')}finally{setBusy('')}}
 return <>{error&&<div className="error" role="alert">{error}</div>}<ul className="document-list">{documents.map(document=><li key={document.id}>
  {onSelect&&<label className="document-assignment"><input type="checkbox" checked={selectedIds.includes(document.id)} disabled={disabled||(!canSelect(document)&&!selectedIds.includes(document.id))} onChange={()=>onSelect(document.id)} aria-label={(selectedIds.includes(document.id)?'Remove ':'Attach ')+document.title+' for this entry'}/><span>Use for entry</span></label>}
  <span className="document-file-icon"><FileText size={23}/></span><div className="document-info"><strong>{document.title}</strong>{onSelect&&!canSelect(document)&&<small className="document-error-text">Different guest name or phone</small>}<p>{document.guestName}{document.phone&&` · ${document.phone}`}</p><small>{document.kind} · {sizeLabel(document.size)} · {dateLabel(document.createdAt)}</small></div>
  <div className="document-row-actions"><button type="button" className="btn" aria-label={`Preview ${document.title} for ${document.guestName}`} title="Preview document" onClick={()=>setPreview(document)}><Eye size={16}/><span>Preview</span></button><button type="button" className="btn" aria-label={`Download ${document.title} for ${document.guestName}`} title="Download document" disabled={!!busy} onClick={()=>download(document)}>{busy===document.id?<LoaderCircle size={16} className="spin"/>:<Download size={16}/>}<span>Download</span></button></div>
 </li>)}</ul>{preview&&<DocumentPreview document={preview} onClose={()=>setPreview(null)}/>}</>
}

export default function Documents({bookings}:{bookings:Booking[]}){
 const [query,setQuery]=useState(''),[documents,setDocuments]=useState<GuestDocument[]>([]),[offset,setOffset]=useState(0),[pageSize,setPageSize]=useState(10),[more,setMore]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(''),[refresh,setRefresh]=useState(0),[notice,setNotice]=useState('');
 const [captureSource,setCaptureSource]=useState<string|null>(null),[pairing,setPairing]=useState('');
 useEffect(()=>{
  const controller=new AbortController();setLoading(true);setError('');setDocuments([]);setMore(false);
  const timer=setTimeout(async()=>{try{
   const response=await fetch(`/api/documents?q=${encodeURIComponent(query.trim())}&limit=${pageSize}&offset=${offset}`,{signal:controller.signal});
   const data=await readApiResponse(response,'load documents');
   if(!Array.isArray(data.documents))throw Error('The server did not return a document list. Restart the app and try again.');
   if(controller.signal.aborted)return;
   if(offset>0&&!data.documents.length){setOffset(value=>Math.max(0,value-pageSize));return}
   setDocuments(data.documents);setMore(!!data.hasMore);
  }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'Unable to load documents.')}
  finally{if(!controller.signal.aborted)setLoading(false)}},250);
  return()=>{controller.abort();clearTimeout(timer)};
 },[query,offset,pageSize,refresh]);
 useEffect(()=>{if(!notice)return;const timer=setTimeout(()=>setNotice(''),6000);return()=>clearTimeout(timer)},[notice]);
 return <div className="documents-page">
  <div className="toolbar document-toolbar"><p>Keep scanned documents together and find them by customer name.</p><div className="actions"><button className="btn" onClick={()=>setCaptureSource('Scan from scanner')}><ScanLine size={17}/> Scan document</button><button className="btn primary" onClick={()=>setCaptureSource('Upload file')}><Plus size={17}/> Upload document</button></div></div>
  <section className="panel">
   <div className="panel-title"><div><h2>Customer documents</h2><p>Search works for previous guests and new reservations.</p></div><div className="document-library-actions"><label className="document-page-size">Per page<select aria-label="Documents per page" value={pageSize} onChange={event=>{setPageSize(Number(event.target.value));setOffset(0)}}><option value={10}>10</option><option value={20}>20</option></select></label><button className="btn" disabled={loading} onClick={()=>{setOffset(0);setRefresh(r=>r+1)}}><RefreshCw size={16} className={loading?'spin':''}/> Refresh</button></div></div>
   <div className="document-search"><Search size={19}/><input aria-label="Search documents by customer name" value={query} onChange={event=>{setQuery(event.target.value);setOffset(0)}} placeholder="Enter customer name to find old documents…"/>{query&&<button className="icon" aria-label="Clear document search" onClick={()=>{setQuery('');setOffset(0)}}><X size={17}/></button>}</div>
   {error&&<div className="error document-page-error" role="alert">{error}</div>}
   {!loading&&!error&&documents.length>0&&<DocumentList documents={documents}/>}
   <div aria-live="polite">{loading?<div className="document-loading"><LoaderCircle size={19} className="spin"/> Loading saved documents…</div>:!error&&!documents.length?<div className="empty"><FolderOpen size={32}/><strong>{query?'No documents match this customer name':'Your document library is ready'}</strong><p>{query?'Try another spelling or upload a document for this customer.':'Upload a scanned JPEG, PNG or PDF, or scan a page from your Windows scanner.'}</p><button className="btn" onClick={()=>setCaptureSource('Upload file')}><Upload size={16}/> Upload document</button></div>:null}</div>
   <div className="stay-pagination document-pagination"><span role="status">{loading?'Loading documents…':error?'Documents unavailable':documents.length?`Showing ${offset+1}–${offset+documents.length} documents`:'0 documents'}</span><nav className="stay-page-controls" aria-label="Document pages"><button type="button" className="btn" disabled={loading||offset===0} onClick={()=>setOffset(value=>Math.max(0,value-pageSize))}><ChevronLeft size={16}/> Previous</button><span aria-live="polite">Page {Math.floor(offset/pageSize)+1}</span><button type="button" className="btn" disabled={loading||!more||!!error} onClick={()=>setOffset(value=>value+pageSize)}>Next <ChevronRight size={16}/></button></nav></div>
  </section>
  <p className="document-caption">Documents are saved privately and available to signed-in hotel administrators. Each saved PDF can be up to 3 MB.</p>{notice&&<div role="status" className="toast"><FileText size={18}/>{notice}</div>}
  {captureSource&&<DocumentCapture bookings={bookings} initialSource={captureSource} pairing={pairing} onPairingChange={setPairing} onClose={()=>setCaptureSource(null)} onSaved={(document,pageCount)=>{setQuery(document.guestName);setOffset(0);setRefresh(r=>r+1);setNotice('PDF saved ('+pageCount+' page'+(pageCount===1?'':'s')+'). Find it again using the customer name.')}}/>}
 </div>
}
