import {createLocalApiServer} from './local-http.mjs';

createLocalApiServer()
 .on('error',error=>{console.error(error.code==='EADDRINUSE'?'The local API port 8788 is already in use. Stop the old development process before restarting npm run dev.':error.message);process.exitCode=1})
 .listen(8788,'127.0.0.1',()=>console.log('Local Netlify-compatible API: http://127.0.0.1:8788'));
