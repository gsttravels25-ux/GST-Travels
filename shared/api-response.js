/** Read an API response without exposing JSON parser or proxy HTML errors to users. */
export async function readApiResponse(response,operation='complete the request'){
 const status=`HTTP ${response.status}`;
 let body;try{body=await response.text()}catch{throw Error(`The server response was interrupted while trying to ${operation} (${status}). Keep the form open and retry.`)}
 let data;try{data=body.trim()?JSON.parse(body):null}catch{data=null}
 if(!response.ok){
  if(data&&typeof data.error==='string'&&data.error.trim())throw Error(data.error);
  if(response.status===413)throw Error(`The server rejected the upload because the request is too large (${status}). Restart the local app if it is still using the old upload limit, or reduce the PDF size.`);
  if(response.status===401)throw Error(`Your session has expired (${status}). Sign in again before trying to ${operation}.`);
  if(response.status===403)throw Error(`The server denied the request (${status}). Check that you are signed in on the configured app address.`);
  if(response.status===404)throw Error(`The document API was not found (${status}). Restart the local app or deploy the updated Netlify Functions.`);
  if(response.status>=500)throw Error(`The document service could not complete the request (${status}). Restart the local app or check the deployed service, then retry with this form still open.`);
  throw Error(`The server could not ${operation} (${status}). Please try again.`);
 }
 if(!data||typeof data!=='object'||Array.isArray(data)){
  const reason=body.trim()?'an invalid response':'an empty response';
  throw Error(`The server returned ${reason} while trying to ${operation} (${status}). The result could not be confirmed. Keep the form open and retry after restarting the local app or updating the deployed service.`);
 }
 return data;
}
