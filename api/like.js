
import { createClient } from '@supabase/supabase-js';

const ALLOWED_CITIZENS = [
  '민수', '서연', '도윤', '하린', '지우',
  '태오', '나윤', '준호', '소민', '현우'
];

function getSupabase() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;

  if (!url || !key) {
    throw new Error('Supabase environment variables are missing.');
  }

  return createClient(url, key);
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'POST only' });
  }

  try {
    const citizenName = String(req.body?.citizenName || '').trim();
    const visitorId = String(req.body?.visitorId || '').trim();

    if (!ALLOWED_CITIZENS.includes(citizenName)) {
      return res.status(400).json({ error: 'Invalid citizen.' });
    }

    if (!/^[a-zA-Z0-9_-]{16,100}$/.test(visitorId)) {
      return res.status(400).json({ error: 'Invalid visitor ID.' });
    }

    const supabase = getSupabase();

    const { data, error } = await supabase
      .from('citizen_likes')
      .insert({
        citizen_name: citizenName,
        visitor_id: visitorId
      })
      .select('id')
      .single();

    if (error) {
      if (error.code === '23505') {
        return res.status(409).json({
          success: false,
          alreadyLiked: true
        });
      }

      throw error;
    }

    const { count, error: countError } = await supabase
      .from('citizen_likes')
      .select('*', { count: 'exact', head: true })
      .eq('citizen_name', citizenName);

    if (countError) throw countError;

    return res.status(200).json({
      success: true,
      alreadyLiked: false,
      count
    });

  } catch (error) {
    console.error('Like API error:', error);

    return res.status(500).json({
      error: 'Could not save like.'
    });
  }
}
