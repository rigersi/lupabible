/* Browser activity statistics. No study content is read or sent. */
(()=>{
  const endpoint=window.LUPA_ANALYTICS_ENDPOINT;
  let origin;try{const u=new URL(endpoint);if(u.protocol!=='https:'||u.pathname!=='/'||u.search||u.hash)return;origin=u.origin}catch{return}
  const choiceKey='lupa-analytics-choice-v1',idKey='lupa-analytics-id-v1',pendingKey='lupa-analytics-delete-v1';
  const get=k=>{try{return localStorage.getItem(k)}catch{return null}};
  const set=(k,v)=>{try{localStorage.setItem(k,v);return true}catch{return false}};
  const del=k=>{try{localStorage.removeItem(k)}catch{}};
  const send=(id,action,level)=>fetch(origin+'/api/event',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(level?{id,action,level}:{id,action}),credentials:'omit',cache:'no-store',keepalive:true}).then(r=>{if(!r.ok)throw Error('Analytics request failed')});
  const uuid=()=>{try{return crypto.randomUUID()}catch{return null}};
  let lastInteraction=Date.now(),lastSent=0,render=()=>{};
  const pendingList=()=>{const raw=get(pendingKey);if(!raw)return [];try{const list=JSON.parse(raw);return Array.isArray(list)?list.filter(x=>typeof x==='string'):[raw]}catch{return [raw]}};
  const savePending=ids=>ids.length?set(pendingKey,JSON.stringify(ids)):(del(pendingKey),true);
  let removing=false;
  const removePending=async()=>{if(removing||!navigator.onLine)return;removing=true;try{for(const id of pendingList()){try{await send(id,'delete');savePending(pendingList().filter(x=>x!==id));render()}catch{break}}}finally{removing=false}};
  const initialize=()=>{if(get(choiceKey)!==null||get(pendingKey))return;const id=uuid();if(id&&set(idKey,id)){if(!set(choiceKey,'yes'))del(idKey)}};
  const pulse=()=>{if(get(choiceKey)!=='yes'||document.visibilityState!=='visible'||!navigator.onLine||Date.now()-lastInteraction>300000||Date.now()-lastSent<55000)return;const id=get(idKey);if(!id)return;lastSent=Date.now();send(id,'active').catch(()=>{})};
  let lastStudyInteraction=0,lastStudySent={};
  const currentLevel=()=>{const root=document.querySelector('#sb2');if(!root)return null;const value=root.dataset.studyDepth;return value==='shallow'?'simple':['moderate','deep'].includes(value)?value:null};
  const studyPulse=()=>{const level=currentLevel(),id=get(idKey);if(!level||!id||get(choiceKey)!=='yes'||document.visibilityState!=='visible'||!navigator.onLine||!lastStudyInteraction||Date.now()-lastStudyInteraction>300000||Date.now()-(lastStudySent[level]||0)<55000)return;lastStudySent[level]=Date.now();send(id,'depth-activity',level).catch(()=>{})};
  for(const type of ['pointerdown','keydown','scroll','touchstart','input'])addEventListener(type,event=>{lastInteraction=Date.now();pulse();if(currentLevel()&&(type==='scroll'||event.target?.closest?.('#sb2 [data-study-stage]'))){lastStudyInteraction=Date.now();studyPulse()}},{passive:true});
  addEventListener('lupa-study-depth',()=>{lastStudyInteraction=0});
  addEventListener('online',()=>{removePending();pulse()});document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){lastInteraction=Date.now();pulse()}});
  setInterval(()=>{removePending();pulse();studyPulse()},60000);
  const panel=document.createElement('details');panel.className='analytics-control';
  const summary=document.createElement('summary');const body=document.createElement('div');body.className='analytics-popover';panel.append(summary,body);
  render=()=>{
    const sq=document.documentElement.lang!=='en',yes=get(choiceKey)==='yes';
    panel.dataset.state=yes?'on':'off';
    summary.textContent=yes?(sq?'Aktive':'Active'):(sq?'Joaktive':'Inactive');
    summary.setAttribute('aria-label',sq?'Cilësimet e statistikave':'Analytics settings');
    const text=sq?'Lupa përdor një identifikues të shfletuesit për statistika mbi përdorimin, shtetin dhe kohën e përafërt për çdo nivel studimi. Nuk dërgohen shënime apo pjesë biblike. Mund t’i çaktivizosh statistikat nëse dëshiron.':'Lupa uses a browser identifier for statistics about usage, country and estimated time spent in each study level. No notes or Bible passages are sent. You can turn this off if you wish.';
    body.replaceChildren();const p=document.createElement('p');p.textContent=text;body.append(p);
    const status=document.createElement('p');status.textContent=yes?(sq?'Statistikat janë aktive.':'Analytics is on.'):(sq?'Statistikat janë joaktive.':'Analytics is off.');body.append(status);
    const button=document.createElement('button');button.type='button';button.textContent=yes?(sq?'Çaktivizo':'Turn off'):(sq?'Aktivizo':'Turn on');button.disabled=false;
    button.addEventListener('click',()=>{
      if(yes){const id=get(idKey);if(id&&!savePending([...new Set([...pendingList(),id])]))return;set(choiceKey,'no');del(idKey);render();removePending()}
      else{const id=uuid();if(!id||!set(idKey,id)||!set(choiceKey,'yes')){del(idKey);return}lastInteraction=Date.now();lastSent=0;render();pulse()}
    });body.append(button);
  };
  const mount=()=>{const tools=document.querySelector('header .tools');if(!tools)return;tools.append(panel);initialize();render();if(document.querySelector('#home-controls'))window.placeLupaControls?.(true);removePending();pulse()};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
  new MutationObserver(render).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
})();
