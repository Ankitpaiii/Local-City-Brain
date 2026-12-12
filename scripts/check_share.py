import json, sys
import httpx
from websockets.sync.client import connect

url=sys.argv[1].rstrip('/')
headers={'ngrok-skip-browser-warning':'1'}
with httpx.Client(base_url=url,headers=headers,trust_env=False,timeout=15) as c:
    home=c.get('/')
    print(home.status_code,home.text[:85])
    assert home.status_code==200 and 'CIVIC' in home.text
    assert 'Dependency impact' in c.get(home.text.split('src="')[1].split('"')[0]).text
    assert c.get('/.run/credentials.json').status_code==404
    assert c.get('/api/v1/export').status_code==404
    for path in ['/api/v1/login','/api/v1/scenarios/pause','/view/S1/execute']:
        assert c.post(path).status_code in (404,405)
for zone in ('S1','S2','S3'):
    with connect(url.replace('http','ws',1)+'/view/'+zone+'/stream',additional_headers=headers,open_timeout=10) as ws:
        view=json.loads(ws.recv(timeout=10))['data']
        assert view['zone']==zone and len(view['devices'])==3
        for i,d in view['devices'].items():
            assert 'cascade' in d['plan'] and view['transport']['chips'][i]['ok']
        print(zone,list(view['devices']),view['tick'])
        for n in range(1,7):
            delta=json.loads(ws.recv(timeout=10))
            assert delta['seq']==n
            if delta['data'].get('tick',0)>view['tick']:break
        else:raise RuntimeError('Stationary simulation')
print('Read-only routes and all nine live devices verified')
