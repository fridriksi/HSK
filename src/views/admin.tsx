import { asset } from '../static';
import type { Child, FC } from 'hono/jsx';
import type { User } from '../lib';
import { fmtNum, TINYMCE_VERSION } from '../lib';
import type { Field, BoardMember } from '../content-types';
import { BOARD_ROLES, parseBoard } from '../content-types';
import { contentTypes } from '../content-types';
import { Icon, type IconName } from './icons';
import { AREAS } from '../access';

const ROLE_LABEL: Record<string, string> = { admin: 'Stjórnandi', editor: 'Ritstjóri', club: 'Félagsaðgangur' };

export const AdminLayout: FC<{ title: string; user: User | null; active?: string; flash?: string; error?: string; pending?: number; applications?: number; samskipti?: boolean; motakerfi?: boolean; features?: Record<string, boolean>; master?: boolean; masterMenu?: boolean; yfirferd?: number | null; viewAs?: { current: string; label: string; clubs: { id: number; name: string }[] }; children?: Child }> = ({ title, user, active, flash, error, pending, applications, samskipti, motakerfi, features = {}, master, masterMenu, yfirferd, viewAs, children }) => {
  const staff = user && (user.role === 'admin' || user.role === 'editor');
  const ICON: Record<string, IconName> = {
    home: 'dashboard', frettir: 'news', myndasofn: 'image', vidburdir: 'calendar', urslit: 'trophy', 'ny-met': 'medal', keppendur: 'user', felog: 'users',
    samskipti: 'mail', nefndir: 'sitemap', skjol: 'folder', heradsthing: 'gavel', sidur: 'layout', stillingar: 'sliders', styrktaradilar: 'star',
    skrar: 'image', notendur: 'key', skil: 'inbox', umsoknir: 'clipboard', mot: 'stopwatch', yfirferd: 'checklist', master: 'sliders', umferd: 'chart', hjalp: 'help', einstaklingar: 'contacts',
  };
  // Yfirflokkur síðu (birtist fyrir ofan fyrirsögn), sami og í valmyndinni
  const GROUP: Record<string, string> = {
    yfirferd: 'Yfirlit', frettir: 'Fréttir', myndasofn: 'Fréttir', vidburdir: 'Mót og úrslit', urslit: 'Mót og úrslit', 'ny-met': 'Mót og úrslit', met: 'Mót og úrslit',
    keppendur: 'Mót og úrslit', mot: 'Mót og úrslit', felog: 'Aðildarfélög', einstaklingar: 'Aðildarfélög', samskipti: 'Aðildarfélög', nefndir: 'Um HSK', skjol: 'Um HSK', heradsthing: 'Um HSK',
    sidur: 'Vefurinn', stillingar: 'Vefurinn', styrktaradilar: 'Vefurinn', auglysingar: 'Vefurinn', skrar: 'Fréttir', umferd: 'Vefurinn', notendur: 'Vefurinn',
    skil: 'Um HSK', umsoknir: 'Um HSK', hjalp: 'Hjálp', master: 'Vefurinn',
  };
  const kicker = staff && !user?.areas ? GROUP[active ?? ''] : undefined;
  const who = user ? (user.name || user.email) : '';
  const link = (href: string, label: string, key: string | string[], badge?: number) => {
    const k = ([] as string[]).concat(key);
    const on = k.includes(active ?? '');
    return (
      <li><a href={href} class={on ? 'on' : ''} title={label} aria-current={on ? 'page' : undefined}>
        <Icon name={ICON[k[0]] ?? 'file'} /><span class="side-label">{label}</span>{badge ? <span class="badge">{badge}</span> : null}</a></li>
    );
  };
  return (
    <html lang="is">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="theme-color" content="#ffffff" />
        <meta name="robots" content="noindex" />
        <title>{title} – Vefumsjón HSK</title>
        <link rel="icon" href="/img/hsk-merki.svg" type="image/svg+xml" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wght@600;700;800&family=Source+Sans+3:wght@400;600;700&display=swap" />
        <link rel="stylesheet" href={asset('/css/admin.css')} />
        <link rel="stylesheet" href={asset('/css/tables.css')} />
        <script dangerouslySetInnerHTML={{ __html: "try{if(localStorage.getItem('hsk-side-mini')==='1')document.documentElement.classList.add('side-compact')}catch(e){}" }} />
      </head>
      <body>
        {user ? (
          <div class="admin">
            <aside class="side">
              <div class="side-top">
                <a class="side-brand" href="/stjorn" title="Vefumsjón HSK"><img src="/img/hsk-merki.svg" alt="" width="28" /><span class="side-label">Vefumsjón HSK</span></a>
                <button type="button" class="side-toggle" aria-expanded="false" aria-label="Opna valmynd" title="Opna valmynd" data-side-toggle>
                  <Icon name="expand" class="i-open" /><Icon name="collapse" class="i-close" />
                </button>
              </div>
              <div class="side-menu" id="side-menu">
              <nav>
                {user.areas ? (
                  // Notandi með hlutverk sér aðeins svæði hlutverksins
                  <ul>{AREAS.filter((a) => user.areas!.includes(a.key) && (a.key !== 'mot' || motakerfi) && features[a.key] !== false).map((a) => (
                    <li><a href={a.href} class={a.key === active || (a.key === 'met' && active === 'ny-met') ? 'on' : ''}><Icon name={a.icon} /><span class="side-label">{a.label}</span></a></li>
                  ))}</ul>
                ) : staff ? (
                  // Raðað eftir sömu fjórum hlutum og aðalvalmynd vefsins
                  <>
                    <ul>
                      {link('/stjorn', 'Yfirlit', 'home', user.role === 'admin' ? pending : undefined)}
                      {yfirferd != null && link('/stjorn/yfirferd', 'Yfirferð gagna', 'yfirferd', yfirferd)}
                    </ul>
                    <h3 class="side-h">Fréttir</h3>
                    <ul>
                      {link('/stjorn/frettir', 'Fréttir og greinar', 'frettir')}
                      {link('/stjorn/myndasofn', 'Myndir og skjöl', ['myndasofn', 'skrar'])}
                    </ul>
                    <h3 class="side-h">Mót og úrslit</h3>
                    <ul>
                      {link('/stjorn/vidburdir', 'Mót og viðburðir', 'vidburdir')}
                      {link('/stjorn/urslit', 'Úrslit', 'urslit')}
                      {link('/stjorn/ny-met', 'HSK met', ['ny-met', 'met'])}
                      {features.keppendur !== false && link('/stjorn/keppendur', 'Keppendur', 'keppendur')}
                      {motakerfi && link('/stjorn/mot', 'Mótakerfi', 'mot')}
                    </ul>
                    <h3 class="side-h">Aðildarfélög</h3>
                    <ul>
                      {link('/stjorn/felog', 'Aðildarfélög', 'felog')}
                      {features.einstaklingar !== false && link('/stjorn/einstaklingar', 'Einstaklingaskrá', 'einstaklingar')}
                      {samskipti && link('/stjorn/samskipti', 'Samskipti', 'samskipti')}
                    </ul>
                    <h3 class="side-h">Um HSK</h3>
                    <ul>
                      {link('/stjorn/nefndir', 'Stjórn, nefndir og ráð', 'nefndir')}
                      {link('/stjorn/skjol', 'Fundargerðir og skjöl', 'skjol')}
                      {features.heradsthing !== false && link('/stjorn/heradsthing', 'Héraðsþing', 'heradsthing')}
                      {features.skil !== false && link('/stjorn/skil', 'Skil félaga', 'skil')}
                      {features.umsoknir !== false && link('/stjorn/umsoknir', 'Umsóknir í Verkefnasjóð', 'umsoknir', applications)}
                    </ul>
                    <h3 class="side-h">Vefurinn</h3>
                    <ul>
                      {link('/stjorn/sidur', 'Síður og valmynd', 'sidur')}
                      {link('/stjorn/stillingar', 'Forsíða og stillingar', 'stillingar')}
                      {link('/stjorn/styrktaradilar', features.auglysingar !== false ? 'Styrktaraðilar og auglýsingar' : 'Styrktaraðilar', ['styrktaradilar', 'auglysingar'])}
                      {link('/stjorn/umferd', 'Umferð', 'umferd')}
                      {user.role === 'admin' && link('/stjorn/notendur', 'Notendur', 'notendur')}
                    </ul>
                    {masterMenu && <ul class="side-master">{link('/stjorn/master', 'Master', 'master')}</ul>}
                  </>
                ) : (
                  <ul>
                    {link('/stjorn', 'Yfirlit', 'home')}
                    {contentTypes.filter((t) => t.clubSubmit || t.clubOwnRecord).map((t) =>
                      link(t.clubOwnRecord ? `/stjorn/${t.key}/${user.club_id ?? 0}` : `/stjorn/${t.key}`, t.clubOwnRecord ? 'Mitt félag' : t.label, t.key))}
                    {link('/stjorn/skrar', 'Myndir og skjöl', 'skrar')}
                    {motakerfi && link('/stjorn/mot', 'Mót', 'mot')}
                  </ul>
                )}
                <ul class="side-help">{link('/stjorn/hjalp', 'Hjálp og leiðbeiningar', 'hjalp')}</ul>
              </nav>
              <button type="button" class="side-mini" data-side-mini aria-pressed="false" title="Minnka valmynd"><Icon name="collapse" class="i-close" /><Icon name="expand" class="i-open" /><span class="side-label">Minnka valmynd</span></button>
              </div>
            </aside>
            <div class="main-wrap">
            <header class="topbar">
              {staff && !user.areas ? (
                <form class="top-search" method="get" action="/stjorn/leit" role="search">
                  <Icon name="search" />
                  <label for="top-q" class="sr-only">Leita</label>
                  <input id="top-q" name="q" type="search" placeholder="Finna fólk, félög og efni" autocomplete="off" data-top-search />
                  <kbd>Ctrl K</kbd>
                </form>
              ) : <span class="top-brand">Vefumsjón HSK</span>}
              <div class="top-right">
                {viewAs && (
                  <form method="post" action="/stjorn/syn" class="view-as">
                    <label for="syn">Sýn</label>
                    <select id="syn" name="syn" data-autosubmit>
                      {master && <option value="master" selected={viewAs.current === 'master'}>Master</option>}
                      <option value="" selected={!viewAs.current}>Stjórnandi</option>
                      <option value="editor" selected={viewAs.current === 'editor'}>Ritstjóri</option>
                      <optgroup label="Félagsaðgangur">
                        {viewAs.clubs.map((cl) => <option value={`club:${cl.id}`} selected={viewAs.current === `club:${cl.id}`}>{cl.name}</option>)}
                      </optgroup>
                    </select>
                    <noscript><button class="btn small ghost">Skipta</button></noscript>
                  </form>
                )}
                <a class="top-link" href="/" target="_blank"><Icon name="eye" /><span>Skoða vef</span></a>
                <details class="user-menu">
                  <summary aria-label="Notandi">
                    <span class="side-avatar" aria-hidden="true">{who.trim().charAt(0).toUpperCase()}</span>
                    <span class="user-name"><strong>{who}</strong><small>{user.roleName ?? ROLE_LABEL[user.role]}</small></span>
                    <Icon name="chevronDown" />
                  </summary>
                  <ul class="user-drop">
                    <li><a href="/stjorn/adgangur"><Icon name="key" />Lykilorð</a></li>
                    <li><a href="/stjorn/hjalp"><Icon name="help" />Hjálp og leiðbeiningar</a></li>
                    <li><form method="post" action="/stjorn/utskra"><button><Icon name="logout" />Skrá út</button></form></li>
                  </ul>
                </details>
              </div>
            </header>
            <main class="main">
              {viewAs?.current === 'master' && (
                <div class="view-banner" role="status">
                  <span><strong>Master-sýn.</strong> Þú sérð allar viðbætur, líka þær sem slökkt er á, bæði hér og á vefnum (t.d. póstlistann á forsíðunni). Stjórnendur sjá þær ekki.</span>
                  <form method="post" action="/stjorn/syn" class="inline"><input type="hidden" name="syn" value="" /><button class="btn small">Hætta</button></form>
                </div>
              )}
              {viewAs?.current && viewAs.current !== 'master' && (
                <div class="view-banner" role="status">
                  <span>Þú skoðar vefumsjónina sem <strong>{viewAs.label}</strong>. Réttindi eru takmörkuð og allar aðgerðir eru skráðar á þig.</span>
                  <form method="post" action="/stjorn/syn" class="inline"><input type="hidden" name="syn" value="" /><button class="btn small">Hætta</button></form>
                </div>
              )}
              {flash && <div class="flash ok" role="status"><Icon name="check" />{flash}</div>}
              {error && <div class="flash err" role="alert">{error}</div>}
              {kicker && <p class="admin-kicker">{kicker}</p>}
              {children}
            </main>
            </div>
          </div>
        ) : (
          <main class="login-main">{children}</main>
        )}
        <script src={`/vendor/tinymce/${TINYMCE_VERSION}/tinymce.min.js`}></script>
        <script src={asset('/js/admin.js')} data-tinymce-is={asset('/js/tinymce-is.js')}></script>
        <script src={asset('/js/tables.js')} defer></script>
        <script src={asset('/js/vistun.js')} data-vistun="admin" defer></script>
      </body>
    </html>
  );
};

