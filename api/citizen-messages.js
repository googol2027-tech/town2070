import { citizenDb, readCitizenSession } from '../lib/citizen-auth.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const account = await readCitizenSession(req);
    if (!account) return res.status(401).json({ error: '시민 로그인이 필요합니다.' });
    const supabase = citizenDb();

    if (req.method === 'GET') {
      const { data, error } = await supabase.from('town2070_citizen_messages')
        .select('id,subject,body,source_comment_id,created_at,read_at')
        .eq('recipient_account_id', account.id)
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) throw error;
      const messages = data || [];
      return res.status(200).json({
        messages,
        unreadCount: messages.filter(message => !message.read_at).length
      });
    }

    if (req.method === 'POST') {
      const id = String(req.body?.id || '');
      if (!/^[0-9a-f-]{36}$/i.test(id)) return res.status(400).json({ error: '메시지 ID가 올바르지 않습니다.' });
      const { data, error } = await supabase.from('town2070_citizen_messages')
        .update({ read_at: new Date().toISOString() })
        .eq('id', id)
        .eq('recipient_account_id', account.id)
        .is('read_at', null)
        .select('id,read_at')
        .maybeSingle();
      if (error) throw error;
      if (!data) {
        const { data: existing, error: readError } = await supabase.from('town2070_citizen_messages')
          .select('id,read_at').eq('id', id).eq('recipient_account_id', account.id).maybeSingle();
        if (readError) throw readError;
        if (!existing) return res.status(404).json({ error: '메시지를 찾을 수 없습니다.' });
        return res.status(200).json({ message: existing });
      }
      return res.status(200).json({ message: data });
    }

    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: '지원하지 않는 요청입니다.' });
  } catch (error) {
    console.error('Citizen inbox failed:', error?.message);
    return res.status(500).json({ error: '시민 메시지를 불러오거나 저장하지 못했습니다.' });
  }
}
