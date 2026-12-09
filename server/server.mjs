import http from 'node:http';
import {ownerAnalytics} from './owner-analytics.mjs';
import {buyerWebhook} from './buyer-webhook.mjs';
const env=process.env;
const origins=new Set(['https://hearty.health','https://www.hearty.health']);

const hubOrigin='https://hearty-hub-review.vercel.app';
function hubSummary(input){
 if(!input||typeof input!=='object'||Array.isArray(input))return null;
 const keys=['calorieLow','calorieHigh','proteinLow','proteinHigh','protein','carbs','fat','fiber','moderateMonths','higherMonths'];
 if(Object.keys(input).some(k=>!keys.includes(k)))return null;
 const ranges={calorieLow:[1000,10000],calorieHigh:[1000,10000],proteinLow:[1,400],proteinHigh:[1,400],protein:[1,400],carbs:[0,2000],fat:[0,1000],fiber:[1,100],moderateMonths:[1,60],higherMonths:[1,60]};
 const out={};
 for(const k of keys){const v=input[k];if(v==null)continue;const [lo,hi]=ranges[k];if(!Number.isInteger(v)||v<lo||v>hi)return null;out[k]=v}
 if(!Object.keys(out).length)return null;
 if((out.calorieLow!=null)!==(out.calorieHigh!=null)||(out.proteinLow!=null)!==(out.proteinHigh!=null))return null;
 if(out.calorieLow>out.calorieHigh||out.proteinLow>out.proteinHigh)return null;
 return out;
}
const htmlEscape=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function hubMail(x,url){
 const u=new URL(url);if(u.protocol!=='https:'||u.username||u.password)throw Error('Invalid cookbook URL');
 const rows=[];
 if(x.calorieLow!=null)rows.push(['Daily calorie estimate',x.calorieLow===x.calorieHigh?x.calorieHigh+' kcal':x.calorieLow+'–'+x.calorieHigh+' kcal']);
 if(x.proteinLow!=null)rows.push(['Daily protein reference',x.proteinLow+'–'+x.proteinHigh+' g']);
 if(x.protein!=null)rows.push(['Illustrative macro target',x.protein+' g protein'+(x.carbs==null?'':' · '+x.carbs+' g carbs')+(x.fat==null?'':' · '+x.fat+' g fat')]);
 if(x.fiber!=null)rows.push(['Daily fiber reference',x.fiber+' g']);
 if(x.moderateMonths!=null)rows.push(['Moderate scenario','About '+x.moderateMonths+' months']);
 if(x.higherMonths!=null)rows.push(['Larger-deficit scenario','About '+x.higherMonths+' months']);
 return '<!doctype html><html><body style="margin:0;background:#f7f1e9;color:#302c27;font:16px/1.6 Arial,sans-serif"><div style="max-width:600px;margin:auto;padding:28px"><p style="color:#45634e;letter-spacing:3px;font-weight:bold">HEARTY</p><h1 style="font-size:29px;line-height:1.2">Your nutrition numbers &amp; 40 free recipes</h1><p>Here are the general estimates you asked us to email, plus your free Everyday Kitchen cookbook.</p><div style="background:#e7eee8;padding:18px;border-radius:12px">'+rows.map(([k,v])=>'<p style="margin:8px 0"><strong>'+htmlEscape(k)+'</strong><br>'+htmlEscape(v)+'</p>').join('')+'</div><p><a style="display:inline-block;padding:14px 20px;background:#304e3c;color:white;text-decoration:none;border-radius:8px" href="'+htmlEscape(u.href)+'">Download my 40 free recipes</a></p><p style="font-size:13px">These are general educational estimates, not medical or nutrition prescriptions. Actual needs and weight change vary; scenario durations assume regular reassessment and are not deadlines.</p><p>Want a coach to turn your numbers into meals, shopping lists and prep instructions? <a href="https://hearty.health/">Explore personalized HEARTY plans and books.</a></p><p>Jean &amp; Lona<br>HEARTY</p><p style="font-size:12px">You requested this email. Marketing preferences are managed separately. <a href="https://hearty.health/privacy.html">Privacy policy</a>.</p></div></body></html>';
}

