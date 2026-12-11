import { valid as adminValid } from "./admin-auth-d1.js";
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
const MAX_BYTES=800*1024;
const TYPES=new Set(["image/jpeg","image/png","image/webp","image/gif"]);
export default async function mediaHandler(request,env){
 const url=new URL(request.url);
 if(request.method==="GET"){
  const id=url.searchParams.get("id")||"";
  if(!/^[0-9a-f-]{36}$/i.test(id))return json({error:"이미지 식별자가 올바르지 않습니다."},400);
  const row=await env.DB.prepare("SELECT content_type,data FROM media_assets WHERE id=?").bind(id).first();
  if(!row)return json({error:"이미지를 찾을 수 없습니다."},404);
  return new Response(row.data,{headers:{"content-type":row.content_type,"cache-control":"public, max-age=31536000, immutable","x-content-type-options":"nosniff","content-length":String(row.data?.byteLength??row.data?.length??0)}});
 }
 if(request.method!=="POST")return json({error:"지원하지 않는 요청입니다."},405);
 if(!await adminValid(request,env))return json({error:"관리자 로그인이 필요합니다."},401);
 let body;try{body=await request.json()}catch{return json({error:"업로드 요청 형식이 올바르지 않습니다."},400);}
 const contentType=String(body.contentType||"").toLowerCase(),encoded=String(body.data||"");
 if(!TYPES.has(contentType))return json({error:"JPG, PNG, WEBP, GIF 이미지만 업로드할 수 있습니다."},415);
 if(!encoded||encoded.length>Math.ceil(MAX_BYTES*4/3)+8||!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))return json({error:"이미지 크기가 800KB를 초과하거나 데이터 형식이 올바르지 않습니다."},413);
 let bytes;try{const binary=atob(encoded);bytes=new Uint8Array(binary.length);for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);}catch{return json({error:"이미지 데이터를 해석할 수 없습니다."},400);}
 if(!bytes.length||bytes.byteLength>MAX_BYTES)return json({error:"이미지 크기는 800KB 이하여야 합니다."},413);
 const signature=contentType==="image/jpeg"?bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff:
  contentType==="image/png"?[0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a].every((value,index)=>bytes[index]===value):
  contentType==="image/gif"?String.fromCharCode(...bytes.slice(0,6)).match(/^GIF8[79]a$/)!==null:
  bytes[0]===0x52&&bytes[1]===0x49&&bytes[2]===0x46&&bytes[3]===0x46&&String.fromCharCode(...bytes.slice(8,12))==="WEBP";
 if(!signature)return json({error:"파일 내용과 이미지 형식이 일치하지 않습니다."},415);
 const id=crypto.randomUUID(),now=new Date().toISOString();
 await env.DB.prepare("INSERT INTO media_assets(id,content_type,data,byte_length,created_at) VALUES(?,?,?,?,?)").bind(id,contentType,bytes,bytes.byteLength,now).run();
 return json({success:true,id,url:"/api/media?id="+id,byteLength:bytes.byteLength},201);
}