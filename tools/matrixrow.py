import sys,json,re
t=open(sys.argv[1],encoding='utf8').read(); j=[l for l in t.splitlines() if l.startswith('{')]
if not j: print('FAILED',sys.argv[1],t[-300:]); sys.exit()
d=json.loads(j[0]); sp=[int(x) for x in d['speed'].split()]; out='' if max(sp[-4:])>8 or any(b>12 for b in sp[8:]) else 'STUCK'
s=[l for l in t.splitlines() if l.startswith('slow')]
print(f"house {d['k']} v{d['v']} x{d['x']:>2} {out:5} min {min(sp[2:]) if not out else sp[-1]:2} lost {d['lost'].split()[-1]:>4} avg {d['msAvg']:5} worst {d['msWorst']:6} actors {d['actors']:4}", ' | '.join(s[:2]))
