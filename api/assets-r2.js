import { valid as adminValid } from "./admin-auth-d1.js";
import { readAccount } from "./citizen-d1.js";

const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
const MAX_AVATAR_BYTES=5*1024*1024;
const MAX_AUDIO_BYTES=10*1024*1024;
const IMAGE_TYPES=new Set(["image/jpeg","image/png","image/webp"]);
const AUDIO_CATEGORIES=new Set(["homepage","cafe","street","character","new_menu"]);
const clean=(value,max=120)=>String(value??"").trim().normalize("NFKC").slice(0,max);
function imageSignature(type,bytes){
 if(type==="image/jpeg")return bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff;
 if(type==="image/png")return [0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a].every((v,i)=>bytes[i]===v);
 return bytes[0]===0x52&&bytes[1]===0x49&&bytes[2]===0x46&&bytes[3]===0x46&&String.fromCharCode(...bytes.slice(8,12))==="WEBP";
}
function audioSignature(bytes){
 return bytes.length>=4&&(
  (bytes[0]===0x49&&bytes[1]===0x44&&bytes[2]===0x33)||
  (bytes[0]===0xff&&(bytes[1]&0xe0)===0xe0)
 );
}
function objectResponse(object,cacheControl){
 if(!object)return json({error:"파일을 찾을 수 없습니다."},404);
 const headers=new Headers();
 object.writeHttpMetadata(headers);
 headers.set("etag",object.httpEtag);
 headers.set("x-content-type-options","nosniff");
 headers.set("cache-control",cacheControl);
 return new Response(object.body,{headers});
}
async function uploadAvatar(request,env){
 const account=await readAccount(request,env);
 if(!account)return json({error:"시민 로그인이 필요합니다."},401);
 const declared=Number(request.headers.get("content-length")||0);
 if(declared>MAX_AVATAR_BYTES+65536)return json({error:"프로필 원본 이미지는 5MB 이하여야 합니다."},413);
 let form;try{form=await request.formData();}catch{return json({error:"이미지 업로드 형식이 올바르지 않습니다."},400);}
 const file=form.get("file");
 if(!(file instanceof File)||!IMAGE_TYPES.has(file.type))return json({error:"JPG·PNG·WebP 이미지 파일만 업로드할 수 있습니다."},415);
 if(file.size<1||file.size>MAX_AVATAR_BYTES)return json({error:"프로필 원본 이미지는 5MB 이하여야 합니다."},413);
 const bytes=new Uint8Array(await file.arrayBuffer());
 if(!imageSignature(file.type,bytes))return json({error:"파일 내용과 이미지 형식이 일치하지 않습니다."},415);
 const ext=file.type==="image/jpeg"?"jpg":file.type==="image/png"?"png":"webp";
 const key="avatars/"+account.id+"/"+crypto.randomUUID()+"."+ext;
 await env.MEDIA_BUCKET.put(key,bytes,{httpMetadata:{contentType:file.type,cacheControl:"private, max-age=31536000, immutable"}});
 const previous=account.avatar_object_key||"";
 try{
  await env.DB.prepare("UPDATE citizen_accounts SET avatar_object_key=?,avatar_data_url=NULL,updated_at=? WHERE id=?").bind(key,new Date().toISOString(),account.id).run();
 }catch(error){
  await env.MEDIA_BUCKET.delete(key);
  throw error;
 }
 if(previous&&previous!==key)await env.MEDIA_BUCKET.delete(previous).catch(()=>{});
 return json({success:true,avatarUrl:"/api/citizen-avatar?v="+encodeURIComponent(key.split("/").pop()),byteLength:bytes.byteLength},201);
}
async function getAvatar(request,env){
 const account=await readAccount(request,env);
 if(!account)return json({error:"시민 로그인이 필요합니다."},401);
 const row=await env.DB.prepare("SELECT avatar_object_key FROM citizen_accounts WHERE id=?").bind(account.id).first();
 const key=String(row?.avatar_object_key||"");
 if(!key||!key.startsWith("avatars/"+account.id+"/"))return json({error:"프로필 이미지를 찾을 수 없습니다."},404);
 const object=await env.MEDIA_BUCKET.get(key,{onlyIf:request.headers});
 if(object&&!object.body)return new Response(null,{status:304,headers:{etag:object.httpEtag}});
 return objectResponse(object,"private, max-age=31536000, immutable");
}
function categoryGroup(category){
 if(category==="homepage")return "homepage";
 if(category==="new_menu")return "new_menu";
 return "chat";
}
async function listMusic(request,env){
 const admin=new URL(request.url).searchParams.get("admin")==="1";
 if(admin&&!await adminValid(request,env))return json({error:"관리자 로그인이 필요합니다."},401);
 const rows=await env.DB.prepare(
  "SELECT id,title,category,character_name,published,sort_order,byte_length,created_at FROM music_tracks "+(admin?"":"WHERE published=1 ")+"ORDER BY category,sort_order,created_at"
 ).all();
 return json({tracks:(rows.results||[]).map(row=>({...row,characterName:row.character_name||"",url:"/api/music/file?id="+encodeURIComponent(row.id)}))});
}
async function uploadMusic(request,env){
 if(!await adminValid(request,env))return json({error:"관리자 로그인이 필요합니다."},401);
 let form;try{form=await request.formData();}catch{return json({error:"음악 업로드 형식이 올바르지 않습니다."},400);}
 const title=clean(form.get("title"),100),category=clean(form.get("category"),30),characterName=clean(form.get("characterName"),40);
 const file=form.get("file");
 if(!title)return json({error:"음악 제목을 입력해 주세요."},400);
 if(!AUDIO_CATEGORIES.has(category))return json({error:"음악 분류가 올바르지 않습니다."},400);
 if(!(file instanceof File)||file.type!=="audio/mpeg"||!file.name.toLowerCase().endsWith(".mp3"))return json({error:"MP3 파일만 업로드할 수 있습니다."},415);
 if(file.size<1||file.size>MAX_AUDIO_BYTES)return json({error:"음악 파일은 곡당 10MB 이하여야 합니다."},413);
 const group=categoryGroup(category);
 const countQuery=group==="chat"
  ?env.DB.prepare("SELECT COUNT(*) AS count FROM music_tracks WHERE category IN ('cafe','street','character')")
  :env.DB.prepare("SELECT COUNT(*) AS count FROM music_tracks WHERE category=?").bind(category);
 const count=await countQuery.first();
 const maximum=Number(count?.count||0);
 if(maximum>=5)return json({error:group==="chat"?"시민 대화 음악은 카페·거리·캐릭터 음악을 합쳐 최대 5곡까지 등록할 수 있습니다.":category==="homepage"?"홈페이지 테마 음악은 최대 5곡입니다.":"신규 메뉴 음악은 최대 5곡입니다."},409);
 const bytes=new Uint8Array(await file.arrayBuffer());
 if(!audioSignature(bytes))return json({error:"파일 내용이 MP3 형식과 일치하지 않습니다."},415);
 const id=crypto.randomUUID(),key="music/"+id+".mp3";
 await env.MEDIA_BUCKET.put(key,bytes,{httpMetadata:{contentType:"audio/mpeg",cacheControl:"public, max-age=31536000, immutable"}});
 try{
  await env.DB.prepare("INSERT INTO music_tracks(id,object_key,title,category,character_name,published,sort_order,byte_length) VALUES(?,?,?,?,?,1,?,?)")
   .bind(id,key,title,category,characterName||null,maximum,bytes.byteLength).run();
 }catch(error){await env.MEDIA_BUCKET.delete(key);throw error;}
 return json({success:true,id,title,category,byteLength:bytes.byteLength},201);
}
async function updateMusic(request,env){
 if(!await adminValid(request,env))return json({error:"관리자 로그인이 필요합니다."},401);
 let body;try{body=await request.json();}catch{return json({error:"요청 형식이 올바르지 않습니다."},400);}
 const id=clean(body.id,64);
 if(!/^[0-9a-f-]{36}$/i.test(id))return json({error:"음악 식별자가 올바르지 않습니다."},400);
 if(body.action==="delete"){
  const row=await env.DB.prepare("SELECT object_key FROM music_tracks WHERE id=?").bind(id).first();
  if(!row)return json({error:"음악을 찾을 수 없습니다."},404);
  await env.MEDIA_BUCKET.delete(row.object_key);
  await env.DB.prepare("DELETE FROM music_tracks WHERE id=?").bind(id).run();
  return json({success:true});
 }
 if(body.action==="publish"){
  const result=await env.DB.prepare("UPDATE music_tracks SET published=? WHERE id=?").bind(body.published?1:0,id).run();
  if(!result.meta?.changes)return json({error:"음악을 찾을 수 없습니다."},404);
  return json({success:true});
 }
 return json({error:"지원하지 않는 음악 관리 작업입니다."},400);
}
async function serveMusicFile(request,env,ctx){
 const id=new URL(request.url).searchParams.get("id")||"";
 if(!/^[0-9a-f-]{36}$/i.test(id))return json({error:"음악 식별자가 올바르지 않습니다."},400);
 const row=await env.DB.prepare("SELECT object_key FROM music_tracks WHERE id=? AND published=1").bind(id).first();
 if(!row)return json({error:"공개된 음악을 찾을 수 없습니다."},404);
 const cacheKey=new Request(new URL("/__town2070_music_cache/"+id,request.url),{method:"GET"});
 const cache=caches.default;
 const cached=await cache.match(cacheKey);
 if(cached)return cached;
 const object=await env.MEDIA_BUCKET.get(row.object_key);
 if(!object)return json({error:"음악 파일을 찾을 수 없습니다."},404);
 const headers=new Headers();
 object.writeHttpMetadata(headers);
 headers.set("etag",object.httpEtag);
 headers.set("content-type","audio/mpeg");
 headers.set("cache-control","public, max-age=31536000, immutable");
 headers.set("x-content-type-options","nosniff");
 const response=new Response(object.body,{headers});
 ctx.waitUntil(cache.put(cacheKey,response.clone()));
 return response;
}
export default async function assetsR2Handler(request,env,ctx){
 if(!env.MEDIA_BUCKET)return json({error:"R2 저장소가 아직 활성화되지 않았습니다."},503);
 const url=new URL(request.url);
 if(url.pathname==="/api/citizen-avatar"){
  if(request.method==="GET")return getAvatar(request,env);
  if(request.method==="POST")return uploadAvatar(request,env);
  return json({error:"지원하지 않는 요청입니다."},405);
 }
 if(url.pathname==="/api/music/file"&&request.method==="GET")return serveMusicFile(request,env,ctx);
 if(url.pathname==="/api/music"){
  if(request.method==="GET")return listMusic(request,env);
  if(request.method==="POST"){
   if(request.headers.get("content-type")?.includes("multipart/form-data"))return uploadMusic(request,env);
   return updateMusic(request,env);
  }
 }
 return json({error:"요청한 저장소 기능을 찾을 수 없습니다."},404);
}
