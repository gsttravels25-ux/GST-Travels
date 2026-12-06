import {readApiResponse} from './api-response.js';

/** A successful login POST alone does not prove that the browser kept its cookie. */
export async function signIn(credentials,fetcher=fetch){
 const response=await fetcher('/api/login',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(credentials)});
 const login=await readApiResponse(response,'sign in');
 if(login.authenticated!==true)throw Error('The server did not confirm your sign-in. Please try again.');
 const session=await fetcher('/api/session',{credentials:'same-origin',cache:'no-store'});
 const notSaved='Your sign-in session could not be confirmed. Open Hotel Surya in its own browser tab and sign in again.';
 if(session.status===401)throw Error(notSaved);
 const confirmed=await readApiResponse(session,'confirm your sign-in');
 if(confirmed.authenticated!==true)throw Error(notSaved);
 return confirmed;
}
