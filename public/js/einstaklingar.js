// Leit í einstaklingaskrá HSK við skráningu (mót, héraðsþing): ef kennitala er ekki við höndina er nafnið slegið inn
// og réttur einstaklingur valinn. Kennitölur koma aldrei fram hér, aðeins fæðingardagur og félag.
// Keppendur úr úrslitum sem eru ekki enn í skránni má líka velja; þá tengist skráningin keppandasíðu þeirra.
(() => {
  const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  document.querySelectorAll('input[data-psearch]').forEach((input) => {
    const scope = input.closest('[data-prow]') || input.closest('.name-lookup') || input.closest('.field') || input.form;
    const pid = scope.querySelector('[data-person-id]');
    const pkey = scope.querySelector('[data-person-key]');
    const kt = scope.querySelector('[data-kt]');
    let box = scope.querySelector('[data-psuggest]');
    if (!box) { box = document.createElement('div'); box.className = 'mot-psuggest'; box.hidden = true; scope.appendChild(box); }
    let picked = scope.querySelector('[data-ppicked]');
    let timer = 0, last = '';
    const clear = () => {
      if (pid) pid.value = '';
      if (pkey) pkey.value = '';
      if (kt) { kt.placeholder = '000000-0000'; kt.disabled = false; }
      if (picked) picked.hidden = true;
    };
    input.addEventListener('input', () => {
      clear();
      clearTimeout(timer);
      const q = input.value.trim();
      if (q.length < 3) { box.hidden = true; return; }
      timer = setTimeout(async () => {
        if (q === last) return;
        last = q;
        try {
          const r = await fetch(`${input.dataset.pfill !== undefined ? '/stjorn/notendur/leit.json' : '/stjorn/einstaklingar.json'}?q=${encodeURIComponent(q)}`, { credentials: 'same-origin' });
          const list = r.ok ? await r.json() : [];
          if (input.value.trim() !== q) return;
          const groups = [
            ['Í einstaklingaskrá HSK', (p) => p.kind === 'person' && !p.similar],
            ['Keppendur í úrslitum', (p) => p.kind === 'keppandi' && !p.similar],
            ['Tengiliðir í Samskiptum', (p) => p.kind === 'tengilidur'],
            ['Líkt nafn. Er þetta sami einstaklingur?', (p) => p.similar],
          ];
          box.innerHTML = groups.map(([title, test]) => {
            const items = list.map((p, i) => [p, i]).filter(([p]) => test(p));
            return items.length ? `<p class="small muted">${title}</p>` + items.map(([p, i]) =>
              `<button type="button" class="btn ghost small" data-i="${i}">${esc(p.name)} <span class="muted">${esc(p.info)}</span></button>`).join('') : '';
          }).join('');
          if (!list.length && input.dataset.pfill !== undefined) box.innerHTML = '<p class="small muted">Enginn með þetta nafn í einstaklingaskrá eða tengiliðum. Fylltu reitina út hér fyrir neðan.</p>';
          box.hidden = !list.length && input.dataset.pfill === undefined;
          box.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
            const p = list[Number(b.dataset.i)];
            // Í ritli (Úrslit): nafnið fer inn þar sem bendillinn er og leitarreiturinn tæmist
            if (input.dataset.pinsert) {
              const ed = window.tinymce && window.tinymce.get(input.dataset.pinsert);
              if (ed) { ed.focus(); ed.insertContent(esc(p.name)); }
              else { const ta = document.getElementById(input.dataset.pinsert); if (ta) ta.setRangeText(p.name, ta.selectionStart, ta.selectionEnd, 'end'); }
              if (!picked) { picked = document.createElement('p'); picked.className = 'help'; scope.appendChild(picked); }
              picked.textContent = `Sett inn: ${p.name} (${p.info}).`;
              picked.hidden = false;
              input.value = ''; last = ''; box.hidden = true;
              return;
            }
            input.value = p.name;
            // Stofna notanda: fylla auða reiti með upplýsingum úr einstaklingaskrá
            if (input.dataset.pfill !== undefined && input.form) {
              const f = input.form, ct = p.contact || {};
              const put = (name, val) => { const el = f.querySelector(`[name=${name}]`); if (el && val && !el.value) { el.value = String(val); el.dispatchEvent(new Event('change', { bubbles: true })); } };
              put('email', ct.email); put('phone', ct.phone);
              // Titill: fellilisti; titill utan listans fer í „Annað …“
              const js = f.querySelector('select[name=job_title]');
              if (js && ct.title && !js.value) {
                const hit = [...js.options].find((o) => o.value === ct.title);
                js.value = hit ? ct.title : (js.dataset.other || '');
                const other = f.querySelector('[name=job_title__other]');
                if (!hit && other) other.value = ct.title;
                js.dispatchEvent(new Event('change', { bubbles: true }));
              } else if (!js) put('job_title', ct.title);
              if (pid) pid.value = p.kind === 'person' ? String(p.id) : '';
              // Stjórnir, nefndir og ráð úr einstaklingaskrá sýnd á forminu
              const rf = f.querySelector('[data-person-roles]');
              if (rf) {
                const list = rf.querySelector('[data-role-list]'), empty = rf.querySelector('[data-role-empty]'), link = rf.querySelector('[data-role-link]');
                const roles = p.kind === 'person' ? (ct.roles || []) : [];
                list.innerHTML = roles.map((r) => `<li>${esc(r)}</li>`).join('');
                if (empty) empty.hidden = roles.length > 0;
                if (link) { link.hidden = p.kind !== 'person'; link.href = `/stjorn/einstaklingar/${p.id}`; }
                rf.hidden = p.kind !== 'person';
              }
              const cs = f.querySelector('select[name=club_id]');
              if (cs && ct.club_id && !cs.value && [...cs.options].some((o) => o.value === String(ct.club_id))) { cs.value = String(ct.club_id); cs.dispatchEvent(new Event('change', { bubbles: true })); }
              if (!picked) { picked = document.createElement('p'); picked.className = 'help'; scope.appendChild(picked); }
              const got = [ct.email && 'netfang', ct.phone && 'sími', ct.club_id && 'félag', ct.title && 'titill'].filter(Boolean);
              picked.textContent = got.length ? `Sótt úr einstaklingaskrá: ${got.join(', ')}. Yfirfarðu áður en þú stofnar notandann.` : 'Engar sambandsupplýsingar skráðar í einstaklingaskrá.';
              picked.hidden = false;
              box.hidden = true;
              return;
            }
            if (pid) pid.value = p.kind === 'person' ? String(p.id) : '';
            if (pkey) pkey.value = p.kind === 'keppandi' ? p.key : '';
            if (kt) { kt.value = ''; kt.placeholder = p.has_kt ? 'Skráð hjá HSK' : 'Kennitala (ef hún er við höndina)'; }
            // Félag einstaklingsins valið í félagafellilista formsins ef ekkert er valið (t.d. Skrá nýtt met)
            const cs = input.form && input.form.querySelector('select[name=club]');
            if (cs && !cs.value && p.club && [...cs.options].some((o) => o.value === p.club)) { cs.value = p.club; cs.dispatchEvent(new Event('change')); }
            const g = scope.querySelector('select[name=gender]');
            if (g && p.gender) { g.value = p.gender; g.dispatchEvent(new Event('change')); }
            if (!picked) { picked = document.createElement('p'); picked.className = 'help'; scope.appendChild(picked); }
            picked.textContent = !kt && !pkey ? `Valið: ${p.name} (${p.info}).` : p.kind === 'person'
              ? `Valið úr einstaklingaskrá: ${p.name} (${p.info}).`
              : `Tengt keppandasíðu ${p.name} (${p.info}). Bættu kennitölunni við ef hún er við höndina.`;
            picked.hidden = false;
            box.hidden = true;
          }));
        } catch { /* leit er aukaatriði */ }
      }, 250);
    });
  });
  // Erlendur keppandi: fæðingardagur í stað kennitölu
  document.querySelectorAll('[data-nokt]').forEach((cb) => {
    const scope = cb.closest('[data-prow]') || cb.form;
    const t = () => { scope.querySelectorAll('[data-bd]').forEach((x) => { x.hidden = !cb.checked; }); const k = scope.querySelector('[data-kt]'); if (k) k.disabled = cb.checked; };
    cb.addEventListener('change', t);
    t();
  });
})();
