import http from 'node:http';
const env=process.env;
const origins=new Set(['https://hearty.health','https://www.hearty.health']);
const ready=()=>Boolean(env.BREVO_API_KEY && Number(env.BREVO_DOWNLOAD_LIST_ID)>0 && Number(env.BREVO_MARKETING_LIST_ID)>0 && env.BREVO_DOWNLOAD_LIST_ID!==env.BREVO_MARKETING_LIST_ID && env.FREE_BOOK_URL && env.LEADS_ENABLED==='true');
const limits=new Map(), pending=new Set();
function limited(key,max,ms){const now=Date.now();if(limits.size>10000)for(const [k,v] of limits)if(v.until<now)limits.delete(k);if(limits.size>10000&&!limits.has(key))return true;let v=limits.get(key);if(!v||v.until<now){v={count:0,until:now+ms};limits.set(key,v)}return ++v.count>max}
async function brevo(path,method,body){const r=await fetch('https://api.brevo.com/v3'+path,{method,headers:{'api-key':env.BREVO_API_KEY,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(12000)});if(!r.ok)throw new Error('Brevo HTTP '+r.status);return r.status===204?null:r.json()}
// Read-only sandbox authentication probe; never logs keys or product data.
async function checkCreemTest(){
 if(!env.CREEM_TEST_API_KEY){console.log('Creem test API: key missing');return;}
 try{
 const response=await fetch('https://test-api.creem.io/v1/products/search?page_number=1&page_size=10',{headers:{'x-api-key':env.CREEM_TEST_API_KEY},signal:AbortSignal.timeout(15000)});
 if(!response.ok){console.log('Creem test API: HTTP '+response.status);return;}
 const data=await response.json();
 console.log('Creem test API: authenticated; sandbox product count='+ (Number.isInteger(data.pagination?.total_records)?data.pagination.total_records:(Array.isArray(data.items)?data.items.length:'unknown')));
 }catch{console.log('Creem test API: network or response error');}
}
void checkCreemTest();
http.createServer(async(req,res)=>{
 const origin=req.headers.origin;
 res.setHeader('Cache-Control','no-store');
 res.setHeader('Content-Type','application/json');
 res.setHeader('Vary','Origin');
 if(origins.has(origin))res.setHeader('Access-Control-Allow-Origin',origin);
 const send=(status,data)=>{res.writeHead(status);res.end(JSON.stringify(data))};
 if(req.method==='GET'&&req.url==='/health')return send(200,{ok:true,leadEnabled:ready()});
 if(!origins.has(origin))return send(403,{error:'Origin not allowed'});
 if(req.method==='OPTIONS'){res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');res.setHeader('Access-Control-Allow-Headers','Content-Type');return send(204,{})}
 if(req.method!=='POST'||req.url!=='/subscribe')return send(404,{error:'Not found'});
 if(!ready())return send(503,{error:'Not yet available'});
 if(!String(req.headers['content-type']).startsWith('application/json'))return send(415,{error:'JSON required'});
 const ip=req.socket.remoteAddress||'unknown';
 if(limited('ip:'+ip,60,600000))return send(429,{error:'Try again later'});
 let raw='', email;
 try{for await(const chunk of req){raw+=chunk;if(raw.length>4096)return send(413,{error:'Request too large'})}
 const data=JSON.parse(raw);email=typeof data.email==='string'?data.email.trim().toLowerCase():'';
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||typeof data.marketing!=='boolean')return send(400,{error:'Invalid submission'});
 if(pending.has(email)||limited('email:'+email,3,3600000))return send(429,{error:'Please try later'});
 pending.add(email);
 try{
 const listIds=[Number(env.BREVO_DOWNLOAD_LIST_ID)];
 if(data.marketing)listIds.push(Number(env.BREVO_MARKETING_LIST_ID));
 await brevo('/contacts','POST',{email,listIds,updateEnabled:true,...(data.marketing?{attributes:{OPT_IN:true}}:{})});
 await brevo('/smtp/email','POST',{sender:{email:'jean@hearty.health',name:'HEARTY'},to:[{email}],templateId:6});
 return send(200,{downloadUrl:env.FREE_BOOK_URL});
 }finally{pending.delete(email)}
 }catch(e){console.error('Lead registration failed:',e instanceof SyntaxError?'Invalid JSON':String(e.message).replace(/[^a-zA-Z0-9 :]/g,''));return send(e instanceof SyntaxError?400:502,{error:'Unable to complete request'})}
}).listen(Number(env.PORT)||10000,'0.0.0.0');