function toInput(type: string, v: unknown): string {
  if (v === null || v === undefined) return '';
  const s = String(v);
  if (type === 'datetime') return s.replace(' ', 'T').slice(0, 16);
  if (type === 'date') return s.slice(0, 10);
  return s;
}

type Opt = { id: number | string; label: string; group?: string; data?: Record<string, string> };
export const FieldInput: FC<{ f: Field; value: unknown; options?: Opt[]; otherText?: string }> = ({ f, value, options, otherText }) => {
  const id = 'f_' + f.name;
  const v = toInput(f.type, value);
  let input: Child;
  switch (f.type) {
    case 'textarea':
      input = <textarea id={id} name={f.name} rows={3} required={f.required}>{v}</textarea>;
      break;
    case 'richtext':
      input = <textarea id={id} name={f.name} class="rte" rows={14}>{v}</textarea>;
      // Nafnaleit: valið nafn fer inn í ritilinn þar sem bendillinn er (einstaklingar.js)
      if (f.personSearch) input = (
        <>
          <div class="name-lookup">
            <label for={id + '_pq'}>Setja inn nafn keppanda</label>
            <input id={id + '_pq'} type="search" autocomplete="off" placeholder="Leita að nafni" data-psearch data-pinsert={id} />
            <div class="mot-psuggest" data-psuggest hidden></div>
            <p class="help" data-ppicked hidden></p>
          </div>
          {input}
        </>
      );
      break;
    case 'select': {
      // Með „other“: ef „Annað“ er valið (eða vistað gildi er ekki í listanum) birtist reitur fyrir eigið heiti
      const custom = !!f.other && !!v && !(String(v) in (f.options ?? {}));
      const sel = custom ? f.other : v;
      input = (
        <select id={id} name={f.name} data-other={f.other || undefined}>
          {Object.entries(f.options ?? {}).map(([k, l]) => <option value={k} selected={k === sel}>{l}</option>)}
        </select>
      );
      if (f.other) input = <>{input}<input type="text" class="other-input" id={id + '_other'} name={f.name + '__other'} value={custom ? String(v) : ''} placeholder="Skrifaðu heiti íþróttagreinar" aria-label={f.label + ': annað'} hidden={sel !== f.other} /></>;
      break;
    }
    case 'multiselect': {
      // Fellilisti með gátreitum: hægt að velja margar greinar (geymt sem „Golf, Sund“)
      const picked = String(value ?? '').split(/\s*,\s*/).filter(Boolean);
      const opts = { ...(f.options ?? {}), ...Object.fromEntries(picked.filter((p) => !(p in (f.options ?? {}))).map((p) => [p, p])) };
      input = (
        <details class="multi" id={id} data-multi>
          <summary><span data-multi-label data-empty="Veldu">{picked.length ? picked.join(', ') : 'Veldu'}</span></summary>
          <div class="multi-opts">
            {Object.entries(opts).map(([k, l]) => <label class="check"><input type="checkbox" name={f.name} value={k} checked={picked.includes(k)} /> {l}</label>)}
          </div>
        </details>
      );
      break;
    }
    case 'suggest':
      if (f.other) {
        // Flokkaður fellilisti; gildi utan listans er skráð í „Annað …“
        const opts = options ?? [];
        const custom = !!v && !opts.some((o) => o.label === v);
        const sel = custom ? f.other : v;
        const groups = [...new Set(opts.map((o) => o.group ?? ''))];
        const item = (o: Opt) => <option value={o.label} selected={o.label === sel}>{o.label}</option>;
        input = (
          <>
            <select id={id} name={f.name} required={f.required} data-other={f.other}>
              <option value="">Veldu …</option>
              {groups.map((g) => g ? <optgroup label={g}>{opts.filter((o) => o.group === g).map(item)}</optgroup> : opts.filter((o) => !o.group).map(item))}
              <option value={f.other} selected={sel === f.other}>{f.other} …</option>
            </select>
            <input type="text" class="other-input" id={id + '_other'} name={f.name + '__other'} value={custom ? v : ''} placeholder={f.otherPlaceholder ?? 'Skrifaðu heiti'} aria-label={f.label + ': annað'} hidden={sel !== f.other} />
          </>
        );
        break;
      }
      // Textareitur með tillögum (datalist); hægt að velja úr lista eða skrifa nýtt
      input = (
        <>
          <input id={id} name={f.name} value={v} required={f.required} list={id + '_list'} autocomplete="off" />
          <datalist id={id + '_list'}>{(options ?? []).map((o) => <option value={o.label} />)}</datalist>
        </>
      );
      break;
    case 'clubname': {
      // Félag geymt sem heiti: öll aðildarfélög HSK og „Annað …“ fyrir félag utan listans
      const names = (options ?? []).map((o) => o.label);
      const custom = !!v && !names.includes(v);
      const sel = custom ? f.other : v;
      input = (
        <>
          <select id={id} name={f.name} data-other={f.other || undefined}>
            <option value="">— Ekkert —</option>
            {names.map((n) => <option value={n} selected={n === sel}>{n}</option>)}
            {f.other && <option value={f.other} selected={sel === f.other}>{f.other} …</option>}
          </select>
          {f.other && <input type="text" class="other-input" id={id + '_other'} name={f.name + '__other'} value={custom ? v : ''} placeholder="Heiti félags" aria-label={f.label + ': annað'} hidden={sel !== f.other} />}
        </>
      );
      break;
    }
    case 'club':
    case 'event':
    case 'album':
      input = (
        <select id={id} name={f.name} data-other={f.type === 'club' && f.other ? f.other : undefined}>
          <option value="">— Ekkert —</option>
          {f.type === 'club' && f.otherField && <option value="hsk" selected={v === 'hsk'}>HSK</option>}
          {(() => {
            // Valmöguleikar í flokkum (t.d. liðin mót / fram undan); gögn fylgja svo formið geti fyllt út reiti
            const item = (o: Opt) => <option value={String(o.id)} selected={String(o.id) === v} {...Object.fromEntries(Object.entries(o.data ?? {}).map(([k, d]) => ['data-' + k, d]))}>{o.label}</option>;
            const opts = options ?? [];
            if (!opts.some((o) => o.group)) return opts.map(item);
            const groups = [...new Set(opts.map((o) => o.group ?? ''))];
            return groups.map((g) => <optgroup label={g}>{opts.filter((o) => (o.group ?? '') === g).map(item)}</optgroup>);
          })()}
          {f.type === 'club' && f.other && <option value={f.other} selected={v === f.other}>{f.other} …</option>}
        </select>
      );
      // „Annað“: textareitur fyrir heiti mótshaldara sem er ekki á listanum
      if (f.type === 'club' && f.other) input = <>{input}<input type="text" class="other-input" id={id + '_other'} name={f.name + '__other'} value={v === f.other ? otherText ?? '' : ''} placeholder="Heiti mótshaldara" aria-label={f.label + ': annað'} hidden={v !== f.other} /></>;
      break;
    case 'board': {
      // Stjórn félags: ein lína á mann. Staða úr lista, eða „Annað“ og eigið stöðuheiti
      const members = parseBoard(value);
      const roles = f.roles ?? BOARD_ROLES;
      const row = (m?: BoardMember) => {
        const other = !!m?.role && !roles.includes(m.role);
        return (
          <div class="board-row" data-board-row>
            <label class="board-role"><span>Staða</span>
              <select name="board_role" data-board-role>
                {roles.map((r) => <option value={r} selected={m?.role === r}>{r}</option>)}
                <option value="__annad" selected={other}>Annað …</option>
              </select>
              <input name="board_role_other" value={other ? m!.role : ''} placeholder="Stöðuheiti" aria-label="Annað stöðuheiti" hidden={!other} data-board-other />
            </label>
            <label><span>Nafn</span><input name="board_name" value={m?.name ?? ''} autocomplete="off" /></label>
            <label><span>Heimilisfang</span><input name="board_address" value={m?.address ?? ''} autocomplete="off" /></label>
            <label><span>Sími</span><input name="board_phone" value={m?.phone ?? ''} inputmode="tel" autocomplete="off" /></label>
            <label><span>Netfang</span><input name="board_email" type="email" value={m?.email ?? ''} autocomplete="off" /></label>
            <button type="button" class="btn small ghost danger" data-board-remove aria-label="Fjarlægja línu">Fjarlægja</button>
          </div>
        );
      };
      input = (
        <div class="board-edit" id={id} data-board>
          <div data-board-list>{(members.length ? members : [undefined]).map((m) => row(m))}</div>
          <template data-board-template>{row()}</template>
          <button type="button" class="btn small ghost" data-board-add><Icon name="plus" />{f.addLabel ?? 'Bæta við í stjórn'}</button>
        </div>
      );
      break;
    }
    case 'image':
    case 'file':
      input = (
        <div class="upload-field" data-kind={f.type}>
          {f.type === 'image' && <img class="preview" src={v || undefined} alt="" hidden={!v} />}
          <div class="upload-row">
            <input id={id} name={f.name} type="text" value={v} placeholder={f.type === 'image' ? 'Slóð á mynd' : 'Slóð á skjal'} />
            <label class="btn small ghost">Hlaða upp<input type="file" accept={f.type === 'image' ? 'image/*' : '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.odp,image/*'} hidden /></label>
            <button type="button" class="btn small ghost" data-clear>Fjarlægja</button>
          </div>
          <small class="upload-status" role="status" aria-live="polite" hidden></small>
        </div>
      );
      break;
    default: {
      const t = { text: 'text', date: 'date', datetime: 'datetime-local', number: 'number', url: 'url', email: 'email' }[f.type] ?? 'text';
      const shown = f.blankZero && (v === '0' || v === '') ? '' : v;
      // Krónureitur o.þ.h.: textareitur með þúsundapunktum (1.000) og einingu aftast; vistað sem heiltala
      input = f.unit
        ? <div class="input-unit"><input id={id} name={f.name} type="text" inputmode="numeric" autocomplete="off" data-thousands value={shown && /^\d+$/.test(shown) ? fmtNum(Number(shown)) : shown} required={f.required} /><span aria-hidden="true">{f.unit}</span></div>
        : f.personSearch
          // Leit í einstaklingaskrá: tillögur birtast undir reitnum (einstaklingar.js)
          ? <><input id={id} name={f.name} type="text" value={shown} required={f.required} autocomplete="off" data-psearch /><div class="mot-psuggest" data-psuggest hidden></div><p class="help" data-ppicked hidden></p></>
          : <input id={id} name={f.name} type={t} value={shown} required={f.required} {...(f.type === 'number' ? { min: '0', inputmode: 'numeric' } : {})} />;
    }
  }
  return (
    <div class={f.wide || f.type === 'richtext' ? 'field wide' : 'field'}>
      <label for={id}>{f.label}{f.required && <span class="req" aria-hidden="true"> *</span>}</label>
      {input}
      {f.help && <small class="help">{f.help}</small>}
    </div>
  );
};

export const StatusPill: FC<{ status: string }> = ({ status }) => {
  const labels: Record<string, string> = { draft: 'Drög', pending: 'Bíður samþykktar', published: 'Birt', rejected: 'Hafnað' };
  return <span class={'pill ' + status}>{labels[status] ?? status}</span>;
};
