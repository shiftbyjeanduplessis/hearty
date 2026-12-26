// First-party event counts only; no browser identifiers or contact fields.
(() => {
 const track=event=>{try{void fetch('https://kk-ebikes-api.onrender.com/hearty/analytics',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({event}),keepalive:true,credentials:'omit'}).catch(()=>{});}catch{}};
 const qs=new URLSearchParams(location.search);let source=qs.get('source')==='hub'?'hub':null;const tag=(qs.get('utm_source')||'').toLowerCase();if(!source){if(['facebook','fb','facebook_group'].includes(tag))source='facebook';else if(['brevo','email','newsletter'].includes(tag))source='email';}if(!source){try{const ref=new URL(document.referrer);if(ref.hostname==='facebook.com'||ref.hostname.endsWith('.facebook.com')||ref.hostname==='fb.com')source='facebook';else if(ref.origin===location.origin&&ref.pathname.startsWith('/hub/'))source='hub';}catch{}}if(!source){try{const saved=sessionStorage.getItem('hearty_source');if(['facebook','email','hub','other'].includes(saved))source=saved;}catch{}}source=source||'other';try{sessionStorage.setItem('hearty_source',source);}catch{}
 track('page_view');track('source_'+source);
 const bookPage=location.pathname==='/'||location.pathname==='/index.html'||/^\/books(?:\/|$)/.test(location.pathname);
 const fromHub=new URLSearchParams(location.search).get('source')==='hub';
 if(bookPage)track('books_page_view');else if(/^\/meal-plan(?:\/|$)/.test(location.pathname))track('plan_page_view');
 document.addEventListener('click',e=>{const link=e.target instanceof Element?e.target.closest('a[href]'):null;if(!link)return;if(link.href==='https://www.creem.io/payment/prod_79hwN96cATNOoxcWwlbhgT'){track('checkout_click');if(fromHub)track('hub_books_checkout_click');track(bookPage?'books_checkout_from_books':'books_checkout_from_plan');}else if(link.href==='https://www.creem.io/payment/prod_3sPK4WULSA2JevZ4zieJNh'){track('plan_checkout_click');if(fromHub)track('hub_plan_checkout_click');track(bookPage?'plan_checkout_from_books':'plan_checkout_from_plan');}},true);
})();
(async () => {
 const form=document.querySelector('#hearty-lead'), popup=document.querySelector('#free-popup');
 if(!form) return;
 const endpoint='https://kk-ebikes-api.onrender.com/hearty/subscribe';
 const button=form.querySelector('button'), status=document.querySelector('#lead-status');
 const readiness=new AbortController();
 const readinessTimeout=setTimeout(()=>readiness.abort(),30_000);
 try {
  const health=await fetch('https://kk-ebikes-api.onrender.com/hearty/health',{cache:'no-store',signal:readiness.signal});
  if(!health.ok || !(await health.json()).leadEnabled) throw new Error('Cookbook form unavailable');
 } catch {
  button.textContent='Couldn’t load the form';
  status.textContent='Refresh the page to try again.';
  return;
 } finally {
  clearTimeout(readinessTimeout);
 }
 button.disabled=false;button.style.opacity='1';button.textContent='Get my free cookbook';status.textContent='';
 if(popup){
 const popupForm=form.cloneNode(true);
 popupForm.id='hearty-popup-form';
 popupForm.querySelector('label[for="lead-email"]').htmlFor='popup-email';
 popupForm.querySelector('#lead-email').id='popup-email';
 popupForm.querySelector('#lead-status').id='popup-status';
 popupForm.querySelector('button').textContent='Get my free cookbook';
 popup.querySelector('a.cta')?.replaceWith(popupForm);
 popupForm.addEventListener('submit',async e=>{
 e.preventDefault();
 const b=popupForm.querySelector('button'), s=popupForm.querySelector('[role="status"]');
 b.disabled=true;s.textContent='Getting your cookbook ready and emailing your link…';
 try{
 const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:popupForm.elements.email.value,marketing:popupForm.elements.marketing.checked})});
 const data=await response.json();
 if(!response.ok || !data.downloadUrl) throw Error();
 const url=new URL(data.downloadUrl);if(url.protocol!=='https:' || url.hostname!=='drive.google.com')throw Error();
 const section=document.createElement('div');
 const heading=document.createElement('h3');heading.textContent='Your free cookbook is ready!';section.append(heading);const confirmation=document.createElement('p');confirmation.textContent='We’ve emailed your cookbook link. You can also open the book right here — no need to wait for the email.';section.append(confirmation);
 const link=document.createElement('a');link.className='cta';link.href=url.href;link.textContent='Open my free cookbook now';section.append(link);
 const offer=document.createElement('p');offer.textContent='Enjoy your free book! Discover all three HEARTY guides for $4.99 USD.';section.append(offer);
 const sales=document.createElement('a');sales.href='/books/';sales.textContent='Explore the collection';sales.addEventListener('click',()=>popup.close());section.append(sales);
 popupForm.replaceWith(section);form.replaceWith(section.cloneNode(true));
 }catch{s.textContent='We could not complete your request. Please try again.';b.disabled=false;}
 });
 }
 // No automatic modal: visitors can use the inline free cookbook form via #free.
 form.addEventListener('submit',async e=>{
 e.preventDefault();button.disabled=true;status.textContent='Getting your cookbook ready and emailing your link…';
 try{
 const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:form.email.value,marketing:form.marketing.checked})});
 const data=await response.json();
 if(!response.ok || !data.downloadUrl) throw Error();
 const url=new URL(data.downloadUrl);if(url.protocol!=='https:' || url.hostname!=='drive.google.com')throw Error();
 const section=document.createElement('div');const heading=document.createElement('h3');heading.textContent='Your free cookbook is ready!';section.append(heading);const confirmation=document.createElement('p');confirmation.textContent='We’ve emailed your cookbook link. You can also open the book right here — no need to wait for the email.';section.append(confirmation);
 const link=document.createElement('a');link.className='cta';link.href=url.href;link.textContent='Open my free cookbook now';section.append(link);
 const offer=document.createElement('p');offer.textContent='Want more? Explore all three HEARTY guides for $4.99 USD.';section.append(offer);
 const sales=document.createElement('a');sales.href='/books/';sales.textContent='Explore the collection';section.append(sales);form.replaceWith(section);
 }catch{status.textContent='We could not complete your request. Please try again.';button.disabled=false;}
 });
})();