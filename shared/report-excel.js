import writeExcelFile from 'write-excel-file/universal';
import {generatedLabel,reportTheme as theme} from './reports.js';
import {validDate} from './hotel.js';

export async function createReportExcel(report,generatedAt=new Date()){
 const merged=(value,style={})=>[{type:String,value,columnSpan:report.columns.length,...style},...report.columns.slice(1).map(()=>null)];
 const rows=[
  merged('HOTEL SURYA',{fontSize:22,fontWeight:'bold',textColor:theme.white,backgroundColor:theme.green,height:40}),
  merged(report.title,{fontSize:16,fontWeight:'bold',textColor:theme.green,height:30}),
  merged(report.details,{wrap:true,height:34,textColor:theme.muted}),
  merged('Generated '+generatedLabel(generatedAt),{textColor:theme.muted,height:24}),
  merged(report.summary.map(item=>`${item.label}: ${item.value.toLocaleString('en-IN',{maximumFractionDigits:2})}`).join('    '),{fontWeight:'bold',backgroundColor:theme.pale,height:32,wrap:true}),
  report.columns.map(c=>({type:String,value:c.label,fontWeight:'bold',textColor:theme.white,backgroundColor:theme.green,height:30,wrap:true}))
 ];
 for(const [index,row] of report.rows.entries())rows.push(report.columns.map(c=>{
  const value=row[c.key]??'';
  const cell={value,type:typeof value==='number'?Number:String,backgroundColor:index%2?theme.white:theme.cream,textColor:theme.ink,wrap:true,alignVertical:'top'};
  if(c.type==='money'){cell.type=Number;cell.format='#,##0.00;[Red]-#,##0.00';}
  if(c.type==='date'&&validDate(value)){cell.type=Date;cell.value=new Date(value+'T00:00:00Z');cell.format='dd mmm yyyy';}
  if(c.type==='timestamp'&&value&&Number.isFinite(Date.parse(value))){cell.type=Date;cell.value=new Date(Date.parse(value)+19800000);cell.format='dd mmm yyyy hh:mm "IST"';}
  // Keep identifiers, phone numbers and user text as explicit strings, never formulas.
  return cell;
 }));
 return writeExcelFile(rows,{sheet:report.title.slice(0,31),columns:report.columns.map(c=>({width:c.width})),stickyRowsCount:6,showGridLines:false},{fontFamily:'Calibri',fontSize:11}).toBlob();
}
