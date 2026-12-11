const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
const enc=new TextEncoder();
function b64url(bytes){let raw="";for(const b of new Uint8Array(bytes))raw+=String.fromCharCode(b);return btoa(raw).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");}
function fromB64url(value){const raw=atob(value.replace(/-/g,"+").replace(/_/g,"/")+"=".repeat((4-value.length%4)%4));return Uint8Array.from(raw,c=>c.charCodeAt(0));}
async function authorized(request,env){
 const secret=env.ADMIN_SESSION_SECRET;if(typeof secret!=="string"||secret.length<32)return false;
 const cookie=request.headers.get("Cookie")||"",token=cookie.split(";").map(x=>x.trim()).find(x=>x.startsWith("town2070_admin="))?.slice("town2070_admin=".length);
 if(!token)return false;
 let decoded;try{decoded=decodeURIComponent(token);}catch{return false;}
 const parts=decoded.split(".");if(parts.length!==2)return false;
 try{
  const key=await crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const sig=b64url(await crypto.subtle.sign("HMAC",key,enc.encode(parts[0])));
  if(sig.length!==parts[1].length)return false;let diff=0;for(let i=0;i<sig.length;i++)diff|=sig.charCodeAt(i)^parts[1].charCodeAt(i);if(diff)return false;
  const payload=JSON.parse(new TextDecoder().decode(fromB64url(parts[0])));return Number(payload.exp)>Math.floor(Date.now()/1000);
 }catch{return false;}
}
export default async function handleAdminArchiveComments(request,env){
 const url=new URL(request.url),action=url.searchParams.get("action")||"";
 if(!await authorized(request,env))return json({error:"관리자 로그인이 필요합니다."},401);
 try{
  if(action==="archive-comments-admin"&&request.method==="GET"){
   const status=url.searchParams.get("status")||"all";
   const query=status==="all"
    ? "SELECT id,item_type,item_id,page_number,parent_id,author_name,author_type,citizenship_type,author_avatar,author_profile_username,comment,status,is_private,created_at,updated_at FROM archive_comments ORDER BY created_at DESC LIMIT 500"
    : "SELECT id,item_type,item_id,page_number,parent_id,author_name,author_type,citizenship_type,author_avatar,author_profile_username,comment,status,is_private,created_at,updated_at FROM archive_comments WHERE status=? ORDER BY created_at DESC LIMIT 500";
   const result=status==="all"?await env.DB.prepare(query).all():await env.DB.prepare(query).bind(status).all();
   return json({comments:(result.results||[]).map(x=>({...x,is_private:Boolean(x.is_private)}))});
  }
  if(request.method!=="POST")return json({error:"지원하지 않는 요청입니다."},405);
  const body=await request.json(),id=String(body.id||"");
  if(!/^[0-9a-f-]{36}$/i.test(id))return json({error:"댓글 번호가 올바르지 않습니다."},400);
  if(action==="archive-comment-status"){
   const status=String(body.status||"");if(!["visible","hidden","resolved"].includes(status))return json({error:"댓글 상태가 올바르지 않습니다."},400);
   const row=await env.DB.prepare("UPDATE archive_comments SET status=?,updated_at=? WHERE id=? RETURNING id,status").bind(status,new Date().toISOString(),id).first();
   return row?json({success:true,comment:row}):json({error:"댓글을 찾을 수 없습니다."},404);
  }
  if(action==="archive-comment-resolve"){
   const row=await env.DB.prepare("UPDATE archive_comments SET status='resolved',updated_at=? WHERE id=? RETURNING id,status").bind(new Date().toISOString(),id).first();
   return row?json({success:true,comment:row}):json({error:"댓글을 찾을 수 없습니다."},404);
  }
  if(action==="archive-comment-admin-delete"){
   const row=await env.DB.prepare("DELETE FROM archive_comments WHERE id=? RETURNING id").bind(id).first();
   return row?json({deleted:true,id,notificationCreated:false,message:"댓글을 삭제했습니다. 방문자 계정 알림 기능은 제공하지 않습니다."}):json({error:"댓글을 찾을 수 없습니다."},404);
  }
  return json({error:"지원하지 않는 댓글 관리 작업입니다."},404);
 }catch(error){console.error("D1 admin archive comment error:",error?.message||error);return json({error:"댓글 관리 중 서버 오류가 발생했습니다."},500);}
}
