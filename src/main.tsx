import React,{useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Sun,ShieldCheck,LogIn} from 'lucide-react';
import App from './App';
import {signIn} from '../shared/auth.js';
import './styles.css';
function Root(){const [authenticated,setAuthenticated]=useState(false),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState('');
async function check(){try{const r=await fetch('/api/session',{cache:'no-store'});const d=await r.json();setAuthenticated(r.ok&&d.authenticated);if(!r.ok&&r.status!==401)setError(d.error||'Server configuration is incomplete.');}catch{setError('Cannot contact the application server. Use the full development setup or deploy Netlify Functions.');}finally{setLoading(false)}}
useEffect(()=>{check()},[]);
async function login(e:React.FormEvent<HTMLFormElement>){e.preventDefault();setBusy(true);setError('');const form=new FormData(e.currentTarget);try{await signIn({username:form.get('username'),password:form.get('password')});setAuthenticated(true);}catch(e:any){setError(e.message||'Unable to sign in.')}finally{setBusy(false)}}
async function logout(){try{const r=await fetch('/api/logout',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});if(!r.ok)throw Error('Sign out failed. Please retry.');setAuthenticated(false);setError('');}catch(e:any){window.alert(e.message)}}
if(loading)return <div className="login-screen"><div className="login-card"><Sun size={32}/><h1>Hotel Surya</h1><p>Opening your workspace…</p></div></div>;
if(authenticated)return <App onLogout={logout}/>;
return <div className="login-screen"><section className="login-card"><div className="login-brand"><Sun size={38}/><span>HOTEL SURYA<small>PROPERTY MANAGER</small></span></div><p className="eyebrow">WELCOME BACK</p><h1>Your property.<br/>One clear view.</h1><p>Sign in to manage reservations, rooms and guest balances.</p>{window.self!==window.top&&<div className="login-preview-note"><p>For reliable sign-in, open Hotel Surya in its own browser tab.</p><a href={window.location.origin} target="_blank" rel="noopener noreferrer">Open Hotel Surya in a new tab</a></div>}{error&&<div className="error" role="alert">{error}</div>}<form onSubmit={login}><label>Username<input name="username" required autoComplete="username" autoFocus placeholder="admin" maxLength={100}/></label><label>Password<input name="password" required type="password" autoComplete="current-password" maxLength={200}/></label><button className="btn primary" disabled={busy}><LogIn size={17}/>{busy?'Signing in…':'Sign in to your workspace'}</button></form><div className="login-footer"><ShieldCheck size={16}/><span>18 rooms · 5 floors · Hotel administrator</span></div></section></div>}
createRoot(document.getElementById('root')!).render(<React.StrictMode><Root/></React.StrictMode>);
