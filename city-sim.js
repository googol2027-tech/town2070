(() => {
"use strict";
const KEY="town2070_city_sim_v1";
const $=id=>document.getElementById(id);
const zones=[
 {name:"중앙광장",icon:"city",desc:"상점과 시민 활동이 모이는 도시 중심부"},
 {name:"주거지구",icon:"city",desc:"시민들의 집과 생활 편의시설"},
 {name:"연구·의료지구",icon:"ai",desc:"연구센터와 메디컬센터가 있는 구역"},
 {name:"문화·대학지구",icon:"culture",desc:"대학, 전시장, 공연장이 모인 구역"},
 {name:"녹지·생태지구",icon:"garden",desc:"공원과 옥상 정원, 생태 시설"},
 {name:"모빌리티지구",icon:"transit",desc:"셔틀과 로봇 정비 시설이 있는 구역"}
];
const defaults=[
 {id:"green",name:"친환경 도시 전환",desc:"녹지·재생에너지 예산을 확대합니다.",on:true,impact:"환경 +"},
 {id:"mobility",name:"대중교통 우선 정책",desc:"셔틀 운행과 보행 환경을 개선합니다.",on:true,impact:"교통 +"},
 {id:"welfare",name:"생활 복지 확대",desc:"돌봄과 생활 지원을 강화합니다.",on:false,impact:"만족도 +"},
 {id:"research",name:"미래기술 투자",desc:"연구·교육 분야 투자를 늘립니다.",on:false,impact:"경제 +"}
];
let state;
function load(){try{state=JSON.parse(localStorage.getItem(KEY)||"null")}catch(e){state=null}
 if(!state||state.version!==1)state={version:1,policies:defaults,ballots:{},log:[],activities:{},relations:[],satisfaction:82,economy:76,environment:84,traffic:79};
 state.policies=defaults.map(p=>({...p,on:state.policies?.find(x=>x.id===p.id)?.on??p.on}));
}
function save(){try{localStorage.setItem(KEY,JSON.stringify(state))}catch(e){}}
function people(){return Array.isArray(citizens)?citizens:[]}
function pick(a){return a[Math.floor(Math.random()*a.length)]}
function activity(c){const h=new Date().getHours();if(h<6)return pick(["귀가해 휴식 중","야간 근무 중","잠들어 있습니다"]);if(/대학|학생/.test(c.job||""))return h<18?pick(["수업에 참여 중","도서관에서 공부 중","캠퍼스에서 친구와 대화 중"]):pick(["과제를 정리 중","산책 중","휴식 중"]);if(/카페|운영/.test(c.job||""))return h>=7&&h<20?pick(["가게를 운영 중","손님과 이야기 중","재료를 준비 중"]):"가게를 정리 중";if(/의료|상담/.test(c.job||""))return h>=8&&h<19?pick(["상담 업무 중","시민을 돕는 중","기록을 정리 중"]):"휴식 중";if(/정원/.test(c.job||""))return h>=6&&h<19?pick(["공공 정원을 돌보는 중","식물을 살피는 중","녹지 프로젝트 회의 중"]):"휴식 중";if(/엔지니어|로봇|정비/.test(c.job||""))return h>=8&&h<20?pick(["시설을 점검 중","정비 작업 중","기술 회의 중"]):"개인 연구 중";return h>=9&&h<18?pick(["업무 중","회의 중","자료를 살펴보는 중"]):pick(["휴식 중","외출 중","개인 시간을 보내는 중"])}
function ensure(){people().forEach(c=>{if(!state.activities[c.name])state.activities[c.name]={text:activity(c),zone:pick(zones).name}})}
function tick(){const list=people();if(!list.length)return;const c=pick(list);state.activities[c.name]={text:activity(c),zone:pick(zones).name};const on=state.policies.filter(p=>p.on);state.satisfaction=Math.max(55,Math.min(99,82+(on.some(p=>p.id==="welfare")?3:0)+(on.some(p=>p.id==="green")?3:0)));state.economy=Math.max(50,Math.min(99,76+(on.some(p=>p.id==="research")?5:0)));state.environment=Math.max(50,Math.min(99,84+(on.some(p=>p.id==="green")?6:0)));state.traffic=Math.max(50,Math.min(99,79+(on.some(p=>p.id==="mobility")?8:0)));state.log.unshift({at:Date.now(),text:c.name+" 시민이 "+state.activities[c.name].zone+"에서 "+state.activities[c.name].text+"."});state.log=state.log.slice(0,40);
 if(Math.random()<.12&&list.length>1){const a=pick(list),b=pick(list.filter(x=>x.name!==a.name)),key=[a.name,b.name].sort().join("|");if(!state.relations.some(r=>r.key===key))state.relations.push({key,a:a.name,b:b.name,at:Date.now()})}save();render()}
function render(){const list=people();if(!list.length)return;
 $("citySimStats").innerHTML=[["시민 만족도",state.satisfaction+"%"],["도시 경제",state.economy+"점"],["환경 지수",state.environment+"점"],["교통 원활도",state.traffic+"점"]].map(x=>'<div class="panel stat"><small>'+x[0]+'</small><strong>'+x[1]+'</strong></div>').join("");
 $("citySimMap").innerHTML='<div class="town-map">'+zones.map((z,i)=>'<div class="town-zone zone-'+i+'"><b>'+(window.town2070Icon?window.town2070Icon(z.icon):'')+' '+z.name+'</b><small>'+z.desc+'</small><em>'+list.filter(c=>state.activities[c.name]?.zone===z.name).length+'명 활동 중</em></div>').join("")+'</div><p class="notice">※ 실제 지리 좌표가 아닌 타운 구역 구성 개념도입니다.</p>';
 $("citySimActivities").innerHTML=list.map(c=>{const a=state.activities[c.name]||{};return '<div class="sim-person"><b>'+escapeHtml(c.name)+'</b><span>'+escapeHtml(c.job||"시민")+'</span><p>'+escapeHtml(a.text||activity(c))+'</p><small>'+(window.town2070Icon?window.town2070Icon("location"):"")+' '+escapeHtml(a.zone||"주거지구")+'</small></div>'}).join("");
 $("citySimPolicies").innerHTML=state.policies.map(p=>'<label class="sim-policy"><span><b>'+p.name+'</b><small>'+p.desc+'</small></span><input type="checkbox" data-policy="'+p.id+'" '+(p.on?"checked":"")+'><i>'+p.impact+'</i></label>').join("");
 $("citySimLog").innerHTML=state.log.slice(0,12).map(x=>'<div class="sim-log"><time>'+new Date(x.at).toLocaleTimeString("ko-KR",{hour:"2-digit",minute:"2-digit"})+'</time><span>'+escapeHtml(x.text)+'</span></div>').join("")||'<p class="tiny">아직 기록이 없습니다.</p>';
 $("citySimRelations").innerHTML=state.relations.slice(-8).reverse().map(r=>'<div class="sim-log"><time>관계 변화</time><span>'+escapeHtml(r.a)+' ↔ '+escapeHtml(r.b)+' : 새로운 교류가 발생했습니다.</span></div>').join("")||'<p class="tiny">새로운 교류 기록이 아직 없습니다.</p>';
 const total=Object.values(state.ballots).reduce((a,b)=>a+b,0);$("citySimVoteSummary").textContent=total?"현재 "+total+"표 · "+Object.entries(state.ballots).map(([k,v])=>k+" "+v+"표").join(" / "):"아직 투표가 시작되지 않았습니다."}
function bind(){$("citySimPolicies").addEventListener("change",e=>{const p=state.policies.find(x=>x.id===e.target.dataset.policy);if(p){p.on=e.target.checked;state.log.unshift({at:Date.now(),text:"도시 정책 변경: "+p.name+(p.on?" 시행":" 중단")});save();render()}});$("citySimVote").addEventListener("click",()=>{const choice=$("citySimVoteChoice").value;if(!choice)return;state.ballots[choice]=(state.ballots[choice]||0)+1;state.log.unshift({at:Date.now(),text:"정책 모의투표에 한 표가 기록되었습니다."});save();render()})}
function init(){if(!$("citySimulation")||$("citySimulation").dataset.ready)return;$("citySimulation").dataset.ready="1";load();ensure();bind();render();setInterval(tick,45000)}
window.refreshTown2070CitySimulation=()=>{if(state){ensure();render()}};
window.addEventListener("town2070:citizens-loaded",()=>window.refreshTown2070CitySimulation());
window.addEventListener("load",()=>setTimeout(init,500));
})();