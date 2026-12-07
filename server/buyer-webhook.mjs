import {createHash, createHmac, timingSafeEqual} from 'node:crypto';

const PRODUCT_ID='prod_79hwN96cATNOoxcWwlbhgT';
const MAX_BYTES=256*1024;
export function verifyBuyerEvent(raw, signature, secret) {
 if(!secret || typeof signature!=='string' || !/^[0-9a-f]{64}$/i.test(signature)) return {status:401};
 const actual=Buffer.from(signature,'hex');
 const expected=createHmac('sha256',secret).update(raw).digest();
 if(!timingSafeEqual(actual,expected)) return {status:401};
 let event;
 try{event=JSON.parse(raw.toString('utf8'));}catch{return {status:400};}
 if(event?.eventType!=='checkout.completed') return {status:200};
 const checkout=event.object;
 if(!checkout || checkout.mode==='test' || checkout.mode==='sandbox') return {status:200};
 const product=typeof checkout.product==='string'?checkout.product:checkout.product?.id;
 const orderProduct=typeof checkout.order?.product==='string'?checkout.order.product:checkout.order?.product?.id;
 if((product||orderProduct)!==PRODUCT_ID || (product&&orderProduct&&product!==orderProduct)) return {status:200};
 if(checkout.status!=='completed'||checkout.order?.status!=='paid') return {status:200};
 const email=typeof checkout.customer?.email==='string'?checkout.customer.email.trim().toLowerCase():'';
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254) return {status:422};
 return {status:200,email};
}
export async function buyerWebhook(req,res,{env,brevo}){
 if(req.method==='POST'&&req.url==='/webhooks/creem-plan')return planWebhook(req,res,{env,brevo});
 if(req.method!=='POST'||req.url!=='/webhooks/creem-buyer')return false;
 const send=(status,body)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(body));return true;};
 const list=Number(env.BREVO_BUYER_LIST_ID);
 if(!env.CREEM_BUYER_WEBHOOK_SECRET||!env.BREVO_API_KEY||!Number.isSafeInteger(list)||list<=0||[Number(env.BREVO_DOWNLOAD_LIST_ID),Number(env.BREVO_MARKETING_LIST_ID)].includes(list)) return send(503,{error:'Buyer integration not configured'});
 try{
  const chunks=[];let size=0;
  for await(const chunk of req){const buf=Buffer.from(chunk);size+=buf.length;if(size>MAX_BYTES)return send(413,{error:'Request too large'});chunks.push(buf);}
  const result=verifyBuyerEvent(Buffer.concat(chunks),req.headers['creem-signature'],env.CREEM_BUYER_WEBHOOK_SECRET);
  if(result.status!==200)return send(result.status,{error:'Invalid event'});
  if(!result.email)return send(200,{ok:true,ignored:true});
  // Upsert only buyer-list membership. Never change opt-in, blocklist, or send email.
  // Repeated deliveries keep the same contact in the same list.
  await brevo('/contacts','POST',{email:result.email,listIds:[list],updateEnabled:true});
  console.log('HEARTY_METRIC buyer_sync_success');
  return send(200,{ok:true});
 }catch{console.error('HEARTY buyer sync failed');return send(502,{error:'Buyer sync failed'});}
}

const PLAN_PRODUCT_ID='prod_3sPK4WULSA2JevZ4zieJNh';
const PLAN_FORM='https://form.jotform.com/263400755655055';
const planPending=new Set();
const planSent=new Map();
const DAY=86400000;

