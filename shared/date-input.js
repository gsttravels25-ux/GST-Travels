import {validDate} from './hotel.js';

export function formatDateInput(value){
 if(!validDate(value))return '';
 const [year,month,day]=value.split('-');
 return `${day}/${month}/${year}`;
}

export function parseDateInput(value){
 if(typeof value!=='string')return '';
 const text=value.trim(),parts=/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text)||/^(\d{2})(\d{2})(\d{4})$/.exec(text);
 if(!parts||Number(parts[3])<1)return '';
 const iso=`${parts[3]}-${parts[2].padStart(2,'0')}-${parts[1].padStart(2,'0')}`;
 return validDate(iso)?iso:'';
}

export function dateInputError(value,{required=false,min='',max=''}={}){
 if(!value.trim())return required?'Enter a date in DD/MM/YYYY format.':'';
 const iso=parseDateInput(value);
 if(!iso)return 'Enter a valid date in DD/MM/YYYY format.';
 if(validDate(min)&&iso<min)return `Choose a date on or after ${formatDateInput(min)}.`;
 if(validDate(max)&&iso>max)return `Choose a date on or before ${formatDateInput(max)}.`;
 return '';
}
