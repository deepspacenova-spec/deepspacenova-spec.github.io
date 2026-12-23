"""Independent check. Reads only the English a player sees, in another language, with its own logic. Shares no code with gen.mjs."""
import json,re,sys
from itertools import permutations
cases=json.load(open(sys.argv[1])); bad=0
def meaning(text,names,n):
    t=text.strip().rstrip('.'); low=t.lower()
    ents=sorted((low.index(x.lower()),x) for x in names if re.search(r'\b'+re.escape(x.lower())+r'\b',low)); e=[x for _,x in ents]
    nums=[int(x) for x in re.findall(r'\d+',t)]
    if 'exactly one room between' in low: a,b=e; return lambda r:abs(r[a]-r[b])==2
    if 'somewhere to the left of' in low: a,b=e; return lambda r:r[a]<r[b]
    if 'in the room just left of' in low: a,b=e; return lambda r:r[b]-r[a]==1
    if 'right next door to' in low: a,b=e; return lambda r:r[a]-r[b] in(1,-1)
    if 'one of the two end rooms' in low: a,=e; return lambda r:r[a] in(1,n)
    if 'not in an end room' in low: a,=e; return lambda r:1<r[a]<n
    if 'did not have' in low: a,b=e; return lambda r:r[a]!=r[b]
    if ' had ' in low: a,b=e; return lambda r:r[a]==r[b]
    if 'was not in room' in low: a,=e; k,=nums; return lambda r:r[a]!=k
    if ' or room' in low: a,=e; return lambda r:r[a] in nums
    if 'was in room' in low: a,=e; k,=nums; return lambda r:r[a]==k
    raise ValueError(text)
for c in cases:
    n=c['n'];names=c['guests']+c['items'];err=[]
    if len(set(names))!=2*n: err.append('duplicate names')
    W=[dict(zip(c['guests'],p))|dict(zip(c['items'],q)) if sys.version_info>=(3,9) else {**dict(zip(c['guests'],p)),**dict(zip(c['items'],q))}
       for p in permutations(range(1,n+1)) for q in permutations(range(1,n+1))]
    F=[meaning(x,names,n) for x in c['facts']];S=[meaning(s['text'],names,n) for s in c['steps']]
    sol=[w for w in W if all(f(w) for f in F)]
    if len(sol)!=1: err.append(f'{len(sol)} solutions');print(c['id'],err);bad+=1;continue
    sol=sol[0]; who=[g for g in c['guests'] if sol[g]==sol[c['tool']]]
    if who!=[c['culprit']]: err.append('culprit')
    if c['accused']==c['culprit']: err.append('accused is guilty')
    get=lambda r:F[int(r[1:])-1] if r[0]=='F' else S[int(r[1:])-1]
    broken=[]
    for i,s in enumerate(c['steps']):
        if any(r[0]=='S' and int(r[1:])>i for r in s['cites']): err.append('cites later step')
        m=[w for w in W if all(get(r)(w) for r in s['cites'])]
        if not m: err.append(f'step {i+1} cites contradictory things')
        if not all(S[i](w) for w in m): broken.append(i+1)
    if broken!=[c['wrong']]: err.append(f'broken steps {broken}, expected {c["wrong"]}')
    k=c['wrong']-1
    if S[k](sol): err.append('wrong step is true')
    rooms=sorted({w[c['who']] for w in W if all(get(r)(w) for r in c['steps'][k]['cites'])})
    if rooms!=c['rooms']: err.append('explanation rooms')
    if not all(S[i](sol) for i in range(k)): err.append('false step before the wrong one')
    m=[w for w in W if all(get(r)(w) for r in c['finals'])]
    if not m or not all(w[c['accused']]==w[c['tool']] for w in m): err.append('accusation does not follow')
    for i in range(n):
        if sol[c['solution']['guests'][i]]!=i+1 or sol[c['solution']['items'][i]]!=i+1: err.append('shown solution')
    if err: bad+=1;print(c['id'],err)
print(f'{len(cases)-bad} of {len(cases)} cases pass');sys.exit(bad>0)
