import {useEffect,useState} from "react";
import {api,publicDemo,type Device} from "./client";
import type {Route} from "./journey";
import "./recovery-lane.css";

import {receivers,pathFor,evidence,benchmark,probeSummary} from "../../../virtual-hardware/meshView";
export {receivers,pathFor};
export function ranked(d:Device){
  const weight=(key:string)=>{
    const s=d.brain?.stats[key];
    return s?(s.ok+1)/(s.ok+s.fail+2):.5;
  };
  return ["R1","R2"].sort((a,b)=>weight(b)-weight(a));
}
export function projectedBackup(d:Device,faults:string[],healthy:boolean){
  if(!healthy||faults.includes("Backup feedback loss"))return;
  return ranked(d).find(k=>!faults.includes(k+" failure"));
}

export function useRouting(d:Device|undefined,preview:boolean,down:string[],excluded:string[],blocked:string|undefined,stale:boolean){
  const id=d?.manifest.id||"",zone=d?.manifest.zone||"";
  const [history,setHistory]=useState<{id:string;route:Route}>();
  const [saved,setSaved]=useState({id:"",pin:""});
  const pin=saved.id===id&&!preview?saved.pin:"";
  const setPin=(pin:string)=>setSaved({id,pin});
  useEffect(()=>{setSaved({id,pin:""})},[id,preview]);
  useEffect(()=>{
    if(!id||preview||publicDemo||stale||!d?.route)return;
    let stop=false,timer=0;
    async function load(){
      try{
        const r=await api<Route>(zone,"/journeys/"+id);
        if(!stop)setHistory({id,route:r});
      }catch{if(!stop)setHistory(undefined)}
      if(!stop)timer=window.setTimeout(load,3000);
    }
    void load();
    return ()=>{stop=true;clearTimeout(timer)};
  },[id,zone,preview,stale,!!d?.route]);
  const rows=d?.route?.packets||[];
  const packets=rows.concat((history?.id===id?history.route.packets:[]).filter(p=>!rows.some(r=>r.id===p.id)));
  const packet=pin?packets.find(p=>p.id===pin):packets.find(p=>p.attempts.length)||packets[0];
  const home=d?.route?.home||"G"+zone.slice(1);
  const mesh=d?.route?.mesh;
  const projection=pathFor(zone,down,mesh,excluded);

  const muted=!!(d?.transmission||stale||d?.health==="offline");
  const recent=!!packet&&!muted&&Date.now()/1000-packet.sent<6;
  const gateway=preview?(!blocked&&projection.gateway):packet?.gateway;
  const via=preview?projection.via:packet?.hops?.slice(0,-1).map(h=>h.to)||[];
  return {pin,setPin,packets,packet,home,mesh,projection,recent,gateway,via};
}
type Props={
  routing:ReturnType<typeof useRouting>;
  comparison:React.ReactNode; d:Device; devices:Device[]; choose:(id:string)=>void; preview:boolean;
  excluded:string[]; down:string[]; toggle:(id:string)=>void; faults:string[]; reserves:boolean; auto:boolean;
  cause?:string; reserve?:string; blocked?:string; flow:boolean; stale:boolean;
};
export function RecoveryLane({routing,comparison,d,devices,choose,preview,excluded,down,toggle,faults,reserves,auto,cause,reserve,blocked,flow,stale}:Props){
  const {id,zone,name}=d.manifest,b=d.brain;
  const {pin,setPin,packets,packet,home,mesh,projection,recent,gateway}=routing;
  const active=preview?reserve:stale?null:b?.active;
  const unavailable=preview?ranked(d).filter(k=>!reserves||faults.includes(k+" failure")||faults.includes("Backup feedback loss")):[...b?.unavailable||[],...b?.rejected||[]];
  const restored=!!packet&&recent&&!pin&&packet.gateway===home&&packets.some(x=>x.sent<packet.sent&&x.gateway&&x.gateway!==home);
  const routeLog=packets.filter(p=>p.attempts.length).filter((p,i,a)=>!a[i+1]||p.hops?.map(h=>h.to).join()!==a[i+1].hops?.map(h=>h.to).join()||p.gateway!==a[i+1].gateway||p.channel!==a[i+1].channel).slice(0,6);
  const peers=Object.entries(packet?.peers||{});
  const [probe,setProbe]=useState({key:"",text:""});
  const key=JSON.stringify([down,excluded,reserve,faults]);
  async function testPath(){
    setProbe({key,text:"Testing…"});
    try{
      const p=await api(zone,"/devices/"+id+"/probe",{down,excluded,channel:reserve||"Primary"});
      setProbe({key,text:probeSummary(p)});
    }catch(e){setProbe({key,text:String(e)})}
  }
  const label=preview?"Projected":"Live";
  const failedPrimary=preview?!!cause:!!b?.causes.length;
  const sorted=ranked(d);
  const attempts=preview?(blocked?[]:projection.attempts.map(g=>({gateway:g,status:down.includes(g)?"Offline":"Expected"}))):packet?.attempts||[];
  const showFlow=flow&&(preview||(!pin&&recent));
  return <section className={"recoveryLane"+(showFlow?" moving":"")} aria-label="Recovery and routing">
    <div className="rlHeader">
      <strong>{label} recovery</strong>
      <select aria-label="Recovery device" value={id} onChange={e=>choose(e.target.value)}>
        {devices.map(x=><option key={x.manifest.id} value={x.manifest.id}>{x.manifest.id} {x.manifest.name}</option>)}
      </select>
      {preview?<><span>Receiver outages</span>{receivers.map(g=><button key={g} aria-pressed={down.includes(g)} onClick={()=>toggle(g)}>{down.includes(g)?"Restore ":"Fail "}{g}</button>)}{mesh&&!publicDemo&&<button disabled={!gateway||probe.text==="Testing…"} onClick={testPath}>Test isolated route</button>}<small>Preview only · no live changes</small></>:
      <><select aria-label="Inspect map packet" value={pin} onChange={e=>setPin(e.target.value)}>
        <option value="">Latest routed packet</option>
        {pin&&!packet&&<option value={pin}>Packet expired</option>}
        {packets.map(p=><option key={p.id} value={p.id}>#{p.seq} · {p.channel} → {p.gateway||p.status}</option>)}
      </select><a href={"/latency/"+zone+"/"+id}>Full packet journey ↗</a></>}
    </div>
    <div className={"rlPath"+(!preview&&!recent?" oldPacket":"")}>
      <b>{id} {name}</b>
      <span className="rlBanks">{["Primary","R1","R2"].map(k=>{
        const off=k==="Primary"?failedPrimary:unavailable.includes(k);
        const selected=(preview||(!stale&&!!b))&&k===(active||"Primary");
        return <span key={k} className={off?"lost":selected?(preview||stale||!b?.service?"pending":"ok"):""}>{k}{off?" ×":selected?preview?" →":b?.service?" ✓":" …":""}</span>
      })}</span>
      <strong>{preview?"Expected route":packet?"#"+packet.seq+" · "+packet.channel:"No packet"}</strong>
      {attempts.map(h=><span style={{display:"contents"}} key={h.gateway}>
        {(preview?h.gateway===gateway?projection.via:[]:packet?.attempts.find(a=>a.gateway===h.gateway)?.via||[]).map(v=><span className="rlHop pending" key={v}>{v} · relay</span>)}
        <span className={"rlHop "+(h.status==="RX verified"||h.status==="Expected"?"ok":"lost")}>{h.gateway} · {h.status}</span></span>)}
      {preview?<span className={"rlHop "+(gateway?"pending":"lost")}>{blocked||(!gateway?"No route · queue locally":"Peers "+receivers.filter(g=>g[1]!==zone[1]).map(g=>"S"+g[1]).join(", "))}</span>:
        peers.map(([z,p])=><span key={z} className={"rlHop "+(p.status==="ACK"?"ok":p.status==="Inbox"?"pending":"lost")}>{z} {p.status} {p.ms!=null?p.ms+" ms":""}</span>)}
    </div>
    {preview&&probe.key===key&&<output style={{whiteSpace:"pre-line"}}>{probe.text}</output>}
    <div className="rlWhy">
      <div><b>{preview?"Projected decision":stale?"Last known decision":b?.phase||"No backup data"}</b>{" "}
      {preview?(cause?cause+(active?" → "+active+" would take over "+(b?.resource||"output")+".":auto?" · No verified reserve. Escalate.":" · Auto off. No transfer."):"No reserve transfer projected."):[b?.causes.join(", "),b?.reason].filter(Boolean).join(" · ")}
      {active&&<> {active} {preview?"would be selected.":(b?.checks||0)+"/2 checks."}
        {unavailable.length>0?" Excluded: "+unavailable.join(", ")+".":sorted[0]===active?" First in the current reliability ranking.":" Selected earlier, still in use."}</>}
      {!preview && !active && b?.phase==="Escalate" && " No confirmed handoff."}
      </div>
      <div><b>{preview?"Receiver selection":pin?"Saved packet":!recent?"Waiting for fresh delivery":"Latest delivery"}</b>{" "}
      {!preview&&!recent&&packet&&" Last recorded route only. "}{preview?blocked||(!gateway?"All receivers unavailable.":gateway===home?"Preferred receiver available.":home+" offline. "+gateway+(projection.via.length?" via lowest eligible relay cost "+projection.cost+".":" direct alternate. No eligible relay path.")):
        packet?(gateway?(gateway===home?"Preferred receiver.":"Alternate after "+packet.attempts.filter(h=>h.gateway!==gateway).map(h=>[...h.via||[],h.gateway+" "+h.status].join(" → ")).join(", ")+".")+" "+peers.filter(([,p])=>p.status==="ACK").length+" peer ACKs.":packet.status)+" Tick "+packet.tick+".":"No receipt available."}
      </div>
    </div>
    <div className="rlCompare">{comparison}
      {!preview&&packet?.selection&&<span>{packet.selection} {packet.attempts.find(h=>h.cost)?.cost}</span>}
      {!preview && restored && <b>Preferred receiver restored · {home} verified again</b>}
      {!preview && d.route?.failed && <b>{home} offline now</b>}
      {preview && cause && active && <span>Primary impaired → check {active} twice → return after primary stability checks</span>}
    </div>
    <details><summary>Nearby relays · route costs · sensing fallback · delivery times</summary>
      <div className="rlWhy"><div>{mesh?evidence(mesh,d.manifest.unit,preview?excluded:[]).map(line=><p key={line}>{line}</p>):"No fresh neighbour snapshot"}</div>
      <div>{preview?<><b>Projected journey</b><p>{blocked||(!gateway?"No receiver":[id,...projection.via,gateway].join(" → "))}</p>Based on the latest observed relay load. Restore {home} to try the preferred path again.</>:<>
      {packet?.hops?.map(h=><p key={h.source}>{h.source} → {h.to} · {h.ms} ms · TX {h.tx} RX {h.rx} · {h.digest}</p>)}
      {benchmark(packets).map(line=><p key={line}>{line}</p>)}</>}</div></div>
    </details>
    <details><summary>Reserve ranking, recovery timeline and handback</summary>
    <div className="rlWhy"><div><b>Reserve order · {preview?"using current lab history":"current lab history"}</b>
    {sorted.map(k=>{const s=b?.stats[k];return <p key={k}>{k} · {unavailable.includes(k)?"unavailable":k===active?"selected":"eligible"} · {s?s.ok+" passed, "+s.fail+" failed":"no history"}</p>})}
    <small>Rank = (passes + 1) / (attempts + 2). Ties favor R1. A working reserve stays in place until handback or failure.</small>
    {preview?<p>{cause&&active?"Verify twice → reject failed output → retry another eligible reserve or escalate. After two stable primary ticks, test the primary again.":cause?"Restore a valid supply or reserve and verify the output.":"Primary remains in control if safety checks pass."}</p>:
    b?.history.slice(0,8).map((e,i)=><p key={i}>T+{e.tick} · {e.channel} · {e.phase} — {e.reason}</p>)}</div>
    <div><b>{preview?"Projected recovery":"Recorded route changes · newest first"}</b>
    {preview?<p>{blocked?"Restore the interrupted source or relay before sending.":down.length?"On restoration, retry the preferred receiver first on the next publication.":"No receiver failure selected."} After a fresh acceptance, replay saved readings in background batches. History cannot trigger new actions.</p>:
    <>{routeLog.map(p=><p key={p.id}>T+{p.tick} · #{p.seq} · {p.channel} → {p.attempts.map(h=>[...h.via||[],h.gateway+" "+h.status].join(" → ")).join(" → ")}</p>)}
    {d.route?.archive&&<p>Last archive attempt · {d.route.archive.count} readings via {d.route.archive.gateway} to {d.route.archive.dest} · {d.route.archive.ok?"verified":"failed"}</p>}</>}
    </div></div></details>
  </section>
}
