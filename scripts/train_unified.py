"""Offline only. Run python scripts/train_unified.py from the project root."""
import json, sys
from pathlib import Path
import numpy as np
from sklearn.tree import DecisionTreeClassifier
from sklearn.metrics import precision_recall_curve, precision_score, recall_score, f1_score
from incident_source import generate, SPEC, IDS, N, H, T, SEED

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from services.edge.store import templates

def windows():
    z = generate() / np.array([s[3] for s in SPEC])
    z[:,:,IDS.index("B2")] = 2 - z[:,:,IDS.index("B2")]
    z = z.clip(-3,4)
    times = np.arange(8,T-H,4)
    w = np.lib.stride_tricks.sliding_window_view
    hist = w(z,9,axis=1)[:,times-8]
    future = w(z,H,axis=1)[:,times+1]
    x = hist[...,-1]
    rng = np.random.default_rng(SEED+6)
    known, upstream = np.zeros_like(x), np.zeros_like(x)
    for e in templates():
        j,k = IDS.index(e["source"]),IDS.index(e["target"])
        fresh = rng.random(x.shape[:2]) > .17
        known[:,:,k] += fresh
        upstream[:,:,k] += fresh & (hist[:,:,j,-2]>=1)
    features = [x,x-hist[...,4],x-hist[...,0],hist.mean(-1),hist.std(-1),
                hist.max(-1),upstream,known]
    features.extend(np.broadcast_to(np.arange(len(IDS))==j,x.shape) for j in range(len(IDS)))
    return np.stack(features,-1).astype("float32"), future.max(-1)>=1, x<1

def train():
    x,y,eligible = windows()
    train,val,test = np.split(np.random.default_rng(SEED+2).permutation(N),[300,400])
    X,Y = x[train][eligible[train]], y[train][eligible[train]]
    rng = np.random.default_rng(SEED)
    trees = []
    def predict(rows):
        return np.mean([t.predict_proba(rows)[:,1] for t in trees],axis=0)
    # A single voting forest with alternating greedy and randomized split searches.
    for j in range(40):
        idx = rng.integers(len(X),size=len(X)) if j%2==0 else np.arange(len(X))
        t = DecisionTreeClassifier(max_depth=9,min_samples_leaf=15,max_features=9,
            splitter="random" if j%2 else "best",random_state=SEED+j)
        trees.append(t.fit(X[idx],Y[idx]))
    def cutoff(y,s):
        p,r,b=precision_recall_curve(y,s)
        return float(b[np.argmax((2*p*r/(p+r+1e-12))[:-1])])
    def pack(t):
        a=t.tree_
        return [[int(f),float(b if f>=0 else a.value[k,0,1]/a.value[k,0].sum()),int(l),int(r)]
                for k,(f,b,l,r) in enumerate(zip(a.feature,a.threshold,a.children_left,a.children_right))]
    model=dict(ids=IDS,horizon=H,limits={},trees=[pack(t) for t in trees])
    report={}
    for j,i in enumerate(IDS):
        def data(rows):
            mask=eligible[rows,:,j]
            return x[rows,:,j][mask],y[rows,:,j][mask]
        v,b=data(val)
        a,target=data(test)
        model["limits"][i]=cutoff(b,predict(v))
        scores=predict(a)
        pred=scores>=model["limits"][i]
        trend=lambda f:f[:,0]+H*f[:,2]/8
        simple=trend(a)>=cutoff(b,trend(v))
        report[i]=dict(f1=float(f1_score(target,pred)),precision=float(precision_score(target,pred)),
                       recall=float(recall_score(target,pred)),trend=float(f1_score(target,simple)),
                       windows=len(target))
    from services.edge.unified import vote
    assert all(abs(vote(model,row)-expected)<1e-7 for row,expected in zip(a,scores))
    (ROOT/"profiles/unified.json").write_text(json.dumps(model,separators=(",",":")))
    report["macro"]={key:float(np.mean([v[key] for v in report.values()])) for key in ("f1","precision","recall","trend")}
    (ROOT/"profiles/unified_test.json").write_text(json.dumps(report,indent=2))
    print(report["macro"])

if __name__=="__main__":
    train()
