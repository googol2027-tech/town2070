import { createClient } from '@supabase/supabase-js';
import { scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { checkCitizenAuthRate } from '../lib/citizen-auth.js';
const scrypt=promisify(scryptCallback);
function db(){
 const {SUPABASE_URL,SUPABASE_SECRET_KEY}=process.env;
 if(!SUPABASE_URL||!SUPABASE_SECRET_KEY)throw new Error('Supabase environment variables are missing.');
 return createClient(SUPABASE_URL,SUPABASE_SECRET_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
}
function clean(v,n){return String(v||'').normalize('NFKC').trim().slice(0,n);}
async function verifyPassword(password,stored){
 if(typeof stored!=='string')return false;
 const parts=stored.split(':');if(parts.length!==2||!/^[a-f0-9]{32}$/i.test(parts[0])||!/^[a-f0-9]{128}$/i.test(parts[1]))return false;
 const salt=Buffer.from(parts[0],'hex'),expected=Buffer.from(parts[1],'hex'),actual=Buffer.from(await scrypt(password,salt,64));
 return actual.length===expected.length&&timingSafeEqual(actual,expected);
}
export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='POST')return res.status(405).json({error:'POST 요청만 허용됩니다.'});
 try{
  const allowed=await checkCitizenAuthRate(req,'public-inquiry-lookup',8,3600);
  if(!allowed)return res.status(429).json({error:'문의 조회 시도가 많습니다. 한 시간 후 다시 시도해 주세요.'});
  const reference=clean(req.body?.reference,80),password=String(req.body?.password||'');
  if(!reference||password.length<8||password.length>128)return res.status(400).json({error:'문의 번호와 비밀번호를 확인해 주세요.'});
  const supabase=db();
  const {data,error}=await supabase.from('town2070_inquiries').select('id,reference,title,message,status,created_at,password_hash,admin_reply').eq('reference',reference).maybeSingle();
  if(error)throw error;
  if(!data||!(await verifyPassword(password,data.password_hash)))return res.status(401).json({error:'문의 번호 또는 비밀번호가 올바르지 않습니다.'});
  if(req.body?.action==='delete'){
   const {error:deleteError}=await supabase.from('town2070_inquiries').delete().eq('id',data.id);
   if(deleteError)throw deleteError;
   return res.status(200).json({deleted:true,reference:data.reference});
  }
  return res.status(200).json({reference:data.reference,title:data.title,message:data.message,adminReply:data.admin_reply||'',status:data.status,createdAt:data.created_at});
 }catch(error){console.error('Inquiry lookup failed:',error?.message);return res.status(500).json({error:'문의 조회 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.'});}
}
