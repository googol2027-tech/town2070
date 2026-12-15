(() => {
"use strict";
const audio=new Audio();
audio.preload="none";
audio.volume=.55;
let tracks=[],index=-1,autoplayAttempted=false;
const $=id=>document.getElementById(id);
const el=(tag,attrs={},text="")=>{
  const node=document.createElement(tag);
  for(const [key,value] of Object.entries(attrs))node.setAttribute(key,value);
  if(text)node.textContent=text;
  return node;
};
function render(){
  if($("town2070MusicDock"))return;
  const style=el("style");
  style.textContent=`
  #town2070MusicCompact{display:inline-flex;align-items:center;gap:5px;margin-left:8px;padding:5px 8px;border:1px solid #dce6ea;border-radius:9px;background:#fff;color:#345563;font:11px Inter,Pretendard,"Noto Sans KR",system-ui,sans-serif;cursor:pointer}
  #town2070MusicCompact:hover{background:#edf4f6}
  #town2070MusicCompact svg{width:15px;height:15px;display:block}
  #town2070MusicDock{position:fixed;z-index:10020;right:22px;bottom:18px;width:min(510px,calc(100vw - 32px));display:none;grid-template-columns:minmax(110px,1fr) minmax(100px,1.15fr) auto;align-items:center;gap:10px;padding:11px 13px;background:rgba(255,255,255,.97);color:#17232d;border:1px solid #dce6ea;border-radius:15px;box-shadow:0 8px 28px rgba(22,44,57,.14);font:12px Inter,Pretendard,"Noto Sans KR",system-ui,sans-serif;backdrop-filter:blur(12px)}
  #town2070MusicDock.is-expanded{display:grid}
  #town2070MusicInfo{min-width:0}
  #town2070MusicTitle{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:800;color:#1d4656}
  #town2070MusicMeta{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#607d89;font-size:10px;margin-top:3px}
  #town2070MusicStatus{display:block;color:#82919a;font-size:10px;margin-top:4px;white-space:nowrap}
  #town2070MusicSelect{width:100%;min-width:0;border:1px solid #e1e9ec;background:#f8fafb;color:#344b56;border-radius:9px;padding:8px 25px 8px 9px;font:inherit;cursor:pointer}
  #town2070MusicControls{display:flex;align-items:center;gap:5px}
  #town2070MusicDock button{width:34px;height:34px;border:1px solid #dce6ea;background:#f7f9fa;color:#345563;border-radius:10px;font-size:15px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;justify-content:center}
  #town2070MusicDock button:hover:not(:disabled){background:#eaf2f5;border-color:#b9cdd5}
  #town2070MusicDock button:disabled,#town2070MusicSelect:disabled{opacity:.4;cursor:not-allowed}
  #town2070MusicDock #town2070MusicPlay{width:39px;background:#1d596d;color:#fff;border-color:#1d596d;font-size:17px}
  #town2070MusicDock #town2070MusicPlay:hover:not(:disabled){background:#164658}
  #town2070MusicDock button:focus-visible,#town2070MusicSelect:focus-visible,#town2070MusicCompact:focus-visible{outline:2px solid #6f9eae;outline-offset:2px}
  #town2070MusicHide{width:27px;height:27px;font-size:12px;border-radius:8px}
  #town2070MusicDetailsButton svg{width:18px;height:18px;display:block}
  #town2070MusicDetails{position:fixed;z-index:10021;right:22px;bottom:88px;width:min(510px,calc(100vw - 32px));max-height:65vh;overflow:auto;padding:18px;background:#fff;color:#17232d;border:1px solid #dce6ea;border-radius:15px;box-shadow:0 8px 28px rgba(22,44,57,.18);font:13px Inter,Pretendard,"Noto Sans KR",system-ui,sans-serif}#town2070MusicDetails[hidden]{display:none}#town2070MusicDetails h3{margin:0 0 12px;font-size:17px}#town2070MusicDetails p{margin:7px 0;line-height:1.6}#town2070MusicDetails pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;line-height:1.7;margin:8px 0 0}#town2070MusicDetailsClose{float:right;border:0;background:#f1f4f5;border-radius:8px;padding:5px 9px;cursor:pointer}
  @media(max-width:560px){
    #town2070MusicDock{right:10px;left:10px;bottom:max(9px,env(safe-area-inset-bottom));width:auto;grid-template-columns:minmax(0,1fr) auto;gap:7px;padding:9px 10px;border-radius:13px}
    #town2070MusicInfo{grid-column:1;grid-row:1}
    #town2070MusicSelect{grid-column:1;grid-row:2;padding:7px 24px 7px 8px}
    #town2070MusicControls{grid-column:2;grid-row:1 / span 2;flex-wrap:wrap;justify-content:flex-end;max-width:150px}
    #town2070MusicDock button{width:32px;height:34px}
    #town2070MusicDock #town2070MusicPlay{width:38px}
  }`;
  const compact=el("button",{id:"town2070MusicCompact",type:"button","aria-label":"음악 플레이어 열기",title:"음악 플레이어"});
  compact.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>';
  compact.onclick=()=>setExpanded(true);
  const topRight=document.querySelector(".topright");
  if(topRight)topRight.append(compact);
  else document.body.prepend(compact);
  const dock=el("div",{id:"town2070MusicDock","aria-label":"TOWN 2070 홈페이지 음악 플레이어"});
  const info=el("div",{id:"town2070MusicInfo"});
  info.append(
    el("span",{id:"town2070MusicTitle"},"TOWN 2070 음악"),
    el("span",{id:"town2070MusicMeta"},"도시의 일상 속 음악"),
    el("span",{id:"town2070MusicStatus","aria-live":"polite"},"음악 목록을 불러오는 중")
  );
  const select=el("select",{id:"town2070MusicSelect","aria-label":"재생할 음악 선택"});
  const controls=el("div",{id:"town2070MusicControls"});
  const prev=el("button",{id:"town2070MusicPrev",type:"button","aria-label":"이전 곡",title:"이전 곡"},"Ⅱ◀");
  const play=el("button",{id:"town2070MusicPlay",type:"button","aria-label":"재생",title:"재생"},"▶");
  const next=el("button",{id:"town2070MusicNext",type:"button","aria-label":"다음 곡",title:"다음 곡"},"▶Ⅱ");
  const hide=el("button",{id:"town2070MusicHide",type:"button","aria-label":"플레이어 숨기기",title:"플레이어 숨기기"},"⌄");
  const details=el("button",{id:"town2070MusicDetailsButton",type:"button","aria-label":"곡 정보와 가사 보기",title:"곡 정보와 가사"});
  const detailsIcon=document.createElementNS("http://www.w3.org/2000/svg","svg");
  detailsIcon.setAttribute("viewBox","0 0 24 24");
  detailsIcon.setAttribute("width","18");
  detailsIcon.setAttribute("height","18");
  detailsIcon.setAttribute("fill","none");
  detailsIcon.setAttribute("stroke","currentColor");
  detailsIcon.setAttribute("stroke-width","1.8");
  detailsIcon.setAttribute("stroke-linecap","round");
  detailsIcon.setAttribute("stroke-linejoin","round");
  const detailsCircle=document.createElementNS("http://www.w3.org/2000/svg","circle");
  detailsCircle.setAttribute("cx","12");detailsCircle.setAttribute("cy","12");detailsCircle.setAttribute("r","9");
  const detailsStem=document.createElementNS("http://www.w3.org/2000/svg","path");
  detailsStem.setAttribute("d","M12 11v5");
  const detailsDot=document.createElementNS("http://www.w3.org/2000/svg","path");
  detailsDot.setAttribute("d","M12 8h.01");
  detailsIcon.append(detailsCircle,detailsStem,detailsDot);
  details.append(detailsIcon);
  details.onclick=()=>toggleTrackDetails();
  prev.onclick=()=>choose(index-1);
  next.onclick=()=>choose(index+1);
  select.onchange=()=>choose(Number(select.value),false);
  play.onclick=()=>{
    if(index<0){choose(0);return;}
    if(audio.paused)audio.play().catch(()=>status("재생 버튼을 다시 눌러 주세요."));
    else audio.pause();
  };
  hide.onclick=()=>setExpanded(false);
  controls.append(prev,play,next,details,hide);
  dock.append(info,select,controls);
  document.head.append(style);
  document.body.append(dock);
  const detailsPanel=el("section",{id:"town2070MusicDetails",hidden:""});
  const closeDetails=el("button",{id:"town2070MusicDetailsClose",type:"button"},"닫기");
  closeDetails.onclick=()=>{detailsPanel.hidden=true;};
  detailsPanel.append(closeDetails,el("div",{id:"town2070MusicDetailsContent"}));
  document.body.append(detailsPanel);
}
function toggleTrackDetails(){
  const panel=$("town2070MusicDetails"),content=$("town2070MusicDetailsContent"),track=tracks[index];
  if(!panel||!content||!track)return;
  content.replaceChildren();
  const heading=el("h3",{},track.title);content.append(heading);
  const line=(label,value)=>{if(!value)return;const p=el("p");const strong=el("strong",{},label+" ");p.append(strong,document.createTextNode(value));content.append(p);};
  line("장르:",track.genre);line("분위기:",track.mood);line("창작:",track.credit);line("곡 설명:",track.description);
  content.append(el("h4",{},"가사"));
  content.append(el("pre",{},track.lyrics||"가사가 없는 연주곡입니다."));
  panel.hidden=false;
}
function setExpanded(expanded){
  const dock=$("town2070MusicDock"),compact=$("town2070MusicCompact");
  if(!dock||!compact)return;
  dock.classList.toggle("is-expanded",expanded);
  compact.hidden=expanded;
  compact.setAttribute("aria-expanded",String(expanded));
}
function status(message){
  const node=$("town2070MusicStatus");
  if(node)node.textContent=message;
}
function refresh(){
  if(!$("town2070MusicDock"))return;
  const track=tracks[index];
  $("town2070MusicTitle").textContent=track?.title||"TOWN 2070 음악";
  $("town2070MusicMeta").textContent=track?[track.genre,track.mood].filter(Boolean).join(" · ")||"장르 정보 미등록":"도시의 일상 속 음악";
  $("town2070MusicPlay").textContent=audio.paused?"▶":"Ⅱ";
  $("town2070MusicPlay").setAttribute("aria-label",audio.paused?"재생":"일시정지");
  $("town2070MusicPlay").title=audio.paused?"재생":"일시정지";
  $("town2070MusicPrev").disabled=$("town2070MusicNext").disabled=$("town2070MusicPlay").disabled=tracks.length===0;
  $("town2070MusicSelect").disabled=tracks.length===0;
  if(track)status((audio.paused?"일시정지":"재생 중")+" · "+(index+1)+"/"+tracks.length+"곡");
  else status(tracks.length?"곡을 선택해 주세요.":"등록된 홈페이지 음악이 없습니다.");
}
function choose(nextIndex,autoplay=true){
  if(!tracks.length)return;
  index=(nextIndex+tracks.length)%tracks.length;
  $("town2070MusicSelect").value=String(index);
  audio.src=tracks[index].url;
  refresh();
  if(autoplay)audio.play().catch(()=>status("재생 버튼을 눌러 음악을 시작해 주세요."));
}
async function load(){
  try{
    const response=await fetch("/api/music",{cache:"no-store"});
    if(!response.ok)throw new Error("음악 목록을 불러오지 못했습니다.");
    const data=await response.json();
    tracks=(data.tracks||[]).filter(track=>track&&track.published!==false&&track.url&&track.title)
      .slice(0,7);
    const select=$("town2070MusicSelect");
    if(!select)return;
    select.replaceChildren();
    tracks.forEach((track,i)=>select.append(el("option",{value:String(i)},track.title+(track.genre?" · "+track.genre:""))));
    if(index>=tracks.length){index=-1;audio.pause();audio.removeAttribute("src");}
    if(index>=0)select.value=String(index);
    if(data.autoplay===true&&!autoplayAttempted&&tracks.length){
      autoplayAttempted=true;
      choose(0,true);
      return;
    }
    refresh();
  }catch(error){status(error.message);}
}
audio.addEventListener("play",refresh);
audio.addEventListener("pause",refresh);
audio.addEventListener("ended",()=>choose(index+1));
function initMusicPlayer(){render();load();}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",initMusicPlayer,{once:true});
else initMusicPlayer();
window.town2070Music={
  refresh:load,
  play:()=>index<0?choose(0):audio.play(),
  pause:()=>audio.pause(),
  next:()=>choose(index+1),
  previous:()=>choose(index-1)
};
})();