(() => {
"use strict";
const audio=new Audio();
audio.preload="none";
audio.volume=.55;
let tracks=[],page="overview",queue=[],index=-1,started=false,currentTrack=null;
let homeTrackId=null,homeTime=0,homeWasPlaying=false;
const $=id=>document.getElementById(id);
const categories={
 homepage:"홈페이지 테마",cafe:"카페 테마",street:"거리 음악",character:"캐릭터 추천",new_menu:"새 메뉴 음악"
};
function el(tag,attrs={},text=""){
 const node=document.createElement(tag);
 for(const [key,value] of Object.entries(attrs))if(key==="className")node.className=value;else if(key==="type")node.type=value;else node.setAttribute(key,value);
 if(text)node.textContent=text;
 return node;
}
function makePlayer(){
 if($("town2070MusicDock"))return;
 const style=el("style");style.textContent=`
#town2070MusicDock{position:fixed;z-index:10020;left:50%;bottom:12px;transform:translateX(-50%);width:min(560px,calc(100vw - 24px));display:flex;align-items:center;gap:9px;padding:9px 12px;background:rgba(17,34,43,.96);color:#fff;border:1px solid #46606b;border-radius:14px;box-shadow:0 8px 30px #07131a35;font:12px system-ui,sans-serif}
#town2070MusicDock button{border:1px solid #617984;background:#263f4b;color:#fff;border-radius:8px;padding:7px 10px;cursor:pointer}
#town2070MusicDock button:disabled{opacity:.4;cursor:not-allowed}
#town2070MusicInfo{min-width:0;flex:1}#town2070MusicTitle{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:700}#town2070MusicStatus{display:block;color:#c0d0d5;font-size:10px;margin-top:2px}
#town2070MusicDock input{width:76px;accent-color:#b7d1d8}
.town-chat-music{margin:10px 0 12px;padding:11px;border:1px solid #dce5e9;border-radius:12px;background:#f7fafb}
.town-chat-music-head{display:flex;flex-direction:column;gap:3px}.town-chat-music-head strong{font-size:12px}.town-chat-music-head span{font-size:10px;color:#687d86}
.town-chat-music-controls{display:flex;gap:7px;margin-top:8px}.town-chat-music-controls select{flex:1;min-width:0;padding:7px;border:1px solid #cbd8dd;border-radius:8px;background:white}
.town-chat-music-controls button{padding:7px 10px;border:1px solid #cbd8dd;border-radius:8px;background:#fff;color:#304b57;font-size:11px}
.town-chat-music-tracks{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.town-chat-music-tracks button{max-width:100%;padding:7px 9px;border:1px solid #d4e0e4;border-radius:8px;background:#fff;color:#2d4854;font-size:11px;text-align:left}
.town-chat-music-tracks button[aria-current="true"]{background:#e2eef1;border-color:#7395a1;font-weight:800}
@media(max-width:480px){#town2070MusicDock{bottom:7px;gap:6px;padding:8px}#town2070MusicDock input{width:55px}#town2070MusicDock button{padding:7px 8px}}
`;
 document.head.append(style);
 const dock=el("div",{id:"town2070MusicDock","aria-label":"TOWN 2070 음악 플레이어"});
 const info=el("div",{id:"town2070MusicInfo"});
 info.append(el("span",{id:"town2070MusicTitle"},"TOWN 2070 음악"),el("span",{id:"town2070MusicStatus"},"음악 목록을 불러오는 중"));
 const play=el("button",{id:"town2070MusicPlay","type":"button"},"재생");
 const next=el("button",{id:"town2070MusicNext","type":"button"},"다음");
 const volume=el("input",{id:"town2070MusicVolume",type:"range",min:"0",max:"1",step:"0.05","aria-label":"음량"});
 volume.value=String(audio.volume);
 dock.append(info,play,next,volume);document.body.append(dock);
 play.addEventListener("click",()=>{if(!currentTrack)playHome();else if(audio.paused)audio.play().then(()=>{started=true;refreshDock();}).catch(()=>setStatus("브라우저에서 재생을 허용해 주세요."));else{audio.pause();refreshDock();}});
 next.addEventListener("click",nextTrack);
 volume.addEventListener("input",()=>audio.volume=Number(volume.value));
 $("townChatMusicCategory")?.addEventListener("change",renderChatTracks);
 $("townChatMusicRefresh")?.addEventListener("click",loadTracks);
}
function setStatus(value){const node=$("town2070MusicStatus");if(node)node.textContent=value;}
function refreshDock(){
 if(!$("town2070MusicDock"))return;
 $("town2070MusicPlay").textContent=audio.paused?"재생":"일시정지";
 $("town2070MusicTitle").textContent=currentTrack?currentTrack.title:"TOWN 2070 음악";
 setStatus(currentTrack?(audio.paused?"일시정지":"재생 중")+" · "+(categories[currentTrack.category]||"음악"):"재생할 음악을 선택해 주세요.");
}
function listFor(category){
 if(category==="homepage")return tracks.filter(t=>t.category==="homepage");
 return tracks.filter(t=>["cafe","street","character","new_menu"].includes(t.category));
}
async function loadTracks(){
 try{
  const response=await fetch("/api/music",{cache:"no-store"});
  const data=await response.json();if(!response.ok)throw new Error(data.error||"음악 목록을 불러오지 못했습니다.");
  tracks=Array.isArray(data.tracks)?data.tracks:[];
  renderChatTracks();
  setStatus(tracks.length?"음악 "+tracks.length+"곡 준비됨":"관리자가 아직 음악을 등록하지 않았습니다.");
  if(page!=="chat"&&!started&&tracks.some(track=>track.category==="homepage"))playHome();
 }catch(error){setStatus(error.message);}
}
function playQueue(nextQueue,startIndex=0){
 if(!nextQueue.length){setStatus("이 분류에 등록된 음악이 없습니다.");return;}
 queue=nextQueue;index=Math.max(0,Math.min(startIndex,queue.length-1));
 playCurrent();
}
function playCurrent(){
 currentTrack=queue[index];if(!currentTrack)return;
 audio.src=currentTrack.url;audio.loop=false;
 audio.play().then(()=>{started=true;refreshDock();renderChatTracks();}).catch(()=>{setStatus("브라우저의 재생 버튼을 눌러 음악을 시작해 주세요.");refreshDock();});
}
function nextTrack(){
 if(!queue.length)return;
 index=(index+1)%queue.length;playCurrent();
}
function playHome(){
 const home=tracks.filter(t=>t.category==="homepage");
 if(!home.length){setStatus("홈페이지 테마 음악이 아직 등록되지 않았습니다.");return;}
 playQueue(home,0);
}
function playChatCategory(category){
 const selected=tracks.filter(t=>t.category===category);
 if(!selected.length){setStatus("선택한 분류에 등록된 음악이 없습니다.");return;}
 playQueue(selected,0);
}
function renderChatTracks(){
 const host=$("townChatMusicTracks"),category=$("townChatMusicCategory")?.value||"cafe";
 if(!host)return;
 host.replaceChildren();
 const selected=tracks.filter(t=>t.category===category);
 if(!selected.length){host.append(el("small",{}, "이 분류에는 아직 등록된 음악이 없습니다."));return;}
 selected.forEach((track,i)=>{
  const label=track.category==="character"&&track.characterName?track.characterName+" · "+track.title:track.title;
  const button=el("button",{type:"button","aria-current":currentTrack?.id===track.id?"true":"false"},label);
  button.addEventListener("click",()=>{const list=tracks.filter(t=>t.category===category);playQueue(list,i);});
  host.append(button);
 });
}
function setPage(id){
 const nextPage=id==="chat"?"chat":"homepage";
 if(nextPage===page)return;
 if(nextPage==="chat"){
  if(currentTrack?.category==="homepage"&&!audio.paused){homeTrackId=currentTrack.id;homeTime=audio.currentTime;homeWasPlaying=true;audio.pause();}
  else homeWasPlaying=false;
  page="chat";
  renderChatTracks();
  const cafeTracks=tracks.filter(track=>track.category==="cafe");
  if(cafeTracks.length)playQueue(cafeTracks,0);
  refreshDock();
  return;
 }
 if(page==="chat"){
  audio.pause();
  page="homepage";
  if(homeWasPlaying&&homeTrackId){
   const home=tracks.filter(t=>t.category==="homepage"),idx=home.findIndex(t=>t.id===homeTrackId);
   if(idx>=0){queue=home;index=idx;currentTrack=home[idx];audio.src=currentTrack.url;audio.currentTime=homeTime;audio.play().then(refreshDock).catch(()=>refreshDock());}
   else playHome();
  }
 }
}
audio.addEventListener("ended",nextTrack);
audio.addEventListener("play",refreshDock);
audio.addEventListener("pause",refreshDock);
window.town2070Music={setPage,refresh:loadTracks,playHome,playChatCategory,playRecommended:(name)=>{const match=tracks.filter(t=>t.category==="character"&&(!t.characterName||t.characterName===name));if(match.length)playQueue(match);else setStatus(name+"에게 연결된 추천 음악이 없습니다.");}};
document.addEventListener("DOMContentLoaded",()=>{makePlayer();loadTracks();setPage(document.querySelector(".page.active")?.id||"overview");});
})();