const ready=()=>Boolean(env.BREVO_API_KEY && Number(env.BREVO_DOWNLOAD_LIST_ID)>0 && Number(env.BREVO_MARKETING_LIST_ID)>0 && env.BREVO_DOWNLOAD_LIST_ID!==env.BREVO_MARKETING_LIST_ID && env.FREE_BOOK_URL && env.LEADS_ENABLED==='true');
const limits=new Map(), pending=new Set();
function limited(key,max,ms){const now=Date.now();if(limits.size>10000)for(const [k,v] of limits)if(v.until<now)limits.delete(k);if(limits.size>10000&&!limits.has(key))return true;let v=limits.get(key);if(!v||v.until<now){v={count:0,until:now+ms};limits.set(key,v)}return ++v.count>max}
async function brevo(path,method,body){const r=await fetch('https://api.brevo.com/v3'+path,{method,headers:{'api-key':env.BREVO_API_KEY,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(12000)});if(!r.ok)throw new Error('Brevo HTTP '+r.status);return r.status===204?null:r.json()}
// Sandbox-only setup. Reuse existing named product; never call production.
async function checkCreemTest(){
 if(!env.CREEM_TEST_API_KEY){console.log('Creem test API: key missing');return;}
 const request=async(path,body)=>{
 const response=await fetch('https://test-api.creem.io/v1'+path,{method:body?'POST':'GET',headers:{'x-api-key':env.CREEM_TEST_API_KEY,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw Error('HTTP '+response.status+' '+path.split('?')[0]);
 return response.json();
 };
 try{
 const name='HEARTY – Test Collection';
 let page=1,product;
 do{
 const data=await request('/products/search?page_number='+page+'&page_size=50');
 if(!Array.isArray(data.items))throw Error('Unexpected product list');
 product=data.items.find(p=>p.name===name);
 if(product||!data.pagination?.next_page)break;
 page=data.pagination.next_page;
 if(!Number.isInteger(page)||page>100)throw Error('Unexpected pagination');
 }while(true);
 if(!product && env.CREEM_TEST_SETUP==='true')product=await request('/products',{name,description:'Sandbox test of HEARTY digital book collection',price:999,currency:'USD',billing_type:'onetime',tax_category:'ebooks'});
 if(!product){console.log('Creem test API: authenticated; setup disabled');return;}
 if(product.mode!=='test'||product.price!==999||product.currency!=='USD'||product.billing_type!=='onetime'||!/^prod_[A-Za-z0-9]+$/.test(product.id))throw Error('Unexpected test product configuration');
 console.log('Creem test API: sandbox product ready '+product.id);
 if(env.CREEM_TEST_CHECKOUT==='true'){
 const checkout=await request('/checkouts',{product_id:product.id,request_id:'hearty-delivery-test-'+Date.now()});
 const url=new URL(checkout.checkout_url);
 if(!['test','sandbox'].includes(checkout.mode)||url.protocol!=='https:'||!['checkout.creem.io','test-checkout.creem.io','creem.io','www.creem.io'].includes(url.hostname)||url.username||url.password||url.port){console.log('Creem sandbox validation: mode='+String(checkout.mode).replace(/[^a-z]/gi,'')+' host='+url.hostname);throw Error('Unexpected sandbox checkout');}
 console.log('Creem sandbox checkout: '+url.href);
 }
 }catch(e){console.log('Creem test API: setup failed '+String(e.message).replace(/[^a-zA-Z0-9 /_-]/g,''));}
}
void checkCreemTest();
http.createServer(async(req,res)=>{
 if(await buyerWebhook(req,res,{env,brevo}))return;
 if(await ownerAnalytics(req,res))return;
 const origin=req.headers.origin;
 res.setHeader('Cache-Control','no-store');
 res.setHeader('Content-Type','application/json');
 res.setHeader('Vary','Origin');
 const hubRequest=req.url==='/hub-subscribe';const allowed=origins.has(origin)||((hubRequest||req.url==='/analytics')&&origin===hubOrigin);
 if(allowed)res.setHeader('Access-Control-Allow-Origin',origin);
 const send=(status,data)=>{res.writeHead(status);res.end(JSON.stringify(data))};
 if(req.method==='GET'&&req.url==='/health')return send(200,{ok:true,leadEnabled:ready()});
 if(!allowed)return send(403,{error:'Origin not allowed'});
 if(req.method==='OPTIONS'){res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');res.setHeader('Access-Control-Allow-Headers','Content-Type');return send(204,{})}
 if(req.method==='POST'&&req.url==='/analytics'){
 if(!String(req.headers['content-type']).startsWith('application/json'))return send(415,{error:'JSON required'});
 let raw='';
 try{
 for await(const chunk of req){raw+=chunk;if(raw.length>256)return send(413,{error:'Request too large'});}
 const data=JSON.parse(raw);
 if(!data||Object.keys(data).length!==1||!['page_view','checkout_click','books_page_view','plan_page_view','plan_checkout_click','books_checkout_from_books','books_checkout_from_plan','plan_checkout_from_books','plan_checkout_from_plan','hub_page_view','hub_calculator_start','hub_calculator_complete','hub_plan_offer_click','hub_books_offer_click','hub_free_offer_click','hub_plan_checkout_click','hub_books_checkout_click','hub_question_protein','hub_question_calories','hub_question_goal','hub_question_timeline','hub_question_slow','hub_question_enough','hub_question_nausea','hub_question_constipation','source_facebook','source_email','source_hub','source_other','hub_source_facebook','hub_source_email','hub_source_other'].includes(data.event))return send(400,{error:'Invalid event'});
 if(limited('analytics:'+String(req.socket.remoteAddress||'unknown'),240,60000))return send(429,{error:'Try again later'});
 console.log('HEARTY_METRIC '+data.event);
 return send(200,{ok:true});
 }catch{return send(400,{error:'Invalid event'});}
 }
 if(req.method!=='POST'||(!hubRequest&&req.url!=='/subscribe'))return send(404,{error:'Not found'});
 if(!ready())return send(503,{error:'Not yet available'});
 if(!String(req.headers['content-type']).startsWith('application/json'))return send(415,{error:'JSON required'});
 const ip=req.socket.remoteAddress||'unknown';
 if(limited('ip:'+ip,60,600000))return send(429,{error:'Try again later'});
 let raw='', email;
 try{for await(const chunk of req){raw+=chunk;if(raw.length>4096)return send(413,{error:'Request too large'})}
 const data=JSON.parse(raw);email=typeof data.email==='string'?data.email.trim().toLowerCase():'';
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||typeof data.marketing!=='boolean')return send(400,{error:'Invalid submission'});
 const summary=hubRequest&&data.resultsConsent===true?hubSummary(data.results):null;
 if(hubRequest&&(!summary||data.resultsConsent!==true))return send(400,{error:'Invalid results submission'});
 if(pending.has(email)||limited('email:'+email,3,3600000))return send(429,{error:'Please try later'});
 pending.add(email);
 try{
 const listIds=[Number(env.BREVO_DOWNLOAD_LIST_ID)];
 if(data.marketing)listIds.push(Number(env.BREVO_MARKETING_LIST_ID));
 await brevo('/contacts','POST',{email,listIds,updateEnabled:true,...(data.marketing?{attributes:{OPT_IN:true}}:{})});
 await brevo('/smtp/email','POST',hubRequest?{sender:{email:'jean@hearty.health',name:'HEARTY'},to:[{email}],subject:'Your HEARTY results + 40 free recipes',htmlContent:hubMail(summary,env.FREE_BOOK_URL)}:{sender:{email:'jean@hearty.health',name:'HEARTY'},to:[{email}],templateId:6});
 if(hubRequest)console.log('HEARTY_METRIC hub_results_email_success');
 console.log('HEARTY_METRIC free_book_success');
 if(data.marketing)console.log('HEARTY_METRIC marketing_opt_in');
 return send(200,{downloadUrl:env.FREE_BOOK_URL});
 }finally{pending.delete(email)}
 }catch(e){console.error('Lead registration failed:',e instanceof SyntaxError?'Invalid JSON':String(e.message).replace(/[^a-zA-Z0-9 :]/g,''));return send(e instanceof SyntaxError?400:502,{error:'Unable to complete request'})}
}).listen(Number(env.PORT)||10000,'0.0.0.0');