export function verifyPlanEvent(raw,signature,secret,now=Date.now()){
 if(!secret || typeof signature!=='string' || !/^[0-9a-f]{64}$/i.test(signature))return {status:401};
 const actual=Buffer.from(signature,'hex'), expected=createHmac('sha256',secret).update(raw).digest();
 if(!timingSafeEqual(actual,expected))return {status:401};
 let event;try{event=JSON.parse(raw.toString('utf8'));}catch{return {status:400};}
 const c=event?.object;
 if(event?.eventType!=='checkout.completed'||c?.mode!=='prod')return {status:200};
 const p=typeof c.product==='string'?c.product:c.product?.id;
 const op=typeof c.order?.product==='string'?c.order.product:c.order?.product?.id;
 if((p||op)!==PLAN_PRODUCT_ID||(p&&op&&p!==op))return {status:200};
 if(c.status!=='completed'||c.order?.status!=='paid')return {status:200};
 const order=c.order?.id,email=typeof c.customer?.email==='string'?c.customer.email.trim().toLowerCase():'';
 if(typeof order!=='string'||!/^ord_[A-Za-z0-9]{1,100}$/.test(order)||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)return {status:422};
 const created=Date.parse(c.order.created_at);
 // Older manual replays require owner reconciliation rather than silently sending again.
 if(!Number.isFinite(created)||now-created>7*DAY||created>now+300000)return {status:422};
 return {status:200,order,email};
}
export function planMessage(order,email){
 const hash=createHash('sha256').update('hearty-plan:'+order).digest('hex');
 const uuid=hash.slice(0,8)+'-'+hash.slice(8,12)+'-4'+hash.slice(13,16)+'-8'+hash.slice(17,20)+'-'+hash.slice(20,32);
 const tag='hearty-plan-'+hash.slice(0,32);
 const subject='Your HEARTY eating plan – let’s get started!';
 const textContent='Thank you for your purchase and welcome to HEARTY!\n\nYour next step is to complete your personalised eating plan questionnaire: '+PLAN_FORM+'\n\nUse the same email address you used at checkout. Your plan will be personally reviewed by Jean and emailed within 24 hours of completing your questionnaire. Your three HEARTY books are available through your Creem purchase confirmation.\n\nJean du Plessis | Precision Nutrition Coach | HEARTY\nQuestions: jean@hearty.health';
 const htmlContent='<!doctype html><html><body style="font-family:Arial,sans-serif;color:#38282e;line-height:1.6"><h1 style="font-family:Georgia,serif;color:#6a273f">Welcome to HEARTY</h1><p>Thank you for your purchase. We’re excited to create an eating plan specifically for you.</p><p><strong>Your next step is to complete your personalised eating plan questionnaire.</strong></p><p><a href="'+PLAN_FORM+'" style="display:inline-block;padding:12px 18px;background:#6a273f;color:white;text-decoration:none;border-radius:5px">Complete your questionnaire</a></p><p>Or open <a href="'+PLAN_FORM+'">'+PLAN_FORM+'</a>.</p><p>Use the same email address you used at checkout. Your plan will be personally reviewed by Jean and emailed within 24 hours of completing your questionnaire.</p><p>Your three HEARTY books are available through your Creem purchase confirmation.</p><p>Jean du Plessis<br>Precision Nutrition Coach<br>HEARTY</p><p>Questions? <a href="mailto:jean@hearty.health">jean@hearty.health</a></p></body></html>';
 return {tag,body:{sender:{email:'jean@hearty.health',name:'HEARTY'},replyTo:{email:'jean@hearty.health'},to:[{email}],subject,textContent,htmlContent,tags:[tag],headers:{idempotencyKey:uuid}}};
}
function hasPlanTag(value,tag){
 if(value===tag)return true;
 try{const parsed=typeof value==='string'?JSON.parse(value):value;return Array.isArray(parsed)&&parsed.includes(tag);}catch{return false;}
}
export async function planWebhook(req,res,{env,brevo}){
 const send=(status,body)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(body));return true;};
 if(env.HEARTY_PLAN_EMAIL_ENABLED!=='true'||!env.CREEM_PLAN_WEBHOOK_SECRET||!env.BREVO_API_KEY)return send(503,{error:'Plan email integration not configured'});
 let order;
 try{
  const chunks=[];let size=0;
  for await(const chunk of req){const buf=Buffer.from(chunk);size+=buf.length;if(size>MAX_BYTES)return send(413,{error:'Request too large'});chunks.push(buf);}
  const result=verifyPlanEvent(Buffer.concat(chunks),req.headers['creem-signature'],env.CREEM_PLAN_WEBHOOK_SECRET);
  if(result.status!==200)return send(result.status,{error:'Invalid event or manual reconciliation required'});
  if(!result.order)return send(200,{ok:true,ignored:true});
  order=result.order;
  for(const [key,at] of planSent)if(Date.now()-at>7*DAY)planSent.delete(key);
  if(planSent.has(order))return send(200,{ok:true,duplicate:true});
  if(planPending.has(order))return send(503,{error:'Order already processing'});
  planPending.add(order);
  try{
   const {tag,body}=planMessage(order,result.email);
   // Brevo logs supplement its short-lived idempotency key after server restarts.
   const report=await brevo('/smtp/statistics/events?days=8&limit=10&tags='+encodeURIComponent(JSON.stringify([tag]))+'&email='+encodeURIComponent(result.email),'GET');
   if(!report||typeof report!=='object'||Array.isArray(report)|| (report.events!==undefined&&!Array.isArray(report.events)))throw Error('Unexpected Brevo event report');
   const events=report.events??[];
   if(events.some(e=>e?.messageId&&hasPlanTag(e.tag,tag)&&String(e.email||'').toLowerCase()===result.email)){
    planSent.set(order,Date.now());return send(200,{ok:true,duplicate:true});
   }
   await brevo('/smtp/email','POST',body);
   planSent.set(order,Date.now());
   console.log('HEARTY_METRIC plan_questionnaire_email_accepted');
   return send(200,{ok:true});
  }finally{planPending.delete(order);}
 }catch{console.error('HEARTY plan questionnaire email failed');return send(502,{error:'Plan email failed; retry or reconcile'});}
}
