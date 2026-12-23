"""Decides whether a website folder may go live. Runs twice: before anything leaves the private repository (--sender), then again in the public one.
guard.py <site folder> [--sender <private repo> [<folder sent last time>]]     Exit 1 = refused, nothing is published."""
import datetime, fnmatch, hashlib, json, os, re, subprocess, sys, tempfile

here = os.path.dirname(os.path.abspath(__file__))
new = os.path.abspath(sys.argv[1])
bad = []

# The only paths that may ever be public. Anything else is refused.
ALLOWED = ['.nojekyll', 'README.md', 'index.html', 'privacy.html', 'robots.txt', 'sitemap.xml', 'style.css', 'google7a630a12f053cc70.html',
           'assets/*.png', 'assets/*.jpg', 'assets/*.svg', 'notes/*.html', 'almost-airtight/index.html', 'almost-airtight/share.png',
           'qr-print-check/index.html', 'qr-print-check/engine.mjs', 'qr-print-check/links.mjs', 'qr-print-check/sample-flyer.pdf',
           'qr-print-check/vendor/*']
REQUIRED = ['index.html', 'privacy.html', 'robots.txt', 'sitemap.xml', 'style.css', 'google7a630a12f053cc70.html',
            'almost-airtight/index.html', 'qr-print-check/index.html']
VENDOR = '0a6b17f89819892ee5bc73d0ce248917ac7c9b72686b3f44e45f55581ff0e687'  # fingerprint of the third-party files, which never change
PRIVATE = {
    'email address': r'[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\b',
    'path on a private computer': r'/Users/|/home/user|/root/',
    'key or token': r'-----BEGIN|gh[pousr]_\w{20}|github_pat_|\bsk-[\w-]{16}|AIza[\w-]{20}|ya29\.|xox[abp]-|\b\d{8,10}:AA[\w-]{20}|client_secret|refresh_token',
    'private file name or session id': r'\b(?:HANDOFF|SECURITY|MEMORY|KILL-LINES|SOUL|AUTONOMY|RUN-SHEET|PROJECTS)\.md\b|\b(?:cse|trig|session)_01\w{10}',
}


def files(d):
    out = {}
    for p, ds, fs in os.walk(d):
        if p == d and '.git' in ds:
            ds.remove('.git')
        for f in fs + [x for x in ds if os.path.islink(os.path.join(p, x))]:
            q = os.path.join(p, f)
            out[os.path.relpath(q, d)] = q
    return out


def allowed(f):
    return any(fnmatch.fnmatchcase(f, a) and (a.endswith('vendor/*') or f.count('/') == a.count('/')) for a in ALLOWED)


F = files(new)
vend = hashlib.sha256()
for f in sorted(F):
    if os.path.islink(F[f]):
        bad.append('link, not a real file: ' + f)
        continue
    if not allowed(f):
        bad.append('not on the public list: ' + f)
        continue
    b = open(F[f], 'rb').read()
    if '/vendor/' in f:
        vend.update(f.encode() + b'\0' + hashlib.sha256(b).digest())
        continue
    if f.rsplit('.', 1)[-1] in ('png', 'jpg', 'pdf'):
        continue
    for what, rx in PRIVATE.items():
        if any(m[0] != 'deepspacenova@gmail.com' for m in re.finditer(rx, b.decode('utf-8', 'replace'))):
            bad.append(what + ' in ' + f)
bad += ['missing: ' + r for r in REQUIRED if r not in F]
if '--print-vendor' in sys.argv:
    print(vend.hexdigest())
    sys.exit()
if vend.hexdigest() != VENDOR:
    bad.append('third-party files changed')
if os.path.lexists(os.path.join(here, 'STOP')):
    bad.append('STOP is set in the website repository')

if '--sender' in sys.argv:
    a = sys.argv[sys.argv.index('--sender') + 1:]
    root, old = a[0], files(a[1]) if len(a) > 1 else {}
    if os.path.lexists(os.path.join(root, 'STOP')):
        bad.append('STOP is set in the private repository')
    now = datetime.datetime.now(datetime.timezone.utc)
    logged = []
    for l in open(os.path.join(root, 'state/actions.jsonl')):
        r = json.loads(l) if l.strip() else {}
        if r.get('phase') == 'intent' and r.get('type') == 'site_publish':
            if abs((now - datetime.datetime.fromisoformat(r['at'].replace('Z', '+00:00'))).total_seconds()) < 7200:
                logged.append(r['summary'])
    if not logged:
        bad.append('no site_publish entry in the action ledger in the last 2 hours')
    if old:
        bad += ['new file not named in the ledger entry: ' + f for f in sorted(set(F) - set(old)) if not any(f in s for s in logged)]

if 'almost-airtight/index.html' in F:
    page = open(F['almost-airtight/index.html'], encoding='utf-8').read()
    i, cases = page.find('[{"'), None
    while i >= 0 and cases is None:
        try:
            v = json.JSONDecoder().raw_decode(page[i:])[0]
            if v and 'guests' in v[0]:
                cases = v
        except ValueError:
            pass
        i = page.find('[{"', i + 1)
    check = next((c for c in (os.path.join(here, 'check.py'), os.path.join(here, '../../outputs/almost-airtight/check.py')) if os.path.exists(c)), None)
    if not cases or not check:
        bad.append('puzzle cases or their checker not found')
    else:
        with tempfile.NamedTemporaryFile('w', suffix='.json', delete=False) as t:
            json.dump(cases, t)
        r = subprocess.run([sys.executable, check, t.name], capture_output=True, text=True)
        m = re.search(r'(\d+) of (\d+) cases pass', r.stdout)
        if r.returncode or not m or m[1] != m[2]:
            bad.append('puzzle checks failed')

print('REFUSED:\n- ' + '\n- '.join(bad[:20]) if bad else 'OK to publish (%d files)' % len(F))
sys.exit(bool(bad))
