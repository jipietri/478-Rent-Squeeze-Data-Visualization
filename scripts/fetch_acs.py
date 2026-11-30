"""Fetch ACS 1-year B25064 (median gross rent), B25070 (rent as % income), B25119 (median income by tenure)
for all metro/micro CBSAs, 2015-2024 (2020 1-year not released). Output: acs_cbsa.csv"""
import csv, io, sys, zipfile, urllib.request, os
B='https://www2.census.gov/programs-surveys/acs/summary_file'
RAW=sys.argv[1]; OUT=sys.argv[2]
def get(url):
    p=os.path.join(RAW,'cache',url.split('/summary_file/')[1].replace('/','_'))
    os.makedirs(os.path.dirname(p),exist_ok=True)
    if not os.path.exists(p):
        with urllib.request.urlopen(url,timeout=120) as r: open(p,'wb').write(r.read())
    return open(p,'rb').read()
rows=[]
def add(y,geoid,name,rent,b70,inc):
    tot=b70[0]-b70[10]
    burden=(b70[6]+b70[7]+b70[8]+b70[9])/tot if tot>0 else None
    sev=b70[9]/tot if tot>0 else None
    rows.append(dict(year=y,cbsa=geoid,acs_name=name,median_gross_rent=rent,renter_income=inc,
        burden_share=round(burden,4) if burden is not None else '',severe_share=round(sev,4) if sev is not None else '',renter_households=b70[0]))
num=lambda s: float(s) if s not in('','.','-','N','(X)') and s is not None else None
# 2015-2019 sequence-based files
for y in range(2015,2020):
    lk=list(csv.reader(io.StringIO(get(f'{B}/{y}/documentation/user_tools/ACS_1yr_Seq_Table_Number_Lookup.txt').decode('latin-1'))))
    pos={r[1]:(r[2],int(r[4])) for r in lk if r[1] in('B25064','B25070','B25119') and r[4]}
    geo=list(csv.reader(io.StringIO(get(f'{B}/{y}/data/1_year_seq_by_state/UnitedStates/g{y}1us.csv').decode('latin-1'))))
    # geo csv: col 4 = LOGRECNO, col 48 = GEOID, col 49 = NAME, col 2 = SUMLEVEL
    gi=[i for i,v in enumerate(next(g for g in geo if g[2]=='310')) if v.startswith('31000US')][0]
    cb={g[4]:(g[gi].split('US')[1],g[gi+1]) for g in geo if g[2]=='310' and g[3]=='00'}
    def seq(s):
        z=zipfile.ZipFile(io.BytesIO(get(f'{B}/{y}/data/1_year_seq_by_state/UnitedStates/{y}1us{s}000.zip')))
        ef=[n for n in z.namelist() if n.startswith('e')][0]
        return {r[5]:r for r in csv.reader(io.StringIO(z.read(ef).decode('latin-1')))}
    s1=seq(pos['B25064'][0]); s2=seq(pos['B25119'][0])
    for lr,(gid,name) in cb.items():
        if lr not in s1 or lr not in s2: continue
        a=s1[lr]; p64=pos['B25064'][1]-1; p70=pos['B25070'][1]-1; p119=pos['B25119'][1]-1
        b70=[num(a[p70+i]) or 0 for i in range(11)]
        add(y,gid,name,num(a[p64]),b70,num(s2[lr][p119+2]))
    print(y,'cbsas',len([r for r in rows if r['year']==y]),file=sys.stderr)
# 2021-2024 table-based files
for y in (2021,2022,2023,2024):
    def tbl(t):
        d=get(f'{B}/{y}/table-based-SF/data/1YRData/acsdt1y{y}-{t}.dat').decode('latin-1').splitlines()
        h=d[0].split('|'); return {r.split('|')[0]:dict(zip(h,r.split('|'))) for r in d[1:]}
    t64,t70,t119=tbl('b25064'),tbl('b25070'),tbl('b25119')
    for gid,r in t64.items():
        if not gid.startswith('310'): continue
        if gid not in t70 or gid not in t119: continue
        b70=[num(t70[gid][f'B25070_E{i:03d}']) or 0 for i in range(1,12)]
        add(y,gid.split('US')[1],'',num(r['B25064_E001']),b70,num(t119[gid]['B25119_E003']))
    print(y,'cbsas',len([r for r in rows if r['year']==y]),file=sys.stderr)
with open(OUT,'w',newline='') as f:
    w=csv.DictWriter(f,fieldnames=list(rows[0])); w.writeheader(); w.writerows(rows)
