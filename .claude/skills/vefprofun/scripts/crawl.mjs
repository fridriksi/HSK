#!/usr/bin/env node
// Skrið: fer um vefinn frá forsíðu og leitar að síðum, myndum og skjölum sem svara ekki 200.
//   node crawl.mjs https://vefur.example.com [hámark síðna=400] [útiloka-regex=^/(admin|stjorn)]
// Aðeins lestur (GET); breytir engu.
const BASE=(process.argv[2]||'http://localhost:8787').replace(/\/$/,''), MAX=+process.argv[3]||400, SKIP=new RegExp(process.argv[4]||'^/(stjorn|admin|wp-admin|cdn-cgi)');
const seen=new Set(['/']), queue=['/'], bad=[], checked=new Map(); let pages=0;
const head=async(u)=>{ if(checked.has(u)) return checked.get(u); const r=await fetch(BASE+u,{method:'GET',redirect:'follow'}).catch(()=>({status:0})); checked.set(u,r.status); return r.status; };
while(queue.length && pages<MAX){
  const batch=queue.splice(0,6);
  await Promise.all(batch.map(async(p)=>{
    const r=await fetch(BASE+p,{redirect:'follow'}).catch(()=>null); pages++;
    if(!r||r.status!==200){ bad.push(`${r?.status} síða ${p}`); return; }
    if(!(r.headers.get('content-type')||'').includes('html')) return;
    const h=await r.text();
    for(const m of h.matchAll(/(?:href|src)="(\/[^"#?]*(?:\?[^"#]*)?)"/g)){
      const u=m[1].replace(/&amp;/g,'&');
      if(SKIP.test(u)) continue;
      if(/\.(jpe?g|png|gif|webp|svg|pdf|docx?|xlsx?|css|js|ico)(\?|$)/i.test(u)){ if(!checked.has(u)){ const s=await head(u); if(s!==200) bad.push(`${s} skrá ${u} (á ${p})`);} continue; }
      if(!seen.has(u) && !u.includes('?')){ seen.add(u); queue.push(u); }
    }
  }));
}
console.log(`Síður: ${pages}, skrár athugaðar: ${checked.size}, vandamál: ${bad.length}`); console.log(bad.slice(0,100).join('\n')); process.exit(bad.length?1:0);
