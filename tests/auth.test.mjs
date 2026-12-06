import {test} from 'node:test';
import assert from 'node:assert/strict';
import {signIn} from '../shared/auth.js';

const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});
const credentials={username:'test-admin',password:'test-password-only'};

test('sign-in only succeeds after a fresh request confirms the stored session',async()=>{
 const calls=[],session={authenticated:true,username:credentials.username};
 const result=await signIn(credentials,async(path,options)=>{calls.push({path,options});return json(path==='/api/login'?{authenticated:true}:session)});
 assert.deepEqual(result,session);assert.deepEqual(calls.map(call=>call.path),['/api/login','/api/session']);
 assert.equal(calls[0].options.method,'POST');assert.deepEqual(JSON.parse(calls[0].options.body),credentials);
 assert.equal(calls[1].options.cache,'no-store');for(const call of calls)assert.equal(call.options.credentials,'same-origin');
});

test('a successful login with a rejected session cookie never enters the dashboard',async()=>{
 const calls=[];
 await assert.rejects(signIn(credentials,async path=>{calls.push(path);return path==='/api/login'?json({authenticated:true}):json({authenticated:false,error:'Please sign in.'},401)}),/session could not be confirmed.*own browser tab/);
 assert.equal(calls.length,2);
});

test('invalid credentials do not trigger session confirmation or expose the password',async()=>{
 let calls=0;
 await assert.rejects(signIn(credentials,async()=>{calls++;return json({error:'Incorrect username or password.'},401)}),error=>{assert.equal(error.message,'Incorrect username or password.');assert.ok(!error.message.includes(credentials.password));return true});
 assert.equal(calls,1);
});

test('missing authentication flags and interrupted confirmation cannot produce a signed-in state',async()=>{
 for(const login of [{ok:true},{authenticated:false}]){
  let calls=0;await assert.rejects(signIn(credentials,async()=>{calls++;return json(login)}),/did not confirm/);assert.equal(calls,1);
 }
 await assert.rejects(signIn(credentials,async path=>json(path==='/api/login'?{authenticated:true}:{authenticated:false})),/session could not be confirmed/);
 await assert.rejects(signIn(credentials,async path=>{if(path==='/api/login')return json({authenticated:true});throw Error('Network interrupted')}),/Network interrupted/);
 await assert.rejects(signIn(credentials,async path=>path==='/api/login'?json({authenticated:true}):json({error:'Database is temporarily unavailable.'},503)),/Database is temporarily unavailable/);
});
