import { valid as adminValid } from "./admin-auth-d1.js";
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
const MAX_BYTES=1500000;
const TYPES=new Set(["image/jpeg","image/png","image/webp","image/gif"]);
export default async function mediaHandler(request,env,ctx){
 const url=new URL(request.url);
 if(request.method==="GET"){
  const id=url.searchParams.get("id")||"";
  if(!/^[0-9a-f-]{36}$/i.test(id))return json({error:"이미지 식별자가 올바르지 않습니다."},400);
  const row=await env.DB.prepare("SELECT content_type,data FROM media_assets WHERE id=?").bind(id).first();
  if(!row)return json({error:"이미지를 찾을 수 없습니다."},404);
  // D1 converts BLOB values to plain JavaScript arrays on read; normalize to bytes before responding.
  const bytes=row.data instanceof ArrayBuffer?new Uint8Array(row.data):ArrayBuffer.isView(row.data)?new Uint8Array(row.data.buffer,row.data.byteOffset,row.data.byteLength):Uint8Array.from(row.data||[]);
  if(!bytes.byteLength)return json({error:"이미지 데이터를 읽을 수 없습니다."},500);
  // Media IDs are immutable; let the browser cache the response without a second Cache API stream.
  return new Response(bytes,{headers:{"content-type":row.content_type,"cache-control":"public, max-age=31536000, immutable","x-content-type-options":"nosniff","x-town2070-media-cache":"BYPASS","content-length":String(bytes.byteLength)}});
 }
 if(request.method!=="POST")return json({error:"지원하지 않는 요청입니다."},405);
 if(!await adminValid(request,env))return json({error:"관리자 로그인이 필요합니다."},401);
 let body={},contentType=String(request.headers.get("content-type")||"").split(";")[0].trim().toLowerCase(),bytes;
 if(TYPES.has(contentType)){
  const declared=Number(request.headers.get("content-length")||0);
  if(declared>MAX_BYTES)return json({error:"이미지 크기는 1.5MB 이하여야 합니다."},413);
  const reader=request.body?.getReader();if(!reader)return json({error:"이미지 데이터를 읽을 수 없습니다."},400);
  const chunks=[];let total=0;
  try{while(true){const part=await reader.read();if(part.done)break;total+=part.value.byteLength;if(total>MAX_BYTES){await reader.cancel();return json({error:"이미지 크기는 1.5MB 이하여야 합니다."},413);}chunks.push(part.value);}}catch{return json({error:"이미지 데이터를 읽는 중 오류가 발생했습니다."},400);}
  if(!total)return json({error:"이미지 데이터가 비어 있습니다."},400);
  bytes=new Uint8Array(total);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
 }else{
  try{body=await request.json()}catch{return json({error:"업로드 요청 형식이 올바르지 않습니다."},400);}
  contentType=String(body.contentType||"").toLowerCase();
 }
 if(body.sourceUrl){
  let source;try{source=new URL(String(body.sourceUrl));}catch{return json({error:"가져올 이미지 주소가 올바르지 않습니다."},400);}
  if(source.protocol!=="https:"||source.hostname!=="quhppvskgbnvngqmlijj.supabase.co"||source.port||source.username||source.password||source.search||source.hash||!source.pathname.startsWith("/storage/v1/object/public/town2070-assets/"))return json({error:"허용된 기존 TOWN 2070 공개 이미지 주소만 이전할 수 있습니다."},403);
  let response,sourceUrl=source.toString();
  try{
   for(let hop=0;hop<4;hop++){
    response=await fetch(sourceUrl,{redirect:"manual",headers:{accept:"image/jpeg,image/png,image/webp,image/gif"}});
    if(![301,302,303,307,308].includes(response.status))break;
    const location=response.headers.get("location");
    if(!location||hop===3)return json({error:"기존 이미지 저장소의 리디렉션을 완료하지 못했습니다."},502);
    const next=new URL(location,sourceUrl);
    if(next.protocol!=="https:"||next.port||next.username||next.password||!(next.hostname==="quhppvskgbnvngqmlijj.supabase.co"||next.hostname.endsWith(".supabase.co")))return json({error:"이미지 이전 대상 주소가 허용된 저장소 범위를 벗어났습니다."},403);
    sourceUrl=next.toString();
   }
  }catch(error){console.error("Legacy image fetch failed:",error?.message||error);return json({error:"기존 이미지 저장소에 연결하지 못했습니다."},502);}
  if(!response.ok)return json({error:"기존 이미지 파일을 가져오지 못했습니다."},502);
  contentType=String(response.headers.get("content-type")||"").split(";")[0].toLowerCase();
  if(!TYPES.has(contentType))return json({error:"기존 파일이 지원되는 이미지 형식이 아닙니다."},415);
  const reader=response.body?.getReader();if(!reader)return json({error:"이미지 응답을 읽을 수 없습니다."},502);
  const chunks=[];let total=0;
  try{while(true){const part=await reader.read();if(part.done)break;total+=part.value.byteLength;if(total>MAX_BYTES){await reader.cancel();return json({error:"기존 이미지가 1.5MB를 초과합니다."},413);}chunks.push(part.value);}}catch{return json({error:"이미지 다운로드 중 오류가 발생했습니다."},502);}
  bytes=new Uint8Array(total);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
 }else if(!bytes){
  const encoded=String(body.data||"");
  if(!TYPES.has(contentType))return json({error:"JPG, PNG, WEBP, GIF 이미지만 업로드할 수 있습니다."},415);
  if(!encoded||encoded.length>Math.ceil(MAX_BYTES*4/3)+8||!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))return json({error:"이미지 크기가 1.5MB를 초과하거나 데이터 형식이 올바르지 않습니다."},413);
  try{const binary=atob(encoded);bytes=new Uint8Array(binary.length);for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);}catch{return json({error:"이미지 데이터를 해석할 수 없습니다."},400);}
 }
 if(!TYPES.has(contentType))return json({error:"JPG, PNG, WEBP, GIF 이미지만 업로드할 수 있습니다."},415);
 if(!bytes.length||bytes.byteLength>MAX_BYTES)return json({error:"이미지 크기는 1.5MB 이하여야 합니다."},413);
 const signature=contentType==="image/jpeg"?bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff:
  contentType==="image/png"?[0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a].every((value,index)=>bytes[index]===value):
  contentType==="image/gif"?String.fromCharCode(...bytes.slice(0,6)).match(/^GIF8[79]a$/)!==null:
  bytes[0]===0x52&&bytes[1]===0x49&&bytes[2]===0x46&&bytes[3]===0x46&&String.fromCharCode(...bytes.slice(8,12))==="WEBP";
 if(!signature)return json({error:"파일 내용과 이미지 형식이 일치하지 않습니다."},415);
 const id=crypto.randomUUID(),now=new Date().toISOString();
 await env.DB.prepare("INSERT INTO media_assets(id,content_type,data,byte_length,created_at) VALUES(?,?,?,?,?)").bind(id,contentType,bytes,bytes.byteLength,now).run();
 return json({success:true,id,url:"/api/media?id="+id,byteLength:bytes.byteLength},201);
}