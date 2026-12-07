import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {verifyPlanEvent, planMessage, buyerWebhook} from './buyer-webhook.mjs';
import {Readable} from 'node:stream';
const secret='test-only-secret';
const product='prod_3sPK4WULSA2JevZ4zieJNh';
const fixture=()=>({eventType:'checkout.completed',object:{mode:'prod',status:'completed',product:{id:product},order:{id:'ord_testA1',product,status:'paid',created_at:new Date().toISOString()},customer:{email:'buyer@example.com'}}});
const signed=e=>{const raw=Buffer.from(JSON.stringify(e));return [raw,createHmac('sha256',secret).update(raw).digest('hex'),secret];};
test('accepts signed paid live plan only',()=>{assert.deepEqual(verifyPlanEvent(...signed(fixture())),{status:200,order:'ord_testA1',email:'buyer@example.com'});});
test('ignores books, sandbox, non-paid and unrelated events',()=>{for(const mutate of [e=>{e.object.product.id=e.object.order.product='prod_79hwN96cATNOoxcWwlbhgT'},e=>e.object.mode='test',e=>e.object.order.status='pending',e=>e.eventType='refund.created',e=>e.object.order.product='prod_other']){const e=fixture();mutate(e);assert.deepEqual(verifyPlanEvent(...signed(e)),{status:200});}});
test('rejects tampering and stale orders',()=>{const [raw,sig]=signed(fixture());assert.equal(verifyPlanEvent(raw,sig,'wrong').status,401);const e=fixture();e.object.order.created_at='2020-01-01';assert.equal(verifyPlanEvent(...signed(e)).status,422);});
test('email contains form link; stable per-order idempotency and distinct purchase key',()=>{const a=planMessage('ord_testA1','buyer@example.com'),b=planMessage('ord_testA1','buyer@example.com'),c=planMessage('ord_testA2','buyer@example.com');assert.equal(a.body.headers.idempotencyKey,b.body.headers.idempotencyKey);assert.notEqual(a.tag,c.tag);assert.match(a.body.htmlContent,/263400755655055/);assert.deepEqual(a.body.to,[{email:'buyer@example.com'}]);});
async function dispatch(event,env,brevo){const [raw,sig]=signed(event);const req=Readable.from([raw]);Object.assign(req,{method:'POST',url:'/webhooks/creem-plan',headers:{'creem-signature':sig}});let status,body;const res={writeHead(s){status=s},end(s){body=JSON.parse(s)}};assert.equal(await buyerWebhook(req,res,{env,brevo}),true);return {status,body};}
test('feature disabled sends no email',async()=>{const r=await dispatch(fixture(),{},()=>{throw Error('unexpected API call')});assert.equal(r.status,503);});
test('repeat delivery does not send again within the same process',async()=>{const env={HEARTY_PLAN_EMAIL_ENABLED:'true',CREEM_PLAN_WEBHOOK_SECRET:secret,BREVO_API_KEY:'fake'};let sends=0;const brevo=async(path,method)=>{if(method==='GET')return {events:[]};sends++;return {messageId:'test'};};const e=fixture();e.object.order.id='ord_duplicateA1';assert.equal((await dispatch(e,env,brevo)).status,200);assert.equal((await dispatch(e,env,brevo)).body.duplicate,true);assert.equal(sends,1);});
test('prior recorded send avoids delivery after process restart',async()=>{const env={HEARTY_PLAN_EMAIL_ENABLED:'true',CREEM_PLAN_WEBHOOK_SECRET:secret,BREVO_API_KEY:'fake'};const e=fixture();e.object.order.id='ord_recordedA1';const r=await dispatch(e,env,async(path,method)=>{assert.equal(method,'GET');return {events:[{event:'delivered',messageId:'prior'}]};});assert.equal(r.body.duplicate,true);});
