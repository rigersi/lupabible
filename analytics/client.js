/* Optional, consent-based analytics. Never reads or sends study content. */
(()=>{
  const endpoint=window.LUPA_ANALYTICS_ENDPOINT;
  let origin;try{const u=new URL(endpoint);if(u.protocol!=='https:'||u.pathname!=='/'||u.search||u.hash)return;origin=u.origin}catch{return}
  const choiceKey='lupa-analytics-choice-v1',idKey='lupa-analytics-id-v1',pendingKey='lupa-analytics-delete-v1';
  const get=k=>{try{return localStorage.getItem(k)}catch{return null}};
  const set=(k,v)=>{try{localStorage.setItem(k,v);return true}catch{return false}};
  const del=k=>{try{localStorage.removeItem(k)}catch{}};
  const send=(id,action)=>fetch(origin+'/api/event',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,action}),credentials:'omit',cache:'no-store',keepalive:true}).then(r=>{if(!r.ok)throw Error('Analytics request failed')});
  const removePending=async()=>{const id=get(pendingKey);if(!id||!navigator.onLine)return;try{await send(id,'delete');del(pendingKey);render()}catch{}};
  const uuid=()=>{try{return crypto.randomUUID()}catch{return null}};
  let lastInteraction=Date.now(),lastSent=0;
  const pulse=()=>{if(get(choiceKey)!=='yes'||document.visibilityState!=='visible'||!navigator.onLine||Date.now()-lastInteraction>300000||Date.now()-lastSent<55000)return;const id=get(idKey);if(!id)return;lastSent=Date.now();send(id,'active').catch(()=>{})};
  for(const event of ['pointerdown','keydown','scroll','touchstart'])addEventListener(event,()=>{lastInteraction=Date.now();pulse()},{passive:true});
  addEventListener('online',()=>{removePending();pulse()});document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){lastInteraction=Date.now();pulse()}});
  setInterval(pulse,60000);
  const panel=document.createElement('div');panel.style.cssText='max-width:70rem;margin:1rem auto;padding:1rem;color:inherit;font:inherit';
  const render=()=>{
    const sq=document.documentElement.lang!=='en',yes=get(choiceKey)==='yes',pending=!!get(pendingKey);
    const text=sq?'Statistika opsionale: ndihmo Lupa të kuptojë përdorimin duke dërguar një identifikues të rastësishëm të shfletuesit, kohën e përdorimit dhe vendin e përafërt. Nuk dërgohen shënime apo pjesë biblike. Mund ta ndryshosh zgjedhjen këtu.':'Optional analytics: help Lupa understand usage by sharing a random browser identifier, approximate usage time and country. No notes or Bible passages are sent. You can change your choice here.';
    panel.replaceChildren();const p=document.createElement('p');p.textContent=text;panel.append(p);
    const status=document.createElement('p');status.textContent=pending?(sq?'Kërkesa për fshirje do të provohet përsëri kur të lidheni.':'Deletion will be retried when connected.'):(yes?(sq?'Statistikat janë aktivizuar.':'Analytics is on.'):(sq?'Statistikat janë të çaktivizuara.':'Analytics is off.'));panel.append(status);
    const button=document.createElement('button');button.type='button';button.textContent=yes?(sq?'Çaktivizo dhe fshi statistikat e mia':'Turn off and delete my analytics'):(sq?'Aktivizo statistikat':'Turn on analytics');button.disabled=pending;
    button.addEventListener('click',()=>{
      if(yes){const id=get(idKey);if(id&&!set(pendingKey,id))return;set(choiceKey,'no');del(idKey);render();removePending()}
      else{const id=uuid();if(!id||!set(idKey,id)||!set(choiceKey,'yes')){del(idKey);return}lastInteraction=Date.now();lastSent=0;render();pulse()}
    });panel.append(button);
  };
  const mount=()=>{const footer=document.querySelector('#ft');if(!footer)return;footer.insertAdjacentElement('afterend',panel);render();removePending();pulse()};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
  new MutationObserver(render).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
})();
