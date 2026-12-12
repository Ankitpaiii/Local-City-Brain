"""Read-only public projection of the separate demo. No general proxy or writes."""
import asyncio
import json
import sqlite3
from contextlib import closing
import time
from contextlib import asynccontextmanager
from pathlib import Path

import httpx
import uvicorn
from fastapi import FastAPI, WebSocket, WebSocketDisconnect, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

ROOT=Path(__file__).resolve().parents[1]
SITE=ROOT/'apps/console/dist-share'
DATA=ROOT/'.test-velxio'
ZONES=('S1','S2','S3')
VIEWS={}

async def update(client,z):
    base=f'http://127.0.0.1:{9201+ZONES.index(z)}/api/v1/'
    while True:
        try:
            view=(await client.get(base+'systems')).raise_for_status().json()
            with closing(sqlite3.connect((DATA/(z+'.sqlite3')).as_uri()+'?mode=ro',uri=True)) as db:
                epoch=db.execute("select json_extract(data,'$.epoch') from state where id=1").fetchone()[0]
            if view['zone']!=z or view['epoch']!=epoch or not all(d['manifest']['virtual'] for d in view['devices'].values()):
                raise ValueError('Unexpected service')
            view['events']=[e for e in view['events'] if e['type'] in ('Local transition','Decision','Radio received','Interlock','Safe shutdown','Predictive advisory')][:15]
            view['devices']={k:v for k,v in view['devices'].items() if k in ('A1','A2','A3','B1','B2','B3','C1','C2','C3')}
            VIEWS[z]=(time.monotonic(),view)
        except (httpx.HTTPError,KeyError,ValueError,OSError,sqlite3.Error):
            VIEWS.pop(z,None)
        await asyncio.sleep(1)

@asynccontextmanager
async def life(app):
    async with httpx.AsyncClient(trust_env=False,timeout=3) as client:
        tasks=[asyncio.create_task(update(client,z)) for z in ZONES]
        yield
        for task in tasks:task.cancel()
        await asyncio.gather(*tasks,return_exceptions=True)

app=FastAPI(lifespan=life,openapi_url=None,docs_url=None,redoc_url=None)
app.mount('/assets',StaticFiles(directory=SITE/'assets'))

@app.get('/')
@app.get('/map')
@app.get('/devices')
@app.get('/events')
@app.get('/metrics')
@app.get('/systems/{z}/devices/{device}')
async def index(z:str='',device:str=''):
    if device and device not in VIEWS.get(z,(0,{}))[1].get('devices',{}):
        raise HTTPException(404)
    return FileResponse(SITE/'index.html',headers={'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow','X-Frame-Options':'DENY'})

@app.websocket('/view/{z}/stream')
async def stream(ws:WebSocket,z:str):
    if z not in VIEWS:
        return await ws.close()
    await ws.accept()
    seq=0
    previous={}
    try:
        while z in VIEWS:
            ts,view=VIEWS[z]
            if time.monotonic()-ts>5:break
            diff={k:v for k,v in view.items() if k not in previous or previous[k]!=v}
            if diff:
                await asyncio.wait_for(ws.send_json(dict(seq=seq,type='delta' if seq else 'snapshot',data=diff)),6)
                previous=view
                seq+=1
            await asyncio.sleep(1)
        await ws.close()
    except (RuntimeError,OSError,WebSocketDisconnect,asyncio.TimeoutError):
        return

if __name__=='__main__':
    uvicorn.run(app,host='127.0.0.1',port=9199,access_log=False,proxy_headers=False,limit_concurrency=80,ws_max_size=1024,ws_max_queue=1)
