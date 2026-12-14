const citizenAuthDialog=document.getElementById("citizenAuthDialog");
let currentCitizenAccount=null, pendingAvatarData="", pendingAvatarFile=null;
let nicknameCheckedValue="", profileNicknameCheckedValue="", usernameCheckedValue="";
const $citizen=id=>document.getElementById(id);
// Use a regular overlay and size it to the browser's actually visible viewport.
function syncCitizenAuthViewport(){
 const vv=window.visualViewport;
 const root=document.documentElement;
 if(vv){
  root.style.setProperty("--citizen-vv-top",vv.offsetTop+"px");
  root.style.setProperty("--citizen-vv-left",vv.offsetLeft+"px");
  root.style.setProperty("--citizen-vv-width",vv.width+"px");
  root.style.setProperty("--citizen-vv-height",vv.height+"px");
 }else{
  root.style.setProperty("--citizen-vv-top","0px");
  root.style.setProperty("--citizen-vv-left","0px");
  root.style.setProperty("--citizen-vv-width",document.documentElement.clientWidth+"px");
  root.style.setProperty("--citizen-vv-height",window.innerHeight+"px");
 }
}
syncCitizenAuthViewport();
if(window.visualViewport){
 window.visualViewport.addEventListener("resize",syncCitizenAuthViewport);
 window.visualViewport.addEventListener("scroll",syncCitizenAuthViewport);
}
window.addEventListener("resize",syncCitizenAuthViewport);
Object.defineProperty(citizenAuthDialog,"open",{configurable:true,get(){return this.hasAttribute("open");}});
citizenAuthDialog.showModal=function(){syncCitizenAuthViewport();this.setAttribute("open","");document.body.classList.add("citizen-modal-open");};
citizenAuthDialog.close=function(){this.removeAttribute("open");document.body.classList.remove("citizen-modal-open");};
function citizenAuthSwitch(mode){
 const login=mode==="login";
 $citizen("citizenLoginForm").classList.toggle("hidden",!login);
 $citizen("citizenRegisterForm").classList.toggle("hidden",login);
 $citizen("citizenProfilePanel").classList.add("hidden");
 $citizen("citizenWelcomePanel").classList.add("hidden");
 $citizen("citizenLoginTab").classList.toggle("active",login);
 $citizen("citizenRegisterTab").classList.toggle("active",!login);
 $citizen(login?"citizenLoginError":"citizenRegisterError").textContent="";
}
function citizenAuthOpen(mode="login"){
 citizenAuthSwitch(mode);
 if(!citizenAuthDialog.open)citizenAuthDialog.showModal();
}
function citizenshipLabel(type){return type==="special"?"특별시민권":type==="general"?"일반시민권":"시민권 취득 전";}
function renderCitizenCard(account){
 const special=account.citizenshipType==="special",general=account.citizenshipType==="general";
 const title=special?"SPECIAL CITIZEN":general?"GENERAL CITIZEN":"TOWN RESIDENT";
 const portrait=account.avatarUrl||account.avatarDataUrl||"";
 return '<div class="citizen-id-card '+(special?"special":"")+'"><div class="card-top">TOWN 2070 · CIVIC IDENTITY</div><div class="card-title">'+title+'</div><div class="card-body">'+(portrait?'<img class="card-photo" src="'+portrait+'" alt="프로필 사진">':'')+'<div><div class="card-label">CITIZEN NAME</div><div class="card-name">'+escapeHtml(account.nickname||account.username)+'</div><div class="card-label" style="margin-top:8px">'+citizenshipLabel(account.citizenshipType)+'</div></div></div><div class="card-number">ID · '+escapeHtml(String(account.id||"").slice(0,8).toUpperCase())+'</div><div class="card-seal">✦</div></div>';
}
function renderCitizenAccount(account){
 currentCitizenAccount=account||null;
 const openButton=$citizen("citizenAuthOpen"),summary=$citizen("citizenAccountSummary");
 if(!account){openButton.classList.remove("hidden");summary.classList.add("hidden");return;}
 openButton.classList.add("hidden");summary.classList.remove("hidden");
 const isSpecial=account.citizenshipType==="special";
 const isGeneral=account.citizenshipType==="general";
 const visitRequired=isGeneral?30:7, talkRequired=isGeneral?30:7;
 const progress=isGeneral?(account.specialProgress||{visitDays:0,conversationDays:0}):{visitDays:account.visitDays||0,conversationDays:account.conversationDays||0};
 const unread=Number(account.unreadMessageCount||0);
 summary.innerHTML='<strong>'+escapeHtml(account.nickname||account.username)+'</strong> · '+citizenshipLabel(account.citizenshipType)+
  (isSpecial?'<small>특별시민권이 발급되었습니다.</small>':'<small>'+ (isGeneral?'특별시민 후보 조건':'일반시민권 취득 조건') +' · 출석 '+Number(progress.visitDays||0)+'/'+visitRequired+'일 · 하루 1회 대화 '+Number(progress.conversationDays||0)+'/'+talkRequired+'일</small>')+
  (account.citizenshipType==="special"?'<button type="button" id="citizenEventOpen">도시 사건 등록</button>':'')+
  '<button type="button" id="citizenProfileOpen">개인정보 수정 · 메시지함'+(unread?' <span class="admin-unread-badge">'+(unread>99?'99+':unread)+'</span>':'')+'</button><button type="button" id="citizenLogoutButton">로그아웃</button>';
 if(account.citizenshipType==="special")$citizen("citizenEventOpen").addEventListener("click",openCitizenEventDialog);
 $citizen("citizenProfileOpen").addEventListener("click",openCitizenProfile);
 $citizen("citizenLogoutButton").addEventListener("click",citizenLogout);
}
const CITIZENSHIP_NOTICE_PREFIX="town2070_citizenship_issued_v2:";
let pendingArchiveDeletionNotices=[];
let pendingCitizenshipStatusNotices=[];
let citizenshipLoginBaselineChecked=false;
let activeArchiveDeletionNotice=null;
let activeCitizenshipStatusNotice=null;
let archiveDeletionNoticeLoading=false;
const acknowledgedArchiveNoticeIds=new Set();
const acknowledgingArchiveNoticeIds=new Set();
function archiveNoticeKey(item){
 return String(item?.title||"").trim()+"\\n"+String(item?.body||"").replace(/\s+/g," ").trim();
}
async function silentlyAcknowledgeDuplicateNotice(id){
 if(!id||acknowledgingArchiveNoticeIds.has(id)||acknowledgedArchiveNoticeIds.has(id))return;
 acknowledgingArchiveNoticeIds.add(id);
 try{
  const response=await fetch("/api/citizen?action=acknowledge-login-notice",{
   method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({id})
  });
  const data=await response.json();
  if(!response.ok||data.acknowledged!==true)throw new Error(data.error||"중복 안내 확인 처리 실패");
  acknowledgedArchiveNoticeIds.add(id);
 }catch(error){console.warn("중복 아카이브 안내 정리 실패:",error);}
 finally{acknowledgingArchiveNoticeIds.delete(id);}
}
function showCitizenshipStatusNotice(account,kind,occurredAt){
 const name=escapeHtml(account.nickname||account.username);
 let title="",message="";
 if(kind==="revoke_special"){
  title="특별시민권 박탈 안내";
  message="<strong>"+name+"</strong>님, 타운 2070 정책에 따라 <strong>특별시민권이 박탈</strong>되었습니다. 일반시민권은 유지됩니다.";
 }else if(kind==="revoke_general"){
  title="일반시민권 박탈 안내";
  message="<strong>"+name+"</strong>님, 타운 2070 정책에 따라 <strong>일반시민권이 박탈</strong>되었습니다. 현재 계정은 방문자 상태입니다.";
 }else if(kind==="first_general"){
  title="일반시민권 취득을 축하합니다!";
  message="축하합니다, <strong>"+name+"</strong>님! 타운 2070의 정식 시민이 되셨습니다.";
 }else if(kind==="reacquire_general"||kind==="reacquire_special"){
  const special=kind==="reacquire_special";
  title=special?"특별시민권 재취득 안내":"일반시민권 재취득 안내";
  message="<strong>"+name+"</strong>님, 박탈되었던 "+(special?"특별시민권":"일반시민권")+"을 다시 취득했습니다.";
 }else{
  const special=kind==="grant_special";
  title=special?"특별시민권 취득을 축하합니다!":"일반시민권 취득 안내";
  message=special
   ? "축하합니다, <strong>"+name+"</strong>님! 타운 2070의 특별시민이 되셨습니다."
   : "<strong>"+name+"</strong>님, 일반시민권을 취득했습니다.";
 }
 pendingCitizenshipStatusNotices.push({title,message,created_at:occurredAt||new Date().toISOString()});
}
async function loadArchiveDeletionNotices(){
 if(!currentCitizenAccount||archiveDeletionNoticeLoading)return;
 archiveDeletionNoticeLoading=true;
 try{
  const response=await fetch("/api/citizen?action=pending-login-notices",{credentials:"same-origin",cache:"no-store"});
  const data=await response.json();
  if(!response.ok)throw new Error(data.error||"삭제 안내를 불러오지 못했습니다.");
  const notices=Array.isArray(data.notices)?data.notices:[];
  const knownIds=new Set([...(activeArchiveDeletionNotice?[activeArchiveDeletionNotice.id]:[]),...pendingArchiveDeletionNotices.map(item=>item.id),...acknowledgedArchiveNoticeIds,...acknowledgingArchiveNoticeIds]);
  const knownContent=new Set([
   ...(activeArchiveDeletionNotice?[archiveNoticeKey(activeArchiveDeletionNotice)]:[]),
   ...pendingArchiveDeletionNotices.map(archiveNoticeKey)
  ]);
  for(const notice of notices){
   if(!notice?.id||knownIds.has(notice.id))continue;
   const key=archiveNoticeKey(notice);
   if(knownContent.has(key)){
    await silentlyAcknowledgeDuplicateNotice(notice.id);
    continue;
   }
   knownIds.add(notice.id);
   knownContent.add(key);
   pendingArchiveDeletionNotices.push(notice);
  }
 }catch(error){console.warn("아카이브 삭제 안내 확인 실패:",error);}
 finally{archiveDeletionNoticeLoading=false;showNextCitizenNotice();}
}
function showNextCitizenNotice(){
 const dialog=$citizen("citizenshipCelebrationDialog");
 if(dialog?.open||activeArchiveDeletionNotice||activeCitizenshipStatusNotice)return;
 const archive=pendingArchiveDeletionNotices[0]||null;
 const citizenship=pendingCitizenshipStatusNotices[0]||null;
 if(!archive&&!citizenship)return;
 const archiveTime=archive?Date.parse(archive.created_at)||0:Infinity;
 const citizenshipTime=citizenship?Date.parse(citizenship.created_at)||0:Infinity;
 if(archive&&archiveTime<=citizenshipTime){
  activeArchiveDeletionNotice=pendingArchiveDeletionNotices.shift();
  $citizen("citizenshipCelebrationTitle").textContent=activeArchiveDeletionNotice.title||"아카이브 검수 의견 삭제 안내";
  $citizen("citizenshipCelebrationText").textContent=activeArchiveDeletionNotice.body||"작성하신 아카이브 검수 의견이 운영 및 검수 기준에 따라 삭제 처리되었습니다.";
 }else{
  activeCitizenshipStatusNotice=pendingCitizenshipStatusNotices.shift();
  $citizen("citizenshipCelebrationTitle").textContent=activeCitizenshipStatusNotice.title;
  $citizen("citizenshipCelebrationText").innerHTML=activeCitizenshipStatusNotice.message;
 }
 dialog.showModal();
}
async function acknowledgeActiveArchiveDeletionNotice(){
 if(!activeArchiveDeletionNotice)return;
 const notice=activeArchiveDeletionNotice;
 activeArchiveDeletionNotice=null;
 if(acknowledgingArchiveNoticeIds.has(notice.id)||acknowledgedArchiveNoticeIds.has(notice.id))return;
 acknowledgingArchiveNoticeIds.add(notice.id);
 try{
  const response=await fetch("/api/citizen?action=acknowledge-login-notice",{
   method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:notice.id})
  });
  const data=await response.json();
  if(!response.ok||data.acknowledged!==true)throw new Error(data.error||"안내 확인 상태를 저장하지 못했습니다.");
  acknowledgedArchiveNoticeIds.add(notice.id);
  pendingArchiveDeletionNotices=pendingArchiveDeletionNotices.filter(item=>item.id!==notice.id);
  showNextCitizenNotice();
 }catch(error){
  pendingArchiveDeletionNotices.unshift(notice);
  console.warn("아카이브 삭제 안내 확인 저장 실패:",error);
 }finally{
  acknowledgingArchiveNoticeIds.delete(notice.id);
 }
}
function closeCitizenNotice(){
 const dialog=$citizen("citizenshipCelebrationDialog");
 if(dialog.open)dialog.close();
 if(activeArchiveDeletionNotice)acknowledgeActiveArchiveDeletionNotice();
 else if(activeCitizenshipStatusNotice){activeCitizenshipStatusNotice=null;showNextCitizenNotice();}
 else showNextCitizenNotice();
}
async function refreshCitizenAccount(){
 try{
  const response=await fetch("/api/citizen?action=me",{credentials:"same-origin",cache:"no-store"});
  const data=await response.json();
  if(!response.ok)throw new Error(data.error||"시민 계정 정보를 확인하지 못했습니다.");
  if(data.authenticated&&data.account){
   const account=data.account;
   window.town2070CurrentCitizenAccount=account;
   const stateKey="town2070_citizenship_observed_v4:"+account.id;
   const everGeneralKey="town2070_citizenship_ever_general_v1:"+account.id;
   const everSpecialKey="town2070_citizenship_ever_special_v1:"+account.id;
   const currentType=account.citizenshipType||"none";
   const change=account.latestRightsChange||null;
   let previousType=null,everGeneral=false,everSpecial=false;
   try{
    const saved=localStorage.getItem(stateKey);
    previousType=saved===null?null:saved;
    everGeneral=localStorage.getItem(everGeneralKey)==="1";
    everSpecial=localStorage.getItem(everSpecialKey)==="1";
   }catch{}
   // 시민권 기준 상태는 로그인 시점에 한 번만 비교한다.
   // 주기적 계정 갱신이 로그인 간 변경 이력을 덮어쓰지 않도록 한다.
   if(!citizenshipLoginBaselineChecked){
    let noticeKind=null;
    if(previousType!==null&&currentType!==previousType){
     if(previousType==="special"&&currentType==="general")noticeKind="revoke_special";
     else if(previousType==="general"&&currentType==="none")noticeKind="revoke_general";
     else if(currentType==="special")noticeKind=everSpecial?"reacquire_special":"grant_special";
     else if(previousType==="none"&&currentType==="general")noticeKind=everGeneral?"reacquire_general":"first_general";
     else if(currentType==="general")noticeKind="grant_general";
     else if(currentType==="none")noticeKind="revoke_general";
    }
    if(previousType!==null&&noticeKind){
     const occurredAt=change&&change.nextType===currentType&&change.occurredAt?change.occurredAt:new Date().toISOString();
     showCitizenshipStatusNotice(account,noticeKind,occurredAt);
    }
    try{localStorage.setItem(stateKey,currentType);}catch{}
    if(currentType==="general")try{localStorage.setItem(everGeneralKey,"1");}catch{}
    if(currentType==="special")try{localStorage.setItem(everSpecialKey,"1");}catch{}
    citizenshipLoginBaselineChecked=true;
   }
   renderCitizenAccount(account);
   loadArchiveDeletionNotices();
  }else{
   window.town2070CurrentCitizenAccount=null;
   citizenshipLoginBaselineChecked=false;
   renderCitizenAccount(null);
  }
  if(typeof window.updateParticipantStatus==="function")window.updateParticipantStatus();
 }catch(error){console.warn("시민 계정 확인 실패:",error);}
}
async function citizenAuthRequest(action,body,method="POST"){
 const response=await fetch("/api/citizen?action="+encodeURIComponent(action)+(method==="GET"?"&"+new URLSearchParams(body||{}):""),{
  method,credentials:"same-origin",headers:method==="GET"?{}:{"Content-Type":"application/json"},...(method==="GET"?{}:{body:JSON.stringify(body||{})})
 });
 const raw=await response.text();let data={};try{data=raw?JSON.parse(raw):{};}catch{throw new Error("서버 응답을 확인할 수 없습니다 (HTTP "+response.status+").");}
 if(!response.ok)throw new Error(data.error||"시민 계정 요청에 실패했습니다.");return data;
}
async function checkCitizenUsername(value){
 const username=String(value||"").trim();$citizen("citizenUsernameStatus").textContent="확인 중…";usernameCheckedValue="";
 try{const data=await citizenAuthRequest("username-check",{username},"GET");if(data.available){$citizen("citizenUsernameStatus").textContent="사용할 수 있는 시민 아이디입니다.";usernameCheckedValue=username;}
 else{$citizen("citizenUsernameStatus").textContent="이미 사용 중인 시민 아이디입니다.";}}
 catch(error){$citizen("citizenUsernameStatus").textContent=error.message;}
}
async function checkCitizenNickname(value,statusId,remember){
 const nickname=String(value||"").trim();$citizen(statusId).textContent="확인 중…";
 try{const data=await citizenAuthRequest("nickname-check",{nickname},"GET");if(data.available){$citizen(statusId).textContent="사용할 수 있는 닉네임입니다.";if(remember==="register")nicknameCheckedValue=nickname;else profileNicknameCheckedValue=nickname;}
 else{$citizen(statusId).textContent="이미 사용 중인 닉네임입니다.";if(remember==="register")nicknameCheckedValue="";else profileNicknameCheckedValue="";}}
 catch(error){$citizen(statusId).textContent=error.message;}
}
async function citizenLogout(){
 try{
  await citizenAuthRequest("logout",{});
  renderCitizenAccount(null);
  citizenshipLoginBaselineChecked=false;
  if(citizenAuthDialog.open)citizenAuthDialog.close();
  citizenAuthDialog.classList.remove("profile-mode");
  showPage("overview");
  window.scrollTo({top:0,behavior:"instant"});
 }catch(error){alert(error.message);}
}
async function openCitizenProfile(){
 if(!currentCitizenAccount)return;
 try{
  const response=await fetch("/api/citizen?action=me",{credentials:"same-origin",cache:"no-store"});
  const latest=await response.json();
  if(response.ok&&latest.authenticated)currentCitizenAccount={...currentCitizenAccount,...latest.account};
 }catch(error){console.warn("시민 정보 새로고침 실패:",error);}
 $citizen("citizenLoginForm").classList.add("hidden");
 $citizen("citizenRegisterForm").classList.add("hidden");
 $citizen("citizenWelcomePanel").classList.add("hidden");
 $citizen("citizenProfilePanel").classList.remove("hidden");
 $citizen("citizenLoginTab").classList.remove("active");
 $citizen("citizenRegisterTab").classList.remove("active");
 $citizen("citizenProfileNickname").value=currentCitizenAccount.nickname||currentCitizenAccount.username;
 $citizen("citizenProfileCard").innerHTML=renderCitizenCard(currentCitizenAccount);
 const profilePreview=$citizen("citizenProfilePreview");
 profilePreview.hidden=!(currentCitizenAccount.avatarUrl||currentCitizenAccount.avatarDataUrl);
 if(currentCitizenAccount.avatarUrl||currentCitizenAccount.avatarDataUrl)profilePreview.src=currentCitizenAccount.avatarUrl||currentCitizenAccount.avatarDataUrl;
 else profilePreview.removeAttribute("src");
 pendingAvatarData=currentCitizenAccount.avatarDataUrl||"";
 pendingAvatarFile=null;
 profileNicknameCheckedValue="";
 $citizen("citizenProfileError").textContent="";
 $citizen("citizenProfileNicknameStatus").textContent="현재 사용 중인 닉네임입니다.";
 citizenAuthDialog.classList.add("profile-mode");
 if(!citizenAuthDialog.open)citizenAuthDialog.showModal();
 await loadCitizenInbox();
}
async function loadCitizenInbox(){
 const status=$citizen("citizenInboxStatus"),list=$citizen("citizenInboxList");
 if(!status||!list)return;
 status.textContent="안내 메시지를 불러오는 중입니다.";list.replaceChildren();
 try{
  const response=await fetch("/api/citizen-messages",{credentials:"same-origin",cache:"no-store"});
  const data=await response.json();
  if(!response.ok)throw new Error(data.error||"받은 메시지를 불러오지 못했습니다.");
  const messages=Array.isArray(data.messages)?data.messages:[];
  status.textContent=messages.length
   ? "전체 "+messages.length+"건 · 읽지 않은 메시지 "+Number(data.unreadCount||0)+"건"
   : "받은 메시지가 없습니다.";
  const deleteAll=document.createElement("button");
  deleteAll.type="button";deleteAll.className="secondary";deleteAll.textContent="메시지함 전체 삭제";
  deleteAll.style.cssText="margin:0 0 8px";
  deleteAll.addEventListener("click",async()=>{
   if(!confirm("받은 메시지와 내가 보낸 답장을 모두 영구 삭제합니다. 복구할 수 없습니다. 전체 삭제할까요?"))return;
   deleteAll.disabled=true;
   try{
    const removed=await fetch("/api/citizen-messages",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"delete-all"})});
    const result=await removed.json();if(!removed.ok)throw new Error(result.error||"메시지 전체 삭제에 실패했습니다.");
    await loadCitizenInbox();
   }catch(error){status.textContent=error.message;deleteAll.disabled=false;}
  });
  list.append(deleteAll);
  if(!messages.length)return;
  messages.forEach(message=>{
   const card=document.createElement("article");
   card.style.cssText="border:1px solid #e2e9ec;border-radius:9px;padding:10px;background:"+(message.read_at?"#fff":"#f1f7f9");
   const head=document.createElement("div");head.style.cssText="display:flex;justify-content:space-between;gap:8px;align-items:start";
   const subject=document.createElement("strong");subject.style.cssText="font-size:12px";subject.textContent=(message.sender_type==="citizen"?"내 답장 · ":message.message_kind==="archive_comment_deleted"?"TOWN 2070 안내 · ":"관리자 · ")+(message.subject||"안내 메시지");
   const date=document.createElement("small");date.style.cssText="font-size:10px;color:#73818c;white-space:nowrap";
   const parsedDate=new Date(message.created_at);date.textContent=Number.isNaN(parsedDate.getTime())?"":parsedDate.toLocaleString("ko-KR");
   head.append(subject,date);
   const body=document.createElement("p");body.style.cssText="white-space:pre-wrap;overflow-wrap:anywhere;font-size:11px;line-height:1.45;letter-spacing:normal;word-spacing:normal;color:#52616b;margin:6px 0 0";body.textContent=message.body||"";
   card.append(head,body);
   if(message.message_kind==="archive_comment_deleted"){
    const notice=document.createElement("small");notice.textContent="안내 전용 메시지 · 답장할 수 없습니다.";notice.style.cssText="display:block;margin-top:8px;color:#7b8790;font-size:10px";card.append(notice);
   }
   if(message.sender_type==="admin" && message.message_kind==="special_invitation"){
    const invite=document.createElement("strong");invite.textContent="특별시민 후보 공모 제안";invite.style.cssText="display:block;margin-top:8px;color:#245b6e;font-size:11px";card.append(invite);
   }
   const specialProgress=currentCitizenAccount?.specialProgress||{};
   const canReplyToAdmin=currentCitizenAccount?.citizenshipType==="special"||
    (currentCitizenAccount?.citizenshipType==="general"&&Number(specialProgress.visitDays||0)>=30&&Number(specialProgress.conversationDays||0)>=30);
   if(message.sender_type==="admin" && message.message_kind!=="archive_comment_deleted" && canReplyToAdmin){
    const replyForm=document.createElement("form");replyForm.style.cssText="display:grid;gap:5px;margin-top:8px";
    const replyTitle=document.createElement("input");replyTitle.maxLength=160;replyTitle.required=true;replyTitle.value="재발신: "+String(message.subject||"관리자 메시지").replace(/^(?:(?:re|재발신)\s*:\s*)+/i,"").trim();replyTitle.setAttribute("aria-label","답장 제목");
    const replyBody=document.createElement("textarea");replyBody.maxLength=5000;replyBody.required=true;replyBody.placeholder="관리자에게 답장을 작성하세요.";replyBody.setAttribute("aria-label","답장 내용");replyBody.style.cssText="display:block;width:100%;min-width:0;box-sizing:border-box;min-height:120px;padding:10px 12px;border:1px solid #dce5e9;border-radius:9px;background:#fff;color:#17232d;font-family:inherit;font-size:14px;font-weight:400;letter-spacing:normal!important;word-spacing:normal!important;font-kerning:normal;text-align:left;text-justify:auto;line-height:1.65;white-space:pre-wrap;overflow-wrap:anywhere;resize:vertical";
    const replyButton=document.createElement("button");replyButton.type="submit";replyButton.className="secondary";replyButton.textContent="관리자에게 답장";
    const replyStatus=document.createElement("small");replyStatus.style.color="#17232d";
    replyForm.append(replyTitle,replyBody,replyButton,replyStatus);
    replyForm.addEventListener("submit",async event=>{
     event.preventDefault();replyButton.disabled=true;replyStatus.textContent="전송 중…";
     try{
      const sent=await fetch("/api/citizen-messages",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"reply",parentMessageId:message.id,subject:replyTitle.value.trim(),body:replyBody.value.trim()})});
      const result=await sent.json();if(!sent.ok)throw new Error(result.error||"답장을 보내지 못했습니다.");
      replyStatus.textContent="답장을 보냈습니다.";replyBody.value="";
      await loadCitizenInbox();
     }catch(error){replyStatus.style.color="#a43f3f";replyStatus.textContent=error.message;replyButton.disabled=false;}
    });
    card.append(replyForm);
   }
   const deleteButton=document.createElement("button");deleteButton.type="button";deleteButton.className="secondary";deleteButton.textContent="이 메시지 삭제";deleteButton.style.cssText="margin:8px 0 0 6px";
   deleteButton.addEventListener("click",async()=>{
    if(!confirm("이 메시지만 영구 삭제합니다. 연결된 답장 등 다른 메시지는 유지됩니다. 삭제할까요?"))return;
    deleteButton.disabled=true;
    try{
     const removed=await fetch("/api/citizen-messages",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"delete",id:message.id})});
     const result=await removed.json();if(!removed.ok)throw new Error(result.error||"메시지를 삭제하지 못했습니다.");
     await loadCitizenInbox();
    }catch(error){status.textContent=error.message;deleteButton.disabled=false;}
   });
   card.append(deleteButton);
   if(!message.read_at){
    const readButton=document.createElement("button");readButton.type="button";readButton.className="secondary";readButton.textContent="읽음으로 표시";readButton.style.marginTop="8px";
    readButton.addEventListener("click",async()=>{
     readButton.disabled=true;
     try{
      const marked=await fetch("/api/citizen-messages",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:message.id})});
      const result=await marked.json();if(!marked.ok)throw new Error(result.error||"읽음 상태를 저장하지 못했습니다.");
      message.read_at=result.message?.read_at||new Date().toISOString();
      await loadCitizenInbox();
     }catch(error){status.textContent=error.message;readButton.disabled=false;}
    });
    card.append(readButton);
   }else{
    const readLabel=document.createElement("small");readLabel.textContent="읽음";readLabel.style.cssText="display:block;margin-top:8px;color:#829099;font-size:10px";card.append(readLabel);
   }
   list.append(card);
  });
 }catch(error){status.textContent=error.message;}
}
$citizen("citizenInboxRefresh")?.addEventListener("click",loadCitizenInbox);

