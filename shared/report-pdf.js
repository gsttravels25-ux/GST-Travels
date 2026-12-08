import 'regenerator-runtime/runtime.js';
import {PDFDocument,PageSizes,rgb} from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import {generatedLabel,reportTheme as theme} from './reports.js';
import {validDate} from './hotel.js';

const color=hex=>rgb(...hex.slice(1).match(/../g).map(n=>parseInt(n,16)/255));
const colors=Object.fromEntries(Object.entries(theme).map(([key,value])=>[key,color(value)]));
let fontFiles;
async function loadFonts(){
 if(!fontFiles)fontFiles=Promise.all(['NotoSans-Regular','NotoSans-Bold','NotoSansDevanagari-Regular','NotoSansDevanagari-Bold'].map(async name=>{
  const response=await fetch(`/fonts/${name}.ttf`);
  if(!response.ok)throw Error('PDF fonts could not be loaded. Please try exporting again.');
  return new Uint8Array(await response.arrayBuffer());
 })).catch(error=>{fontFiles=undefined;throw error});
 return fontFiles;
}

const graphemes=new Intl.Segmenter('en',{granularity:'grapheme'});
function fallbackFont(latin,devanagari){
 const supported=new Map([latin,devanagari].map(font=>[font,new Set(font.getCharacterSet())]));
 const runs=text=>{
  const result=[];
  for(const {segment} of graphemes.segment(text)){
   const font=/[\u0900-\u097f\ua8e0-\ua8ff]/i.test(segment)?devanagari:latin;
   for(const character of segment){
    const point=character.codePointAt(0);
    if(!supported.get(font).has(point)&&!/[\s\u200c\u200d\ufe0e\ufe0f]/u.test(character))throw Error('This report contains characters the PDF fonts cannot display. Choose Export Excel to preserve all text.');
   }
   const previous=result.at(-1);
   if(previous?.font===font)previous.text+=segment;else result.push({font,text:segment});
  }
  return result;
 };
 return {runs,widthOfTextAtSize:(text,size)=>runs(text).reduce((sum,run)=>sum+run.font.widthOfTextAtSize(run.text,size),0)};
}

// Measure grapheme clusters so long references wrap without cutting Hindi marks.
function wrapText(value,font,size,width){
 const lines=[];
 for(const paragraph of String(value??'').replace(/[\u0000-\u0008\u000b-\u001f]/g,'').split(/\r?\n/)){
  let line='';
  const segments=graphemes.segment(paragraph.replace(/\s+/g,' '));
  for(const {segment} of segments){
   if(line&&font.widthOfTextAtSize(line+segment,size)>width){
    // Prefer a word boundary, retaining every character on the next line.
    const space=line.lastIndexOf(' ');
    if(space>line.length/2){lines.push(line.slice(0,space));line=line.slice(space+1)+segment;}
    else{lines.push(line);line=segment.trimStart();}
   }else line+=segment;
  }
  lines.push(line.trimEnd());
 }
 return lines.length?lines:[''];
}

function cellText(value,column){
 if(column.type==='money')return Number(value).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
 if(column.type==='date'&&validDate(value))return new Date(value+'T00:00:00Z').toLocaleDateString('en-GB',{timeZone:'UTC',day:'2-digit',month:'short',year:'numeric'});
 if(column.type==='timestamp'&&value&&Number.isFinite(Date.parse(value)))return generatedLabel(new Date(value));
 return String(value??'');
}

