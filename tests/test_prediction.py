from services.edge.prediction import simulate,calibrate
def test_weather():
    dry=simulate({},0,[False]*4)
    wet=simulate({},4,[False]*4)
    assert dry[0]<simulate({},1,[False]*4)[0]<wet[0]
    assert all(a<b for a,b in zip(dry,wet))
    assert simulate({},0,[True]*4)[1]>dry[1]

def test_training(tmp_path):
    p=tmp_path/"incidents.csv"
    p.write_text("unix,rain_mm,overflow,waterlogging,congestion,delay\n"+"".join(f"{i*900},3,1,1,1,1\n" for i in range(21)))
    counts,v=calibrate(p,1)
    assert v["test"]==4 and v["train"]==16
    assert all(0<=x<=1 for x in v["brier"])
    assert counts[(0,1,1)]==(20,20)
