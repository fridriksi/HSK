/**
 * Myndir í réttri stærð á Cloudflare Workers (R2 + Images binding).
 *
 * <MEDIA_PREFIX><lykill>?w=640 skilar WebP-útgáfu í þeirri breidd. Hún er búin til einu sinni með Images
 * og geymd í R2 undir _v/, svo næsta beiðni kostar ekkert. Aðeins breiddirnar í IMG_WIDTHS eru leyfðar,
 * annars væri hægt að búa til ótal útgáfur. Ef Images vantar eða mistekst er frumskráin send.
 *
 * wrangler: "images": { "binding": "IMAGES" } og R2-fatan MEDIA. Skrár undir private/ eru aldrei bornar fram
 * (sjá /media/* í routes/public.tsx).
 */
export const MEDIA_PREFIX = '/media/';
export const IMG_WIDTHS = [320, 480, 640, 960, 1280, 1920] as const;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const RESIZABLE = new RegExp(`^${esc(MEDIA_PREFIX)}(?!_v\\/).+\\.(jpe?g|png|webp|avif)$`, 'i');

/** Slóð á mynd í tiltekinni breidd; aðrar slóðir (svg, gif, utanaðkomandi) óbreyttar */
export function sized(src: string | null | undefined, w: number): string {
  if (!src) return '';
  return RESIZABLE.test(src) ? `${src}?w=${w}` : src;
}
/** srcset fyrir <img>, t.d. srcset(frett.mynd, [320, 640, 960]); undefined ef ekki er hægt að minnka */
export function srcset(src: string | null | undefined, widths: readonly number[] = IMG_WIDTHS): string | undefined {
  if (!src || !RESIZABLE.test(src)) return undefined;
  return widths.map((w) => `${src}?w=${w} ${w}w`).join(', ');
}
/** Lykill minni útgáfu í R2 */
export const variantKey = (key: string, w: number) => `_v/w${w}/${key}.webp`;
/** Eyðir minni útgáfum myndar. Kalla á þegar frumskránni er eytt eða henni skipt út. */
export async function deleteVariants(bucket: R2Bucket, key: string) {
  await bucket.delete(IMG_WIDTHS.map((w) => variantKey(key, w))).catch(() => {});
}

/**
 * Bætir srcset/sizes við allar <img> í HTML úr ritli (fréttir, síður) sem vísa á eigin myndir.
 * Myndir inni í .gallery fá minni sizes. width="…" á mynd (minni en 700) er virt.
 */
export function responsiveImgs(html: string): string {
  let inGallery = 0;
  return html.replace(/<div\b[^>]*class="[^"]*\bgallery\b[^"]*"[^>]*>|<\/div>|<img\b[^>]*>/gi, (tag) => {
    if (/^<div/i.test(tag)) { inGallery++; return tag; }
    if (/^<\/div/i.test(tag)) { if (inGallery) inGallery--; return tag; }
    // Eigin myndir utan myndasafna fá merki svo myndatexti birtist undir þeim (sjá withCaptions)
    if (!inGallery && tag.includes(`src="${MEDIA_PREFIX}`) && !/\bdata-cap\b/i.test(tag)) tag = tag.replace(/<img\b/i, '<img data-cap=""');
    if (/\bsrcset=/i.test(tag)) return tag;
    const set = srcset(tag.match(/\bsrc="([^"]+)"/i)?.[1]);
    if (!set) return tag;
    const w = Number(tag.match(/\bwidth="(\d+)"/i)?.[1]) || 0;
    const sizes = inGallery ? '(max-width: 720px) 50vw, 240px' : w && w < 700 ? `(max-width: ${w}px) 100vw, ${w}px` : '(max-width: 900px) 100vw, 900px';
    return tag.replace(/<img\b/i, `<img srcset="${set}" sizes="${sizes}"`);
  });
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);

/**
 * Myndatexti: birtist undir myndum merktum data-cap="" (responsiveImgs merkir myndir í texta; merktu aðalmyndir sjálf).
 * Kalla einu sinni á tilbúið HTML síðunnar áður en það er sent. Ein fyrirspurn fyrir alla síðuna.
 * Tóm alt-lýsing (eða skráarheiti) fær myndatextann, svo skjálesarar sýna hann líka.
 * getCaptions(lyklar) skilar Map lykill → texti, t.d. úr töflu: SELECT key, caption FROM media WHERE caption <> '' AND key IN (…)
 */
