// Hvar skrá er notuð á vefnum: skrá sem er í notkun er ekki eytt eða færð svo myndir og tenglar brotni ekki
import { all } from './lib';

const MEDIA_USES: [string, string, string, string[]][] = [
  ['Síða', 'pages', 'title', ['body']],
  ['Frétt', 'news', 'title', ['body', 'image']],
  ['Mót/viðburður', 'events', 'title', ['description', 'image', 'attachment']],
  ['Úrslit', 'results', 'title', ['body', 'attachment']],
  ['Metaskrá', 'records', 'title', ['body', 'file']],
  ['Aðildarfélag', 'clubs', 'name', ['logo', 'description']],
  ['Stjórn/nefnd', 'committees', 'name', ['body']],
  ['Skjal', 'documents', 'title', ['body', 'file']],
  ['Styrktaraðili', 'sponsors', 'name', ['logo']],
  ['Auglýsing', 'ads', 'title', ['image']],
  ['Fjöldapóstur', 'campaigns', 'subject', ['header_image', 'body_html', 'content_json']],
  ['Myndasafn', 'albums', 'title', ['description', 'cover']],
  ['Héraðsþing', 'assembly_docs', 'title', ['file']],
  ['Stilling', 'settings', 'key', ['value']],
];

export async function mediaUses(db: D1Database, key: string): Promise<string[]> {
  const url = '/media/' + key;
  const out: string[] = [];
  for (const [label, table, name, cols] of MEDIA_USES) {
    const hits = await all<{ n: string }>(db, `SELECT ${name} AS n FROM ${table} WHERE ${cols.map((col) => `instr(${col}, ?) > 0`).join(' OR ')} LIMIT 3`, ...cols.map(() => url));
    for (const h of hits) out.push(`${label} „${h.n}“`);
  }
  const photos = await all<{ n: string }>(db, 'SELECT a.title AS n FROM photos p JOIN albums a ON a.id = p.album_id WHERE instr(p.src, ?) > 0 LIMIT 3', url);
  for (const h of photos) out.push(`Myndasafn „${h.n}“`);
  return out;
}
