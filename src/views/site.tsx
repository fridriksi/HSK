import { srcset, sized, responsiveImgs } from '../media';
import { asset } from '../static';
import type { Child, FC } from 'hono/jsx';
import { raw } from 'hono/html';
import { Icon, type IconName } from './icons';

/** Tákn fyrir efstu liði valmyndar í fellivalmynd í síma */
const RAIL_ICON: Record<string, IconName> = { frettir: 'news', mot: 'trophy', adildarfelog: 'users', 'um-hsk': 'info' };
const railIcon = (path: string): IconName => RAIL_ICON[path.split('/')[0]] ?? 'file';
import { dateLong, dayNum, monthShort, timeOf, plainText, slugify } from '../lib';

export type MenuItem = { id: number; title: string; path: string; children: MenuItem[] };
export type Sponsor = { name: string; logo: string; url: string; tier: string };
export type SiteChrome = {
  menu: MenuItem[];
  sponsors: Sponsor[];
  notice: string;
  contact: { address: string; phone: string; email: string };
  social: { name: string; url: string; icon: 'facebook' | 'instagram' | 'youtube' | 'tiktok' }[];
};

export const Layout: FC<{
  title: string;
  chrome: SiteChrome;
  path: string;
  description?: string;
  /** Full slóð myndar fyrir deilingu (og:image); render() setur sjálfgefna mynd ef engin er */
  image?: string;
  /** Full slóð síðunnar (og:url) */
  url?: string;
  lang?: string;
  children?: Child;
}> = ({ title, chrome, path, description, image, url, lang, children }) => {
  const fullTitle = title === 'Forsíða' ? 'Héraðssambandið Skarphéðinn – HSK' : `${title} – HSK`;
  // Stakar færslur (frétt, viðburður …) merkja sinn hluta í valmyndinni
  const SECTION: Record<string, string> = { frett: 'frettir', album: 'frettir', vidburdur: 'mot', urslit: 'mot', felag: 'adildarfelog' };
  const sec = SECTION[path.split('/')[1]];
  const active = (p: string) => path === '/' + p || path.startsWith('/' + p + '/') || sec === p;
  return (
    <html lang={lang ?? 'is'}>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="theme-color" content="#ffffff" />
        <title>{fullTitle}</title>
        {description && <meta name="description" content={description} />}
        {/* Deiling á Facebook, Messenger o.fl.: alltaf mynd með fullri slóð */}
        <meta property="og:type" content={path === '/' ? 'website' : 'article'} />
        <meta property="og:site_name" content="Héraðssambandið Skarphéðinn – HSK" />
        <meta property="og:locale" content="is_IS" />
        <meta property="og:title" content={fullTitle} />
        {description && <meta property="og:description" content={description} />}
        {url && <meta property="og:url" content={url} />}
        {url && <link rel="canonical" href={url} />}
        {image && <meta property="og:image" content={image} />}
        {image?.endsWith('/img/deila.jpg') && <><meta property="og:image:width" content="1200" /><meta property="og:image:height" content="630" /></>}
        <meta property="og:image:alt" content={title === 'Forsíða' ? 'Héraðssambandið Skarphéðinn' : title} />
        <meta name="twitter:card" content="summary_large_image" />
        {image && <meta name="twitter:image" content={image} />}
        <link rel="icon" href="/img/hsk-merki.svg" type="image/svg+xml" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wght@600;700;800&family=Source+Sans+3:ital,wght@0,400;0,600;0,700;1,400&display=swap" />
        <link rel="stylesheet" href={asset('/css/site.css')} />
        <link rel="stylesheet" href={asset('/css/tables.css')} />
        <link rel="alternate" type="application/rss+xml" title="Fréttir HSK" href="/rss.xml" />
      </head>
      <body>
        <a class="skip" href="#efni">Fara í efni</a>
        <header class="site-header">
          <div class="wrap header-inner">
            <a class="brand" href="/">
              <img src="/img/hsk-merki.svg" alt="" width="40" height="68" />
              <span>Héraðssambandið<br />Skarphéðinn<small>Stofnað 1910</small></span>
            </a>
            <button class="menu-toggle" type="button" aria-expanded="false" aria-controls="valmynd" aria-label="Opna valmynd">
              <Icon name="menu" class="i-open" /><Icon name="close" class="i-close" /><span>Valmynd</span>
            </button>
            <nav id="valmynd" class="main-nav" aria-label="Aðalvalmynd">
              <ul>
                {chrome.menu.map((m) => (
                  <li class={m.children.length ? 'has-sub' : ''}>
                    <a href={'/' + m.path} class={active(m.path) ? 'on' : ''} aria-current={path === '/' + m.path ? 'page' : undefined}><Icon name={railIcon(m.path)} class="nav-icon" /><span>{m.title}</span></a>
                    {m.children.length > 0 && (
                      <>
                        <button type="button" class="sub-toggle" aria-expanded="false" aria-label={`Undirsíður: ${m.title}`}><Icon name="chevronDown" /></button>
                        <ul class="sub">
                          {m.children.map((s) => <li><a href={'/' + s.path} class={path === '/' + s.path ? 'on' : ''}>{s.title}</a></li>)}
                        </ul>
                      </>
                    )}
                  </li>
                ))}
                <li class="search-li">
                  <form action="/leit" method="get" class="nav-search" role="search">
                    <label class="sr" for="leit-q">Leita</label>
                    <input class="filter-input" id="leit-q" name="q" type="search" placeholder="Leita" />
                    <button type="submit" class="search-go" aria-label="Leita" title="Leita"><Icon name="search" /></button>
                  </form>
                </li>
              </ul>
            </nav>
          </div>
        </header>
        {chrome.notice && (
          <div class="notice"><div class="wrap">{raw(chrome.notice)}</div></div>
        )}
        <main id="efni">{children}</main>
        <footer class="site-footer">
          {chrome.sponsors.length > 0 && (
            <section class="sponsors" aria-label="Styrktar- og samstarfsaðilar">
              <div class="wrap">
                {([['styrktaradili', 'Styrktaraðilar', 'sponsors-main'], ['samstarfsadili', 'Samstarfsaðilar', 'sponsors-partners']] as const).map(([tier, label, cls]) => {
                  const list = chrome.sponsors.filter((s) => (s.tier === 'samstarfsadili') === (tier === 'samstarfsadili'));
                  return list.length > 0 && (
                    <div class={'sponsor-group ' + cls}>
                      <h2 class="eyebrow">{label}</h2>
                      <ul>
                        {list.map((s) => (
                          <li>
                            <a href={s.url || '/styrktaradilar'} rel="noopener" target={s.url ? '_blank' : undefined} title={s.name}>
                              {s.logo ? <img src={s.logo} alt={s.name} loading="lazy" /> : <span>{s.name}</span>}
                            </a>
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
          {chrome.social.length > 0 && (
            <section class="social-band" aria-label="Samfélagsmiðlar">
              <div class="wrap">
                <h2 class="social-title">Fylgstu með HSK á samfélagsmiðlum</h2>
                <ul>
                  {chrome.social.map((s) => (
                    <li><a href={s.url} rel="noopener" target="_blank"><Icon name={s.icon} />{s.name}</a></li>
                  ))}
                </ul>
              </div>
            </section>
          )}
          <div class="footer-main">
            <div class="wrap footer-grid">
              <div class="footer-brand">
                <a href="/" class="footer-logo">
                  <span class="footer-badge"><img src="/img/hsk-merki.svg" alt="" width="40" height="40" /></span>
                  <span>Héraðssambandið<br />Skarphéðinn</span>
                </a>
                <p class="footer-address"><Icon name="pin" />{chrome.contact.address}</p>
              </div>
              <div>
                <h2 class="footer-h">Hafðu samband</h2>
                <ul class="footer-list">
                  {chrome.contact.phone && <li><Icon name="phone" />{phoneList(chrome.contact.phone).map((p) => <a href={'tel:' + p.tel}>{p.text}</a>)}</li>}
                  {chrome.contact.email && <li><Icon name="mail" /><a href={'mailto:' + chrome.contact.email}>{chrome.contact.email}</a></li>}
                </ul>
              </div>
              <nav aria-label="Flýtileiðir">
                <h2 class="footer-h">Flýtileiðir</h2>
                <ul class="footer-list footer-links">
                  {chrome.menu.map((m) => <li><a href={'/' + m.path}>{m.title}</a></li>)}
                </ul>
              </nav>
            </div>
            <div class="wrap">
              <div class="footer-bottom">
                <span>© {new Date().getUTCFullYear()} Héraðssambandið Skarphéðinn</span>
                <span class="footer-meta"><a href="/en">English</a><a href="/rss.xml">RSS</a><a href="/stjorn">Innskráning</a></span>
              </div>
              <p class="footer-credit">Vefur hannaður af <a href="https://hotsprings.is" rel="noopener">HotSprings</a></p>
            </div>
          </div>
        </footer>
        <script src={asset('/js/lightbox.js')} defer></script>
        <script src={asset('/js/site.js')} defer></script>
        <script src={asset('/js/tables.js')} defer></script>
        <script src={asset('/js/vistun.js')} data-vistun="public" defer></script>
      </body>
    </html>
  );
};

// Brauðmolar eru ekki sýndir: aðalvalmyndin og fliparöðin sýna hvar maður er
/** kicker: tegund síðunnar fyrir ofan heitið (Mót, Viðburður, Frétt …); mót fá gula merkið eins og í listum */
export const PageHead: FC<{ title: string; crumbs?: { title: string; path: string }[]; lead?: string; kicker?: string; kickerMot?: boolean }> = ({ title, lead, kicker, kickerMot }) => (
  <div class="page-head">
    <div class="wrap">
      {kicker && <p class={'kind-tag page-kicker' + (kickerMot ? ' mot' : '')}>{kicker}</p>}
      <h1>{title}</h1>
      {lead && <p class="lead">{lead}</p>}
    </div>
  </div>
);

export const SectionTabs: FC<{ title: string; path: string; tabs: { title: string; path: string }[]; overview?: string }> = ({ title, path, tabs, overview }) => tabs.length ? (
  <nav class="section-tabs" aria-label={title}>
    <div class="wrap">
      <ul>{overview && <li><a href={overview} class={path === overview ? 'on' : ''} aria-current={path === overview ? 'page' : undefined}>{title}</a></li>}{tabs.map((tab) => {
        const current = path === tab.path;
        const active = current || path.startsWith(tab.path + '/');
        return <li><a href={tab.path} class={active ? 'on' : ''} aria-current={current ? 'page' : active ? 'location' : undefined}>{tab.title}</a></li>;
      })}</ul>
    </div>
  </nav>
) : null;

export type NewsRow = { slug: string; title: string; excerpt: string; body: string; image: string; published_at: string; kind: string; author: string };

export const NewsCard: FC<{ n: NewsRow; big?: boolean }> = ({ n, big }) => (
  <article class={big ? 'news-card big' : 'news-card'}>
    <a href={'/frett/' + n.slug}>
      <div class="thumb">{n.image ? <img src={sized(n.image, big ? 960 : 640)} srcset={srcset(n.image, [320, 480, 640, 960, 1280])} sizes={big ? '(max-width: 720px) 100vw, 60vw' : '(max-width: 720px) 100vw, 400px'} alt="" loading="lazy" /> : <img class="ph" src="/img/hsk-merki.svg" alt="" />}</div>
      <div class="txt">
        <time datetime={n.published_at}>{dateLong(n.published_at)}{n.kind === 'adsend' && <span class="card-kind"> · Aðsend grein</span>}{n.kind === 'adsend' && n.author && <span class="card-kind"> · {n.author}</span>}</time>
        <h3>{n.title}</h3>
        {big && <p>{n.excerpt || plainText(n.body, 180)}</p>}
      </div>
    </a>
  </article>
);

export type EventRow = { id: number; kind: string; title: string; starts_at: string; ends_at: string | null; location: string; sport: string; image: string };

/** Dagsetningarreitur: sama útlit fyrir mót, viðburði og úrslit alls staðar á vefnum */
export const DateBox: FC<{ d: string }> = ({ d }) => (
  <time class="datebox" datetime={d.slice(0, 10)}><b>{dayNum(d)}</b>{monthShort(d)}</time>
);

/** Klasi merkimiða fyrir íþróttagrein: hver grein hefur sinn lit (sp-<slóð> í site.css) */
export const sportTagClass = (sport: string) => 'kind-tag' + (sport ? ' sp-' + slugify(sport) : '');

// Úrslit eru af mótum og fá því bláan dagsetningarreit eins og mót
export const EventItem: FC<{ e: EventRow }> = ({ e }) => (
  <li class={'event-item' + (e.kind === 'mot' ? ' is-mot' : '')}>
    <a href={'/vidburdur/' + e.id}>
      <DateBox d={e.starts_at} />
      <span class="ev-txt">
        {/* Íþróttagrein í lit eins og á forsíðu; mót þekkjast á bláa dagsetningarreitnum */}
        <span class={sportTagClass(e.sport)}>{e.sport || (e.kind === 'mot' ? 'Mót' : 'Viðburður')}</span>
        <strong>{e.title}</strong>
        <small>{[e.location, timeOf(e.starts_at)].filter(Boolean).join(' · ')}</small>
      </span>
    </a>
  </li>
);

export const ResultItem: FC<{ r: { id: number; title: string; date: string; sport: string } }> = ({ r }) => (
  <li class="event-item is-mot">
    <a href={'/urslit/' + r.id}>
      <DateBox d={r.date} />
      <span class="ev-txt">
        {r.sport && <span class={sportTagClass(r.sport)}>{r.sport}</span>}
        <strong>{r.title}</strong>
      </span>
    </a>
  </li>
);

export const Pager: FC<{ page: number; hasNext: boolean; base: string }> = ({ page, hasNext, base }) => {
  if (page <= 1 && !hasNext) return null;
  const sep = base.includes('?') ? '&' : '?';
  return (
    <nav class="pager" aria-label="Síður">
      {page > 1 ? <a href={`${base}${sep}s=${page - 1}`}><Icon name="chevronLeft" />Nýrra</a> : <span></span>}
      <span>Síða {page}</span>
      {hasNext ? <a href={`${base}${sep}s=${page + 1}`}>Eldra<Icon name="chevronRight" /></a> : <span></span>}
    </nav>
  );
};

/** Símanúmer á einu formi: 7 stafa íslensk númer „482 1189“, +354 framan við haldið. Fleiri númer aðskilin með „/“ eða „,“. */
export function phoneList(raw: string | null | undefined): { text: string; tel: string }[] {
  return String(raw ?? '').split(/\s*[\/,;]\s*|\s+(?:og|eða)\s+/).map((p) => p.trim()).filter(Boolean).map((p) => {
    const d = p.replace(/[^\d+]/g, '');
    const local = d.replace(/^(\+|00)354/, '');
    if (/^\d{7}$/.test(local)) return { text: (d.length > 7 ? '+354 ' : '') + local.slice(0, 3) + ' ' + local.slice(3), tel: '+354' + local };
    return { text: p, tel: d };
  });
}

/** Sími og netfang: alltaf tengill (tel:/mailto:), blár og feitletraður, með tákni nema `plain` (þegar fyrirsögn „Sími“ stendur við) */
export const Phone: FC<{ value: string | null | undefined; plain?: boolean; class?: string }> = ({ value, plain, class: cls }) => (
  <>{phoneList(value).map((p) => <a class={'contact-link' + (cls ? ' ' + cls : '')} href={'tel:' + p.tel}>{!plain && <Icon name="phone" />}{p.text}</a>)}</>
);
export const Email: FC<{ value: string | null | undefined; plain?: boolean; class?: string }> = ({ value, plain, class: cls }) => {
  const e = String(value ?? '').trim();
  return e ? <a class={'contact-link' + (cls ? ' ' + cls : '')} href={'mailto:' + e}>{!plain && <Icon name="mail" />}{e}</a> : null;
};

// Myndir í efni af gamla vefnum vantar stundum alt; tómt alt segir skjálesurum að myndin sé skraut og sleppa henni
const withAlt = (html: string) => html.replace(/<img\b(?![^>]*\balt=)/gi, '<img alt=""');
// Myndir í texta fá srcset og merki fyrir myndatexta (src/media.ts)
export const Prose: FC<{ html: string }> = ({ html }) => <div class="prose">{raw(responsiveImgs(withAlt(html)))}</div>;
