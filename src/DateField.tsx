import {useEffect,useId,useRef,useState} from 'react';
import {CalendarDays} from 'lucide-react';
import {dateInputError,formatDateInput,parseDateInput} from '../shared/date-input.js';

type Props={label:string;value:string;onChange:(value:string)=>void;required?:boolean;min?:string;max?:string;disabled?:boolean};

export default function DateField({label,value,onChange,required=false,min='',max='',disabled=false}:Props){
 const id=useId(),textInput=useRef<HTMLInputElement>(null),picker=useRef<HTMLInputElement>(null);
 const [draft,setDraft]=useState(()=>formatDateInput(value)),[touched,setTouched]=useState(false);
 const [canOpenPicker,setCanOpenPicker]=useState(false);
 const error=dateInputError(draft,{required,min,max}),parsed=parseDateInput(draft);
 useEffect(()=>{setDraft(formatDateInput(value))},[value]);
 useEffect(()=>{textInput.current?.setCustomValidity(error)},[error]);
 useEffect(()=>{
  // Browsers prohibit showPicker in a cross-origin embedded preview.
  try{setCanOpenPicker(typeof picker.current?.showPicker==='function'&&window.top?.location.origin===window.location.origin)}catch{setCanOpenPicker(false)}
 },[]);
 function changeText(event:React.ChangeEvent<HTMLInputElement>){
  const next=event.target.value;setDraft(next);
  event.currentTarget.setCustomValidity(dateInputError(next,{required,min,max}));
  const iso=parseDateInput(next);
  if(iso)onChange(iso);else if(!required&&!next.trim())onChange('');
 }
 function openCalendar(){try{picker.current?.showPicker()}catch{textInput.current?.focus()}}
 const pickerValue=parsed&&(!min||parsed>=min)&&(!max||parsed<=max)?parsed:'';
 return <div className="date-field">
  <label htmlFor={id} className="date-field-label"><span>{label}</span><small>DD/MM/YYYY</small></label>
  <div className="date-field-control">
   <input ref={textInput} id={id} type="text" inputMode="numeric" autoComplete="off" placeholder="DD/MM/YYYY" maxLength={10} value={draft} required={required} disabled={disabled} aria-invalid={touched&&!!error||undefined} aria-describedby={touched&&error?id+'-error':undefined} onChange={changeText} onBlur={()=>{setTouched(true);if(parsed)setDraft(formatDateInput(parsed))}} onInvalid={()=>setTouched(true)}/>
   {canOpenPicker&&<button type="button" className="icon date-field-calendar" aria-label={'Choose '+label.toLowerCase()+' date'} title={'Choose '+label.toLowerCase()+' date'} disabled={disabled} onClick={openCalendar}><CalendarDays size={17}/></button>}
   <input ref={picker} className="date-field-native" type="date" aria-hidden="true" tabIndex={-1} value={pickerValue} min={min||undefined} max={max||undefined} disabled={disabled} onChange={event=>{const iso=event.target.value;if(!iso)return;setDraft(formatDateInput(iso));setTouched(true);onChange(iso)}}/>
  </div>
  {touched&&error&&<small id={id+'-error'} className="date-field-error" role="alert">{error}</small>}
 </div>;
}
