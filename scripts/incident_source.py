# Synthetic episodes adapted from the supplied CIVIC-Training.ipynb
import numpy as np
SPEC=[
 ('A1','Drainage','mm storage',70,False,250,'A2','Review pump availability'),
 ('A3','Road','mm water',9,False,300,'A1','Flag corridor for review'),
 ('C2','Structure','mm/s',3,False,30,'A3','Request structural inspection'),
 ('A2','Energy','% load',90,False,200,'D1','Review reserve capacity'),
 ('C1','Environment','ug/m3',85,False,1000,'B1','Check air quality readings'),
 ('C3','Waste','% full',90,False,100,'B1','Queue collection review'),
 ('B1','Traffic','vehicles',35,False,500,'A3','Evaluate alternate corridor'),
 ('B2','Streetlight','lux',40,True,120000,'A2','Review lighting demand'),
 ('B3','Emergency','index',3,False,10,'B1','Request operator assessment'),
 ('D1','Electricity','W',1500,False,30000,'A2','Check demand trend'),
 ('D2','Water','L/min',12,False,500,'A1','Review unusual flow'),
 ('D3','Gas','synthetic index',5,False,100,'D1','Request independent verification')]
IDS=[s[0] for s in SPEC]
SEED=2462181
N=500
T=148
H=15
def generate(n=N,seed=SEED,environment=False):
    r=np.random.default_rng(seed);t=np.arange(T)[None,:]
    def u(a,b):return r.uniform(a,b,(n,1))
    def noise(sd):return r.normal(0,sd,(n,T))
    def ramp(loc,width):return np.clip((t-loc)/width,0,1)
    def event(a,b,d1=12,d2=35):
        start=u(a,b);rise=u(d1,d2);end=start+rise+u(6,38)
        return ramp(start,rise)-ramp(end,u(7,25))
    rain=u(.2,4.7)*event(6,43,8,20)
    demand=370+u(0,350)+u(160,1500)*event(8,80)+noise(38)
    load=36+0.022*demand+u(4,50)*event(9,72)+noise(2.2)
    shock=(event(23,82,1,3)>.5)&(u(0,1)<.34)
    load=np.clip(load+shock*26,0,135)
    # A pump under ordinary operation has a fixed hysteresis. Stress reduces
    # its capacity. No warning model is used when generating labels.
    pool=np.zeros((n,T));road=np.zeros_like(pool);pool[:,0]=u(12,53).ravel()
    pump=np.zeros(n,dtype=bool)
    inflow=rain+noise(.12)
    capacity=u(1.4,3.8)*(1.-.8*(load>=90))*(~shock)
    for s in range(1,T):
        pump=(pool[:,s-1]>=53)|(pump&(pool[:,s-1]>=26))
        v=np.maximum(0,pool[:,s-1]+inflow[:,s]-.30-capacity[:,s]*pump)
        overflow=np.maximum(0,v-70)/3
        pool[:,s]=v-overflow;road[:,s]=np.maximum(0,road[:,s-1]+overflow-.6)
    depth=road+noise(.16)
    queue=6+u(0,40)*event(10,77)+np.minimum(39,road*.97)+noise(1.45)
    vibe=.42+u(.3,3.6)*event(14,75)+.009*queue+.018*road+noise(.12)
    air=22+u(8,95)*event(17,80)+.6*queue+noise(3)
    waste=u(16,83)+u(.03,.62)*t+noise(.8)
    lux=u(85,260)*(1-u(.2,1.1)*event(6,59,19,42))+noise(3)
    emergency=.25+.049*queue+.025*road+u(.3,3.3)*event(12,87)+noise(.13)
    flow=1.9+u(2,16)*event(8,78)+noise(.35)
    gas=.5+u(.8,7.2)*event(5,93)+noise(.18)
    obs=np.stack([pool+noise(.45),depth,vibe,load,air,waste,queue,lux,emergency,demand,flow,gas],axis=-1)
    measured=np.round(np.clip(obs,0,[s[5] for s in SPEC]),4)
    if environment:return measured,pool,road,inflow,capacity,obs[:,:,0]-pool,depth-road
    return measured
