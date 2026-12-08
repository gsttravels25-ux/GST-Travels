import {useRef,useState} from 'react';
import {Download,FileSpreadsheet,FileText,LoaderCircle} from 'lucide-react';
import {csvText} from '../shared/csv.js';
import {reportCsvRows} from '../shared/reports.js';

export type Report={title:string;filename:string;details:string;columns:{key:string;label:string;width:number;type:string}[];rows:Record<string,unknown>[];summary:{label:string;value:number}[]};

export default function ExportOptions({getReport,disabled=false}:{getReport:()=>Report;disabled?:boolean}){
 const [busy,setBusy]=useState(''),[error,setError]=useState('');
 const inProgress=useRef(false);
 async function download(format:'pdf'|'xlsx'|'csv'){
  if(inProgress.current)return;
  inProgress.current=true;setBusy(format);setError('');
  try{
   const report=getReport();let blob:Blob;
   if(format==='pdf'){
    const {createReportPdf}=await import('../shared/report-pdf.js');
    const bytes=await createReportPdf(report);
    blob=new Blob([new Uint8Array(bytes)],{type:'application/pdf'});
   }else if(format==='xlsx'){
    const {createReportExcel}=await import('../shared/report-excel.js');
    blob=await createReportExcel(report);
   }else blob=new Blob([csvText(reportCsvRows(report))],{type:'text/csv;charset=utf-8'});
   const url=URL.createObjectURL(blob),link=document.createElement('a');
   link.href=url;link.download=report.filename+'.'+format;document.body.append(link);link.click();link.remove();
   // Allow browsers time to start reading the download before releasing it.
   setTimeout(()=>URL.revokeObjectURL(url),60000);
  }catch(e){setError(e instanceof Error?e.message:'Unable to export. Please try again.');}
  finally{inProgress.current=false;setBusy('');}
 }
 return <div className="export-options"><div className="export-buttons" role="group" aria-label="Export options" aria-busy={!!busy}>
  <button type="button" className="btn" disabled={disabled||!!busy} onClick={()=>void download('pdf')}>{busy==='pdf'?<LoaderCircle size={16} className="spin"/>:<FileText size={16}/>}Export PDF</button>
  <button type="button" className="btn" disabled={disabled||!!busy} onClick={()=>void download('xlsx')}>{busy==='xlsx'?<LoaderCircle size={16} className="spin"/>:<FileSpreadsheet size={16}/>}Export Excel</button>
  <button type="button" className="btn export-csv" disabled={disabled||!!busy} onClick={()=>void download('csv')}><Download size={16}/>CSV</button>
 </div>{busy&&<span className="export-status" role="status">Preparing {busy==='xlsx'?'Excel':busy.toUpperCase()}…</span>}{error&&<p className="export-error" role="alert">{error}</p>}</div>;
}
