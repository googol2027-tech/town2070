import { valid as adminValid } from "./admin-auth-d1.js";
const OWNER="googol2027-tech",REPO="town2070",BRANCH="cloudflare-migration",API="https://api.github.com/repos/"+OWNER+"/"+REPO;
const MAX_TRACKS=7,MAX_TRACK_BYTES=15*1024*1024,MAX_TOTAL_BYTES=105*1024*1024,MAX_REPO_BYTES=500*1024*1024;
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
const clean=(value,max=100)=>String(value??"").trim().normalize("NFKC").slice(0,max);
const cleanTrackMeta=t=>({genre:clean(t.genre,100),mood:clean(t.mood,100),description:clean(t.description,500),credit:clean(t.credit,160),lyrics:clean(t.lyrics,8000)});
function validAudioBase64(value,format){if(typeof value!=="string"||value.length<8||value.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(value))return false;const b=atob(value.slice(0,24));if(format==="mp4")return b.length>=12&&b.charCodeAt(4)===0x66&&b.charCodeAt(5)===0x74&&b.charCodeAt(6)===0x79&&b.charCodeAt(7)===0x70;return b.length>=3&&((b.charCodeAt(0)===0x49&&b.charCodeAt(1)===0x44&&b.charCodeAt(2)===0x33)||(b.charCodeAt(0)===0xff&&(b.charCodeAt(1)&0xe0)===0xe0));}
function decode64(value){const raw=atob(String(value||"").replace(/\s/g,""));return new TextDecoder().decode(Uint8Array.from(raw,c=>c.charCodeAt(0)));}
function safeResponsePreview(raw,token){return String(raw||"").replace(/\s+/g," ").replace(/gh[pousr]_[A-Za-z0-9_]{12,}/g,"[REDACTED_GITHUB_TOKEN]").replace(/Bearer\s+[^\s"'<>]+/gi,"Bearer [REDACTED]").replace(token,"[REDACTED]").slice(0,180);}
async function gh(env,path,options={}){const token=env.GITHUB_MUSIC_TOKEN;if(typeof token!=="string"||token.length<20)throw new Error("GitHub 음악 저장용 비밀키가 설정되지 않았습니다.");const res=await fetch(API+path,{...options,headers:{"user-agent":"TOWN2070-Cloudflare-Worker/1.0",accept:"application/vnd.github+json",authorization:"Bearer "+token,"x-github-api-version":"2022-11-28","content-type":"application/json",...(options.headers||{})}});const raw=await res.text();let data=null;try{data=JSON.parse(raw);}catch{}if(!res.ok){const message=typeof data?.message==="string"&&data.message?data.message:"GitHub가 JSON 오류 메시지를 반환하지 않았습니다.";const requestId=res.headers.get("x-github-request-id")||"없음",remaining=res.headers.get("x-ratelimit-remaining")||"확인 불가",resource=res.headers.get("x-ratelimit-resource")||"확인 불가";const details=Array.isArray(data?.errors)?data.errors.slice(0,3).map(x=>typeof x==="string"?x:[x.resource,x.field,x.code].filter(Boolean).join("/")).filter(Boolean).join(", "):"";const contentType=res.headers.get("content-type")||"없음",server=res.headers.get("server")||"없음",via=res.headers.get("via")||"없음",cfRay=res.headers.get("cf-ray")||"없음",preview=safeResponsePreview(raw,token);const e=new Error("GitHub API "+res.status+": "+message+(details?" · 세부정보: "+details:"")+" · 응답 형식: "+contentType+" · 서버: "+server+" · 중계: "+via+" · CF-Ray: "+cfRay+" · 본문 앞부분: "+(preview||"(비어 있음)")+" · 요청 ID: "+requestId+" · API 잔여량: "+remaining+" ("+resource+")");e.status=res.status;throw e;}if(!data||typeof data!=="object")throw new Error("GitHub API 응답을 JSON으로 해석할 수 없습니다.");return data;}
async function githubPlaylist(env){try{const item=await gh(env,"/contents/music/playlist.json?ref="+encodeURIComponent(BRANCH));return JSON.parse(decode64(item.content));}catch(e){if(e.status===404)return {tracks:[],cumulativeUploadedBytes:0};throw e;}}
async function assetPlaylist(request,env){const res=await env.ASSETS.fetch(new Request(new URL("/music/playlist.json",request.url)));if(!res.ok)return {tracks:[]};try{return await res.json();}catch{return {tracks:[]};}}
async function commit(env,entries,message){const ref=await gh(env,"/git/ref/heads/"+BRANCH),parent=ref.object.sha,base=await gh(env,"/git/commits/"+parent),tree=await gh(env,"/git/trees",{method:"POST",body:JSON.stringify({base_tree:base.tree.sha,tree:entries})}),next=await gh(env,"/git/commits",{method:"POST",body:JSON.stringify({message,tree:tree.sha,parents:[parent]})});await gh(env,"/git/refs/heads/"+BRANCH,{method:"PATCH",body:JSON.stringify({sha:next.sha,force:false})});return next.sha;}
const view=t=>({id:t.id,title:t.title,url:"/"+t.path,byteLength:Number(t.byteLength||0),published:t.published!==false,...cleanTrackMeta(t)});
export default async function handler(request,env){
 const url=new URL(request.url),admin=url.searchParams.get("admin")==="1";
 if(request.method==="GET"){if(admin&&!await adminValid(request,env))return json({error:"관리자 로그인이 필요합니다."},401);try{const data=await githubPlaylist(env);const tracks=(Array.isArray(data.tracks)?data.tracks:[]).filter(t=>admin||t.published!==false);return json({tracks:tracks.map(view),autoplay:data.autoplay!==false,...(admin?{storage:{activeBytes:tracks.reduce((n,t)=>n+Number(t.byteLength||0),0),cumulativeUploadedBytes:Number(data.cumulativeUploadedBytes||tracks.reduce((n,t)=>n+Number(t.byteLength||0),0)),maxCumulativeBytes:MAX_REPO_BYTES}}:{})});}catch(e){return json({error:e.message},e.status||502);}}
 if(request.method!=="POST")return json({error:"지원하지 않는 요청입니다."},405);
 if(!await adminValid(request,env))return json({error:"관리자 로그인이 필요합니다."},401);
 const origin=request.headers.get("Origin");if(origin&&origin!==url.origin)return json({error:"요청 출처가 올바르지 않습니다."},403);
 try{
  const contentType=request.headers.get("content-type")||"";
  if(contentType.includes("application/json")||contentType==="application/vnd.town2070.music+base64"){
   const rawUpload=contentType==="application/vnd.town2070.music+base64";
   const form=rawUpload?{
    title:decodeURIComponent(request.headers.get("x-music-title")||""),
    fileName:decodeURIComponent(request.headers.get("x-music-filename")||""),
    byteLength:Number(request.headers.get("x-music-byte-length")||0),
    contentBase64:await request.text()
   }:await request.json();
   const title=clean(form.title,100),fileName=clean(form.fileName,180),contentBase64=String(form.contentBase64||""),byteLength=Number(form.byteLength||0);
   if(!title)return json({error:"음악 제목을 입력해 주세요."},400);
   const extension=fileName.toLowerCase().split(".").pop(),format=extension==="mp3"?"mp3":extension==="mp4"?"mp4":"";if(!format)return json({error:"MP3 또는 MP4 파일만 업로드할 수 있습니다."},415);
   if(!Number.isSafeInteger(byteLength)||byteLength<1||byteLength>MAX_TRACK_BYTES)return json({error:"음악 파일은 곡당 15MB 이하여야 합니다."},413);
   const expectedLength=Math.floor(contentBase64.length*3/4)-(contentBase64.endsWith("==")?2:contentBase64.endsWith("=")?1:0);
   if(expectedLength!==byteLength||!validAudioBase64(contentBase64,format))return json({error:format==="mp4"?"파일 내용이 올바른 MP4 형식이 아닙니다.":"파일 내용이 올바른 MP3 형식이 아닙니다."},415);
   const current=await githubPlaylist(env),tracks=Array.isArray(current.tracks)?current.tracks:[];
   if(tracks.length>=MAX_TRACKS)return json({error:"홈페이지 음악은 최대 7곡까지 등록할 수 있습니다."},409);
   const total=tracks.reduce((n,t)=>n+Number(t.byteLength||0),0),cumulative=Number(current.cumulativeUploadedBytes||total);if(total+byteLength>MAX_TOTAL_BYTES)return json({error:"현재 등록된 음악 전체 용량은 105MB를 초과할 수 없습니다."},413);if(cumulative+byteLength>MAX_REPO_BYTES)return json({error:"GitHub 저장소의 누적 음악 등록 한도 500MB에 도달했습니다. 저장소 정리가 필요합니다."},413);
   const id=crypto.randomUUID(),path="music/"+id+"."+format,blob=await gh(env,"/git/blobs",{method:"POST",body:JSON.stringify({content:contentBase64,encoding:"base64"})});
   const nextTracks=[...tracks,{id,title,path,byteLength,published:true,createdAt:new Date().toISOString()}],manifest=await gh(env,"/git/blobs",{method:"POST",body:JSON.stringify({content:JSON.stringify({tracks:nextTracks,cumulativeUploadedBytes:cumulative+byteLength,autoplay:current.autoplay!==false},null,2)+"\n",encoding:"utf-8"})});
   const sha=await commit(env,[{path,mode:"100644",type:"blob",sha:blob.sha},{path:"music/playlist.json",mode:"100644",type:"blob",sha:manifest.sha}],"Add TOWN 2070 homepage music: "+title);
   return json({success:true,commit:sha,track:view(nextTracks[nextTracks.length-1])},201);
  }
  const body=await request.json(),action=clean(body.action,20),current=await githubPlaylist(env),tracks=Array.isArray(current.tracks)?current.tracks:[];
  if(action==="metadata"){
   const id=clean(body.id,64),idx=tracks.findIndex(t=>t.id===id);if(idx<0)return json({error:"음악을 찾을 수 없습니다."},404);
   const meta=cleanTrackMeta(body),next=[...tracks];next[idx]={...next[idx],...meta};
   const manifest=await gh(env,"/git/blobs",{method:"POST",body:JSON.stringify({content:JSON.stringify({tracks:next,cumulativeUploadedBytes:Number(current.cumulativeUploadedBytes||tracks.reduce((n,t)=>n+Number(t.byteLength||0),0)),autoplay:current.autoplay!==false},null,2)+"\n",encoding:"utf-8"})});
   const sha=await commit(env,[{path:"music/playlist.json",mode:"100644",type:"blob",sha:manifest.sha}],"Update TOWN 2070 music metadata: "+next[idx].title);return json({success:true,commit:sha,track:view(next[idx])});
  }
  if(action==="settings"){const autoplay=body.autoplay===true,manifest=await gh(env,"/git/blobs",{method:"POST",body:JSON.stringify({content:JSON.stringify({tracks,cumulativeUploadedBytes:Number(current.cumulativeUploadedBytes||tracks.reduce((n,t)=>n+Number(t.byteLength||0),0)),autoplay},null,2)+"\n",encoding:"utf-8"})});const sha=await commit(env,[{path:"music/playlist.json",mode:"100644",type:"blob",sha:manifest.sha}],"Update TOWN 2070 music autoplay setting");return json({success:true,autoplay,commit:sha});}
  if(action==="reorder"){
   const ids=body.ids;
   if(!Array.isArray(ids)||ids.length!==tracks.length||ids.some(id=>typeof id!=="string")||new Set(ids).size!==tracks.length||ids.some(id=>!tracks.some(t=>t.id===id)))return json({error:"재생 순서 데이터가 올바르지 않습니다. 목록을 새로고침한 뒤 다시 시도해 주세요."},400);
   const next=ids.map(id=>tracks.find(t=>t.id===id));
   const manifest=await gh(env,"/git/blobs",{method:"POST",body:JSON.stringify({content:JSON.stringify({tracks:next,cumulativeUploadedBytes:Number(current.cumulativeUploadedBytes||tracks.reduce((n,t)=>n+Number(t.byteLength||0),0)),autoplay:current.autoplay!==false},null,2)+"\n",encoding:"utf-8"})});
   const sha=await commit(env,[{path:"music/playlist.json",mode:"100644",type:"blob",sha:manifest.sha}],"Reorder TOWN 2070 homepage music playlist");
   return json({success:true,commit:sha,tracks:next.map(view)});
  }
  const id=clean(body.id,64),idx=tracks.findIndex(t=>t.id===id);
  if(idx<0)return json({error:"음악을 찾을 수 없습니다."},404);
  const selected=tracks[idx],next=[...tracks],entries=[];
  if(action==="delete"){next.splice(idx,1);entries.push({path:selected.path,mode:"100644",type:"blob",sha:null});}
  else if(action==="publish")next[idx]={...selected,published:body.published===true};
  else return json({error:"지원하지 않는 음악 관리 작업입니다."},400);
  const manifest=await gh(env,"/git/blobs",{method:"POST",body:JSON.stringify({content:JSON.stringify({tracks:next,cumulativeUploadedBytes:Number(current.cumulativeUploadedBytes||tracks.reduce((n,t)=>n+Number(t.byteLength||0),0)),autoplay:current.autoplay!==false},null,2)+"\n",encoding:"utf-8"})});
  entries.push({path:"music/playlist.json",mode:"100644",type:"blob",sha:manifest.sha});
  const sha=await commit(env,entries,(action==="delete"?"Delete":"Update")+" TOWN 2070 homepage music: "+selected.title);
  return json({success:true,commit:sha});
 }catch(e){return json({error:e.message},e.status||502);}
}