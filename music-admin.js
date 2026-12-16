(() => {
"use strict";
const $=id=>document.getElementById(id),esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
async function api(url,options={}){const r=await fetch(url,{credentials:"same-origin",...options});let d={};try{d=await r.json();}catch{}if(!r.ok)throw new Error(d.error||"음악 관리 요청에 실패했습니다.");return d;}
const mb=n=>(Number(n||0)/1048576).toFixed(2)+"MB";
let tracks=[],orderDirty=false;
function syncAutoplay(value){const control=$("musicAutoplay");if(control)control.value=value===false?"off":"on";}
function renderTracks(){
 const host=$("musicAdminList");if(!host)return;
 host.innerHTML=tracks.map((t,i)=>'<article class="citizen" style="padding:12px;margin:8px 0"><div class="row" style="align-items:center;flex-wrap:wrap"><div style="min-width:0;flex:1"><strong>'+esc(t.title)+'</strong><div class="muted">'+mb(t.byteLength)+' · '+(i+1)+'번째</div></div><div class="row" style="flex:0 0 auto;gap:5px"><button type="button" class="secondary" data-up="'+esc(t.id)+'" '+(i===0?"disabled":"")+' >↑</button><button type="button" class="secondary" data-down="'+esc(t.id)+'" '+(i===tracks.length-1?"disabled":"")+' >↓</button></div><label style="display:flex;align-items:center;gap:6px;margin:0;font-weight:500;flex:0 0 auto"><input type="checkbox" data-publish="'+esc(t.id)+'" '+(t.published?'checked':'')+' style="width:auto">공개</label><button type="button" class="secondary" data-delete="'+esc(t.id)+'">삭제</button></div><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px;margin-top:12px"><label>장르<input data-genre="'+esc(t.id)+'" maxlength="60" value="'+esc(t.genre||"")+'" placeholder="예: Synthwave, Ambient"></label><label>분위기<input data-mood="'+esc(t.id)+'" maxlength="80" value="'+esc(t.mood||"")+'" placeholder="예: 도시의 야경, 차분함"></label></div><label style="display:block;margin-top:8px">곡 설명<textarea data-description="'+esc(t.id)+'" maxlength="500" rows="3" placeholder="곡의 특징이나 창작 배경">'+esc(t.description||'')+'</textarea></label><label>창작자·공동 창작자<input data-credit="'+esc(t.id)+'" maxlength="160" value="'+esc(t.credit||'')+'" placeholder="예: 작사·작곡: 소민 × TOWN 2070 중앙 AI"></label><label>가사<textarea data-lyrics="'+esc(t.id)+'" maxlength="8000" rows="9" placeholder="가사가 없는 연주곡은 비워 두세요">'+esc(t.lyrics||'')+'</textarea></label><button type="button" class="secondary" data-save-meta="'+esc(t.id)+'" style="margin-top:8px">곡 정보·가사 저장</button></article>').join("")||'<p class="muted">등록된 음악이 없습니다.</p>';
 if(tracks.length)host.insertAdjacentHTML("beforeend",'<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:12px"><button type="button" id="musicSaveOrder" '+(orderDirty?"":"disabled")+' >재생 순서 저장</button><span class="muted">'+(orderDirty?"순서가 변경되었습니다. 저장해야 홈페이지에 반영됩니다.":"↑ ↓ 버튼으로 순서를 바꾼 뒤 저장하세요.")+'</span></div>');
 host.querySelectorAll("[data-save-meta]").forEach(button=>button.onclick=async()=>{
  const id=button.dataset.saveMeta,genre=host.querySelector('[data-genre="'+id+'"]').value.trim(),mood=host.querySelector('[data-mood="'+id+'"]').value.trim(),description=host.querySelector('[data-description="'+id+'"]').value.trim(),credit=host.querySelector('[data-credit="'+id+'"]').value.trim(),lyrics=host.querySelector('[data-lyrics="'+id+'"]').value.trim();button.disabled=true;
  try{await api("/api/music",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"metadata",id,genre,mood,description,credit,lyrics})});$("musicAdminStatus").textContent="음악 정보 저장 완료 · 홈페이지 정적 파일 재배포 대기 중";await load();}
  catch(e){$("musicAdminStatus").textContent=e.message;button.disabled=false;}
 });
 host.querySelectorAll("[data-up],[data-down]").forEach(button=>button.onclick=()=>{const id=button.dataset.up||button.dataset.down,index=tracks.findIndex(t=>t.id===id),delta=button.dataset.up?-1:1,target=index+delta;if(index<0||target<0||target>=tracks.length)return;[tracks[index],tracks[target]]=[tracks[target],tracks[index]];orderDirty=true;renderTracks();});
 $("musicSaveOrder")?.addEventListener("click",async()=>{const button=$("musicSaveOrder");button.disabled=true;try{await api("/api/music",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"reorder",ids:tracks.map(t=>t.id)})});orderDirty=false;await load();$("musicAdminStatus").textContent="재생 순서 저장 완료 · 홈페이지 정적 파일 재배포 대기 중";}catch(e){button.disabled=false;$("musicAdminStatus").textContent=e.message;}});
 host.querySelectorAll("[data-publish]").forEach(input=>input.onchange=async()=>{try{await api("/api/music",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"publish",id:input.dataset.publish,published:input.checked})});$("musicAdminStatus").textContent="공개 설정 저장 완료 · 홈페이지 재배포 대기 중";}catch(e){input.checked=!input.checked;$("musicAdminStatus").textContent=e.message;}});
 host.querySelectorAll("[data-delete]").forEach(button=>button.onclick=async()=>{if(!confirm("이 음악 파일과 재생목록 항목을 삭제할까요?"))return;button.disabled=true;try{await api("/api/music",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"delete",id:button.dataset.delete})});await load();$("musicAdminStatus").textContent="음악 삭제 완료 · 홈페이지 재배포 대기 중";}catch(e){button.disabled=false;$("musicAdminStatus").textContent=e.message;}});
}
async function load(){
 const host=$("musicAdminList");if(!host)return;host.textContent="목록을 불러오는 중…";
 try{
  const d=await api("/api/music?admin=1");tracks=d.tracks||[];orderDirty=false;
  const total=tracks.reduce((n,t)=>n+Number(t.byteLength||0),0),cumulative=Number(d.storage?.cumulativeUploadedBytes||0),maxCumulative=Number(d.storage?.maxCumulativeBytes||500*1048576),remaining=Math.max(0,maxCumulative-cumulative);
  syncAutoplay(d.autoplay);
  $("musicAdminStatus").textContent=tracks.length+"/7곡 · 현재 등록 "+mb(total)+"/105MB · 누적 업로드(삭제 파일 포함) "+mb(cumulative)+"/"+mb(maxCumulative)+" · 누적 잔여 한도 "+mb(remaining);
  renderTracks();
 }catch(e){host.textContent=e.message;$("musicAdminStatus").textContent=e.message;}
}
function init(){
 const form=$("musicUploadForm");if(!form||form.dataset.ready)return;form.dataset.ready="1";
 form.onsubmit=async e=>{
  e.preventDefault();const button=$("musicUploadButton"),file=$("musicFile").files?.[0];
  if(!file){$("musicAdminStatus").textContent="MP3 또는 MP4 파일을 선택해 주세요.";return;}
  const extension=file.name.toLowerCase().split(".").pop();
  if(!["mp3","mp4"].includes(extension)){$("musicAdminStatus").textContent="MP3 또는 MP4 파일만 업로드할 수 있습니다.";return;}
  if(file.size>15*1048576){$("musicAdminStatus").textContent="음악 파일은 곡당 15MB 이하여야 합니다.";return;}
  button.disabled=true;$("musicAdminStatus").textContent="음악 파일을 준비하고 GitHub에 저장하고 있습니다…";
  try{
   const dataUrl=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result||""));reader.onerror=()=>reject(new Error("파일을 읽지 못했습니다."));reader.readAsDataURL(file);});
   const contentBase64=dataUrl.split(",")[1]||"";
   await api("/api/music",{method:"POST",headers:{
    "Content-Type":"application/vnd.town2070.music+base64",
    "X-Music-Title":encodeURIComponent($("#musicTitle").value.trim()),
    "X-Music-Filename":encodeURIComponent(file.name),
    "X-Music-Byte-Length":String(file.size)
   },body:contentBase64});
   form.reset();await load();$("musicAdminStatus").textContent="음악 업로드 완료 · 홈페이지 정적 파일 재배포 대기 중";
  }catch(err){$("musicAdminStatus").textContent=err.message;}
  finally{button.disabled=false;}
 };
 $("musicReloadButton")?.addEventListener("click",load);
 $("musicAutoplaySave")?.addEventListener("click",async()=>{
  const button=$("musicAutoplaySave");button.disabled=true;
  try{const d=await api("/api/music",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"settings",autoplay:$("musicAutoplay").value==="on"})});$("musicAdminStatus").textContent=d.autoplay?"자동 재생 설정 저장 완료 · 홈페이지 방문 시 자동 재생을 시도합니다.":"자동 재생 해제 완료 · 방문자가 음악 버튼을 눌러야 재생됩니다.";}
  catch(e){$("musicAdminStatus").textContent=e.message;}
  finally{button.disabled=false;}
 });
 load();
}
const editor=$("editor");
if(editor){const observer=new MutationObserver(()=>{if(!editor.classList.contains("hidden"))init();});observer.observe(editor,{attributes:true,attributeFilter:["class"]});if(!editor.classList.contains("hidden"))init();}
})();