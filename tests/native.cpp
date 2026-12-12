#include "../firmware/core/policy.hpp"
#include <cassert>
#include <iostream>
int main(){
 civic::Fields f={{"kind",1},{"power",1},{"valid",1},{"fresh",1},{"request",1},{"wet",1},{"x",40},{"high",40},{"low",25},{"critical",70},{"age",5},{"cooldown",3},{"streak",2},{"debounce",2}};
 assert(civic::step(f).value==1);
 f["old"]=1; f["x"]=30;assert(civic::step(f).value==1);
 f["x"]=25;assert(civic::step(f).value==0);
 for(const char* k:{"wet","valid","power","fresh"}){
  f["x"]=85;f[k]=0;assert(!civic::step(f).value&&!civic::step(f).accepted);f[k]=1;
 }
 f["kind"]=4;f["route"]=0;f["urgent"]=1;f["old"]=3;
 for(int a=0;a<40;a++){f["age"]=a;auto r=civic::step(f);assert(!r.accepted&&r.value!=1);}
 std::cout<<"Native policy checks passed\n";
}
