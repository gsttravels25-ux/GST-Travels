const input=process.argv[2];if(!input){console.error('Usage: npm run check:deploy -- https://YOUR-SITE.netlify.app');process.exit(1);}
const origin=new URL(input).origin;
const page=await fetch(origin);if(!page.ok)throw Error('Frontend failed: '+page.status);
const r=await fetch(origin+'/api/session');const data=await r.json();if(r.status!==401||data.authenticated!==false)throw Error('Expected an unauthenticated 401. Received '+r.status+': '+JSON.stringify(data));
console.log('PASS: frontend is reachable and unauthenticated API requests are blocked. Now sign in and run the manual smoke test in README.');
