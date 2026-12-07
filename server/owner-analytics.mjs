// Owner-only analytics: Render credential remains server-side.
import {createHash,timingSafeEqual} from 'node:crypto';
const digest=v=>createHash('sha256').update(v).digest();
const attempts=new Map();
function allowed(req){const now=Date.now();for(const [k,v] of attempts)if(v.until<now)attempts.delete(k);const ip=String(req.socket.remoteAddress||'unknown');const v=attempts.get(ip)||{n:0,until:now+600000};if(v.n>=12)return false;v.n++;attempts.set(ip,v);return true;}
const events=['page_view','checkout_click','free_book_success','marketing_opt_in','books_page_view','plan_page_view','plan_checkout_click','books_checkout_from_books','books_checkout_from_plan','plan_checkout_from_books','plan_checkout_from_plan','plan_questionnaire_email_accepted'];
const resource='srv-dc82tbc9v7es73fvkh4g';
const owner='tea-d6rqigeuk2gs73fskjog';
export async function ownerAnalytics(req,res){
 const url=new URL(req.url,'http://localhost');
 if(url.pathname!=='/owner-analytics'&&url.pathname!=='/owner-analytics/data')return false;
 const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY'};
 function send(code,type,body){res.writeHead(code,{...headers,'Content-Type':type});res.end(body);return true}
 if(url.pathname==='/owner-analytics'&&req.method==='GET')return send(200,'text/html; charset=utf-8',page);
 if(req.method!=='POST'||url.pathname!=='/owner-analytics/data')return send(405,'application/json','{}');
 // Browser must be on the dashboard origin; never accept cross-site credential submissions.
 if(req.headers.origin!=='https://hearty-api.onrender.com')return send(403,'application/json','{"error":"Origin rejected"}');
 let raw='';
 try{
 for await(const chunk of req){raw+=chunk;if(raw.length>2048)return send(413,'application/json','{}')}
 const {password,days}=JSON.parse(raw);
 const token=process.env.HEARTY_RENDER_API_KEY, secret=process.env.HEARTY_ANALYTICS_PASSWORD;
 if(!token||!secret||secret.length<16)return send(503,'application/json','{"error":"Owner dashboard setup required: configure credentials in Render."}');
 if(!allowed(req))return send(429,'application/json','{"error":"Too many attempts. Try again in ten minutes."}');
 if(typeof password!=='string'||password.length>512||!timingSafeEqual(digest(password),digest(secret)))return send(401,'application/json','{"error":"Incorrect owner password."}');
 if(![1,7,30].includes(days))return send(400,'application/json','{"error":"Invalid date range."}');
 const end=new Date(),start=new Date(end.getTime()-days*86400000);
 const counts=Object.fromEntries(events.map(e=>[e,0])),daily={};
 let cursor=end.toISOString(),lower=start.toISOString(),complete=false;
 const seen=new Set();
 for(let page=0;page<50;page++){
 const q=new URLSearchParams({ownerId:owner,resource,startTime:lower,endTime:cursor,limit:'100',direction:'backward',text:'HEARTY_METRIC'});
 const r=await fetch('https://api.render.com/v1/logs?'+q,{headers:{Authorization:'Bearer '+token,Accept:'application/json'},signal:AbortSignal.timeout(12000)});
 if(!r.ok)return send(r.status===401||r.status===403?401:502,'application/json',JSON.stringify({error:'Render logs unavailable (HTTP '+r.status+'). Check the server-side Render credential and log access.'}));
 const data=await r.json();
 if(!Array.isArray(data.logs))throw Error('Unexpected response');
 for(const log of data.logs){if(seen.has(log.id))continue;seen.add(log.id);const e=String(log.message).trim().replace(/^HEARTY_METRIC /,'');if(!events.includes(e))continue;counts[e]++;const day=new Date(log.timestamp).toISOString().slice(0,10);daily[day]??=Object.fromEntries(events.map(e=>[e,0]));daily[day][e]++}
 if(!data.hasMore){complete=true;break}
 if(!data.nextEndTime||data.nextEndTime===cursor)break;
 cursor=data.nextEndTime;lower=data.nextStartTime||lower;
 }
 return send(200,'application/json',JSON.stringify({counts,daily,complete,start:start.toISOString(),end:end.toISOString()}));
 }catch{return send(502,'application/json','{"error":"Unable to retrieve logs. Try again."}')}
}
const page=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>HEARTY owner analytics</title><style>*{box-sizing:border-box}body{font:16px system-ui,sans-serif;background:#f7f2e8;color:#304e3c;margin:0}main{max-width:960px;margin:auto;padding:32px 20px}h1{font-size:36px;margin:8px 0}p{line-height:1.5}form,.metric,section{background:#fffdf8;padding:20px;border-radius:12px;border:1px solid #dcded4}form{display:flex;gap:10px;flex-wrap:wrap}input,select,button{font:inherit;border:1px solid #9fae9d;padding:12px;border-radius:7px}input{flex:1;min-width:200px}button{background:#304e3c;color:white;cursor:pointer}#cards{display:grid;grid-template-columns:repeat(2,1fr);gap:12px;margin:20px 0}.metric strong{display:block;font-size:40px}.metric small{color:#52645a}section{margin-top:16px}.bar{height:12px;background:#e4e9df;border-radius:5px;overflow:hidden}.bar i{display:block;height:100%;background:#739176}a{color:#304e3c}table{width:100%;border-collapse:collapse}td,th{padding:8px;text-align:right;border-bottom:1px solid #ddd}td:first-child,th:first-child{text-align:left}@media(max-width:500px){main{padding:20px 12px}.metric{padding:12px}.metric strong{font-size:32px}}</style></head><body><main><small>HEARTY / OWNER ONLY</small><h1>Sales & traffic</h1><p>Live website activity. Sign in with your HEARTY owner password; no API key is required here.</p><form id="form"><input id="key" type="password" placeholder="Owner password" autocomplete="current-password" required aria-label="Owner password"><select id="days" aria-label="Date range"><option value="1">Last 24 hours</option><option value="7" selected>Last 7 days</option><option value="30">Last 30 days</option></select><button>Refresh</button></form><p><a href="https://dashboard.render.com/web/srv-dc82tbc9v7es73fvkh4g/env" target="_blank" rel="noopener">Owner setup in Render</a> · <a href="https://dashboard.creem.io" target="_blank" rel="noopener">Sales & revenue in Creem</a></p><p id="status" role="status">Enter your owner password to view live counts.</p><div id="cards"></div><section id="detail" hidden><h2>Daily activity (UTC)</h2><div style="overflow:auto"><table><thead><tr><th>Date</th><th>Views</th><th>Book clicks</th><th>Plan clicks</th><th>Free books</th><th>Opt-ins</th></tr></thead><tbody id="rows"></tbody></table></div><p>Page views are loads, not unique people. Counts include testing and repeat activity. Checkout clicks are not sales. Historical data depends on Render log retention.</p></section></main><script>
const form=document.querySelector('#form'),status=document.querySelector('#status'),cards=document.querySelector('#cards'),detail=document.querySelector('#detail'),rows=document.querySelector('#rows');
form.addEventListener('submit',async e=>{e.preventDefault();const button=form.querySelector('button');button.disabled=true;status.textContent='Loading live analytics…';cards.replaceChildren();detail.hidden=true;try{const r=await fetch('/owner-analytics/data',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:document.querySelector('#key').value,days:Number(document.querySelector('#days').value)})});const d=await r.json();if(!r.ok)throw Error(d.error||'Request failed');const c=d.counts;for(const [name,value] of [['Page views',c.page_view],['Book checkout clicks',c.checkout_click],['Plan checkout clicks',c.plan_checkout_click],['Book page views',c.books_page_view],['Plan page views',c.plan_page_view],['Book-page clicks to books',c.books_checkout_from_books],['Book-page clicks to plan',c.plan_checkout_from_books],['Plan-page clicks to plan',c.plan_checkout_from_plan],['Plan-page clicks to books',c.books_checkout_from_plan],['Free books requested',c.free_book_success],['Marketing opt-ins',c.marketing_opt_in],['Book page → book checkout',c.books_page_view?(100*c.books_checkout_from_books/c.books_page_view).toFixed(1)+'%':'—'],['Plan page → plan checkout',c.plan_page_view?(100*c.plan_checkout_from_plan/c.plan_page_view).toFixed(1)+'%':'—']]){const card=document.createElement('div');card.className='metric';const label=document.createElement('small');label.textContent=name;const v=document.createElement('strong');v.textContent=value;card.append(label,v);cards.append(card)}rows.replaceChildren();for(const [day,v] of Object.entries(d.daily).sort((a,b)=>b[0].localeCompare(a[0]))){const row=document.createElement('tr');for(const value of [day,v.page_view,v.checkout_click,v.plan_checkout_click,v.free_book_success,v.marketing_opt_in]){const cell=document.createElement('td');cell.textContent=value;row.append(cell)}rows.append(row)}detail.hidden=false;status.textContent=(d.complete?'Updated ':'Partial results (pagination limit) · ')+new Date(d.end).toLocaleString()}catch(e){status.textContent=e.message}finally{button.disabled=false}});
</script></body></html>`;
