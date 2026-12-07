const citizenAuthDialog=document.getElementById("citizenAuthDialog");
const citizenAccountWidget=document.getElementById("citizenAccountWidget");
let currentCitizenAccount=null;
function citizenAuthSwitch(mode){
 const login=mode==="login";
 document.getElementById("citizenLoginForm").classList.toggle("hidden",!login);
 document.getElementById("citizenRegisterForm").classList.toggle("hidden",login);
 document.getElementById("citizenLoginTab").classList.toggle("active",login);
 document.getElementById("citizenRegisterTab").classList.toggle("active",!login);
 document.getElementById(login?"citizenLoginError":"citizenRegisterError").textContent="";
}
function citizenAuthOpen(mode="login"){
 citizenAuthSwitch(mode);
 if(!citizenAuthDialog.open)citizenAuthDialog.showModal();
}
function renderCitizenAccount(account){
 currentCitizenAccount=account||null;
 const openButton=document.getElementById("citizenAuthOpen");
 const summary=document.getElementById("citizenAccountSummary");
 if(!account){
  openButton.classList.remove("hidden");
  summary.classList.add("hidden");
  return;
 }
 openButton.classList.add("hidden");
 summary.classList.remove("hidden");
 const type=account.citizenshipType==="special"?"특별시민권":account.citizenshipType==="general"?"일반시민권":"시민권 취득 전";
 summary.innerHTML="<strong>"+escapeHtml(account.username)+"</strong> · "+type+
  "<small>누적 방문 "+Number(account.visitDays||0)+"/14일 · 유효 대화 "+Number(account.conversations||0)+"/14회</small>"+
  '<button type="button" id="citizenLogoutButton">로그아웃</button>';
 document.getElementById("citizenLogoutButton").addEventListener("click",citizenLogout);
}
async function refreshCitizenAccount(){
 try{
  const response=await fetch("/api/citizen?action=me",{credentials:"same-origin",cache:"no-store"});
  const data=await response.json();
  if(!response.ok)throw new Error(data.error||"시민 계정 정보를 확인하지 못했습니다.");
  renderCitizenAccount(data.authenticated?data.account:null);
 }catch(error){console.warn("시민 계정 확인 실패:",error);}
}
async function citizenAuthRequest(action,body){
 const response=await fetch("/api/citizen?action="+encodeURIComponent(action),{
  method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)
 });
 const raw=await response.text();let data={};
 try{data=raw?JSON.parse(raw):{};}catch{throw new Error("서버 응답을 확인할 수 없습니다 (HTTP "+response.status+").");}
 if(!response.ok)throw new Error(data.error||"시민 계정 요청에 실패했습니다.");
 return data;
}
async function citizenLogout(){
 try{
  await citizenAuthRequest("logout",{});
  renderCitizenAccount(null);
  alert("로그아웃했습니다.");
 }catch(error){alert(error.message);}
}
document.getElementById("citizenAuthOpen").addEventListener("click",()=>citizenAuthOpen("login"));
document.getElementById("citizenAuthClose").addEventListener("click",()=>citizenAuthDialog.close());
document.getElementById("citizenLoginTab").addEventListener("click",()=>citizenAuthSwitch("login"));
document.getElementById("citizenRegisterTab").addEventListener("click",()=>citizenAuthSwitch("register"));
citizenAuthDialog.addEventListener("click",event=>{if(event.target===citizenAuthDialog)citizenAuthDialog.close();});
document.getElementById("citizenLoginForm").addEventListener("submit",async event=>{
 event.preventDefault();
 const form=event.currentTarget,button=form.querySelector("button[type=submit]"),errorBox=document.getElementById("citizenLoginError");
 button.disabled=true;errorBox.textContent="";
 try{
  const data=await citizenAuthRequest("login",{username:form.username.value,password:form.password.value});
  form.password.value="";
  renderCitizenAccount(data.account);
  citizenAuthDialog.close();
 }catch(error){errorBox.textContent=error.message;}
 finally{button.disabled=false;}
});
document.getElementById("citizenRegisterForm").addEventListener("submit",async event=>{
 event.preventDefault();
 const form=event.currentTarget,button=form.querySelector("button[type=submit]"),errorBox=document.getElementById("citizenRegisterError");
 button.disabled=true;errorBox.textContent="";
 try{
  if(form.password.value!==form.passwordConfirm.value)throw new Error("시민 비밀번호가 서로 일치하지 않습니다.");
  const data=await citizenAuthRequest("register",{username:form.username.value,password:form.password.value});
  form.password.value="";form.passwordConfirm.value="";
  citizenAuthSwitch("login");
  const loginForm=document.getElementById("citizenLoginForm");
  loginForm.username.value=form.username.value;
  document.getElementById("citizenLoginError").textContent="시민 계정이 만들어졌습니다. 이제 시민 로그인 화면에서 비밀번호를 입력해 로그인해 주세요.";
  form.reset();
 }catch(error){errorBox.textContent=error.message;}
 finally{button.disabled=false;}
});
refreshCitizenAccount();
