export function csvText(rows) {
 return '\uFEFF'+rows.map(row=>row.map(value=>{
  const text=String(value??'');
  // Keep signed numeric amounts numeric; prefix untrusted spreadsheet formulas.
  const safe=typeof value==='string'&&/^\s*[=+@-]/.test(text)?"'"+text:text;
  return '"'+safe.replaceAll('"','""')+'"';
 }).join(',')).join('\r\n');
}
