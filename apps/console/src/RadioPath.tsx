import type {useRouting} from "./RecoveryLane";
import {receivers} from "./RecoveryLane";

type Props={
  routing:ReturnType<typeof useRouting>; source:string; preview:boolean; down:string[];
  width:number; cardWidth:number; flow:boolean; blocked?:string;
  position:(id:string)=>{x:number;y:number}|undefined;
};

export const radioHeight=104;
const good="#087361",bad="#be4229",neutral="#766c60";

export function RadioPath({routing:r,source,preview,down,width,cardWidth,position,flow,blocked}:Props){
  const {gateway,home,packet,pin,recent,via}=r;
  const historical=!preview&&(!!pin||!recent);
  const failed=preview?down:packet?.attempts.filter(h=>h.status!=="RX verified").map(h=>h.gateway)||[];
  const route=gateway?[source,...via,gateway]:[source];
  const text=gateway?route.join(" → "):blocked||(preview?"No route · stored locally":packet?.status||"Awaiting packet");
  const caption=preview?"Projected radio path":!packet?"Live radio":(pin?"Pinned":historical?"Last recorded":"Live")+" · #"+packet.seq;
  const color=historical?neutral:good;
  const gateX=(g:string)=>width-24-(3-receivers.indexOf(g))*139-64;
  const show=!!position(source);
  const line=(a:string,b:string,i:number,lost=false)=>{
    const start=position(a);
    const receiver=receivers.includes(b);
    const end=receiver?undefined:position(b);
    if(!start||(!receiver&&!end))return null;
    const x=lost?start.x:start.x+cardWidth,y=start.y+(lost?24:34);
    // Allocate separate vertical tracks to hops sharing a device column.
    const slot=route.slice(0,i).filter(id=>position(id)?.x===start.x).length;
    const gutter=lost?x-18:x+33+slot*7;
    const track=lost?-49:-39+9*i;
    const inbound=end?route.slice(1,i+1).filter(id=>position(id)?.x===end.x).length:0;
    const finish=end?end.x-10-inbound*7:gateX(b);
    const tail=end?"V"+(end.y+30)+" H"+end.x:"V-56";
    const d="M"+x+" "+y+" H"+gutter+" V"+track+" H"+finish+" "+tail;
    const ink=lost?bad:color;
    return <g key={a+b} data-radio-hop={a+"-"+b} data-status={lost?"failed":preview?"projected":historical?"recorded":"received"}>
      <title>{a} → {b} · {lost?"unavailable":preview?"projected":(packet?.hops?.[i]?.ms??"—")+" ms"}</title>
      <path d={d} fill="none" stroke="white" strokeWidth={7} strokeLinejoin="round"/>
      <path d={d} fill="none" stroke={ink} strokeWidth={lost?2.5:3.5} strokeDasharray={lost?"5 4":undefined} strokeLinejoin="round"/>
      {!lost&&flow&&!historical&&<path className="dm-radio-flow" d={d} fill="none" stroke="#a5f4c7" strokeLinecap="round" strokeWidth={3} strokeDasharray="4 21"/>}
      {end?<path fill={ink} d={`M${end.x-10} ${end.y+23} l10 7 -10 7z`}/>:<path fill={ink} d={`M${finish} -57 l-7 9 h14z`}/>}
    </g>
  };
  return <g className="dm-radio" pointerEvents="none" aria-label={caption+" · "+text} data-radio-route={route.join("-")}>
    <text x={24} y={-82} fill={neutral} fontSize={14} fontWeight={600}>{caption}{!show?" · device layer hidden":""}</text>
    <text x={24} y={-59} fill={gateway?color:bad} fontSize={19} fontWeight={750}>{text}</text>
    {receivers.map(g=>{
      const active=g===gateway,off=failed.includes(g);
      const ink=active?color:off?bad:neutral;
      return <g key={g} transform={`translate(${gateX(g)},-76)`}>
        <rect x={-64} y={-19} width={128} height={38} rx={10} fill={active?"#e3f6ec":off?"#fff0eb":"#faf8f4"} stroke={active||off?ink:"#ddd6cb"} strokeWidth={active?2.5:1.3}/>
        <text y={5} fontSize={14} fontWeight={700} textAnchor="middle" fill={ink}>{g} · {active?preview?"Expected":"RX verified":off?preview?"Offline":"Failed":"Gateway"}</text>
      </g>
    })}
    {failed.includes(home)&&line(source,home,0,true)}
    {route.slice(1).map((b,i)=>line(route[i],b,i))}
    {route.map((id,i)=>{
      const p=position(id);
      if(!p)return null;
      return <g key={id} transform={`translate(${p.x},${p.y})`}>
        <rect x={-3} y={-3} width={cardWidth+6} height={64} rx={12} fill="none" stroke={color} strokeWidth={2.6}/>
        <circle cx={2} cy={1} r={12} fill={color} stroke="white" strokeWidth={2}/>
        <text x={2} y={6} fontSize={13} fill="white" fontWeight={750} textAnchor="middle">{i+1}</text>
      </g>
    })}
  </g>
}
