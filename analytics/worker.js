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
async function event(request,env){
  const headers=cors(request,env);if(!headers)return json({error:'Forbidden'},403);
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:{...headers,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type','Access-Control-Max-Age':'600'}});
  if(request.method!=='POST')return json({error:'Method not allowed'},405,headers);
  if(Number(request.headers.get('Content-Length')||0)>512)return json({error:'Too large'},413,headers);
  let input;try{const text=await request.text();if(text.length>512)throw Error();input=JSON.parse(text)}catch{return json({error:'Invalid request'},400,headers)}
  if(!input||!UUID.test(input.id)||!['active','delete'].includes(input.action))return json({error:'Invalid request'},400,headers);
  if(input.action==='delete'){
    await env.DB.batch([env.DB.prepare('DELETE FROM activity_minutes WHERE device_id=?').bind(input.id),env.DB.prepare('DELETE FROM devices WHERE id=?').bind(input.id)]);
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
  const [devices,active,minutes,hourly,daily,country]=await Promise.all([
    env.DB.prepare('SELECT COUNT(*) AS n FROM devices').first(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM devices WHERE last_seen>=?').bind(now-300).first(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM activity_minutes WHERE minute>=?').bind(since).first(),
    env.DB.prepare("SELECT CAST(strftime('%H',minute*60,'unixepoch') AS INTEGER) AS hour,COUNT(*) AS minutes,COUNT(DISTINCT device_id) AS devices FROM activity_minutes WHERE minute>=? GROUP BY hour ORDER BY hour").bind(since).all(),
    env.DB.prepare("SELECT date(minute*60,'unixepoch') AS day,COUNT(*) AS minutes,COUNT(DISTINCT device_id) AS devices FROM activity_minutes WHERE minute>=? GROUP BY day ORDER BY day").bind(since).all(),
    env.DB.prepare('SELECT country,COUNT(*) AS devices FROM devices WHERE last_seen>=? AND country IS NOT NULL GROUP BY country ORDER BY devices DESC').bind(now-30*86400).all()
  ]);
  return {total:devices.n,active:active.n,estimatedMinutes30d:minutes.n,hourly:hourly.results,daily:daily.results,countries:country.results};
}
const page=`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Lupa private analytics</title><style>body{font:16px system-ui;background:#08172a;color:#edf4ff;max-width:1000px;margin:auto;padding:24px}h1{font-size:2rem}section{background:#142b49;border-radius:14px;padding:20px;margin:16px 0}.cards{display:flex;gap:12px;flex-wrap:wrap}.cards section{flex:1;min-width:180px}.num{font-size:2rem;color:#f5cc78}.bar{display:flex;align-items:center;gap:8px;margin:7px 0}.bar span{min-width:5rem}.bar i{height:12px;background:#e9bf68;border-radius:4px}small{color:#becde1}</style><h1>Lupa · private analytics</h1><p>Consenting online browser installations only. Hours are estimates; times are UTC.</p><div id="out">Loading…</div><script>fetch('/private/api/stats',{cache:'no-store'}).then(r=>{if(!r.ok)throw Error();return r.json()}).then(d=>{const bars=(rows,label,value)=>{const max=Math.max(1,...rows.map(x=>x[value]));return rows.map(x=>'<div class="bar"><span>'+String(x[label]).replace(/[^0-9A-Z-]/gi,'')+'</span><i style="width:'+Math.round(x[value]/max*70)+'%"></i> '+x[value]+'</div>').join('')||'No data yet.'};document.getElementById('out').innerHTML='<div class="cards"><section>Total installations<br><b class="num">'+d.total+'</b></section><section>Active in last 5 min<br><b class="num">'+d.active+'</b></section><section>Estimated hours · 30 days<br><b class="num">'+(d.estimatedMinutes30d/60).toFixed(1)+'</b></section></div><section><h2>Activity by hour · UTC · last 30 days</h2><small>Distinct installations per hour; installations can appear in more than one hour.</small>'+bars(d.hourly,'hour','devices')+'</section><section><h2>Daily active installations · last 30 days</h2>'+bars(d.daily,'day','devices')+'</section><section><h2>Countries · last 30 days</h2><small>Estimated from connection, grouped by country code.</small>'+bars(d.countries,'country','devices')+'</section>'}).catch(()=>{document.getElementById('out').textContent='Unable to load analytics.'})</script></html>`;
export default {
 async fetch(request,env){
  if(!configured(env))return json({error:'Analytics is not configured'},503);
  const url=new URL(request.url);
  if(url.pathname==='/api/event')return event(request,env);
  if(url.pathname==='/private/dashboard'||url.pathname==='/private/api/stats'){
    if(request.method!=='GET')return json({error:'Method not allowed'},405);
    if(!await authorized(request,env))return json({error:'Unauthorized'},401);
    if(url.pathname==='/private/api/stats')return json(await stats(env));
    return new Response(page,{headers:{...noStore,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; connect-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'none'",'X-Robots-Tag':'noindex, nofollow'}});
  }
  return json({error:'Not found'},404);
 },
 async scheduled(controller,env,ctx){if(!env.DB)return;const cutoff=Math.floor(Date.now()/60000)-90*1440;ctx.waitUntil(env.DB.prepare('DELETE FROM activity_minutes WHERE minute<?').bind(cutoff).run())}
};
