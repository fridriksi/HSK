"""
Sækir myndir og skjöl af gamla hsk.is (sjá .migration/media.tsv) og setur þau í R2 nýja vefsins.

  python3 scripts/migrate/media.py --local     # R2 í staðbundinni þróun (wrangler dev)
  python3 scripts/migrate/media.py --remote    # R2 prufuvefsins (þarf CLOUDFLARE_API_TOKEN)

Skrár eru settar beint í R2-fötuna með `wrangler r2 object put`.

Skrár eru geymdar í .migration/media/ svo ekki þarf að sækja þær aftur.
Skrár sem tókst ekki að sækja eru skráðar í .migration/media-missing.txt.
"""
import concurrent.futures as cf
import subprocess
import mimetypes
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

MODE = '--remote' if '--remote' in sys.argv[1:] else '--local'
BUCKET = 'hsk-media'
DIR = '.migration/media'
DONE_LOG = f'.migration/media-uploaded-{MODE.lstrip("-")}.txt'
UA = 'Mozilla/5.0 (HSK vefflutningur)'


def fix_url(url: str) -> str:
    """Gamli vefurinn vísar í skrár með bilum og íslenskum stöfum; þær þarf að kóða. http verður https."""
    u = urllib.parse.urlsplit(url.replace('http://', 'https://', 1))
    path = urllib.parse.quote(urllib.parse.unquote(u.path), safe='/')
    return urllib.parse.urlunsplit((u.scheme, u.netloc, path, u.query, ''))


def download(url: str, path: str) -> bool:
    if os.path.exists(path) and os.path.getsize(path) > 0:
        return True
    if url.startswith('inline:'):
        return False
    url = fix_url(url)
    for i in range(3):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': UA})
            with urllib.request.urlopen(req, timeout=90) as r:
                data = r.read()
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, 'wb') as f:
                f.write(data)
            return True
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return False
        except Exception:
            pass
        time.sleep(2 * (i + 1))
    return False


def upload(key: str, path: str) -> bool:
    ctype = mimetypes.guess_type(path)[0] or 'application/octet-stream'
    cmd = ['npx', 'wrangler', 'r2', 'object', 'put', f'{BUCKET}/{key}', '--file', path, '--content-type', ctype, MODE]
    for i in range(3):
        if subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0:
            return True
        time.sleep(2 * (i + 1))
    return False


def main():
    rows = [l.rstrip('\n').split('\t') for l in open('.migration/media.tsv', encoding='utf-8') if '\t' in l]
    done = set(open(DONE_LOG).read().split()) if os.path.exists(DONE_LOG) else set()
    # Nýjustu skrárnar (neðst í listanum) fyrst svo forsíðan fyllist strax
    todo = [(u, k) for u, k in reversed(rows) if k not in done]
    # Valfrjálst: PRIORITY=skrá með lyklum (einn í línu) sem eru sendir fyrst/eingöngu
    if os.environ.get('ONLY_MISSING'):  # reyna aftur aðeins við skrár sem tókst ekki að sækja síðast
        want = set(open('.migration/media-missing.txt').read().split())
        todo = [t for t in todo if t[1] in want]
    if os.environ.get('PRIORITY'):
        want = set(open(os.environ['PRIORITY']).read().split())
        todo = [t for t in todo if t[1] in want]
    print(f'{len(rows)} skrár, {len(todo)} eftir', flush=True)
    missing = []
    log = open(DONE_LOG, 'a')

    def work(item):
        url, key = item
        path = os.path.join(DIR, key)
        if not download(url, path):
            return key, 'missing'
        return key, 'ok' if upload(key, path) else 'fail'

    n = 0
    with cf.ThreadPoolExecutor(6) as ex:
        for key, status in ex.map(work, todo):
            n += 1
            if status == 'ok':
                log.write(key + '\n')
            elif status == 'missing':
                missing.append(key)
            if n % 200 == 0:
                print(f'  {n}/{len(todo)}', flush=True)
                log.flush()
    log.close()
    with open('.migration/media-missing.txt', 'w') as f:
        f.write('\n'.join(missing))
    print(f'Lokið. Vantar á gamla vefnum: {len(missing)}')


if __name__ == '__main__':
    main()
