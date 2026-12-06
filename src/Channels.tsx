import {useEffect,useRef,useState,type ReactNode} from 'react';
import {ArrowUpRight,BookOpen,ChevronLeft,ChevronRight,Link,LoaderCircle,Network,Pencil,Plus,Search,X} from 'lucide-react';
import {channels,statuses} from '../shared/hotel.js';
import {paginateStays} from '../shared/stays.js';
import {readApiResponse} from '../shared/api-response.js';
import type {Booking} from './App';
import ChannelManager from './ChannelManager';

export type ChannelPage={id:string;title:string;url:string};
export type ChannelPages=Record<string,ChannelPage[]>;
type Props={bookings:Booking[];pages:ChannelPages;roomLabel:(id:string)=>string;onSaved:(partner:string,pages:ChannelPage[])=>void;onNewBooking:(partner:string)=>void;onBookingsChanged:()=>Promise<void>;renderBookings:(rows:Booking[],emptyState:ReactNode)=>ReactNode};
export default function Channels({bookings,pages,roomLabel,onSaved,onNewBooking,onBookingsChanged,renderBookings}:Props){
 const [partner,setPartner]=useState(''),[draft,setDraft]=useState<ChannelPage|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [query,setQuery]=useState(''),[status,setStatus]=useState('All'),[page,setPage]=useState(1),[pageSize,setPageSize]=useState(10);
 const nameInput=useRef<HTMLInputElement>(null);
 useEffect(()=>{nameInput.current?.focus()},[draft?.id]);
 useEffect(()=>{setPage(1)},[query,status,pageSize,partner]);
 const savedPages=pages[partner]||[],search=query.trim().toLowerCase();
 const matches=bookings.filter(booking=>booking.source===partner&&(status==='All'||booking.status===status)&&[booking.guest,booking.phone,booking.reference,roomLabel(booking.room)].join(' ').toLowerCase().includes(search));
 const results=paginateStays(matches,page,pageSize);
 function openPartner(name:string){setPartner(name);setDraft(null);setError('');setNotice('');setQuery('');setStatus('All')}
 async function save(event:React.FormEvent){
  event.preventDefault();if(!draft||busy)return;setBusy(true);setError('');setNotice('');
  const next=savedPages.some(item=>item.id===draft.id)?savedPages.map(item=>item.id===draft.id?draft:item):[...savedPages,draft];
  try{
   const response=await fetch('/api/hotel',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'channel-pages',partner,pages:next})});
   const data=await readApiResponse(response,'save the partner page');
   if(data.ok!==true||data.partner!==partner||!Array.isArray(data.pages))throw Error('The server did not confirm the page save. Keep the form open and retry.');
   onSaved(partner,data.pages);setDraft(null);setNotice('Page saved for '+partner+'.');
  }catch(e){setError(e instanceof Error?e.message:'Unable to save this page.')}finally{setBusy(false)}
 }
 if(!partner)return <div className="channels-page">
  <div className="partner-banner"><Network size={28}/><div><h2>Your booking partners, in one place</h2><p>Open a partner to manage its pages and view its bookings.</p></div></div>
  <div className="channel-grid partner-grid">{channels.slice(3).map(name=><button type="button" className="panel partner-card" key={name} onClick={()=>openPartner(name)}><span className="partner-logo"><Network size={22}/></span><span className="partner-card-info"><strong>{name}</strong><small>{(pages[name]||[]).length} saved pages · {bookings.filter(booking=>booking.source===name).length} stays</small></span><ChevronRight size={20}/></button>)}</div>
  <ChannelManager key="all" partner="" roomLabel={roomLabel} onBookingsChanged={onBookingsChanged}/>
  <p className="partner-caption">Imported and manually entered bookings share your hotel register. Live partner synchronization requires an approved adapter.</p>
 </div>;
 return <div className="channels-page">
  <div className="partner-detail-heading"><button type="button" className="btn" disabled={busy} onClick={()=>openPartner('')}><ChevronLeft size={17}/> All partners</button><div className="partner-detail-title"><span className="partner-logo"><Network size={24}/></span><div><h2>{partner}</h2><p>Manage pages and bookings for this partner.</p></div></div></div>
  <ChannelManager key={partner} partner={partner} roomLabel={roomLabel} onBookingsChanged={onBookingsChanged}/>
  <section className="panel partner-pages"><div className="panel-title"><div><h2>Saved pages</h2><p>Add listing pages, partner dashboards or other links for {partner}.</p></div><button type="button" className="btn primary" disabled={busy||!!draft||savedPages.length>=20} onClick={()=>{setError('');setNotice('');setDraft({id:crypto.randomUUID(),title:'',url:''})}}><Plus size={17}/> Add page</button></div>
   {error&&<div className="error partner-message" role="alert">{error}</div>}{notice&&<p className="partner-success partner-message" role="status">{notice}</p>}
   {draft&&<form className="partner-page-form" onSubmit={save}><fieldset disabled={busy}><label>Page name<input ref={nameInput} required maxLength={100} value={draft.title} onChange={event=>setDraft({...draft,title:event.target.value})} placeholder="e.g. Property listing"/></label><label>Page URL<input type="url" required maxLength={2048} value={draft.url} onChange={event=>setDraft({...draft,url:event.target.value})} placeholder="https://…"/></label></fieldset><div className="actions"><button type="button" className="btn" disabled={busy} onClick={()=>{setDraft(null);setError('')}}>Cancel</button><button type="submit" className="btn primary" disabled={busy}>{busy?<LoaderCircle size={17} className="spin"/>:<Plus size={17}/>} {busy?'Saving…':'Save page'}</button></div></form>}
   {savedPages.length?<ul className="partner-page-list">{savedPages.map(item=><li key={item.id}><span className="partner-link-icon"><Link size={20}/></span><div><strong>{item.title}</strong><p>{item.url}</p></div><div className="partner-page-actions"><a className="btn" href={item.url} target="_blank" rel="noopener noreferrer">Open page <ArrowUpRight size={16}/></a><button type="button" className="btn" disabled={busy} aria-label={'Edit '+item.title} onClick={()=>{setError('');setNotice('');setDraft({...item})}}><Pencil size={16}/> Edit</button></div></li>)}</ul>:!draft&&<div className="empty"><Link size={30}/><strong>No pages added for {partner}</strong><p>Choose Add page to keep this partner’s links here.</p></div>}
  </section>
  <section className="panel partner-bookings"><div className="panel-title"><div><h2>{partner} bookings</h2><p>Only stays recorded with {partner} as the booking source appear here.</p></div><button type="button" className="btn" onClick={()=>onNewBooking(partner)}><Plus size={17}/> Add reservation</button></div>
   <div className="partner-booking-filters"><div className="search"><Search size={18}/><input aria-label="Search partner bookings" placeholder="Search guest, phone, reference or room…" value={query} onChange={event=>setQuery(event.target.value)}/>{query&&<button type="button" className="icon" aria-label="Clear partner search" onClick={()=>setQuery('')}><X size={17}/></button>}</div><label>Status<select value={status} onChange={event=>setStatus(event.target.value)}><option>All</option>{statuses.map(value=><option key={value}>{value}</option>)}</select></label><label>Per page<select value={pageSize} onChange={event=>setPageSize(Number(event.target.value))}><option value={10}>10</option><option value={20}>20</option></select></label></div>
   {renderBookings(results.rows,<div className="empty"><BookOpen size={30}/><strong>{search||status!=='All'?'No matching bookings':'No bookings for '+partner}</strong><p>{search||status!=='All'?'Try another search or status.':'Add a reservation and its booking source will be set to '+partner+'.'}</p></div>)}
   <div className="stay-pagination"><span role="status">Showing {results.start}–{results.end} of {results.total} stays</span><nav className="stay-page-controls" aria-label="Partner booking pages"><button type="button" className="btn" disabled={results.page<=1} onClick={()=>setPage(results.page-1)}><ChevronLeft size={16}/> Previous</button><span aria-live="polite">Page {results.page} of {results.totalPages}</span><button type="button" className="btn" disabled={results.page>=results.totalPages} onClick={()=>setPage(results.page+1)}>Next <ChevronRight size={16}/></button></nav></div>
  </section>
  <p className="partner-caption">Pages open in a new tab. Live partner synchronization requires an approved adapter.</p>
 </div>;
}
