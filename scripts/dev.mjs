import {spawn} from 'node:child_process';
import {access} from 'node:fs/promises';
try{await access('.env');await access('worker/.dev.vars');}catch{console.error('Run npm run setup and npm run db:local first.');process.exit(1);}
const children=[];
function start(args){const c=spawn(process.execPath,args,{stdio:'inherit',env:process.env});children.push(c);c.on('exit',code=>{if(code&&code!==0){console.error('A development process stopped. Check output above.');stop(code);}});return c;}
let stopping=false;function stop(code=0){if(stopping)return;stopping=true;for(const c of children)c.kill();process.exitCode=code;}
process.on('SIGINT',()=>stop());process.on('SIGTERM',()=>stop());
start(['node_modules/wrangler/bin/wrangler.js','dev','--config','worker/wrangler.toml','--ip','127.0.0.1','--port','8787']);
start(['--watch','--env-file=.env','scripts/local-api.mjs']);
start(['node_modules/vite/bin/vite.js','--host','127.0.0.1']);
console.log('Open http://localhost:5173 after all three servers are ready.');
