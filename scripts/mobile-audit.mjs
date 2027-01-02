// Símaúttekt (staðall: docs/stadall.md, „Sími“). Skríður síður við 390 px breidd og finnur
// lárétt yfirflæði, of litla snertifleti (< 32 px), reiti sem iOS stækkar (letur < 16 px) og of smátt letur.
// Notkun: node scripts/mobile-audit.mjs /stjorn 200   (með `npx wrangler dev --port 8787` í gangi)
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const BASE=process.env.BASE||'http://localhost:8787', START=process.argv[2]||'/', MAX=+process.argv[3]||150;
const b=await chromium.launch(); const ctx=await b.newContext({ viewport:{width:390,height:844}, isMobile:true, hasTouch:true, deviceScaleFactor:1 }); const p=await ctx.newPage();
const admin=START.startsWith('/stjorn');
if (admin) { await ctx.addCookies([{ name: 'hsk_syn', value: 'master', url: BASE }]); await p.goto(BASE+'/stjorn/innskraning/gleymt'); await p.fill('#email','stjornandi@hsk.is'); await p.click('button:has-text("Senda tengil")'); await p.locator('.dev-box a').click(); await p.click('form[action="/stjorn/innskra"] button'); await p.waitForURL(/adgangur/); await p.goto(BASE+'/stjorn'); }
const seen=new Set(), q=[START], pat=new Map(), res=[];
const pattern=u=>u.replace(/\/\d+/g,'/:id').replace(/\?.*$/,'')+(u.match(/flipi=[^&]*/)?.[0]??'');
const skip=/utskra|eyda|csv|\.json|\/media\/|innskra|listi$|saga\/|\.(pdf|jpg|png|xlsx|docx?)$/i;
while (q.length && seen.size<MAX) {
  const u=q.shift(); if (seen.has(u)) continue; seen.add(u);
  const k=pattern(u); if ((pat.get(k)??0)>=1) continue; pat.set(k,1);
  try { const r=await p.goto(BASE+u,{timeout:60000}); if(!r||r.status()>=400) continue; } catch { continue; }
  await p.waitForTimeout(150);
  const f=await p.evaluate(()=>{
    const vw=document.documentElement.clientWidth, out={over:document.documentElement.scrollWidth-vw, wide:[], tap:[], zoom:[], tiny:[]};
    const scrollAnc=el=>{for(let e=el.parentElement;e;e=e.parentElement){const o=getComputedStyle(e).overflowX; if(o==='auto'||o==='scroll'||o==='hidden') return true;} return false;};
    const name=el=>(el.tagName+'.'+[...el.classList].slice(0,2).join('.')).slice(0,40);
    for (const el of document.querySelectorAll('body *')) {
      const r=el.getBoundingClientRect(); if(!r.width) continue;
      if (r.right>vw+1 && !scrollAnc(el) && getComputedStyle(el).position!=='fixed') out.wide.push(name(el)+' '+Math.round(r.right));
    }
    for (const el of document.querySelectorAll('a.btn, button, input:not([type=hidden]), select, textarea, .subtabs a, .chips a, nav a, .pager a, label.check')) {
      const r=el.getBoundingClientRect(); if(!r.width||el.closest('.tox')) continue; const c=getComputedStyle(el);
      if ((el.matches('input,select,textarea')) && parseFloat(c.fontSize)<16 && !['checkbox','radio','file'].includes(el.type)) out.zoom.push(name(el)+' '+c.fontSize);
      if (r.height<32 && !['checkbox','radio'].includes(el.type)) out.tap.push(name(el)+' '+Math.round(r.width)+'x'+Math.round(r.height)+' „'+el.textContent.trim().slice(0,15)+'“');
    }
    for (const el of document.querySelectorAll('p, td, li, span, small, a, label, dd, dt')) {
      if (!el.childNodes.length || ![...el.childNodes].some(n=>n.nodeType===3&&n.textContent.trim())) continue;
      const r=el.getBoundingClientRect(); if(!r.width) continue; const fs=parseFloat(getComputedStyle(el).fontSize); if (fs<12) out.tiny.push(name(el)+' '+fs);
    }
    for (const kk of ['wide','tap','zoom','tiny']) out[kk]=[...new Set(out[kk])].slice(0,8);
    return out;
  });
  res.push({u,...f});
  const links=await p.evaluate(sel=>[...document.querySelectorAll(sel)].map(a=>a.getAttribute('href')), admin?'a[href^="/stjorn"]':'a[href^="/"]');
  for (const l of links){const c=l.split('#')[0]; if(!skip.test(c)&&!(!admin&&c.startsWith('/stjorn'))&&!seen.has(c)) q.push(c);}
}
console.log(`Síður skoðaðar: ${res.length}`);
const heiti={over:'Lárétt yfirflæði',wide:'Of breið eining',tap:'Of lítill snertiflötur',zoom:'Reitur stækkar í iOS (letur < 16px)',tiny:'Of smátt letur'};
let n=0;
for (const x of res) for (const k of Object.keys(heiti)) {
  const v=k==='over'?(x.over>1?[x.over+'px']:[]):x[k];
  if (v.length) { n++; console.log(`${x.u}  ${heiti[k]}: ${v.join(', ')}`); }
}
console.log(n?`${n} frávik`:'Engin frávik');
await b.close(); process.exitCode=n?1:0;
