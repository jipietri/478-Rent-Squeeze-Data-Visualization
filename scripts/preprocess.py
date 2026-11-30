"""Join ZORI (Zillow) + ACS + Gazetteer on CBSA; output data/processed/metros.json"""
import csv, json, re, sys, statistics as st
R='/home/claude/data/raw/'; P='/home/claude/data/processed/'
# Gazetteer: CBSA code, name, centroid (metro areas only)
gaz={}
for r in csv.DictReader(open(R+'2024_Gaz_cbsa_national.txt',encoding='latin-1'),delimiter='\t'):
    r={k.strip():v.strip() for k,v in r.items()}
    if r['CBSA_TYPE']=='1': gaz[r['GEOID']]=r
def key(name):
    name=re.sub(r' (Metro|Micro) Area$','',name)
    city,states=name.rsplit(', ',1)
    return (city.split('-')[0].split('/')[0].strip().lower(), states.split('-')[0])
gkey={key(g['NAME']):c for c,g in gaz.items()}
# ZORI monthly -> annual mean (require >= 6 months in year)
zori={}; unmatched=[]
rd=csv.reader(open(R+'zori_metro.csv')); h=next(rd)
for r in rd:
    if r[3]!='msa': continue
    k=(r[2].rsplit(', ',1)[0].split('-')[0].strip().lower(), r[2].rsplit(', ',1)[1])
    c=gkey.get(k)
    if not c: unmatched.append(r[2]); continue
    by={}
    for col,v in zip(h[5:],r[5:]):
        if v: by.setdefault(int(col[:4]),[]).append(float(v))
    zori[c]={y:round(sum(v)/len(v),1) for y,v in by.items() if len(v)>=6}
    zori[c]['_rank']=int(r[1])
print('ZORI metros matched',len(zori),'unmatched',len(unmatched),unmatched[:15],file=sys.stderr)
acs={}
for r in csv.DictReader(open(P+'acs_cbsa.csv')):
    acs.setdefault(r['cbsa'],{})[int(r['year'])]=r
# 2023 OMB delineation recoded some CBSAs (e.g., Cleveland 17460->17410). Carry pre-2023 ACS rows
# forward to the 2024 code when the principal city + state match.
oldkey={}
for c,a in acs.items():
    for y in (2019,2015):
        if y in a and a[y]['acs_name']: oldkey.setdefault(key(a[y]['acs_name']),c)
recoded=[]
for c in gaz:
    if c in acs and 2015 not in acs[c]:
        o=oldkey.get(key(gaz[c]['NAME']))
        if o and o!=c:
            for y,r in acs[o].items(): acs[c].setdefault(y,r)
            recoded.append((gaz[c]['NAME'],o,c))
print('recoded CBSAs bridged:',recoded,file=sys.stderr)
YEARS=[2015,2016,2017,2018,2019,2021,2022,2023,2024]
out=[]
for c,z in zori.items():
    if c not in acs: continue
    a=acs[c]
    if 2015 not in a or 2024 not in a or 2015 not in z or 2024 not in z: continue
    g=gaz[c]
    yrs=[]
    for y in range(2015,2025):
        d={'year':y,'zori':z.get(y)}
        if y in a:
            d.update(income=float(a[y]['renter_income']) if a[y]['renter_income'] else None,
                     gross_rent=float(a[y]['median_gross_rent']) if a[y]['median_gross_rent'] else None,
                     burden=float(a[y]['burden_share']) if a[y]['burden_share'] else None)
        yrs.append(d)
    out.append(dict(cbsa=c,name=re.sub(r' Metro Area$','',g['NAME']),short=g['NAME'].split('-')[0].split(',')[0]+', '+g['NAME'].rsplit(', ',1)[1].split('-')[0].split(' ')[0],
        lat=float(g['INTPTLAT']),lon=float(g['INTPTLONG']),zillow_rank=z['_rank'],
        renters_2024=float(a[2024]['renter_households']),years=yrs))
out.sort(key=lambda d:d['zillow_rank'])
json.dump(out,open(P+'metros.json','w'))
print('metros with full 2015+2024 coverage:',len(out),file=sys.stderr)
top=out[:100]
for d in top[:5]: print(d['short'],d['years'][0],d['years'][-1],file=sys.stderr)
# Map layer: burden share per CBSA per year for every 2024-delineation metro (ACS only, no ZORI needed)
mp={}
for c in gaz:
    if c in acs:
        mp[c]={str(y):(float(r['burden_share']) if r['burden_share'] else None) for y,r in acs[c].items()}
        mp[c]['n']=re.sub(r' Metro Area$','',gaz[c]['NAME'])
json.dump(mp,open(P+'burden_map.json','w'))
print('map metros',len(mp),file=sys.stderr)
