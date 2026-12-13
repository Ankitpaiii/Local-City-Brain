#pragma once
#include <algorithm>
#include <map>
#include <string>
namespace civic {
using Fields=std::map<std::string,double>;
struct Result {
 int value=0;
 bool alert=false, permit=false, accepted=false;
 std::string mode="Idle", reason="Outside intervention band";
};
// Pure transition. The host supplies persisted memory and sampled port values.
// request = -1 local, 0 release, 1 bounded intervention.
inline Result step(Fields f){
 Result r;
 int k=int(f["kind"]), old=int(f["old"]), req=int(f.at("request"));
 double x=f["x"], hi=f["high"], lo=f["low"], age=f["age"];
 bool active=old>0, valid=f["valid"] && f["fresh"], mature=f["streak"]>=f["debounce"];
 bool hold=age<f["cooldown"], hazard=f["hazard"], fault=f["fault"];
 auto deny=[&](const char* why){r.reason=why; r.mode=why; r.alert=true; return r;};
 if(!f["power"])return deny("No supply");
 if(!valid){
   if(k==5)r.value=int(lo);
   if(k==4 && (old==1||old==3))r.value=old+1;
   if(k==4 && (old==2||old==4) && age<2)r.value=old;
   return deny(k==3?"Unknown":k==4?(r.value?"Fallback yellow":"Fallback all-red"):"Invalid or stale sensor");
 }
 bool allowed=false, release=false;
 switch(k){
 case 1:{
   if(fault)return deny("Pump feedback fault");
   if(!f["wet"] || x<=lo){
     r.mode="Pump idle"; r.reason="Dry-run interlock"; r.alert=x>=hi;
     r.accepted=req==0;return r;
   }
   allowed=x>=hi && mature && (!hold||active);
   r.value=active||allowed;
   r.alert=x>=f["critical"];
   r.mode=r.value?"Pumping":"Monitoring";
   r.reason=allowed?"Wet float and sustained start threshold":"Start threshold, debounce or cooldown";
   break;
 }
 case 2:{
   double load=x-old*f["bank"];
   allowed=load>hi && mature && old<3 && !hold;
   release=old>0 && load+f["bank"]<=lo && !hold;
   r.value=old+(allowed?1:release?-1:0);
   r.alert=load>hi;
   r.mode=allowed?"Shedding bank":release?"Restoring bank":old?"Load limited":"Grid balanced";
   r.reason=allowed?"Authorized noncritical bank":"Reserve critical loads or wait for dwell";
   break;
 }
 case 3:{
   bool danger=x>=hi||f["blocked"]||hazard;
   allowed=danger || x>=lo;
   release=!danger && !f["forecast"] && x<lo && f["safe"]>=f["cooldown"];
   r.value=danger?2:release?0:std::max(old,1);
   r.mode=r.value==2?"Restricted":r.value?"Caution":"Clear";
   r.alert=r.value>0;r.reason=allowed?"Water, obstruction or fresh hazard":"No confirmed hazard";
   if(f["forecast"]&&!danger)r.reason="Predictive caution: upstream flood forecast";
   break;
 }
 case 4:{
   // 0 all-red after EW, 1 NS, 2 NS yellow, 5 all-red after NS, 3 EW, 4 EW yellow
   bool route=f["route"], emergency=f["urgent"];
   allowed=route && emergency && !f["conflict"];
   bool priority=allowed && req==1;
   r.value=old;
   if(old==1||old==3){
     int duration=(x>=hi||f["ped"])?int(f["maximum"]):int(lo);
     if(age>=duration || (old==1&&!route) || (old==3&&priority&&age>=lo))r.value=old+1;
   }else if(old==2||old==4){
     if(age>=2)r.value=old==2?5:0;
   }else if(age>=2)r.value=(route&&(old==0||priority))?1:3;
   const char* phases[]={"All-red","NS green","NS yellow","EW green","EW yellow","All-red"};
   r.mode=phases[r.value];r.alert=!route||f["conflict"];
   r.reason=!route?"Route restricted or unknown":f["conflict"]?"Conflicting requests":allowed?"Priority at safe clearance":"No emergency request";
   break;
 }
 case 5:{
   if(fault)return deny("Lamp feedback fault");
   allowed=hazard||f["motion"]||x<=f["dark"];
   release=!allowed&&!hold;
   int target=allowed?int(hi):int(lo);
   r.value=hold&&old&&!hazard?std::clamp(old,int(lo),int(hi)):target;
   if(req==1&&allowed)r.value=int(hi);
   r.mode=r.value==hi?"Illuminating":"Safety floor";
   r.reason=allowed?"Motion, low lux or hazard":"Maintain minimum light";
   break;
 }
 case 6:{
   allowed=f["button"]||hazard;
   release=!allowed&&!hold;
   r.value=allowed?int(x):release?0:old; r.alert=r.value>0;
   r.mode=r.alert?"Beacon active":"Standby";
   r.reason=allowed?"Current incident":"No fresh incident";
   break;
 }
 case 10:case 11:case 12:{
   allowed=(x>=hi||f["secondary"])&&mature;
   release=x<=lo&&!f["secondary"]&&!hold;
   r.value=release?0:allowed||active;
   r.alert=r.value;
   r.mode=!r.alert?"Monitoring":x>=hi?"Home alarm":f["secondary"]?"City advisory":"Rechecking";
   r.reason=x>=hi?"Local threshold exceeded":f["secondary"]?"Upstream warning, verify locally":active&&!release?"Waiting for recovery":"Within local band";
   break;
 }
 case 7:case 8:case 9:{
   allowed=(x>=hi||f["secondary"])&&mature;
   release=(x<=lo&&!f["secondary"]&&!hold)||(k==9&&f["collected"]);
   r.value=release?0:allowed||active; r.alert=r.value;
   r.mode=r.alert?(k==7?"Exposure warning":k==8?"Inspect structure":"Request collection"):(k==7?"Sampling":k==8?"Baseline":"Available");
   r.reason=allowed?"Sustained deviation":"Threshold or dwell unmet";
   break;
 }
 default:return deny("Unknown profile");
 }
 r.permit=allowed;
 r.accepted=req==1?allowed:req==0?release:false;
 return r;
}
}
