import { citizenDb, readCitizenSession } from '../lib/citizen-auth.js';
import { contentViolation } from '../lib/content-moderation.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const account = await readCitizenSession(req);
    if (!account) return res.status(401).json({ error: '시민 로그인이 필요합니다.' });
    const db = citizenDb();

    if (req.method === 'GET') {
      const { data, error } = await db.from('town2070_citizen_messages')
        .select('id,subject,body,created_at,read_at,sender_type,message_kind,parent_message_id,admin_read_at')
        .eq('recipient_account_id', account.id)
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) throw error;
      const messages = data || [];
      return res.status(200).json({
        messages,
        unreadCount: messages.filter(message => message.sender_type === 'admin' && !message.read_at).length
      });
    }

    if (req.method === 'POST' && req.body?.action === 'reply') {
      const parentId = String(req.body?.parentMessageId || '').trim();
      const subject = String(req.body?.subject || '').trim().slice(0, 160);
      const body = String(req.body?.body || '').trim().slice(0, 5000);
      if (!/^[0-9a-f-]{36}$/i.test(parentId) || !subject || !body) {
        return res.status(400).json({ error: '답장할 메시지와 제목·내용을 입력해 주세요.' });
      }
      let specialCandidate = account.citizenship_type === 'special';
      if (!specialCandidate && account.citizenship_type === 'general') {
        const issuedDate = account.citizenship_issued_at ? new Date(account.citizenship_issued_at) : new Date(account.created_at);
        const issuedDay = new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit'
        }).format(issuedDate);
        const [attendance, conversations, tests] = await Promise.all([
          db.from('town2070_citizen_attendance').select('account_id', { count: 'exact', head: true })
            .eq('account_id', account.id).gt('visit_date', issuedDay),
          db.from('town2070_citizen_conversation_days').select('account_id', { count: 'exact', head: true })
            .eq('account_id', account.id).gt('conversation_date', issuedDay),
          db.from('town2070_citizen_test_progress').select('stage,activity_type')
            .eq('account_id', account.id).eq('stage', 'special')
        ]);
        if (attendance.error) throw attendance.error;
        if (conversations.error) throw conversations.error;
        if (tests.error) throw tests.error;
        const testRows = tests.data || [];
        const testAttendance = testRows.filter(row => ['both','attendance'].includes(row.activity_type)).length;
        const testConversations = testRows.filter(row => ['both','conversation'].includes(row.activity_type)).length;
        specialCandidate = (attendance.count || 0) + testAttendance >= 30
          && (conversations.count || 0) + testConversations >= 30;
      }
      if (!specialCandidate) {
        return res.status(403).json({ error: '관리자에게 답장하려면 특별시민 후보 조건(일반시민권 취득 후 30일 출석·30일 대화)을 충족하거나 특별시민이어야 합니다.' });
      }
      if (contentViolation(`${subject}\n${body}`)) {
        return res.status(400).json({ error: '비속어, 폭력·잔혹 표현, 선정적·성적 표현 및 강력범죄를 연상시키는 표현은 메시지에 사용할 수 없습니다.' });
      }
      const { data: parent, error: parentError } = await db.from('town2070_citizen_messages')
        .select('id,recipient_account_id,sender_type').eq('id', parentId).maybeSingle();
      if (parentError) throw parentError;
      if (!parent || parent.recipient_account_id !== account.id || parent.sender_type !== 'admin') {
        return res.status(404).json({ error: '답장할 관리자 메시지를 찾을 수 없습니다.' });
      }
      const { data, error } = await db.from('town2070_citizen_messages').insert({
        recipient_account_id: account.id, sender_type: 'citizen', message_kind: 'citizen_reply',
        parent_message_id: parentId, subject, body
      }).select('id,subject,body,created_at,sender_type,message_kind,parent_message_id,admin_read_at').single();
      if (error) throw error;
      return res.status(201).json({ success: true, message: data });
    }

    if (req.method === 'POST' && req.body?.action === 'delete') {
      const id = String(req.body?.id || '').trim();
      if (!/^[0-9a-f-]{36}$/i.test(id)) return res.status(400).json({ error: '삭제할 메시지 정보가 올바르지 않습니다.' });
      const { data, error } = await db.from('town2070_citizen_messages').delete()
        .eq('id', id).eq('recipient_account_id', account.id).select('id').maybeSingle();
      if (error) throw error;
      if (!data) return res.status(404).json({ error: '삭제할 메시지를 찾을 수 없습니다.' });
      return res.status(200).json({ success: true });
    }

    if (req.method === 'POST' && req.body?.action === 'delete-all') {
      const { data, error } = await db.from('town2070_citizen_messages').delete()
        .eq('recipient_account_id', account.id).select('id');
      if (error) throw error;
      return res.status(200).json({ success: true, deletedMessages: data?.length || 0 });
    }

    if (req.method === 'POST') {
      const id = String(req.body?.id || '').trim();
      if (!/^[0-9a-f-]{36}$/i.test(id)) {
        return res.status(400).json({ error: '읽음 처리할 메시지 정보가 올바르지 않습니다.' });
      }
      const { data, error } = await db.from('town2070_citizen_messages')
        .update({ read_at: new Date().toISOString() })
        .eq('id', id)
        .eq('recipient_account_id', account.id)
        .eq('sender_type', 'admin')
        .select('id,read_at')
        .maybeSingle();
      if (error) throw error;
      if (!data) return res.status(404).json({ error: '메시지를 찾을 수 없습니다.' });
      return res.status(200).json({ success: true, message: data });
    }

    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: '지원하지 않는 요청 방식입니다.' });
  } catch (error) {
    console.error('Citizen messages API error:', error?.message);
    return res.status(500).json({ error: '받은 메시지를 처리하는 중 서버 오류가 발생했습니다.' });
  }
}
