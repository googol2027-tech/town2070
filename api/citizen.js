import { identityViolation } from '../lib/content-moderation.js';
import {
  citizenDb, hashCitizenPassword, verifyCitizenPassword,
  setCitizenCookie, clearCitizenCookie, readCitizenSession, koreaDateKey, checkCitizenAuthRate, ensureCitizenDevice, reserveCitizenSignup, finishCitizenSignup
} from '../lib/citizen-auth.js';

function cleanUsername(value) { return String(value || '').trim().normalize('NFKC'); }
function cleanNickname(value) { return String(value || '').trim().normalize('NFKC'); }
function publicAccount(account, visitDays = 0, conversations = 0) {
  return {
    id: account.id, username: account.username, nickname: account.nickname || account.username,
    avatarDataUrl: account.avatar_data_url || '', status: account.status,
    citizenshipType: account.citizenship_type, citizenshipIssuedAt: account.citizenship_issued_at,
    visitDays, conversations, requirements: { visitDays: account.citizenship_type === 'general' ? 30 : 7, conversations: account.citizenship_type === 'general' ? 30 : 7 }
  };
}
function validNickname(value) { return /^[A-Za-z0-9가-힣_ -]{2,16}$/u.test(value); }

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const action = String(req.query?.action || req.body?.action || '');
  try {
    if (action === 'username-check' && req.method === 'GET') {
      const username = cleanUsername(req.query?.username);
      if (!/^[A-Za-z0-9가-힣_-]{3,24}$/u.test(username)) {
        return res.status(400).json({ available: false, error: '시민 아이디는 한글·영문·숫자·밑줄·하이픈으로 3~24자 입력해 주세요.' });
      }
      if (identityViolation(username)) return res.status(400).json({ available: false, error: '운영 주체를 사칭하거나 운영 기준에 제한되는 아이디는 사용할 수 없습니다.' });
      const key = username.toLocaleLowerCase('ko-KR');
      const { data, error } = await citizenDb().from('town2070_citizen_accounts')
        .select('id').eq('username_key', key).maybeSingle();
      if (error) throw error;
      return res.status(200).json({ available: !data });
    }

    if (action === 'nickname-check' && req.method === 'GET') {
      const nickname = cleanNickname(req.query?.nickname);
      if (!validNickname(nickname)) return res.status(400).json({ available: false, error: '닉네임은 한글·영문·숫자·밑줄·하이픈·공백으로 2~16자 입력해 주세요.' });
      if (identityViolation(nickname)) return res.status(400).json({ available: false, error: '운영 주체를 사칭하거나 운영 기준에 제한되는 닉네임은 사용할 수 없습니다.' });
      const key = nickname.toLocaleLowerCase('ko-KR');
      const { data, error } = await citizenDb().from('town2070_citizen_accounts')
        .select('id').eq('nickname_key', key).maybeSingle();
      if (error) throw error;
      return res.status(200).json({ available: !data });
    }

    if (action === 'register' && req.method === 'POST') {
      const username = cleanUsername(req.body?.username);
      const nickname = cleanNickname(req.body?.nickname);
      const password = String(req.body?.password || '');
      if (!/^[A-Za-z0-9가-힣_-]{3,24}$/u.test(username)) {
        return res.status(400).json({ error: '시민 아이디는 한글·영문·숫자·밑줄·하이픈으로 3~24자 입력해 주세요.' });
      }
      if (!validNickname(nickname)) return res.status(400).json({ error: '닉네임은 2~16자로 입력해 주세요.' });
      if (identityViolation(username) || identityViolation(nickname)) return res.status(400).json({ error: 'TOWN 2070 운영 주체를 사칭하거나 비속어·성적·폭력적 표현을 포함한 아이디와 닉네임은 사용할 수 없습니다.' });
      if (password.length < 10 || password.length > 128) return res.status(400).json({ error: '시민 비밀번호는 10자 이상 128자 이하로 입력해 주세요.' });
      const deviceHash = ensureCitizenDevice(req, res);
      const ipBurstAllowed = await checkCitizenAuthRate(req, 'signup-ip-10m', 20, 600);
      if (!ipBurstAllowed) {
        res.setHeader('Retry-After', '600');
        return res.status(429).json({ error: '이 네트워크에서 가입 요청이 짧은 시간에 집중되었습니다. 10분 후 다시 시도해 주세요.' });
      }
      const deviceAllowed = await checkCitizenAuthRate(req, 'signup-device', 10, 3600, deviceHash);
      if (!deviceAllowed) {
        res.setHeader('Retry-After', '3600');
        return res.status(429).json({ error: '이 브라우저에서 가입 요청이 많습니다. 잠시 후 다시 시도해 주세요.' });
      }
      const signupGuard = await reserveCitizenSignup(req);
      if (signupGuard !== 'allowed') {
        if (signupGuard === 'blocked_24h') {
          res.setHeader('Retry-After', '86400');
          return res.status(429).json({ error: '가입 제한 정책 위반이 반복되어 24시간 동안 이 네트워크에서 가입할 수 없습니다.' });
        }
        if (signupGuard === 'ip_limit') {
          res.setHeader('Retry-After', '86400');
          return res.status(429).json({ error: '이 네트워크의 가입 요청이 일시적으로 제한되었습니다. 잠시 후 다시 시도해 주세요.' });
        }
        if (signupGuard === 'rate_limited') {
          res.setHeader('Retry-After', '3600');
          return res.status(429).json({ error: '이 네트워크의 가입 요청이 시간당 허용량을 초과했습니다. 잠시 후 다시 시도해 주세요.' });
        }
        return res.status(429).json({ error: '현재 이 IP에서 가입 요청을 처리할 수 없습니다. 잠시 후 다시 시도해 주세요.' });
      }
      const supabase = citizenDb();
      const passwordHash = await hashCitizenPassword(password);
      const { data, error } = await supabase.from('town2070_citizen_accounts').insert({
        username, username_key: username.toLocaleLowerCase('ko-KR'),
        nickname, nickname_key: nickname.toLocaleLowerCase('ko-KR'), password_hash: passwordHash
      }).select('id,username,nickname,avatar_data_url,status,citizenship_type,citizenship_issued_at,token_version,created_at').single();
      if (error) {
        await finishCitizenSignup(req, false);
        if (error.code === '23505') return res.status(409).json({ error: String(error.message || '').includes('nickname') ? '이미 사용 중인 닉네임입니다.' : '이미 사용 중인 시민 아이디입니다.' });
        throw error;
      }
      await finishCitizenSignup(req, true);
      return res.status(201).json({ success: true, account: publicAccount(data) });
    }

    if (action === 'login' && req.method === 'POST') {
      const ipAllowed = await checkCitizenAuthRate(req, 'login-ip', 20, 900);
      if (!ipAllowed) {
        res.setHeader('Retry-After', '900');
        return res.status(429).json({ error: '로그인 시도가 너무 많습니다. 15분 후 다시 시도해 주세요.' });
      }
      const username = cleanUsername(req.body?.username);
      if (username) {
        const accountAllowed = await checkCitizenAuthRate(req, 'login-account', 10, 900, username.toLocaleLowerCase('ko-KR'));
        if (!accountAllowed) {
          res.setHeader('Retry-After', '900');
          return res.status(429).json({ error: '이 아이디의 로그인 시도가 너무 많습니다. 15분 후 다시 시도해 주세요.' });
        }
      }
      const password = String(req.body?.password || '');
      if (!username || !password) return res.status(400).json({ error: '시민 아이디와 시민 비밀번호를 입력해 주세요.' });
      const { data, error } = await citizenDb().from('town2070_citizen_accounts')
        .select('id,username,nickname,avatar_data_url,status,citizenship_type,citizenship_issued_at,token_version,created_at,password_hash')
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

    if (action === 'pending-login-notices' && req.method === 'GET') {
      const account = await readCitizenSession(req);
      if (!account) return res.status(401).json({ error: '시민 로그인이 필요합니다.' });
      const { data, error } = await citizenDb().from('town2070_citizen_login_notices')
        .select('id,title,body,created_at')
        .eq('recipient_account_id', account.id)
        .is('acknowledged_at', null)
        .order('created_at', { ascending: true })
        .limit(50);
      if (error) throw error;
      return res.status(200).json({ notices: data || [] });
    }

    if (action === 'acknowledge-login-notice' && req.method === 'POST') {
      const account = await readCitizenSession(req);
      if (!account) return res.status(401).json({ error: '시민 로그인이 필요합니다.' });
      const id = String(req.body?.id || '');
      if (!/^[0-9a-f-]{36}$/i.test(id)) return res.status(400).json({ error: '안내 항목을 확인해 주세요.' });
      const { error } = await citizenDb().from('town2070_citizen_login_notices')
        .update({ acknowledged_at: new Date().toISOString() })
        .eq('id', id).eq('recipient_account_id', account.id).is('acknowledged_at', null);
      if (error) throw error;
      // Idempotent acknowledgement: an already-acknowledged notice is also a success.
      return res.status(200).json({ acknowledged: true });
    }

    if (action === 'logout' && req.method === 'POST') {
      clearCitizenCookie(res);
      return res.status(200).json({ success: true });
    }

    if (action === 'profile' && req.method === 'POST') {
      const account = await readCitizenSession(req);
      if (!account) return res.status(401).json({ error: '시민 로그인이 필요합니다.' });
      const nickname = cleanNickname(req.body?.nickname);
      const avatarDataUrl = String(req.body?.avatarDataUrl || '');
      if (!validNickname(nickname)) return res.status(400).json({ error: '닉네임은 2~16자로 입력해 주세요.' });
      if (avatarDataUrl && (!/^data:image\/(jpeg|png|webp);base64,/.test(avatarDataUrl) || avatarDataUrl.length > 450000)) {
        return res.status(400).json({ error: '프로필 이미지는 JPG·PNG·WebP 형식, 압축 후 330KB 이하로 등록해 주세요.' });
      }
      const supabase = citizenDb();
      const { data: updated, error } = await supabase.from('town2070_citizen_accounts').update({
        nickname, nickname_key: nickname.toLocaleLowerCase('ko-KR'),
        avatar_data_url: avatarDataUrl || null, updated_at: new Date().toISOString()
      }).eq('id', account.id)
        .select('id,username,nickname,avatar_data_url,status,citizenship_type,citizenship_issued_at,token_version,created_at').single();
      if (error) {
        if (error.code === '23505') return res.status(409).json({ error: '이미 사용 중인 닉네임입니다.' });
        throw error;
      }
      return res.status(200).json({ success: true, account: publicAccount(updated) });
    }

    if (action === 'password-change' && req.method === 'POST') {
      const account = await readCitizenSession(req);
      if (!account) return res.status(401).json({ error: '시민 로그인이 필요합니다.' });
      const ipAllowed = await checkCitizenAuthRate(req, 'password-change-ip', 10, 900);
      const accountAllowed = await checkCitizenAuthRate(req, 'password-change-account', 5, 900, account.username);
      if (!ipAllowed || !accountAllowed) {
        res.setHeader('Retry-After', '900');
        return res.status(429).json({ error: '비밀번호 변경 요청이 많습니다. 15분 후 다시 시도해 주세요.' });
      }
      const currentPassword = String(req.body?.currentPassword || '');
      const newPassword = String(req.body?.newPassword || '');
      if (!currentPassword || newPassword.length < 10 || newPassword.length > 128) {
        return res.status(400).json({ error: '현재 비밀번호를 입력하고, 새 비밀번호는 10~128자로 설정해 주세요.' });
      }
      if (currentPassword === newPassword) return res.status(400).json({ error: '새 비밀번호는 현재 비밀번호와 다르게 설정해 주세요.' });
      const { data, error: readError } = await citizenDb().from('town2070_citizen_accounts')
        .select('id,password_hash,token_version').eq('id', account.id).maybeSingle();
      if (readError) throw readError;
      if (!data || !(await verifyCitizenPassword(currentPassword, data.password_hash))) {
        return res.status(401).json({ error: '현재 비밀번호가 올바르지 않습니다.' });
      }
      const newHash = await hashCitizenPassword(newPassword);
      const { error: updateError } = await citizenDb().from('town2070_citizen_accounts')
        .update({ password_hash: newHash, token_version: Number(data.token_version || 1) + 1, updated_at: new Date().toISOString() })
        .eq('id', account.id);
      if (updateError) throw updateError;
      clearCitizenCookie(res);
      return res.status(200).json({ success: true, reLoginRequired: true });
    }

    if (action === 'delete-account' && req.method === 'POST') {
      const account = await readCitizenSession(req);
      if (!account) return res.status(401).json({ error: '시민 로그인이 필요합니다.' });
      const password = String(req.body?.password || '');
      if (!password) return res.status(400).json({ error: '탈퇴 확인을 위해 시민 비밀번호를 입력해 주세요.' });
      const { data, error: readError } = await citizenDb().from('town2070_citizen_accounts')
        .select('id,password_hash').eq('id', account.id).maybeSingle();
      if (readError) throw readError;
      if (!data || !(await verifyCitizenPassword(password, data.password_hash))) return res.status(401).json({ error: '시민 비밀번호가 올바르지 않습니다.' });
      const { error } = await citizenDb().from('town2070_citizen_accounts').delete().eq('id', account.id);
      if (error) throw error;
      clearCitizenCookie(res);
      return res.status(200).json({ success: true });
    }

    if (action === 'me' && req.method === 'GET') {
      const account = await readCitizenSession(req);
      if (!account) return res.status(200).json({ authenticated: false });
      const supabase = citizenDb();
      const { error: visitError } = await supabase.from('town2070_citizen_attendance')
        .upsert({ account_id: account.id, visit_date: koreaDateKey() }, { onConflict: 'account_id,visit_date', ignoreDuplicates: true });
      if (visitError) throw visitError;
      const issuedDate = account.citizenship_issued_at ? new Date(account.citizenship_issued_at) : new Date(account.created_at);
      const issuedDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(issuedDate);
      const [visits, talks, conversationDays, testProgress, unreadMessages] = await Promise.all([
        supabase.from('town2070_citizen_attendance').select('account_id', { count: 'exact', head: true }).eq('account_id', account.id),
        supabase.from('town2070_citizen_conversations').select('id', { count: 'exact', head: true }).eq('account_id', account.id),
        supabase.from('town2070_citizen_conversation_days').select('conversation_date', { count: 'exact', head: true }).eq('account_id', account.id).gte('conversation_date', issuedDay),
        supabase.from('town2070_citizen_test_progress').select('stage,day_no,activity_type').eq('account_id', account.id),
        supabase.from('town2070_citizen_messages').select('id', { count: 'exact', head: true }).eq('recipient_account_id', account.id).eq('sender_type', 'admin').is('read_at', null)
      ]);
      if (visits.error) throw visits.error;
      if (talks.error) throw talks.error;
      if (conversationDays.error) throw conversationDays.error;
      if (testProgress.error) throw testProgress.error;
      if (unreadMessages.error) throw unreadMessages.error;
      const { data: latestRightsChange, error: rightsAuditError } = await supabase.from('town2070_citizen_rights_audit')
        .select('id,action,previous_type,next_type,created_at')
        .eq('account_id', account.id)
        .order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (rightsAuditError) throw rightsAuditError;
      const realVisitDays = visits.count || 0;
      const testRows = testProgress.data || [];
      const testGeneralAttendance = testRows.filter(row => row.stage === 'general' && ['both','attendance'].includes(row.activity_type)).length;
      const testGeneralConversation = testRows.filter(row => row.stage === 'general' && ['both','conversation'].includes(row.activity_type)).length;
      const testSpecialAttendance = testRows.filter(row => row.stage === 'special' && ['both','attendance'].includes(row.activity_type)).length;
      const testSpecialConversation = testRows.filter(row => row.stage === 'special' && ['both','conversation'].includes(row.activity_type)).length;
      const visitDays = realVisitDays + testGeneralAttendance;
      const conversations = (talks.count || 0);
      const realConversationDays = conversationDays.count || 0;
      let conversationDayCount = realConversationDays + testGeneralConversation;
      let current = account;
      if (account.citizenship_type === 'none' && visitDays >= 7 && conversationDayCount >= 7) {
        const { data, error } = await supabase.from('town2070_citizen_accounts')
          .update({ citizenship_type: 'general', citizenship_issued_at: new Date().toISOString(), updated_at: new Date().toISOString() })
          .eq('id', account.id).eq('citizenship_type', 'none')
          .select('id,username,nickname,avatar_data_url,status,citizenship_type,citizenship_issued_at,token_version,created_at').maybeSingle();
        if (error) throw error;
        if (data) {
          current = data;
          const { error: auditInsertError } = await supabase.from('town2070_citizen_rights_audit').insert({
            account_id: account.id, actor: 'system', action: 'grant_general',
            previous_type: 'none', next_type: 'general'
          });
          if (auditInsertError) throw auditInsertError;
          const reacquired = latestRightsChange?.action === 'revoke_general';
          const { error: issuanceMessageError } = await supabase.from('town2070_citizen_messages').insert({
            recipient_account_id: account.id, sender_type: 'admin', message_kind: 'citizenship_issued',
            subject: reacquired ? '일반시민권 재취득 안내' : '일반시민권 발급 안내',
            body: reacquired
              ? '축하합니다. 박탈되었던 일반시민권을 다시 취득했습니다.'
              : '축하합니다. 7일 출석과 서로 다른 7일 대화 조건을 충족하여 일반시민권이 자동 발급되었습니다. 일반시민 로그인 화면에서 특별시민 후보 조건을 확인할 수 있습니다.'
          });
          if (issuanceMessageError) console.error('Automatic general citizenship message failed:', issuanceMessageError.message);
        }
      }
      const effectiveIssueDate = current.citizenship_issued_at ? new Date(current.citizenship_issued_at) : new Date(current.created_at);
      const effectiveIssueDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(effectiveIssueDate);
      const [specialVisits, specialConversationDaysResult] = await Promise.all([
        supabase.from('town2070_citizen_attendance').select('account_id', { count: 'exact', head: true }).eq('account_id', account.id).gt('visit_date', effectiveIssueDay),
        supabase.from('town2070_citizen_conversation_days').select('conversation_date', { count: 'exact', head: true }).eq('account_id', account.id).gt('conversation_date', effectiveIssueDay)
      ]);
      if (specialVisits.error) throw specialVisits.error;
      if (specialConversationDaysResult.error) throw specialConversationDaysResult.error;
      const specialVisitDays = specialVisits.count || 0;
      const specialConversationDays = specialConversationDaysResult.count || 0;
      conversationDayCount = (current.citizenship_type === 'general' || current.citizenship_type === 'special')
        ? specialConversationDays + testSpecialConversation
        : testGeneralConversation;
      const specialEligible = current.citizenship_type === 'general'
        && (specialVisitDays + testSpecialAttendance) >= 30
        && (specialConversationDays + testSpecialConversation) >= 30;
      if (specialEligible) {
        const invitation = {
          recipient_account_id: account.id, sender_type: 'admin', message_kind: 'special_invitation',
          subject: '특별시민 후보 공모 제안', body: '축하합니다. 일반시민으로서 30일 출석과 30일 대화 조건을 충족했습니다. TOWN 2070 관리자가 특별시민 후보 공모를 제안합니다. 참여 의사를 받은 메시지함에서 답장해 주세요.'
        };
        const { error: invitationError } = await supabase.from('town2070_citizen_messages').insert(invitation);
        if (invitationError && invitationError.code !== '23505') throw invitationError;
      }
      const { data: finalRightsChange, error: finalRightsAuditError } = await supabase.from('town2070_citizen_rights_audit')
        .select('id,action,previous_type,next_type,created_at')
        .eq('account_id', account.id).order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (finalRightsAuditError) throw finalRightsAuditError;
      const { count: latestUnreadMessageCount, error: latestUnreadMessageError } = await supabase.from('town2070_citizen_messages')
        .select('id', { count: 'exact', head: true })
        .eq('recipient_account_id', account.id).eq('sender_type', 'admin').is('read_at', null);
      if (latestUnreadMessageError) throw latestUnreadMessageError;
      return res.status(200).json({ authenticated: true, account: {
        ...publicAccount(current, visitDays, conversations),
        conversationDays: conversationDayCount,
        specialProgress: { visitDays: specialVisitDays + testSpecialAttendance, conversationDays: specialConversationDays + testSpecialConversation, required: 30 },
        unreadMessageCount: latestUnreadMessageCount || 0,
        latestRightsChange: finalRightsChange ? { id: finalRightsChange.id, action: finalRightsChange.action, previousType: finalRightsChange.previous_type, nextType: finalRightsChange.next_type, occurredAt: finalRightsChange.created_at } : null
      } });
    }
    return res.status(404).json({ error: '요청한 시민 계정 기능을 찾을 수 없습니다.' });
  } catch (error) {
    console.error('Citizen auth API error:', error?.message);
    return res.status(500).json({ error: '시민 계정 처리 중 서버 오류가 발생했습니다.' });
  }
}
