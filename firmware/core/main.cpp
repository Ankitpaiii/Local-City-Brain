#include "policy.hpp"
#include <iostream>
#include <cstdlib>
// Internal JSONL codec for flat objects with ASCII identifiers and numeric values.
int main(){
 std::string line;
 while(std::getline(std::cin,line)){
   civic::Fields f;
   size_t pos=0;
   while((pos=line.find('"',pos))!=line.npos){
     auto end=line.find('"',++pos), colon=line.find(':',end);
     if(end==line.npos||colon==line.npos) break;
     f[line.substr(pos,end-pos)]=std::strtod(line.c_str()+colon+1,nullptr);
     pos=colon+1;
   }
   if(!f.count("request")){std::cout<<"{}"<<std::endl;continue;}
   auto r=civic::step(f);
   std::cout<<"{\"value\":"<<r.value<<",\"mode\":\""<<r.mode<<"\",\"alert\":"<<r.alert
     <<",\"accepted\":"<<r.accepted<<",\"permit\":"<<r.permit<<",\"reason\":\""<<r.reason<<"\"}"<<std::endl;
 }
}