function readCompressedAvatar(file){
 return new Promise((resolve,reject)=>{
  if(!file||!/^image\/(jpeg|png|webp)$/.test(file.type)){reject(new Error("JPG·PNG·WebP 이미지 파일을 선택해 주세요."));return;}
  const reader=new FileReader();
  reader.onerror=()=>reject(new Error("이미지 파일을 읽지 못했습니다."));
  reader.onload=()=>{const img=new Image();img.onerror=()=>reject(new Error("이미지를 불러오지 못했습니다."));
   img.onload=()=>{const canvas=document.createElement("canvas"),scale=Math.min(1,640/Math.max(img.width,img.height));canvas.width=Math.round(img.width*scale);canvas.height=Math.round(img.height*scale);const ctx=canvas.getContext("2d");ctx.drawImage(img,0,0,canvas.width,canvas.height);let data=canvas.toDataURL("image/jpeg",.82);if(data.length>440000)data=canvas.toDataURL("image/jpeg",.65);if(data.length>450000){reject(new Error("이미지 용량이 너무 큽니다. 더 작은 사진을 선택해 주세요."));return;}resolve(data);};
   img.src=reader.result;};reader.readAsDataURL(file);
 });
}

function openCitizenEventDialog(){
 const dialog=$citizen("citizenEventDialog");
 if(!currentCitizenAccount||currentCitizenAccount.citizenshipType!=="special")return;
 $citizen("citizenEventStatus").textContent="";
 $citizen("citizenEventForm").reset();
 if(!dialog.open)dialog.showModal();
}
async function submitCitizenEvent(event){
 event.preventDefault();
 const button=$citizen("citizenEventSubmit"),status=$citizen("citizenEventStatus");
 button.disabled=true;status.textContent="안전 심사 중…";
 try{
  const payload={title:$citizen("citizenEventTitle").value.trim(),category:$citizen("citizenEventCategory").value,content:$citizen("citizenEventContent").value.trim()};
  const response=await fetch("/api/admin?action=citizen-event-submit",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({event:payload})});
  const data=await response.json();if(!response.ok)throw new Error(data.error||"사건을 등록하지 못했습니다.");
  status.textContent=data.message||"등록 요청을 처리했습니다.";
  if(data.moderation==="approved"){
   setTimeout(()=>{$citizen("citizenEventDialog").close();if(typeof loadCityNews==="function")loadCityNews();},1100);
  }else{
   $citizen("citizenEventTitle").value="";$citizen("citizenEventContent").value="";
  }
 }catch(error){status.textContent=error.message;}
 finally{button.disabled=false;}
}
$citizen("citizenEventClose").addEventListener("click",()=>$citizen("citizenEventDialog").close());
$citizen("citizenEventForm").addEventListener("submit",submitCitizenEvent);
$citizen("citizenAuthOpen").addEventListener("click",()=>citizenAuthOpen("login"));
$citizen("citizenAuthClose").addEventListener("click",()=>citizenAuthDialog.close());
$citizen("citizenLoginTab").addEventListener("click",()=>citizenAuthSwitch("login"));
$citizen("citizenRegisterTab").addEventListener("click",()=>citizenAuthSwitch("register"));
citizenAuthDialog.addEventListener("click",event=>{if(event.target===citizenAuthDialog)citizenAuthDialog.close();});
$citizen("citizenUsernameCheck").addEventListener("click",()=>checkCitizenUsername($citizen("citizenRegisterUsername").value));
$citizen("citizenRegisterUsername").addEventListener("input",()=>{usernameCheckedValue="";$citizen("citizenUsernameStatus").textContent="아이디 입력 후 중복 확인을 눌러 주세요.";});
$citizen("citizenNicknameCheck").addEventListener("click",()=>checkCitizenNickname($citizen("citizenRegisterNickname").value,"citizenNicknameStatus","register"));
$citizen("citizenRegisterNickname").addEventListener("input",()=>{nicknameCheckedValue="";$citizen("citizenNicknameStatus").textContent="닉네임 입력 후 중복 확인을 눌러 주세요.";});
$citizen("citizenProfileNicknameCheck").addEventListener("click",()=>checkCitizenNickname($citizen("citizenProfileNickname").value,"citizenProfileNicknameStatus","profile"));
$citizen("citizenProfileNickname").addEventListener("input",()=>{profileNicknameCheckedValue="";$citizen("citizenProfileNicknameStatus").textContent="닉네임 입력 후 중복 확인을 눌러 주세요.";});
$citizen("citizenProfileImage").addEventListener("change",event=>{const file=event.target.files?.[0];if(!file)return;if(!/^image\/(jpeg|png|webp)$/.test(file.type)){ $citizen("citizenProfileError").textContent="JPG·PNG·WebP 이미지 파일을 선택해 주세요.";event.target.value="";return;}if(file.size>5*1024*1024){$citizen("citizenProfileError").textContent="원본 이미지 최대 용량은 5MB입니다.";event.target.value="";return;}pendingAvatarFile=file;pendingAvatarData="";const preview=$citizen("citizenProfilePreview");preview.src=URL.createObjectURL(file);preview.hidden=false;$citizen("citizenProfileError").textContent="원본 화질 그대로 저장할 준비가 되었습니다. 변경사항 저장을 눌러 주세요.";});
$citizen("citizenProfileBack").addEventListener("click",()=>{ $citizen("citizenProfilePanel").classList.add("hidden");citizenAuthDialog.classList.remove("profile-mode");if(citizenAuthDialog.open)citizenAuthDialog.close();});
$citizen("citizenProfileSave").addEventListener("click",async()=>{
 const nickname=$citizen("citizenProfileNickname").value.trim(),error=$citizen("citizenProfileError");
 if(nickname!==currentCitizenAccount.nickname&&nickname!==currentCitizenAccount.username&&profileNicknameCheckedValue!==nickname){error.textContent="닉네임 중복 확인을 먼저 해 주세요.";return;}
 try{if(pendingAvatarFile){const form=new FormData();form.append("file",pendingAvatarFile,pendingAvatarFile.name);const uploaded=await fetch("/api/citizen-avatar",{method:"POST",credentials:"same-origin",body:form});const avatarResult=await uploaded.json();if(!uploaded.ok)throw new Error(avatarResult.error||"프로필 원본 이미지를 저장하지 못했습니다.");currentCitizenAccount={...currentCitizenAccount,avatarUrl:avatarResult.avatarUrl,avatarDataUrl:""};pendingAvatarFile=null;pendingAvatarData="";}const data=await citizenAuthRequest("profile",{nickname,avatarDataUrl:pendingAvatarData});renderCitizenAccount({...currentCitizenAccount,...data.account,avatarUrl:currentCitizenAccount.avatarUrl||data.account.avatarUrl,visitDays:currentCitizenAccount.visitDays,conversations:currentCitizenAccount.conversations});error.textContent="변경사항을 저장했습니다.";$citizen("citizenProfilePanel").classList.add("hidden");citizenAuthDialog.classList.remove("profile-mode");if(citizenAuthDialog.open)citizenAuthDialog.close();}
 catch(e){error.textContent=e.message;}
});
$citizen("citizenPasswordChangeToggle").addEventListener("click",()=>{
 const form=$citizen("citizenPasswordChangeForm");
 const opening=form.classList.contains("hidden");
 form.classList.toggle("hidden",!opening);
 $citizen("citizenPasswordChangeToggle").textContent=opening?"비밀번호 변경 취소":"비밀번호 변경하기";
 $citizen("citizenPasswordChangeStatus").textContent="";
 if(opening)$citizen("citizenCurrentPassword").focus();
});
$citizen("citizenPasswordChangeForm").addEventListener("submit",async event=>{
 event.preventDefault();
 const form=event.currentTarget,button=$citizen("citizenPasswordChangeSubmit"),status=$citizen("citizenPasswordChangeStatus");
 const currentPassword=$citizen("citizenCurrentPassword").value,newPassword=$citizen("citizenNewPassword").value,confirmPassword=$citizen("citizenNewPasswordConfirm").value;
 status.textContent="";
 if(newPassword.length<10||newPassword.length>128){status.textContent="새 비밀번호는 10~128자로 입력해 주세요.";return;}
 if(newPassword!==confirmPassword){status.textContent="새 비밀번호가 서로 일치하지 않습니다.";return;}
 button.disabled=true;
 try{
  const currentProof=await citizenPasswordProof(currentCitizenAccount.username,currentPassword);const nextData=await citizenPasswordVerifier(newPassword);await citizenAuthRequest("password-change",{...currentProof,newPasswordSalt:nextData.salt,newPasswordVerifier:nextData.verifier});
  form.reset();renderCitizenAccount(null);citizenAuthDialog.classList.remove("profile-mode");
  if(citizenAuthDialog.open)citizenAuthDialog.close();
  citizenAuthOpen("login");
  $citizen("citizenLoginError").textContent="비밀번호가 변경되었습니다. 새 비밀번호로 다시 로그인해 주세요.";
 }catch(error){status.textContent=error.message;}
 finally{button.disabled=false;}
});
$citizen("citizenAccountDelete").addEventListener("click",async()=>{
 if(!confirm("시민 계정을 탈퇴할까요? 시민 계정과 방문·대화 기록이 삭제되며 복구할 수 없습니다."))return;
 const password=prompt("본인 확인을 위해 시민 비밀번호를 입력해 주세요.");if(password===null)return;
 try{const proof=await citizenPasswordProof(currentCitizenAccount.username,password);await citizenAuthRequest("delete-account",proof);renderCitizenAccount(null);citizenAuthDialog.classList.remove("profile-mode");if(citizenAuthDialog.open)citizenAuthDialog.close();showPage("overview");window.scrollTo({top:0,behavior:"instant"});alert("시민 계정 탈퇴가 완료되었습니다.");}
 catch(e){$citizen("citizenProfileError").textContent=e.message;}
});
$citizen("citizenWelcomeClose").addEventListener("click",()=>{$citizen("citizenWelcomePanel").classList.add("hidden");$citizen("citizenLoginForm").classList.remove("hidden");$citizen("citizenLoginTab").classList.add("active");$citizen("citizenRegisterTab").classList.remove("active");$citizen("citizenLoginError").textContent="가입이 완료되었습니다. 시민 비밀번호를 입력해 로그인해 주세요.";});
const CITIZEN_USERNAME_STORAGE_KEY="town2070_citizen_saved_username";
function persistCitizenUsername(){
 try{
  const input=$citizen("citizenLoginUsername");
  if($citizen("citizenRememberUsername").checked&&input.value.trim())localStorage.setItem(CITIZEN_USERNAME_STORAGE_KEY,input.value.trim());
  else if(!$citizen("citizenRememberUsername").checked)localStorage.removeItem(CITIZEN_USERNAME_STORAGE_KEY);
 }catch(error){console.warn("시민 아이디 저장을 사용할 수 없습니다.",error);}
}
try{
 const savedUsername=localStorage.getItem(CITIZEN_USERNAME_STORAGE_KEY)||"";
 if(savedUsername){$citizen("citizenLoginUsername").value=savedUsername;$citizen("citizenRememberUsername").checked=true;}
}catch(error){console.warn("저장된 시민 아이디를 불러올 수 없습니다.",error);}
$citizen("citizenRememberUsername").addEventListener("change",persistCitizenUsername);
$citizen("citizenLoginUsername").addEventListener("input",()=>{if($citizen("citizenRememberUsername").checked)persistCitizenUsername();});

