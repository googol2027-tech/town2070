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
 const origin=request.headers.get("Origin");if(origin&&origin!==url.origin)return json({error:"요청 출처가 올바르지 않습니다."},403);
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
   const selected=await env.DB.prepare("SELECT id,parent_id,item_type,item_id,page_number,visitor_id,is_private,author_profile_username FROM archive_comments WHERE id=?").bind(id).first();
   if(!selected)return json({error:"댓글을 찾을 수 없습니다."},404);
   if(["__town2070_system_deleted__","__town2070_system_resolved__"].includes(selected.author_profile_username))return json({error:"시스템 안내 댓글은 처리 대상으로 선택할 수 없습니다."},409);
   const rootId=selected.parent_id||selected.id;
   const root=await env.DB.prepare("SELECT id,item_type,item_id,page_number,visitor_id,is_private,author_profile_username FROM archive_comments WHERE id=?").bind(rootId).first();
   if(!root||root.author_profile_username==="__town2070_system_deleted__")return json({error:"원본 검수 댓글을 찾을 수 없습니다."},404);
   const existing=await env.DB.prepare("SELECT id FROM archive_comments WHERE parent_id=? AND author_profile_username='__town2070_system_resolved__'").bind(rootId).first();
   if(!existing){
    await env.DB.prepare("INSERT INTO archive_comments(id,item_type,item_id,page_number,parent_id,visitor_id,author_name,author_type,author_profile_username,comment,is_private,status) VALUES(?,?,?,?,?,?,'TOWN 2070','citizen','__town2070_system_resolved__',?,?, 'resolved')")
     .bind(crypto.randomUUID(),root.item_type,root.item_id,root.page_number,rootId,root.visitor_id,"검수에 도움을 주셔서 감사합니다. 보내주신 의견을 확인하고 필요한 검토를 완료했습니다. 시민 여러분의 참여가 TOWN 2070의 지식 아카이브를 더욱 정확하고 풍부하게 만듭니다. 해당 검수 건은 처리 완료되었습니다.",root.is_private?1:0).run();
   }
   const row=await env.DB.prepare("UPDATE archive_comments SET status='resolved',updated_at=? WHERE id=? RETURNING id,status").bind(new Date().toISOString(),rootId).first();
   return row?json({success:true,comment:row,message:"TOWN 2070 공식 답글을 등록하고 처리 완료했습니다."}):json({error:"댓글을 찾을 수 없습니다."},404);
  }
  if(action==="archive-comment-admin-delete"){
   const row=await env.DB.prepare("DELETE FROM archive_comments WHERE id=? RETURNING id").bind(id).first();
   return row?json({deleted:true,id,notificationCreated:false,message:"댓글을 삭제했습니다. 방문자 계정 알림 기능은 제공하지 않습니다."}):json({error:"댓글을 찾을 수 없습니다."},404);
  }
  return json({error:"지원하지 않는 댓글 관리 작업입니다."},404);
 }catch(error){console.error("D1 admin archive comment error:",error?.message||error);return json({error:"댓글 관리 중 서버 오류가 발생했습니다."},500);}
}
