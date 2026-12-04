import {useEffect,useState} from 'react';
import {FileText,X} from 'lucide-react';
import {sourceMime} from '../shared/document-files.js';

export type SelectedDocument={id:string;file:File};
type Props={files:SelectedDocument[];busy:boolean;onMove:(index:number,direction:number)=>void;onRemove:(index:number)=>void};
function FileThumbnail({file}:{file:File}){
 const [url,setUrl]=useState('');
 useEffect(()=>{if(!sourceMime(file)?.startsWith('image/'))return;const next=URL.createObjectURL(file);setUrl(next);return()=>URL.revokeObjectURL(next)},[file]);
 return url?<img src={url} alt={`Preview of ${file.name}`} loading="lazy" decoding="async"/>:<FileText size={28}/>;
}
export default function DocumentFiles({files,busy,onMove,onRemove}:Props){
 return <section className="document-selection" aria-label="Files to combine into PDF"><div className="document-selection-heading"><h3>Files to combine ({files.length})</h3><p>Each image becomes one page. All pages from each PDF are included in this order.</p></div><ol>{files.map(({id,file},index)=><li key={id}><span className="document-order" aria-label={`File ${index+1}`}>{index+1}</span><div className="document-thumbnail"><FileThumbnail file={file}/></div><div className="document-selected-info"><strong>{file.name}</strong><small>{sourceMime(file)==='application/pdf'?'PDF · all pages':'Image · one page'} · {(file.size/1024/1024).toFixed(2)} MB</small></div><div className="document-file-actions"><button type="button" className="btn" disabled={busy||index===0} aria-label={`Move ${file.name} up`} onClick={()=>onMove(index,-1)}>Up</button><button type="button" className="btn" disabled={busy||index===files.length-1} aria-label={`Move ${file.name} down`} onClick={()=>onMove(index,1)}>Down</button><button type="button" className="icon" disabled={busy} aria-label={`Remove ${file.name}`} onClick={()=>onRemove(index)}><X size={18}/></button></div></li>)}</ol><p className="document-selection-foot">Add more files or scan another page to include them in the same PDF.</p></section>
}
