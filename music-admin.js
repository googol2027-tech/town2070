(() => {
"use strict";
const $=id=>document.getElementById(id);
let initialized=false;
const esc=value=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const labels={homepage:"홈페이지",cafe:"카페",street:"거리",character:"캐릭터",new_menu:"신규 메뉴"};
function bytes(value){return (Number(value||0)/1024/1024).toFixed(2)+"MB";}
async function api(url,options={}){
 const response=await fetch(url,{credentials:"same-origin",...options});
 let data={};try{data=await response.json();}catch{}
 if(!response.ok)throw new Error(data.error||"음악 관리 요청에 실패했습니다.");
 return data;
}
async function load(){
 const host=$("musicAdminList");if(!host)return;
 host.innerHTML='<p class="muted">음악 목록을 불러오는 중…</p>';
 try{
  const data=await api("/api/music?admin=1");
  const tracks=Array.isArray(data.tracks)?data.tracks:[];
  const groups={homepage:0,chat:0,new_menu:0};
  tracks.forEach(t=>{if(t.category==="homepage")groups.homepage++;else if(t.category==="new_menu")groups.new_menu++;else groups.chat++;});
  $("musicAdminStatus").textContent="전체 "+tracks.length+"/15곡 · 홈페이지 "+groups.homepage+"/5곡 · 시민 대화 "+groups.chat+"/5곡 · 신규 메뉴 "+groups.new_menu+"/5곡";
  if(!tracks.length){host.innerHTML='<p class="muted">등록된 음악이 없습니다.</p>';return;}
  host.innerHTML=tracks.map(t=>'<article class="citizen" style="padding:12px;margin:8px 0"><div class="row" style="align-items:center"><div><strong>'+esc(t.title)+'</strong><div class="muted">'+esc(labels[t.category]||t.category)+(t.characterName?' · '+esc(t.characterName):'')+' · '+bytes(t.byte_length)+'</div></div><label style="display:flex;align-items:center;gap:6px;margin:0;font-weight:500"><input type="checkbox" data-music-publish="'+esc(t.id)+'" '+(Number(t.published)===1?'checked':'')+' style="width:auto">공개</label><button type="button" class="secondary" data-music-delete="'+esc(t.id)+'">삭제</button></div></article>').join("");
  host.querySelectorAll("[data-music-publish]").forEach(input=>input.addEventListener("change",async()=>{try{await api("/api/music",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"publish",id:input.dataset.musicPublish,published:input.checked})});}catch(error){input.checked=!input.checked;$("musicAdminStatus").textContent=error.message;}}));
  host.querySelectorAll("[data-music-delete]").forEach(button=>button.addEventListener("click",async()=>{if(!confirm("이 음악 파일과 등록 정보를 삭제할까요?"))return;button.disabled=true;try{await api("/api/music",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"delete",id:button.dataset.musicDelete})});await load();}catch(error){button.disabled=false;$("musicAdminStatus").textContent=error.message;}}));
 }catch(error){host.innerHTML='<p class="muted">'+esc(error.message)+'</p>';$("musicAdminStatus").textContent=error.message;}
}
function init(){
 if(initialized||!$("musicUploadForm"))return;initialized=true;
 $("musicUploadForm").addEventListener("submit",async event=>{
  event.preventDefault();
  const button=$("musicUploadButton"),status=$("musicAdminStatus"),file=$("musicFile").files?.[0];
  if(!file){status.textContent="MP3 파일을 선택해 주세요.";return;}
  if(file.size>10*1024*1024){status.textContent="음악 파일은 10MB 이하여야 합니다.";return;}
  const form=new FormData();form.append("title",$("musicTitle").value.trim());form.append("category",$("musicCategory").value);form.append("characterName",$("musicCharacter").value.trim());form.append("file",file,file.name);
  button.disabled=true;status.textContent="원본 음악 파일을 저장하고 있습니다.";
  try{await api("/api/music",{method:"POST",body:form});$("musicUploadForm").reset();status.textContent="음악을 등록했습니다.";await load();window.town2070Music?.refresh();}
  catch(error){status.textContent=error.message;}
  finally{button.disabled=false;}
 });
 $("musicReloadButton")?.addEventListener("click",load);
 load();
}
const editor=$("editor");
if(editor){
 const observer=new MutationObserver(()=>{if(!editor.classList.contains("hidden"))init();});
 observer.observe(editor,{attributes:true,attributeFilter:["class"]});
 if(!editor.classList.contains("hidden"))init();
}
})();
