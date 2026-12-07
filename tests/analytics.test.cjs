const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const workerPromise=import(pathToFileURL(path.join(__dirname,'../analytics/worker.js'))).then(m=>m.default);
const env={DB:{prepare(){return {bind(){return this}}},batch:async()=>{}},SITE_ORIGIN:'https://example.com',ACCESS_TEAM_DOMAIN:'https://example.cloudflareaccess.com',ACCESS_AUD:'audience'};
test('analytics fails closed without configuration or Access identity',async()=>{const worker=await workerPromise;assert.equal((await worker.fetch(new Request('https://worker.example/private/dashboard'),{})).status,503);assert.equal((await worker.fetch(new Request('https://worker.example/private/dashboard'),env)).status,401);assert.equal((await worker.fetch(new Request('https://worker.example/private/api/stats'),env)).status,401)});
test('analytics event rejects other origins and invalid payloads',async()=>{const worker=await workerPromise;const make=(origin,body)=>new Request('https://worker.example/api/event',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)});assert.equal((await worker.fetch(make('https://other.example',{id:'bad',action:'active'}),env)).status,403);assert.equal((await worker.fetch(make('https://example.com',{id:'bad',action:'active'}),env)).status,400);assert.equal((await worker.fetch(make('https://example.com',{id:'00000000-0000-4000-8000-000000000000',action:'active'}),env)).status,200)});
test('browser analytics starts by default, allows deletion and respects opt-out',async()=>{
 const {JSDOM}=require('jsdom');const fs=require('node:fs');
 const code=fs.readFileSync(path.join(__dirname,'../analytics/client.js'),'utf8');
 const dom=new JSDOM('<html lang="en"><body><header><div class="tools"></div></header></body></html>',{url:'https://example.com',runScripts:'outside-only',pretendToBeVisual:true});
 const w=dom.window,calls=[];w.LUPA_ANALYTICS_ENDPOINT='https://worker.example';w.fetch=async(url,options)=>{calls.push(JSON.parse(options.body));return {ok:true}};
 w.eval(code);w.document.dispatchEvent(new w.Event('DOMContentLoaded'));await new Promise(r=>setTimeout(r,10));
 assert.equal(w.localStorage.getItem('lupa-analytics-choice-v1'),'yes');assert.equal(calls[0].action,'active');
 w.document.querySelector('.analytics-popover button').click();await new Promise(r=>setTimeout(r,10));assert.equal(w.localStorage.getItem('lupa-analytics-choice-v1'),'no');assert.equal(calls.at(-1).action,'delete');
 dom.window.close();
});
test('analytics can be re-enabled while a deletion is waiting for a connection',async()=>{
 const {JSDOM}=require('jsdom'),fs=require('node:fs');const code=fs.readFileSync(path.join(__dirname,'../analytics/client.js'),'utf8');
 const dom=new JSDOM('<html lang="en"><body><header><div class="tools"></div></header></body></html>',{url:'https://example.com',runScripts:'outside-only',pretendToBeVisual:true});const w=dom.window;
 w.LUPA_ANALYTICS_ENDPOINT='https://worker.example';w.fetch=async(url,opts)=>{if(JSON.parse(opts.body).action==='delete')throw Error('offline');return {ok:true}};
 w.eval(code);w.document.dispatchEvent(new w.Event('DOMContentLoaded'));await new Promise(r=>setTimeout(r,10));w.document.querySelector('.analytics-popover button').click();await new Promise(r=>setTimeout(r,10));
 const button=w.document.querySelector('.analytics-popover button');assert.equal(button.disabled,false);assert.equal(w.localStorage.getItem('lupa-analytics-choice-v1'),'no');button.click();assert.equal(w.localStorage.getItem('lupa-analytics-choice-v1'),'yes');assert(w.localStorage.getItem('lupa-analytics-delete-v1'));dom.window.close();
});
test('dashboard displays each metric and chart once, with safe labels and a working refresh',async()=>{
 const {JSDOM}=require('jsdom');const {dashboardHtml}=await import(pathToFileURL(path.join(__dirname,'../analytics/worker.js')));
 let calls=0;const data={total:3,active:1,estimatedMinutes30d:18,hourly:[{hour:1,devices:2}],daily:[{day:'2026-12-07',devices:3}],countries:[{country:'AL',devices:3},{country:'<img src=x>',devices:1}]};
 const dom=new JSDOM(dashboardHtml,{url:'https://worker.example/private/dashboard',runScripts:'dangerously',beforeParse(w){w.fetch=async()=>{calls++;return {ok:true,json:async()=>data}}}});await new Promise(r=>setTimeout(r,20));
 const d=dom.window.document;assert.equal(d.querySelectorAll('.metric').length,3);assert.equal(d.querySelectorAll('.panel').length,3);assert.equal(d.querySelectorAll('.panel h3').length,3);assert.match(d.querySelector('.charts').textContent,/2026-12-07/);assert.match(d.querySelector('.charts').textContent,/01:00/);assert.equal(d.querySelectorAll('.charts img').length,0);assert.match(d.querySelector('.metric-value').textContent,/3/);d.querySelector('#refresh').click();await new Promise(r=>setTimeout(r,20));assert.equal(calls,2);dom.window.close();
});
