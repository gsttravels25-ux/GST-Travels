import {randomBytes,createHmac,timingSafeEqual,scrypt as scryptCallback} from 'node:crypto';
import {promisify} from 'node:util';
const scrypt=promisify(scryptCallback);
export const SESSION_MS=12*60*60*1000;
const N=32768,r=8,p=1;
export async function hashPassword(password){const salt=randomBytes(16).toString('hex');const key=await scrypt(password,salt,64,{N,r,p,maxmem:64*1024*1024});return `scrypt:${salt}:${key.toString('hex')}`;}
export async function verifyPassword(password,encoded){if(typeof password!=='string'||password.length>200||typeof encoded!=='string'||!/^scrypt:[0-9a-f]{32}:[0-9a-f]{128}$/.test(encoded))return false;const [,salt,hash]=encoded.split(':');const key=await scrypt(password,salt,64,{N,r,p,maxmem:64*1024*1024});return timingSafeEqual(key,Buffer.from(hash,'hex'));}
const sign=(str,secret)=>createHmac('sha256',secret).update(str).digest('base64url');
export const fingerprint=(settings)=>sign(settings.ADMIN_USERNAME+':'+settings.ADMIN_PASSWORD_HASH,settings.SESSION_SECRET);
export function makeSession(settings,now=Date.now()){const payload={id:randomBytes(32).toString('base64url'),expires:now+SESSION_MS,account:fingerprint(settings)};const encoded=Buffer.from(JSON.stringify(payload)).toString('base64url');return {payload,token:encoded+'.'+sign(encoded,settings.SESSION_SECRET)};}
export function parseSession(token,settings,now=Date.now()){try{if(typeof token!=='string'||token.length>2000)return null;const [payload,sig,extra]=token.split('.');if(extra||!payload||!sig)return null;const expected=Buffer.from(sign(payload,settings.SESSION_SECRET));const actual=Buffer.from(sig);if(actual.length!==expected.length||!timingSafeEqual(actual,expected))return null;const parsed=JSON.parse(Buffer.from(payload,'base64url').toString('utf8'));if(!/^[\w-]{43}$/.test(parsed.id)||!Number.isInteger(parsed.expires)||parsed.expires<=now||parsed.expires>now+SESSION_MS||parsed.account!==fingerprint(settings))return null;return parsed;}catch{return null;}}
export function cookieName(settings){return new URL(settings.APP_ORIGIN).protocol==='https:'?'__Host-surya_session':'surya_session';}
export function sessionCookie(token,settings,remove=false){return `${cookieName(settings)}=${remove?'':token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${remove?0:SESSION_MS/1000}${new URL(settings.APP_ORIGIN).protocol==='https:'?'; Secure':''}`;}
export function readCookie(request,name){return (request.headers.get('cookie')||'').split(';').map(v=>v.trim()).find(v=>v.startsWith(name+'='))?.slice(name.length+1)||'';}
export const loginKey=(ip,settings)=>sign(String(ip||'unknown'),settings.SESSION_SECRET);
