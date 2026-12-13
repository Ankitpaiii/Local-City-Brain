"""Extract OSM geography from PavanGowda04/civic_city_simulation @ 0e4b3e28 (ODbL)."""
import json,math,heapq,sys
from pathlib import Path
base=Path(sys.argv[1] if len(sys.argv)>1 else ".tools/city-reference/city/bengaluru")
lon,lat=77.621,12.931
def project(p):
 return [round((p[0]-lon)*10849,3),round((lat-p[1])*11132,3)]
def inside(p):
 x,y=project(p)
 return abs(x)<93 and abs(y)<78
nodes={}
links=[]
for wid,k,one,_,ids,coords in json.loads((base/"network.json").read_text()):
 for a,b,x,y in zip(ids,ids[1:],coords,coords[1:]):
  if inside(x) and inside(y) and a!=b:
   a,b=str(a),str(b)
   nodes[a],nodes[b]=project(x),project(y)
   if one!='-1':links.append([a,b,k])
   if one!='yes':links.append([b,a,k])
def nearest(x,y):return min(nodes,key=lambda a:math.dist(nodes[a],[x,y]))
end=nearest(-24,27)
adj={a:[] for a in nodes}
for edge in links:adj[edge[0]].append(edge)
def path(start,skip=''):
 q=[(0,[start])]
 seen=set()
 while q:
  cost,p=heapq.heappop(q)
  u=p[-1]
  if u==end:return cost,p
  if u in seen:continue
  seen.add(u)
  for a,b,k in adj[u]:
   if a==u and b!=skip:heapq.heappush(q,(cost+math.dist(nodes[a],nodes[b])*(1.35 if k=='residential' else 1),p+[b]))
best=None
for x in range(-48,44,6):
 for y in range(-30,-9,4):
  start=nearest(x,y)
  if not (r:=path(start)):continue
  for mid in r[1][2:-2]:
   if math.dist(nodes[mid],[0,0])>50:continue
   alt=path(start,mid)
   if alt and 7<alt[0]-r[0]<38 and all(abs(nodes[n][0])<65 and abs(nodes[n][1])<42 for n in r[1]+alt[1]):
    if len(set(alt[1])-set(r[1]))<9:continue
    score=abs(alt[0]-r[0]-20)+math.dist(nodes[mid],[0,0])
    if not best or score<best[0]:best=score,start,mid,r,alt
print(len(nodes),nodes[end])
if not best:sys.exit("no route")
_,start,mid,r,alt=best
for cost,p in [r,alt]:print(cost,[(n,nodes[n]) for n in p if n==mid or p.index(n)%5==0])
def at(p,x,y):return min(p,key=lambda a:math.dist(nodes[a],[x,y]))
sites={"A3":mid,"B3":start,"B1":at(r[1][1:],-58,16),"C2":at([n for n in alt[1] if n not in r[1]],26,9)}
for id,xy in dict(A1=(-38,8),A2=(2,-26),B2=(36,13),C1=(-39,-24),C3=(-3,36)).items():sites[id]=nearest(*xy)
print({k:nodes[v] for k,v in sites.items()})
buildings=[]
for kind,p,f,i in json.loads((base/"KOR.json").read_text()):
 if kind=="building" and len(p)>3 and inside(p[0]):
  buildings.append([[project(v) for v in p],float(f) if f.isdigit() else None])
Path("apps/console/src/koramangala.json").write_text(json.dumps(dict(source="OpenStreetMap contributors, ODbL 1.0 via PavanGowda04/civic_city_simulation",lon=lon,lat=lat,nodes=nodes,links=links,start=start,end=end,sites=sites,buildings=buildings),separators=(',',':')))