/** Font bytes can be supplied for offline verification of the same PDF renderer. */
export async function createReportPdf(report,{fonts,generatedAt=new Date()}={}){
 const pdf=await PDFDocument.create();
 pdf.registerFontkit(fontkit);
 const files=fonts||await loadFonts();
 const [latin,latinBold,devanagari,devanagariBold]=await Promise.all(files.map(bytes=>pdf.embedFont(bytes,{subset:true})));
 const regular=fallbackFont(latin,devanagari),bold=fallbackFont(latinBold,devanagariBold);
 pdf.setTitle('Hotel Surya - '+report.title);pdf.setAuthor('Hotel Surya');pdf.setCreator('Hotel Surya Property Manager');pdf.setCreationDate(generatedAt);
 const [height,width]=PageSizes.A4,margin=28,tableWidth=width-2*margin;
 const totalWidth=report.columns.reduce((sum,c)=>sum+c.width,0);
 const widths=report.columns.map(c=>c.width/totalWidth*tableWidth);
 const fontSize=8,lineHeight=12,padding=6,bottom=52;
 let page,y;
 const draw=(text,x,baseline,size=fontSize,font=regular,ink=colors.ink)=>{
  for(const run of font.runs(text)){
   page.drawText(run.text,{x,y:baseline,size,font:run.font,color:ink});
   x+=run.font.widthOfTextAtSize(run.text,size);
  }
 };
 const newPage=()=>{
  page=pdf.addPage([width,height]);
  page.drawRectangle({x:0,y:height-88,width,height:88,color:colors.green});
  page.drawRectangle({x:0,y:height-92,width,height:4,color:colors.gold});
  // Match the sun mark in the website's Hotel Surya wordmark.
  const sunX=margin+14,sunY=height-37;
  page.drawCircle({x:sunX,y:sunY,size:7,borderWidth:1.5,borderColor:colors.gold});
  for(let i=0;i<8;i++){const angle=i*Math.PI/4;page.drawLine({start:{x:sunX+11*Math.cos(angle),y:sunY+11*Math.sin(angle)},end:{x:sunX+15*Math.cos(angle),y:sunY+15*Math.sin(angle)},thickness:1.5,color:colors.gold})}
  draw('HOTEL SURYA',margin+40,height-44,23,bold,colors.white);
  draw(report.title,margin,height-72,13,bold,colors.white);
  const stamp=generatedLabel(generatedAt);
  draw('Generated '+stamp,width-margin-regular.widthOfTextAtSize('Generated '+stamp,8),height-33,8,regular,colors.white);
  y=height-111;
  const detail=wrapText(report.details,regular,8.5,tableWidth);
  for(const line of detail.slice(0,4)){draw(line,margin,y,8.5,regular,colors.muted);y-=12;}
  y-=8;
  const cardWidth=(tableWidth-24)/4;
  report.summary.forEach((item,index)=>{
   const x=margin+index*(cardWidth+8);
   page.drawRectangle({x,y:y-38,width:cardWidth,height:38,color:colors.pale});
   draw(item.label,x+9,y-12,7.5,regular,colors.muted);
   draw(item.value.toLocaleString('en-IN',{minimumFractionDigits:/INR/.test(item.label)?2:0,maximumFractionDigits:2}),x+9,y-29,12,bold,colors.green);
  });
  y-=52;
  page.drawRectangle({x:margin,y:y-32,width:tableWidth,height:32,color:colors.green});
  let x=margin;
  report.columns.forEach((c,index)=>{
   wrapText(c.label,bold,7.5,widths[index]-padding*2).forEach((line,i)=>draw(line,x+padding,y-12-i*10,7.5,bold,colors.white));
   x+=widths[index];
  });
  y-=32;
 };
 newPage();
 for(const [rowIndex,row] of report.rows.entries()){
  const lines=report.columns.map((c,index)=>wrapText(cellText(row[c.key],c),regular,fontSize,widths[index]-padding*2));
  const count=Math.max(...lines.map(cell=>cell.length));
  const fullHeight=count*lineHeight+padding*2;
  // Keep normal rows together, splitting only rows taller than an entire page.
  if(y-fullHeight<bottom&&fullHeight<=235)newPage();
  let offset=0;
  while(offset<count){
   let available=Math.floor((y-bottom-padding*2)/lineHeight);
   if(available<1){newPage();available=Math.floor((y-bottom-padding*2)/lineHeight);}
   const take=Math.min(count-offset,available),rowHeight=take*lineHeight+padding*2;
   page.drawRectangle({x:margin,y:y-rowHeight,width:tableWidth,height:rowHeight,color:rowIndex%2?colors.white:colors.cream});
   let x=margin;
   report.columns.forEach((c,index)=>{
    lines[index].slice(offset,offset+take).forEach((line,i)=>{
     const align=['money','number'].includes(c.type)?Math.max(0,widths[index]-padding*2-regular.widthOfTextAtSize(line,fontSize)):0;
     draw(line,x+padding+align,y-padding-9-i*lineHeight,fontSize,regular,c.type==='money'&&Number(row[c.key])<0?rgb(.64,.28,.22):colors.ink);
    });
    x+=widths[index];
   });
   page.drawLine({start:{x:margin,y:y-rowHeight},end:{x:width-margin,y:y-rowHeight},thickness:.5,color:colors.border});
   y-=rowHeight;offset+=take;
   if(offset<count)newPage();
  }
 }
 if(!report.rows.length)draw('No records match these filters.',margin+padding,y-22,10,regular,colors.muted);
 const pages=pdf.getPages();
 pages.forEach((current,index)=>{
  page=current;
  page.drawLine({start:{x:margin,y:35},end:{x:width-margin,y:35},thickness:1,color:colors.gold});
  draw('HOTEL SURYA  /  '+report.title,margin,21,8,regular,colors.muted);
  const number=`Page ${index+1} of ${pages.length}`;
  draw(number,width-margin-regular.widthOfTextAtSize(number,8),21,8,regular,colors.muted);
 });
 return pdf.save();
}
