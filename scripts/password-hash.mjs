import {createInterface} from 'node:readline/promises';
import {hashPassword} from '../server/security.mjs';
const rl=createInterface({input:process.stdin,output:process.stdout});
try{console.log('Local input is visible. Do not share the terminal.');const p=await rl.question('New admin password (14+ characters): ');if(p.length<14||p.length>200)throw Error('Use 14–200 characters.');if(p!==await rl.question('Repeat password: '))throw Error('Passwords differ.');console.log('ADMIN_PASSWORD_HASH='+await hashPassword(p));}finally{rl.close();}
