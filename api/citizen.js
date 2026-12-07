import {
  citizenDb, hashCitizenPassword, verifyCitizenPassword,
  setCitizenCookie, clearCitizenCookie, readCitizenSession, koreaDateKey
} from '../lib/citizen-auth.js';

function cleanUsername(value) {
  return String(value || '').trim().normalize('NFKC');
}
function publicAccount(account, visitDays = 0, conversations = 0) {
  return {
    id: account.id,
    username: account.username,
    status: account.status,
    citizenshipType: account.citizenship_type,
    citizenshipIssuedAt: account.citizenship_issued_at,
    visitDays,
    conversations,
    requirements: { visitDays: 14, conversations: 14 }
  };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const action = String(req.query?.action || req.body?.action || '');
  try {
    if (action === 'register' && req.method === 'POST') {
      const username = cleanUsername(req.body?.username);
      const password = String(req.body?.password || '');
      if (!/^[A-Za-z0-9가-힣_-]{3,24}$/u.test(username)) {
        return res.status(400).json({ error: '시민 아이디는 한글·영문·숫자·밑줄·하이픈으로 3~24자 입력해 주세요.' });
      }
      if (password.length < 10 || password.length > 128) {
        return res.status(400).json({ error: '시민 비밀번호는 10자 이상 128자 이하로 입력해 주세요.' });
      }
      const supabase = citizenDb();
      const usernameKey = username.toLocaleLowerCase('ko-KR');
      const passwordHash = await hashCitizenPassword(password);
      const { data, error } = await supabase.from('town2070_citizen_accounts').insert({
        username, username_key: usernameKey, password_hash: passwordHash
      }).select('id,username,status,citizenship_type,citizenship_issued_at,token_version,created_at').single();
      if (error) {
        if (error.code === '23505') return res.status(409).json({ error: '이미 사용 중인 시민 아이디입니다.' });
        throw error;
      }
      setCitizenCookie(res, data);
      return res.status(201).json({ success: true, account: publicAccount(data) });
    }

    if (action === 'login' && req.method === 'POST') {
      const username = cleanUsername(req.body?.username);
      const password = String(req.body?.password || '');
      if (!username || !password) return res.status(400).json({ error: '시민 아이디와 시민 비밀번호를 입력해 주세요.' });
      const { data, error } = await citizenDb().from('town2070_citizen_accounts')
        .select('id,username,status,citizenship_type,citizenship_issued_at,token_version,created_at,password_hash')
        .eq('username_key', username.toLocaleLowerCase('ko-KR')).maybeSingle();
      if (error) throw error;
      if (!data || data.status !== 'active' || !(await verifyCitizenPassword(password, data.password_hash))) {
        return res.status(401).json({ error: '시민 아이디 또는 시민 비밀번호가 올바르지 않습니다.' });
      }
      const { error: updateError } = await citizenDb().from('town2070_citizen_accounts')
        .update({ last_login_at: new Date().toISOString() }).eq('id', data.id);
      if (updateError) throw updateError;
      setCitizenCookie(res, data);
      return res.status(200).json({ success: true, account: publicAccount(data) });
    }

    if (action === 'logout' && req.method === 'POST') {
      clearCitizenCookie(res);
      return res.status(200).json({ success: true });
    }

    if (action === 'me' && req.method === 'GET') {
      const account = await readCitizenSession(req);
      if (!account) return res.status(200).json({ authenticated: false });
      const supabase = citizenDb();
      const { error: visitError } = await supabase.from('town2070_citizen_attendance')
        .upsert({ account_id: account.id, visit_date: koreaDateKey() },
          { onConflict: 'account_id,visit_date', ignoreDuplicates: true });
      if (visitError) throw visitError;
      const [visits, talks] = await Promise.all([
        supabase.from('town2070_citizen_attendance').select('account_id', { count: 'exact', head: true }).eq('account_id', account.id),
        supabase.from('town2070_citizen_conversations').select('id', { count: 'exact', head: true }).eq('account_id', account.id)
      ]);
      if (visits.error) throw visits.error;
      if (talks.error) throw talks.error;
      const visitDays = visits.count || 0;
      const conversations = talks.count || 0;
      let current = account;
      if (account.citizenship_type === 'none' && visitDays >= 14 && conversations >= 14) {
        const { data, error } = await supabase.from('town2070_citizen_accounts')
          .update({ citizenship_type: 'general', citizenship_issued_at: new Date().toISOString(), updated_at: new Date().toISOString() })
          .eq('id', account.id).eq('citizenship_type', 'none')
          .select('id,username,status,citizenship_type,citizenship_issued_at,token_version,created_at').maybeSingle();
        if (error) throw error;
        if (data) current = data;
      }
      return res.status(200).json({ authenticated: true, account: publicAccount(current, visitDays, conversations) });
    }

    return res.status(404).json({ error: '요청한 시민 계정 기능을 찾을 수 없습니다.' });
  } catch (error) {
    console.error('Citizen auth API error:', error?.message);
    return res.status(500).json({ error: '시민 계정 처리 중 서버 오류가 발생했습니다.' });
  }
}
