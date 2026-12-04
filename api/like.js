
import { createClient } from '@supabase/supabase-js';

const ALLOWED_CITIZENS = [
  '민수', '서연', '도윤', '하린', '지우',
  '태오', '나윤', '준호', '소민', '현우'
];

async function getAllowedCitizens(supabase) {
  const { data, error } = await supabase.from('town2070_admin_settings')
    .select('config').eq('id', 1).maybeSingle();
  if (error) throw error;
  const names = data?.config?.citizens;
  return Array.isArray(names) && names.length
    ? names.map(c => String(c?.name || '').trim()).filter(Boolean)
    : ALLOWED_CITIZENS;
}

function getSupabase() {
  return createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SECRET_KEY
  );
}

// 한국 시간 기준 날짜
function getKoreanDate() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
}

function validVisitorId(value) {
  return typeof value === 'string' &&
    /^[a-zA-Z0-9_-]{16,100}$/.test(value);
}

export default async function handler(req, res) {
  try {
    const supabase = getSupabase();

    const allowedCitizens = await getAllowedCitizens(supabase);

    // 현재 방문자의 좋아요 상태와 전체 누적 수 조회
    if (req.method === 'GET') {
      const visitorId = String(req.query?.visitorId || '');

      if (!validVisitorId(visitorId)) {
        return res.status(400).json({ error: 'Invalid visitor ID.' });
      }

      const today = getKoreanDate();

      const results = await Promise.all(
        allowedCitizens.map(async name => {
          const [total, todayLike] = await Promise.all([
            supabase
              .from('citizen_likes')
              .select('*', { count: 'exact', head: true })
              .eq('citizen_name', name),

            supabase
              .from('citizen_likes')
              .select('id', { count: 'exact', head: true })
              .eq('citizen_name', name)
              .eq('visitor_id', visitorId)
              .eq('liked_on', today)
          ]);

          if (total.error) throw total.error;
          if (todayLike.error) throw todayLike.error;

          return {
            name,
            count: total.count || 0,
            liked: (todayLike.count || 0) > 0
          };
        })
      );

      return res.status(200).json({
        success: true,
        citizens: results
      });
    }

    // 좋아요 등록
    if (req.method === 'POST') {
      const citizenName = String(req.body?.citizenName || '').trim();
      const visitorId = String(req.body?.visitorId || '').trim();

      if (!allowedCitizens.includes(citizenName)) {
        return res.status(400).json({ error: 'Invalid citizen.' });
      }

      if (!validVisitorId(visitorId)) {
        return res.status(400).json({ error: 'Invalid visitor ID.' });
      }

      const today = getKoreanDate();

      const { error } = await supabase
        .from('citizen_likes')
        .insert({
          citizen_name: citizenName,
          visitor_id: visitorId,
          liked_on: today
        });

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
        count: count || 0
      });
    }

    return res.status(405).json({ error: 'Method not allowed.' });

  } catch (error) {
    console.error('Like API error:', error);

    return res.status(500).json({
      error: 'Could not process like.'
    });
  }
}
