import {createHmac, timingSafeEqual} from 'node:crypto';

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
