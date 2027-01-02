// Kennitölur einstaklinga: sannprófun, fæðingardagur, felling og dulkóðun.
// Kennitala er aldrei geymd læsileg: í gagnagrunni er hún dulkóðuð (AES-GCM) og við hlið hennar fingrafar
// (HMAC-SHA256) svo finna megi sama einstakling án þess að afkóða. Lykillinn (KT_KEY) er leyndarmál Workersins,
// utan gagnagrunnsins, svo afrit eða útflutningur úr gagnagrunni sýnir engar kennitölur.
// Notkun kennitölu: 13. gr. laga nr. 90/2018 (málefnalegur tilgangur og örugg persónugreining).

const WEIGHTS = [3, 2, 7, 6, 5, 4, 3, 2];

/** Kennitala einstaklings (10 tölustafir) eða null ef hún er ógild. Bandstrik og bil leyfð. */
export function parseKt(input: string): string | null {
  const kt = String(input ?? '').replace(/[\s-]/g, '');
  if (!/^\d{10}$/.test(kt)) return null;
  const d = kt.split('').map(Number);
  const sum = WEIGHTS.reduce((s, w, i) => s + w * d[i], 0);
  let check = 11 - (sum % 11);
  if (check === 11) check = 0;
  if (check === 10 || check !== d[8]) return null;
  if (!birthDate(kt)) return null; // m.a. kennitölur félaga (dagur + 40)
  return kt;
}

/** Fæðingardagur úr kennitölu, YYYY-MM-DD (null ef ekki gildur dagur einstaklings) */
export function birthDate(kt: string): string | null {
  const dd = Number(kt.slice(0, 2)), mm = Number(kt.slice(2, 4)), yy = Number(kt.slice(4, 6));
  const century = kt[9] === '9' ? 1900 : kt[9] === '0' ? 2000 : kt[9] === '8' ? 1800 : null;
  if (century == null || dd < 1 || dd > 31 || mm < 1 || mm > 12) return null;
  const y = century + yy;
  const date = new Date(Date.UTC(y, mm - 1, dd));
  if (date.getUTCMonth() !== mm - 1) return null;
  return `${y}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

/** Felld kennitala fyrir þá sem mega ekki sjá hana: 140514-**** */
export const maskKt = (kt: string) => `${kt.slice(0, 6)}-****`;
export const formatKt = (kt: string) => `${kt.slice(0, 6)}-${kt.slice(6)}`;
/** Fæðingardagur á íslensku sniði: 14.05.2014 */
export const dmy = (iso: string | null | undefined) => iso ? iso.split('-').reverse().join('.') : '';

// ---------- Dulkóðun ----------
const enc = new TextEncoder();
const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b)));
const unb64 = (s: string) => Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0));

type Keys = { aes: CryptoKey; hmac: CryptoKey };
const cache = new Map<string, Promise<Keys>>();

/** Tveir lyklar leiddir af KT_KEY með HKDF: einn til dulkóðunar, annar fyrir fingrafar */
function keys(secret: string): Promise<Keys> {
  let k = cache.get(secret);
  if (!k) {
    k = (async () => {
      const base = await crypto.subtle.importKey('raw', enc.encode(secret), 'HKDF', false, ['deriveKey']);
      const derive = (info: string, alg: Parameters<SubtleCrypto['deriveKey']>[2], use: ('encrypt' | 'decrypt' | 'sign')[]) => crypto.subtle.deriveKey(
        { name: 'HKDF', hash: 'SHA-256', salt: enc.encode('hsk-kennitala'), info: enc.encode(info) }, base, alg, false, use);
      return {
        aes: await derive('aes', { name: 'AES-GCM', length: 256 }, ['encrypt', 'decrypt']),
        hmac: await derive('hmac', { name: 'HMAC', hash: 'SHA-256', length: 256 }, ['sign']),
      };
    })();
    cache.set(secret, k);
  }
  return k;
}

export function ktEnabled(secret: string | undefined): secret is string {
  return !!secret && secret.length >= 32;
}

/** Fingrafar kennitölu: sama kennitala gefur alltaf sama gildi, en ekki er hægt að reikna kennitöluna til baka án lykils */
export async function ktHash(secret: string, kt: string): Promise<string> {
  const sig = await crypto.subtle.sign('HMAC', (await keys(secret)).hmac, enc.encode(kt));
  return [...new Uint8Array(sig)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export async function encryptKt(secret: string, kt: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, (await keys(secret)).aes, enc.encode(kt));
  return `${b64(iv)}.${b64(ct)}`;
}

export async function decryptKt(secret: string, stored: string): Promise<string | null> {
  const [iv, ct] = stored.split('.');
  if (!iv || !ct) return null;
  try {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, (await keys(secret)).aes, unb64(ct));
    return new TextDecoder().decode(pt);
  } catch {
    return null;
  }
}
