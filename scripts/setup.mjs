import {randomBytes} from 'node:crypto';
import {writeFile,access,mkdir} from 'node:fs/promises';
import {createInterface} from 'node:readline/promises';
import {stdin,stdout} from 'node:process';
import {hashPassword} from '../server/security.mjs';
const exists=async p=>{try{await access(p);return true}catch{return false}};
if(await exists('.env')||await exists('worker/.dev.vars')){console.error('Setup stopped: .env or worker/.dev.vars already exists. Keep your existing secrets; see README for password reset.');process.exit(1);}
const rl=createInterface({input:stdin,output:stdout});
try{const username=(await rl.question('Admin username [admin]: ')).trim()||'admin';if(!/^[a-zA-Z0-9_.-]{3,40}$/.test(username))throw Error('Use 3–40 letters, numbers, dots, underscores or hyphens.');
// Input is local to your own terminal; it is not sent anywhere.
console.log('Enter a strong password of at least 14 characters. Input is visible in this local terminal.');
const password=await rl.question('Admin password: ');if(password.length<14||password.length>200)throw Error('Use 14–200 characters.');const confirm=await rl.question('Repeat password: ');if(password!==confirm)throw Error('Passwords do not match.');
const hash=await hashPassword(password),workerSecret=randomBytes(32).toString('hex'),sessionSecret=randomBytes(32).toString('hex');
await writeFile('.env',`APP_ORIGIN=http://localhost:5173\nWORKER_API_URL=http://127.0.0.1:8787\nWORKER_API_SECRET=${workerSecret}\nSESSION_SECRET=${sessionSecret}\nADMIN_USERNAME=${username}\nADMIN_PASSWORD_HASH=${hash}\n`,{mode:0o600,flag:'wx'});
await mkdir('worker',{recursive:true});await writeFile('worker/.dev.vars',`WORKER_API_SECRET=${workerSecret}\n`,{mode:0o600,flag:'wx'});
console.log('Created .env and worker/.dev.vars. Password stored only as a scrypt hash. Never upload these files to GitHub.');
}finally{rl.close();}
