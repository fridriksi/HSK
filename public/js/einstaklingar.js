// Leit í einstaklingaskrá HSK við skráningu (mót, héraðsþing): ef kennitala er ekki við höndina er nafnið slegið inn
// og réttur einstaklingur valinn. Kennitölur koma aldrei fram hér, aðeins fæðingardagur og félag.
(() => {
  const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  document.querySelectorAll('input[data-psearch]').forEach((input) => {
    const scope = input.closest('[data-prow]') || input.form;
    const pid = scope.querySelector('[data-person-id]');
    const kt = scope.querySelector('[data-kt]');
    let box = scope.querySelector('[data-psuggest]');
    if (!box) { box = document.createElement('div'); box.className = 'mot-psuggest'; box.hidden = true; scope.appendChild(box); }
    let picked = scope.querySelector('[data-ppicked]');
    let timer = 0, last = '';
    const clear = () => {
      if (pid) pid.value = '';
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
          const r = await fetch(`/stjorn/einstaklingar.json?q=${encodeURIComponent(q)}`, { credentials: 'same-origin' });
          const list = r.ok ? await r.json() : [];
          if (input.value.trim() !== q) return;
          box.innerHTML = list.length ? `<p class="small muted">Í einstaklingaskrá HSK:</p>` + list.map((p, i) =>
            `<button type="button" class="btn ghost small" data-i="${i}">${esc(p.name)} <span class="muted">${esc(p.info)}</span></button>`).join('') : '';
          box.hidden = !list.length;
          box.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
            const p = list[Number(b.dataset.i)];
            input.value = p.name;
            if (pid) pid.value = String(p.id);
            if (kt) { kt.value = ''; kt.placeholder = 'Skráð hjá HSK'; }
            const g = scope.querySelector('select[name=gender]');
            if (g && p.gender) { g.value = p.gender; g.dispatchEvent(new Event('change')); }
            if (!picked) { picked = document.createElement('p'); picked.className = 'help'; scope.appendChild(picked); }
            picked.textContent = `Valið úr einstaklingaskrá: ${p.name} (${p.info}).`;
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
