const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
const clean=(v,n)=>typeof v==="string"?v.normalize("NFKC").trim().slice(0,n):"";
const cleanContent=(v,n)=>typeof v==="string"?v.trim().slice(0,n):"";
const enc=new TextEncoder(),decoder=new TextDecoder();
let signingKeySecret="",signingKeyPromise=null;
function getSigningKey(secret){if(secret!==signingKeySecret){signingKeySecret=secret;signingKeyPromise=crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);}return signingKeyPromise;}
function b64url(bytes){let raw="";for(const b of new Uint8Array(bytes))raw+=String.fromCharCode(b);return btoa(raw).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");}
function fromB64url(value){const raw=atob(value.replace(/-/g,"+").replace(/_/g,"/")+"=".repeat((4-value.length%4)%4));return Uint8Array.from(raw,c=>c.charCodeAt(0));}
async function authorized(request,env){
 const secret=env.ADMIN_SESSION_SECRET;if(typeof secret!=="string"||secret.length<32)return false;
 const cookie=request.headers.get("Cookie")||"",token=cookie.split(";").map(x=>x.trim()).find(x=>x.startsWith("town2070_admin="))?.slice("town2070_admin=".length);
 if(!token)return false;
 let decoded;try{decoded=decodeURIComponent(token);}catch{return false;}
 const parts=decoded.split(".");if(parts.length!==2)return false;
 try{const key=await getSigningKey(secret);const sig=b64url(await crypto.subtle.sign("HMAC",key,enc.encode(parts[0])));if(sig.length!==parts[1].length)return false;let d=0;for(let i=0;i<sig.length;i++)d|=sig.charCodeAt(i)^parts[1].charCodeAt(i);if(d)return false;const p=JSON.parse(decoder.decode(fromB64url(parts[0])));return Number(p.exp)>Math.floor(Date.now()/1000);}catch{return false;}
}
const STATIC_JSON_CACHE=new Map();
async function assetJson(env,request,path){
 const cached=STATIC_JSON_CACHE.get(path);if(cached)return cached;
 const pending=(async()=>{const r=await env.ASSETS.fetch(new Request(new URL(path,request.url)));if(!r.ok)return null;try{return await r.json();}catch{return null;}})();
 STATIC_JSON_CACHE.set(path,pending);
 try{const value=await pending;if(value)STATIC_JSON_CACHE.set(path,Promise.resolve(value));else STATIC_JSON_CACHE.delete(path);return value;}catch(error){STATIC_JSON_CACHE.delete(path);throw error;}
}
async function staticLibrary(env,request){
 const catalog=await assetJson(env,request,"/books/catalog.json");const entries=Array.isArray(catalog?.books)?catalog.books:[];
 return (await Promise.all(entries.map(async entry=>{const file=entry.file||("/books/"+encodeURIComponent(entry.id)+".json");const book=await assetJson(env,request,file);return book?{...book,...entry,content:book.content||"",file}:null;}))).filter(Boolean);
}
function sanitizeConfig(input,previous){
 if(!input||typeof input!=="object"||Array.isArray(input))throw new Error("설정 데이터 형식이 올바르지 않습니다.");
 const banner=input.banner||{},archive=input.archive||{},old=previous||{};
 const timeline=(Array.isArray(archive.timeline)?archive.timeline:old.archive?.timeline||[]).slice(0,500).map((x,i)=>({
  id:clean(x.id,80)||"timeline-"+i,year:Math.min(2070,Math.max(2047,Number(x.year)||2047)),
  date:clean(x.date,20),title:clean(x.title,160),content:clean(x.content,5000),published:x.published!==false
 })).filter(x=>x.title&&x.content);
 const allowedPages=new Set(["overview","citizens","chat","events","simulation","relationships","archive","inquiry"]);
 const menu=(Array.isArray(input.menu)?input.menu:old.menu||[]).slice(0,12).map((item,i)=>({
  page:allowedPages.has(item?.page)?item.page:"",label:clean(item?.label,40),visible:item?.visible!==false
 })).filter(item=>item.page&&item.label);
 const library=(Array.isArray(archive.library)?archive.library:old.archive?.library||[]).slice(0,100).map(x=>({
  ...x,id:clean(x.id,80),title:clean(x.title,160),author:clean(x.author,100),category:clean(x.category,60),
  genre:clean(x.genre,60),date:clean(x.date,20),edition:clean(x.edition,40),description:clean(x.description,500),
  content:cleanContent(x.content,300000),coverUrl:clean(x.coverUrl,500),file:clean(x.file,300),published:x.published!==false
 })).filter(x=>x.id&&x.title);
 const publications=(Array.isArray(archive.publications)?archive.publications:old.archive?.publications||[]).slice(0,100).map(x=>({
  ...x,id:clean(x.id,80),date:clean(x.date,20),title:clean(x.title,160),author:clean(x.author,100),
  genre:clean(x.genre,40),content:cleanContent(x.content,200000),coverUrl:clean(x.coverUrl,500),published:x.published!==false
 })).filter(x=>x.id&&x.date&&x.title&&x.content);
 const citizens=(Array.isArray(input.citizens)?input.citizens:old.citizens||[]).slice(0,200).map(x=>({...x,name:clean(x?.name,40),visible:x?.visible!==false})).filter(x=>x.name);
 const relationships=(Array.isArray(input.relationships)?input.relationships:old.relationships||[]).slice(0,1000).map(x=>({...x,from:clean(x?.from,40),to:clean(x?.to,40),type:clean(x?.type,40),role:clean(x?.role,120)})).filter(x=>x.from&&x.to&&x.type);
 return {banner:{title:clean(banner.title,120),description:clean(banner.description,500),image:clean(banner.image,500)},menu,archive:{timeline,library,publications},citizens,relationships};
}
export default async function handleAdminSettings(request,env){
 const origin=request.headers.get("Origin");if(origin&&origin!==new URL(request.url).origin)return json({error:"요청 출처가 올바르지 않습니다."},403);
 if(!await authorized(request,env))return json({error:"관리자 로그인이 필요합니다."},401);
 try{
  const row=await env.DB.prepare("SELECT config_json FROM app_settings WHERE id=1").first();
  let stored={};try{stored=JSON.parse(row?.config_json||"{}");}catch{}
  if(request.method==="GET"){
   const savedLibrary=Array.isArray(stored.archive?.library)&&stored.archive.library.length?stored.archive.library:null;
   const savedPublications=Array.isArray(stored.archive?.publications)&&stored.archive.publications.length?stored.archive.publications:null;
   const [books,publication]=await Promise.all([savedLibrary?Promise.resolve([]):staticLibrary(env,request),savedPublications?Promise.resolve(null):assetJson(env,request,"/publications/publication-first-issue-2070.json")]);
   return json({config:{
    banner:stored.banner||{},
    archive:{timeline:stored.archive?.timeline||[],library:savedLibrary||books,
      publications:savedPublications||(publication?[{...publication,published:true}]:[])},
    menu:(()=>{const defaults=[
      {page:"overview",label:"도시 개요",visible:true},
      {page:"citizens",label:"시민 데이터",visible:true},
      {page:"chat",label:"시민과 대화",visible:true},
      {page:"events",label:"도시 기록",visible:true},
      {page:"archive",label:"시민의 아카이브",visible:true},
      {page:"simulation",label:"도시 시뮬레이션",visible:true},
      {page:"relationships",label:"시민 관계망",visible:true},
      {page:"inquiry",label:"문의하기",visible:true}
    ];const saved=new Map((Array.isArray(stored.menu)?stored.menu:[]).map(item=>[item.page,item]));return defaults.map(item=>({...item,...(saved.get(item.page)||{})}));})(),citizens:stored.citizens||[],relationships:stored.relationships||[]
   }});
  }
  if(request.method==="PUT"){
   const body=await request.json(),config=sanitizeConfig(body.config,stored),now=new Date().toISOString();
   await env.DB.prepare("INSERT INTO app_settings(id,config_json,updated_at) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET config_json=excluded.config_json,updated_at=excluded.updated_at")
    .bind(JSON.stringify(config),now).run();
   return json({success:true,config,migrationWarning:null});
  }
  return json({error:"지원하지 않는 요청입니다."},405);
 }catch(error){console.error("D1 admin settings error:",error?.message||error);return json({error:error.message||"관리자 설정 저장에 실패했습니다."},400);}
}
