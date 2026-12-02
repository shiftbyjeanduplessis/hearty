(async () => {
 const form=document.querySelector('#hearty-lead'), popup=document.querySelector('#free-popup');
 if(!form) return;
 const endpoint='https://hearty-api.onrender.com/subscribe';
 try { const health=await fetch('https://hearty-api.onrender.com/health',{cache:'no-store'}); if(!health.ok || !(await health.json()).leadEnabled) return; } catch { return; }
 const button=form.querySelector('button'), status=document.querySelector('#lead-status');
 button.disabled=false;button.style.opacity='1';button.textContent='Send me the free book';status.textContent='';
 if(popup && !sessionStorage.getItem('hearty-popup') && location.hash!=='#free') setTimeout(()=>{if(!form.matches(':focus-within')){popup.showModal();sessionStorage.setItem('hearty-popup','1')}},5000);
 form.addEventListener('submit',async e=>{
 e.preventDefault();button.disabled=true;status.textContent='Preparing your book…';
 try{
 const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:form.email.value,marketing:form.marketing.checked})});
 const data=await response.json();
 if(!response.ok || !data.downloadUrl) throw Error();
 const url=new URL(data.downloadUrl);if(url.protocol!=='https:' || url.hostname!=='drive.google.com')throw Error();
 const section=document.createElement('div');const heading=document.createElement('h3');heading.textContent='Your free book is ready!';section.append(heading);
 const link=document.createElement('a');link.className='cta';link.href=url.href;link.textContent='Download The Everyday Kitchen';section.append(link);
 const offer=document.createElement('p');offer.textContent='Want more? Explore all three HEARTY guides for $9.99 USD.';section.append(offer);
 const sales=document.createElement('a');sales.href='#collection';sales.textContent='Explore the collection';section.append(sales);form.replaceWith(section);
 }catch{status.textContent='We could not complete your request. Please try again.';button.disabled=false;}
 });
})();