async function citizenPasswordVerifier(password){
 if(!window.scrypt||typeof window.scrypt.scrypt!=="function")throw new Error("브라우저 보안 모듈을 불러오지 못했습니다. 페이지를 새로고침해 주세요.");
 const saltBytes=crypto.getRandomValues(new Uint8Array(16)),salt=Array.from(saltBytes,b=>b.toString(16).padStart(2,"0")).join("");
 const derived=await window.scrypt.scrypt(new TextEncoder().encode(String(password)),new TextEncoder().encode(salt),16384,8,1,64);
 return {salt,verifier:Array.from(derived,b=>b.toString(16).padStart(2,"0")).join("")};
}
async function citizenPasswordProof(username,password){
 if(!window.scrypt||typeof window.scrypt.scrypt!=="function")throw new Error("브라우저 보안 모듈을 불러오지 못했습니다. 페이지를 새로고침해 주세요.");
 const normalized=String(username||"").trim().normalize("NFKC").slice(0,24),challenge=await citizenAuthRequest("login-challenge",{username:normalized});
 const derived=await window.scrypt.scrypt(new TextEncoder().encode(String(password)),new TextEncoder().encode(challenge.salt),challenge.N,challenge.r,challenge.p,challenge.dkLen);
 const usernameKey=normalized.toLocaleLowerCase("ko-KR"),message="town2070-citizen-login-v1|"+challenge.challenge+"|"+usernameKey;
 const key=await crypto.subtle.importKey("raw",derived,{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const signature=new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(message)));
 return {challenge:challenge.challenge,proof:Array.from(signature,b=>b.toString(16).padStart(2,"0")).join("")};
}
async function citizenLoginWithProof(username,password){
 if(!window.scrypt||typeof window.scrypt.scrypt!=="function")throw new Error("브라우저 보안 모듈을 불러오지 못했습니다. 페이지를 새로고침해 주세요.");
 const normalized=String(username||"").trim().normalize("NFKC").slice(0,24);
 const challenge=await citizenAuthRequest("login-challenge",{username:normalized});
 const encoder=new TextEncoder();
 const derived=await window.scrypt.scrypt(encoder.encode(String(password)),encoder.encode(challenge.salt),challenge.N,challenge.r,challenge.p,challenge.dkLen);
 const usernameKey=normalized.toLocaleLowerCase("ko-KR");
 const message="town2070-citizen-login-v1|"+challenge.challenge+"|"+usernameKey;
 const key=await crypto.subtle.importKey("raw",derived,{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const signature=new Uint8Array(await crypto.subtle.sign("HMAC",key,encoder.encode(message)));
 const proof=Array.from(signature,b=>b.toString(16).padStart(2,"0")).join("");
 return citizenAuthRequest("login",{username:normalized,challenge:challenge.challenge,proof});
}
$citizen("citizenLoginForm").addEventListener("submit",async event=>{
 event.preventDefault();const form=event.currentTarget,button=form.querySelector("button[type=submit]"),error=$citizen("citizenLoginError");button.disabled=true;error.textContent="";
 persistCitizenUsername();
 try{const data=await citizenLoginWithProof(form.username.value,form.password.value);form.password.value="";citizenAuthDialog.close();await refreshCitizenAccount();if(typeof window.refreshLoadedBookReviews==="function")window.refreshLoadedBookReviews();}
 catch(e){error.textContent=e.message;}finally{button.disabled=false;}
});
$citizen("citizenRegisterForm").addEventListener("submit",async event=>{
 event.preventDefault();const form=event.currentTarget,button=form.querySelector("button[type=submit]"),error=$citizen("citizenRegisterError");button.disabled=true;error.textContent="";
 try{
  const nickname=form.nickname.value.trim();
  if(usernameCheckedValue!==form.username.value.trim())throw new Error("시민 아이디 중복 확인을 먼저 해 주세요.");
  if(nicknameCheckedValue!==nickname)throw new Error("닉네임 중복 확인을 먼저 해 주세요.");
  if(form.password.value!==form.passwordConfirm.value)throw new Error("시민 비밀번호가 서로 일치하지 않습니다.");
  const passwordData=await citizenPasswordVerifier(form.password.value);await citizenAuthRequest("register",{username:form.username.value,nickname,passwordSalt:passwordData.salt,passwordVerifier:passwordData.verifier});
  const registered={username:form.username.value,nickname,citizenshipType:"none",id:"가입 완료"};
  citizenAuthSwitch("login");$citizen("citizenLoginForm").username.value=registered.username;
  $citizen("citizenLoginError").textContent="가입을 축하합니다! 시민 로그인 화면에서 비밀번호를 입력해 로그인해 주세요.";
  $citizen("citizenWelcomeTitle").textContent="타운 2070 시민 가입을 축하합니다!";
  $citizen("citizenWelcomeText").textContent="시민 계정이 만들어졌습니다. 로그인 후 시민증을 확인하고 프로필을 설정할 수 있습니다.";
  $citizen("citizenCardPreview").innerHTML=renderCitizenCard(registered);
  form.reset();usernameCheckedValue="";nicknameCheckedValue="";$citizen("citizenUsernameStatus").textContent="";$citizen("citizenNicknameStatus").textContent="";
  $citizen("citizenWelcomePanel").classList.remove("hidden");$citizen("citizenLoginForm").classList.add("hidden");$citizen("citizenLoginTab").classList.remove("active");
 }catch(e){error.textContent=e.message;}finally{button.disabled=false;}
});
refreshCitizenAccount();

$citizen("citizenshipCelebrationClose").addEventListener("click",closeCitizenNotice);
$citizen("citizenshipCelebrationDialog").addEventListener("click",event=>{if(event.target===$citizen("citizenshipCelebrationDialog"))closeCitizenNotice();});
// 시민 계정 갱신은 2분 간격으로 줄이고, 백그라운드 탭에서는 요청하지 않는다.
let citizenAccountPollTimer=null;
function pollCitizenAccount(){if(citizenAccountPollTimer)clearInterval(citizenAccountPollTimer);citizenAccountPollTimer=setInterval(()=>{if(document.visibilityState==="visible")refreshCitizenAccount();},120000);}
pollCitizenAccount();
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")refreshCitizenAccount();});
