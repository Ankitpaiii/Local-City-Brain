import { useState, useEffect } from "react";
import { api, Device } from "./client";
type Report = {
 weather:{mm?:number,time?:number}, validation:{rows:number,error?:string,train?:number,test?:number,brier?:number[]},
 risks?:number[], previous?:boolean[], exposed:string[], injected:boolean,issue?:string,draws:number
};
const events=["Drainage overflow","Road waterlogging","Traffic congestion","Ambulance delay"];
const checks=["Inspect drainage capacity","Check road depth","Check junction queues","Review alternative routes"];
export function Forecast({devices,open}:{devices:Device[],open:(d:Device)=>void}){
 const [report,set]=useState<Report|null>(null),[failed,error]=useState(false);
 useEffect(()=>{
 let stop=false,timer=0;
 async function refresh(){
 try{const r=await api<Report>("S1","/predictions");if(!stop){set(r);error(false)}}
 catch{if(!stop)error(true)}
 if(!stop)timer=window.setTimeout(refresh,4000)
 }
 refresh();return()=>{stop=true;clearTimeout(timer)}
 },[]);
 return <div style={{display:"grid",gap:16}}>
 <article className="panel">
 <h3>Unified device forecast</h3>
 <p>Next 15 simulation seconds. Each bar shows the current model score from nine readings and fresh dependencies. The vertical mark is the watch threshold. Scores are trained on simulated data and are not probabilities.</p>
 <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(245px,100%),1fr))",gap:12}}>
 {devices.map(d=>{
   const c=d.plan?.cascade, p=c?.prediction;
   const stale=d.transmission || d.health==="offline" || c?.faults.join()!==d.faults.join();
   const score=stale?undefined:p?.score, limit=p?.threshold;
   const watch=score!=null && limit!=null && score>=limit;
   return <button key={d.manifest.id} style={{display:"grid",alignContent:"start",justifyContent:"stretch",textAlign:"left",whiteSpace:"normal",gap:8,padding:14,background:watch?"#fff3dd":"#fff"}} onClick={()=>open(d)}>
    <b>{d.manifest.id} {d.manifest.name} � {d.manifest.zone}</b>
    <strong style={{color:watch?"#a44716":"#554b42"}}>{stale?"Waiting for fresh telemetry":p?.state || "Waiting for planner"}</strong>
    {score!=null && limit!=null && <>
      <span aria-hidden="true" style={{position:"relative",height:8,background:"#eeeae1",borderRadius:5}}>
        <span style={{display:"block",height:8,borderRadius:5,width:score*100+"%",background:watch?"#c65b23":"#45816c"}}/>
        <span style={{position:"absolute",left:limit*100+"%",top:-3,height:14,width:2,background:"#554b42"}}/>
      </span>
      <span>Score {score.toFixed(3)} / watch at {limit.toFixed(3)}</span>
    </>}
    {!stale && c && <small>{c.eta!=null && c.cause?c.cause+" in "+c.eta+" s":"Current: "+d.result.mode} � {c.reason}</small>}
   </button>
 })}
 </div></article>
 {failed||!report ? <article className="panel">{failed?"S1 forecast unavailable":"Checking S1 rainfall�"}</article> :
 <CityForecast report={report} devices={devices} open={open}/>}
 </div>
}
function CityForecast({report,devices,open}:{report:Report,devices:Device[],open:(d:Device)=>void}){
 const {weather,validation,risks,exposed}=report;
 return <>
 <article className="panel">
 <div className="row"><h3>Koramangala · Next 15 minutes</h3><a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo ↗</a></div>
 <p>{weather.time?<>Modelled rain · {weather.mm} mm in 15 min · {new Date(weather.time*1000).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"})} IST</>:"Weather unavailable or stale"}</p>
 <strong>{report.injected?"Rainfall drill overrides the weather feed":report.issue||"Weather model + simulated city readings"}</strong>
 <p>{validation.rows?"Incident-adjusted estimates":"Uncalibrated estimates · Assumed probabilities"} · {report.draws.toLocaleString()} Monte Carlo trials. Advisory only.</p>
 {report.issue&&report.injected&&<p>{report.issue}</p>}
 {risks?.map((p,i)=><div key={i} style={{display:"grid",gridTemplateColumns:"minmax(130px,1fr) 2fr 60px",gap:12,alignItems:"center",margin:"18px 0"}}>
 <b>{events[i]}</b><div style={{height:12,background:"#f4eee4",borderRadius:8}}><div style={{height:"100%",borderRadius:8,background:"#df834b",width:100*p+"%"}}/></div>
 <strong>{Math.round(p*100)}%</strong></div>)}
 {risks&&<p>Suggested checks · {checks.filter((_,i)=>risks[i]>=.4).join(" · ")||"Continue monitoring"}</p>}
 <details><summary>Inputs and historical evaluation</summary>
 <p>Heavy rain starts at 2.5 mm per 15 minutes in this model. Each event depends on its upstream event and current state. Delay starts clear because dispatch history is unavailable. Exposure represents graph reachability, not a confirmed outage.</p>
 <p>{validation.error||(!validation.rows?"No labelled incident history loaded.":validation.train+" training pairs · "+validation.test+" later test pairs · Brier scores in chart order (lower is better) "+validation.brier?.join(", "))}</p></details>
 </article>
 <article className="panel"><h3>Downstream of A1 · Dependency map</h3><div style={{display:"flex",flexWrap:"wrap",gap:8}}>{devices.filter(d=>exposed.includes(d.manifest.id)||d.manifest.id==="A1").map(d=><button key={d.manifest.id} onClick={()=>open(d)}>{d.manifest.id} {d.manifest.name} · {d.result.mode}</button>)}</div></article>
 <article className="panel"><h3>S4 · Home monitoring</h3><p>Software sensors · City advisories and local readings are evaluated separately.</p>
 <div className="grid">{devices.filter(d=>d.manifest.zone==="S4").map(d=><button key={d.manifest.id} onClick={()=>open(d)}>{d.manifest.name} · {d.health==="offline"||!d.frame.valid?"Unavailable":d.frame.x+" "+d.manifest.unit} · {d.result.mode}</button>)}</div>
 </article></>
}