export async function withCaptions(html: string, getCaptions: (keys: string[]) => Promise<Map<string, string>>): Promise<string> {
  const re = /<img\b[^>]*\bdata-cap=""[^>]*>/gi;
  const tags = html.match(re);
  if (!tags) return html;
  const keyRe = new RegExp(`\\bsrc="${esc(MEDIA_PREFIX)}([^"?]+)`, 'i');
  const keyOf = (t: string) => { try { return decodeURIComponent(t.match(keyRe)?.[1] ?? ''); } catch { return ''; } };
  const keys = [...new Set(tags.map(keyOf).filter(Boolean))].slice(0, 90); // innan marka D1 á fjölda breyta
  const caps = keys.length ? await getCaptions(keys) : new Map<string, string>();
  return html.replace(re, (tag) => {
    const t = tag.replace(/\s*data-cap=""/i, '');
    const cap = caps.get(keyOf(tag));
    if (!cap) return t;
    const e = escapeHtml(cap);
    // Tóm alt-lýsing, eða skráarheiti sem alt (algengt í efni af gamla vefnum), víkur fyrir myndatextanum
    const withAlt = /\balt=/i.test(t) ? t.replace(/\balt="(|[^"]*\.(?:jpe?g|png|gif|webp|avif))"/i, `alt="${e}"`) : t.replace(/<img\b/i, `<img alt="${e}"`);
    return `<span class="img-cap">${withAlt}<span class="img-cap-text">${e}</span></span>`;
  });
}

type ImagesLike = { input(s: ReadableStream): { transform(o: object): { output(o: object): Promise<{ response(): Response }> } } };

/**
 * Ber fram skrá úr R2 með minni útgáfum. Notkun í Hono:
 *   app.get(MEDIA_PREFIX + '*', (c) => serveMedia(c.req.raw, c.env.MEDIA, c.env.IMAGES));
 * Bættu við eigin aðgangsstýringu (t.d. loka á 'private/') á undan.
 */
export async function serveMedia(req: Request, bucket: R2Bucket, images?: ImagesLike): Promise<Response> {
  const url = new URL(req.url);
  const key = decodeURIComponent(url.pathname.slice(MEDIA_PREFIX.length));
  const w = Number(url.searchParams.get('w'));
  const immutable = 'public, max-age=31536000, immutable';
  if (w && (IMG_WIDTHS as readonly number[]).includes(w) && /\.(jpe?g|png|webp|avif)$/i.test(key) && !key.startsWith('_v/')) {
    const vk = variantKey(key, w);
    const vHeaders = (etag: string) => new Headers({ 'content-type': 'image/webp', etag, 'cache-control': immutable, 'x-content-type-options': 'nosniff' });
    const cached = await bucket.get(vk);
    if (cached) return new Response(cached.body, { headers: vHeaders(cached.httpEtag) });
    if (images) {
      const src = await bucket.get(key);
      if (!src) return new Response('Skrá fannst ekki', { status: 404 });
      try {
        const out = await images.input(src.body).transform({ width: w, fit: 'scale-down' }).output({ format: 'image/webp', quality: 82 });
        const bytes = await out.response().arrayBuffer();
        const put = await bucket.put(vk, bytes, { httpMetadata: { contentType: 'image/webp' } });
        return new Response(bytes, { headers: vHeaders(put?.httpEtag ?? '') });
      } catch (e) { console.error('Minni útgáfa myndar mistókst', key, e); }
    }
  }
  const obj = await bucket.get(key);
  if (!obj) return new Response('Skrá fannst ekki', { status: 404 });
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set('etag', obj.httpEtag);
  headers.set('cache-control', immutable);
  headers.set('x-content-type-options', 'nosniff');
  // Myndir (nema SVG), PDF og Office-skjöl geta ekki keyrt kóða og birtast óbreytt (Chrome sýnir ekki PDF með sandbox).
  // Allt annað (SVG, HTML, XML …) fær CSP sem bannar skriftur og HTML/XML er sótt sem skrá í stað þess að opnast.
  const ct = (headers.get('content-type') ?? '').toLowerCase();
  if (!/^(image\/(jpeg|png|gif|webp|avif)|application\/(pdf|msword|vnd\.))/.test(ct)) {
    headers.set('content-security-policy', "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox");
    if (!ct.startsWith('image/')) headers.set('content-disposition', 'attachment');
  }
  return new Response(obj.body, { headers });
}
