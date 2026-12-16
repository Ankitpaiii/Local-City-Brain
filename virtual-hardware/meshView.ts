export type Mesh = {
  site:string; radius:number; capacity:number; down:string[];
  paths:{via:string[];gateway:string;meters:number;cost:number}[];
  neighbours:{id:string;meters:number;free:number;reason:string;watch:boolean;energy:boolean;cost:number;measured:number}[];
  estimate:{value?:number;reason?:string;source?:string;support?:number;confidence?:string;age?:number;ids?:string[]};
};
export type Hop={source:string;to:string;ms:number;digest:string;meters?:number;at:number;tx:number;rx:number;board:string};
export const receivers=["G1","G2","G3","G4"];
export function pathFor(zone:string,down:string[],mesh?:Mesh,excluded:string[]=[]){
  const i=Number(zone.slice(1))-1;
  const order=receivers.slice(i).concat(receivers.slice(0,i));
  const attempts:string[]=[];
  for(const path of [{gateway:order[0],via:[],cost:0},...mesh?.paths||[],...order.slice(1).map(gateway=>({gateway,via:[],cost:0}))]){
    if(attempts.includes(path.gateway)||path.via.some(id=>excluded.includes(id)))continue;
    attempts.push(path.gateway);
    if(!down.includes(path.gateway))return {...path,attempts};
  }
  return {attempts,gateway:undefined,via:[],cost:0};
}
export function evidence(m:Mesh,unit:string,excluded:string[]=[]){
  const e=m.estimate;
  return [m.site+" · "+m.radius+" m modelled radius · "+m.capacity+" forwards/s per relay",
    ...m.neighbours.map(n=>n.id+" · "+n.meters+" m · "+(excluded.includes(n.id)?"Excluded by scenario":n.reason||
      n.free+" free · cost "+n.cost+(n.watch?" · forecast warning":"")+(n.energy?" · grid outage":""))),
    "Lower cost favours short links, spare capacity, low delay, low loss and lower forecast risk.",
    "If sensing stops · "+(e.reason||e.source+" "+e.value+" "+unit+" · "+e.support+" samples · "+e.confidence+" confidence "+(e.ids||[]).join(", ")),
    "Advisory only. Never used for control or billing."];
}
export function probeSummary(p:{hops:Hop[];channel:string;ms:number}){
  return "Isolated "+p.channel+" test · "+p.ms+" ms · no live peer delivery\n"+p.hops.map(h=>h.source+" → "+h.to+" · RX verified · "+h.ms+" ms · "+h.digest).join("\n");
}
export function benchmark(packets:{gateway?:string;hops?:Hop[];peers:Record<string,{ms?:number;status:string}>;sent:number;attempts:unknown[]}[]){
  return [false,true].map(relay=>{
    const sample=packets.filter(p=>p.hops?.length && (p.hops.length>1)===relay);
    const times=sample.flatMap(p=>{
      const peers=Object.values(p.peers);
      return peers.length===3&&peers.every(x=>x.status==="ACK"&&x.ms!=null)?[Math.max(...peers.map(x=>x.ms!))]:[];
    }).sort((a,b)=>a-b);
    return (relay?"Relayed":"Direct")+" · "+times.length+"/"+sample.length+" fully ACKed"+(times.length?" · p50 "+times[Math.ceil(times.length*.5)-1]+" ms · p95 "+times[Math.ceil(times.length*.95)-1]+" ms":"");
  }).concat("Last peer ACK per received packet. Pending included in totals. No route: "+packets.filter(p=>!p.gateway&&p.attempts.length).length);
}
