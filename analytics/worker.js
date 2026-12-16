import {createRemoteJWKSet, jwtVerify} from 'jose';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const noStore={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
const json=(obj,status=200,headers={})=>new Response(JSON.stringify(obj),{status,headers:{...noStore,'Content-Type':'application/json',...headers}});
const configured=e=>!!(e.DB&&e.SITE_ORIGIN&&e.ACCESS_TEAM_DOMAIN&&e.ACCESS_AUD);
const cors=(request,env)=>request.headers.get('Origin')===env.SITE_ORIGIN?{'Access-Control-Allow-Origin':env.SITE_ORIGIN,'Vary':'Origin'}:null;
const jwks=new Map();
async function authorized(request,env){
  try{
    const issuer=new URL(env.ACCESS_TEAM_DOMAIN);
    if(issuer.protocol!=='https:'||!issuer.hostname.endsWith('.cloudflareaccess.com')||issuer.pathname!=='/'||issuer.search||issuer.hash)return false;
    const token=request.headers.get('Cf-Access-Jwt-Assertion');if(!token)return false;
    const base=issuer.origin;
    if(!jwks.has(base))jwks.set(base,createRemoteJWKSet(new URL(base+'/cdn-cgi/access/certs')));
    await jwtVerify(token,jwks.get(base),{issuer:base,audience:env.ACCESS_AUD,algorithms:['RS256']});
    return true;
  }catch{return false}
}
// Idempotent initialization keeps existing D1 deployments working without a manual migration.
const ensureDepthTable=env=>env.DB.batch([env.DB.prepare('CREATE TABLE IF NOT EXISTS study_depth_events (device_id TEXT NOT NULL, day INTEGER NOT NULL, level TEXT NOT NULL, PRIMARY KEY (device_id, day, level))'),env.DB.prepare('CREATE TABLE IF NOT EXISTS study_depth_minutes (device_id TEXT NOT NULL, minute INTEGER NOT NULL, level TEXT NOT NULL, PRIMARY KEY (device_id, minute, level))')]);
async function event(request,env){
  const headers=cors(request,env);if(!headers)return json({error:'Forbidden'},403);
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:{...headers,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type','Access-Control-Max-Age':'600'}});
  if(request.method!=='POST')return json({error:'Method not allowed'},405,headers);
  if(Number(request.headers.get('Content-Length')||0)>512)return json({error:'Too large'},413,headers);
  let input;try{const text=await request.text();if(text.length>512)throw Error();input=JSON.parse(text)}catch{return json({error:'Invalid request'},400,headers)}
  if(!input||!UUID.test(input.id)||!['active','delete','depth','depth-activity'].includes(input.action))return json({error:'Invalid request'},400,headers);
  if(input.action==='depth'||input.action==='depth-activity'){
    if(!['simple','moderate','deep'].includes(input.level)||Object.keys(input).some(k=>!['id','action','level'].includes(k)))return json({error:'Invalid request'},400,headers);
    await ensureDepthTable(env);
    if(input.action==='depth-activity')await env.DB.prepare('INSERT OR IGNORE INTO study_depth_minutes (device_id,minute,level) VALUES (?,?,?)').bind(input.id,Math.floor(Date.now()/60000),input.level).run();
    else await env.DB.prepare('INSERT OR IGNORE INTO study_depth_events (device_id,day,level) VALUES (?,?,?)').bind(input.id,Math.floor(Date.now()/86400000),input.level).run();
    return json({ok:true},200,headers);
  }
  if(input.action==='delete'){
    await ensureDepthTable(env);
    await env.DB.batch([env.DB.prepare('DELETE FROM study_depth_events WHERE device_id=?').bind(input.id),env.DB.prepare('DELETE FROM study_depth_minutes WHERE device_id=?').bind(input.id),env.DB.prepare('DELETE FROM activity_minutes WHERE device_id=?').bind(input.id),env.DB.prepare('DELETE FROM devices WHERE id=?').bind(input.id)]);
    return json({ok:true},200,headers);
  }
  const now=Math.floor(Date.now()/1000),minute=Math.floor(now/60),country=/^[A-Z]{2}$/.test(request.cf?.country||'')?request.cf.country:null;
  await env.DB.batch([
    env.DB.prepare('INSERT INTO devices (id,first_seen,last_seen,country) VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET last_seen=excluded.last_seen,country=excluded.country').bind(input.id,now,now,country),
    env.DB.prepare('INSERT OR IGNORE INTO activity_minutes (device_id,minute,country) VALUES (?,?,?)').bind(input.id,minute,country)
  ]);
  return json({ok:true},200,headers);
}
async function stats(env){
  const now=Math.floor(Date.now()/1000),minute=Math.floor(now/60),since=minute-30*1440;
  await ensureDepthTable(env);
  const [devices,active,minutes,hourly,daily,country,depth]=await Promise.all([
    env.DB.prepare('SELECT COUNT(*) AS n FROM devices').first(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM devices WHERE last_seen>=?').bind(now-300).first(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM activity_minutes WHERE minute>=?').bind(since).first(),
    env.DB.prepare("SELECT CAST(strftime('%H',minute*60,'unixepoch') AS INTEGER) AS hour,COUNT(*) AS minutes,COUNT(DISTINCT device_id) AS devices FROM activity_minutes WHERE minute>=? GROUP BY hour ORDER BY hour").bind(since).all(),
    env.DB.prepare("SELECT date(minute*60,'unixepoch') AS day,COUNT(*) AS minutes,COUNT(DISTINCT device_id) AS devices FROM activity_minutes WHERE minute>=? GROUP BY day ORDER BY day").bind(since).all(),
    env.DB.prepare('SELECT country,COUNT(*) AS devices FROM devices WHERE last_seen>=? AND country IS NOT NULL GROUP BY country ORDER BY devices DESC').bind(now-30*86400).all(),
    env.DB.prepare('SELECT level,COUNT(DISTINCT device_id) AS devices,COUNT(*) AS minutes FROM study_depth_minutes WHERE minute>=? GROUP BY level').bind(since).all()
  ]);
  return {total:devices.n,active:active.n,estimatedMinutes30d:minutes.n,hourly:hourly.results,daily:daily.results,countries:country.results,studyDepth:depth.results};
}
export const dashboardHtml=`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#08172b"><title>Lupa · Private analytics</title>
<style>
:root{color-scheme:dark;--ink:#edf3ff;--muted:#a8bbd4;--gold:#e9c47f;--line:#ffffff1a;--panel:#142b49}*{box-sizing:border-box}body{margin:0;background:#071426;color:var(--ink);font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;min-height:100vh}body:before{content:"";position:fixed;inset:0;z-index:-1;background:radial-gradient(ellipse at 84% -8%,#2c527e 0,transparent 45%),radial-gradient(ellipse at 4% 50%,#14294c 0,transparent 50%),linear-gradient(155deg,#101f38,#071426 70%)}.shell{width:min(1100px,100%);margin:auto;padding:clamp(20px,4vw,48px) clamp(18px,4vw,36px) 64px}.topbar{display:flex;align-items:center;justify-content:space-between;gap:12px;border-bottom:1px solid var(--line);padding-bottom:18px}.brand{font:700 1.12rem Georgia,serif;letter-spacing:.18em}.private{font-size:.68rem;font-weight:700;letter-spacing:.13em;text-transform:uppercase;color:#d9c398;border:1px solid #e9c47f45;background:#e9c47f0d;border-radius:99px;padding:6px 11px}.intro{padding:clamp(30px,5vw,54px) 0 26px}.eyebrow{color:var(--gold);font-size:.68rem;text-transform:uppercase;letter-spacing:.2em;font-weight:700}.intro h1{font:400 clamp(2.2rem,6vw,4rem)/1.1 Georgia,serif;letter-spacing:-.025em;margin:.35rem 0 .7rem}.intro p{max-width:650px;color:var(--muted);margin:0}.rule{width:48px;height:2px;background:linear-gradient(90deg,var(--gold),transparent);margin:22px 0 0}.section-heading{display:flex;align-items:end;justify-content:space-between;gap:12px;margin:0 0 14px}.section-heading h2{font:400 1.35rem Georgia,serif;margin:0}.section-heading span,.caption{font-size:.78rem;color:var(--muted)}.metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}.metric,.panel{border:1px solid var(--line);background:linear-gradient(150deg,#203b5dcc,#10243edb);border-radius:16px;box-shadow:0 12px 32px #0002}.metric{padding:20px;min-height:150px;position:relative;overflow:hidden}.metric:after{content:"";position:absolute;width:100px;height:100px;right:-40px;bottom:-50px;border:1px solid #e9c47f30;border-radius:50%;box-shadow:0 0 0 18px #e9c47f08,0 0 0 36px #e9c47f06}.metric-label{color:#cfdded;font-size:.8rem}.metric-value{display:block;font:400 clamp(2.2rem,4vw,3rem)/1.15 Georgia,serif;color:#f3d598;margin-top:12px}.metric-note{display:block;color:var(--muted);font-size:.75rem;margin-top:5px}.charts{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:14px}.panel{padding:clamp(18px,3vw,26px);min-width:0}.panel-wide{grid-column:1/-1}.panel-header{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:18px}.panel h3{font:400 1.3rem Georgia,serif;margin:0 0 5px}.panel p{margin:0;color:var(--muted);font-size:.78rem}.tag{flex:none;color:#d6c398;background:#e9c47f12;border:1px solid #e9c47f2d;border-radius:99px;padding:4px 8px;font-size:.65rem;font-weight:700;letter-spacing:.05em}.chart{display:grid;gap:10px}.bar{display:grid;grid-template-columns:6.5rem minmax(0,1fr) 2.5rem;align-items:center;gap:10px;font-size:.8rem}.bar-label{white-space:nowrap;color:#dce6f4;font-variant-numeric:tabular-nums}.track{height:8px;background:#ffffff10;border-radius:99px;overflow:hidden}.fill{height:100%;border-radius:inherit;background:linear-gradient(90deg,#bb8e4e,#f4d591);min-width:2px}.bar-value{text-align:right;font-variant-numeric:tabular-nums;color:#f0d49d}.empty{padding:18px 0;color:var(--muted);font-size:.85rem}.bottom{display:flex;align-items:center;justify-content:space-between;gap:15px;margin-top:22px;color:var(--muted);font-size:.75rem}.refresh{background:transparent;border:1px solid #b8cce446;color:var(--ink);border-radius:9px;padding:9px 13px;font:inherit;cursor:pointer}.refresh:hover{background:#ffffff10}.refresh:focus-visible{outline:2px solid var(--gold);outline-offset:3px}.status{min-height:1.5em}.loading{padding:36px 0;color:var(--muted)}@media(max-width:680px){.metrics{grid-template-columns:1fr;gap:10px}.metric{min-height:0;padding:17px 20px;display:grid;grid-template-columns:1fr auto;align-items:center;column-gap:12px}.metric-value{grid-column:2;grid-row:1/3;margin:0;font-size:2.4rem}.metric-note{margin-top:2px}.charts{grid-template-columns:1fr;gap:10px;margin-top:10px}.panel-wide{grid-column:auto}.bar{grid-template-columns:5.5rem minmax(0,1fr) 2rem;gap:8px}.shell{padding-bottom:36px}}
</style></head><body><main class="shell"><header class="topbar"><div class="brand">LUPA</div><span class="private">Private dashboard</span></header><div class="intro"><h1>Activity overview</h1><p>Online browsers with analytics enabled. Hours are estimates; times are UTC.</p><div class="rule"></div></div><div id="out" aria-live="polite"><div class="loading">Loading analytics…</div></div><footer class="bottom"><span>Private analytics · Lupa</span><button class="refresh" type="button" id="refresh">Refresh data ↻</button></footer><div id="status" class="status" role="status"></div></main>
<script>
const out=document.getElementById('out'),status=document.getElementById('status'),refresh=document.getElementById('refresh');
const escapeText=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const number=x=>Number.isFinite(Number(x))?Math.max(0,Number(x)):0;
function bars(rows,key){if(!Array.isArray(rows)||!rows.length)return '<div class="empty">No data yet.</div>';const max=Math.max(1,...rows.map(x=>number(x.devices)));return rows.map(x=>{const label=key==='hour'?String(number(x.hour)).padStart(2,'0')+':00':x[key];const n=number(x.devices);return '<div class="bar"><span class="bar-label">'+escapeText(label)+'</span><div class="track" aria-hidden="true"><div class="fill" style="width:'+Math.round(n/max*100)+'%"></div></div><span class="bar-value">'+n+'</span></div>'}).join('')}
function render(d){out.innerHTML='<div class="metrics"><section class="metric"><span class="metric-label">Total browsers</span><strong class="metric-value">'+number(d.total)+'</strong><span class="metric-note">With analytics enabled</span></section><section class="metric"><span class="metric-label">Active browsers</span><strong class="metric-value">'+number(d.active)+'</strong><span class="metric-note">In the last 5 minutes</span></section><section class="metric"><span class="metric-label">Estimated hours</span><strong class="metric-value">'+(number(d.estimatedMinutes30d)/60).toFixed(1)+'</strong><span class="metric-note">Over the last 30 days</span></section></div><div class="charts"><section class="panel panel-wide"><div class="panel-header"><div><h3>Activity by hour</h3><p>Distinct browsers per hour; a browser can appear in more than one hour.</p></div><span class="tag">UTC · 30 DAYS</span></div><div class="chart">'+bars(d.hourly,'hour')+'</div></section><section class="panel"><div class="panel-header"><div><h3>Daily activity</h3><p>Distinct browsers each day.</p></div><span class="tag">30 DAYS</span></div><div class="chart">'+bars(d.daily,'day')+'</div></section><section class="panel"><div class="panel-header"><div><h3>Study depth</h3><p>Distinct active browsers and estimated hours. A browser can use more than one level; time is approximate.</p></div><span class="tag">30 DAYS</span></div><div class="chart">'+['simple','moderate','deep'].map(level=>{const row=(Array.isArray(d.studyDepth)?d.studyDepth:[]).find(x=>x.level===level)||{};return '<div class="bar"><span class="bar-label">'+escapeText(level.charAt(0).toUpperCase()+level.slice(1))+'</span><span>'+number(row.devices)+' browsers</span><span class="bar-value">'+(number(row.minutes)/60).toFixed(1)+' h</span></div>'}).join('')+'</div></section><section class="panel"><div class="panel-header"><div><h3>Countries</h3><p>Estimated from connection, by country code.</p></div><span class="tag">30 DAYS</span></div><div class="chart">'+bars(d.countries,'country')+'</div></section></div>'}
async function load(){refresh.disabled=true;status.textContent='';try{const r=await fetch('/private/api/stats',{cache:'no-store'});if(!r.ok)throw Error();render(await r.json());status.textContent='Updated just now.'}catch(e){if(!out.querySelector('.metrics'))out.innerHTML='<div class="empty">Unable to load analytics.</div>';status.textContent='Could not refresh analytics. Please try again.'}finally{refresh.disabled=false}}refresh.addEventListener('click',load);load();
</script></body></html>`;
export default {
 async fetch(request,env){
  if(!configured(env))return json({error:'Analytics is not configured'},503);
  const url=new URL(request.url);
  if(url.pathname==='/api/event')return event(request,env);
  if(url.pathname==='/private/dashboard'||url.pathname==='/private/api/stats'){
    if(request.method!=='GET')return json({error:'Method not allowed'},405);
    if(!await authorized(request,env))return json({error:'Unauthorized'},401);
    if(url.pathname==='/private/api/stats')return json(await stats(env));
    return new Response(dashboardHtml,{headers:{...noStore,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; connect-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'none'",'X-Robots-Tag':'noindex, nofollow'}});
  }
  return json({error:'Not found'},404);
 },
 async scheduled(controller,env,ctx){if(!env.DB)return;const cutoff=Math.floor(Date.now()/60000)-90*1440,day=Math.floor(Date.now()/86400000)-89;ctx.waitUntil((async()=>{await ensureDepthTable(env);await env.DB.batch([env.DB.prepare('DELETE FROM activity_minutes WHERE minute<?').bind(cutoff),env.DB.prepare('DELETE FROM study_depth_events WHERE day<?').bind(day),env.DB.prepare('DELETE FROM study_depth_minutes WHERE minute<?').bind(cutoff)])})())}
};
