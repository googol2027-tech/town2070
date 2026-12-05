import { GoogleGenAI } from '@google/genai';
import { createClient } from '@supabase/supabase-js';

function textOf(value) {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object') return '';
  if (typeof value.text === 'string') return value.text;
  if (Array.isArray(value)) return value.map(textOf).filter(Boolean).join('\n');
  for (const key of ['content', 'parts', 'output', 'response', 'message', 'steps']) {
    if (value[key] !== undefined) {
      const result = textOf(value[key]);
      if (result) return result;
    }
  }
  return '';
}
function koreaDate() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
function parseJson(raw) {
  return JSON.parse(String(raw || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, ''));
}
export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed.' });
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== 'Bearer ' + secret) return res.status(401).json({ error: 'Unauthorized.' });
  const { SUPABASE_URL, SUPABASE_SECRET_KEY, GEMINI_API_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SECRET_KEY || !GEMINI_API_KEY) return res.status(500).json({ error: 'Missing environment variables.' });
  try {
    const supabase = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: row, error: readError } = await supabase.from('town2070_admin_settings').select('config').eq('id', 1).maybeSingle();
    if (readError) throw readError;
    const config = row && row.config ? row.config : {};
    const citizens = Array.isArray(config.citizens) ? config.citizens.slice(0, 50) : [];
    if (!citizens.length) throw new Error('No registered citizens.');
    const date = koreaDate();
    const archive = config.archive && typeof config.archive === 'object' ? config.archive : {};
    const publications = Array.isArray(archive.publications) ? archive.publications : [];
    if (publications.some(item => item.date === date)) return res.status(200).json({ success: true, skipped: true, date });
    const profiles = citizens.map(c => ({ name: String(c.name || '').slice(0,40), job: String(c.job || '').slice(0,80), personality: String(c.personality || '').slice(0,300), bio: String(c.bio || '').slice(0,300), interests: String(c.likes || '').slice(0,120) }));
    const ai = new GoogleGenAI({ apiKey: GEMINI_API_KEY });
    const prompt = '당신은 TOWN 2070 시민 간행물 편집자입니다. 오늘은 ' + date + '입니다. 등록 시민 프로필을 바탕으로 서로 다른 시민이 쓴 글 4편을 작성하세요. 장르는 에세이, 시, SF 단편, 독립 기사 각 1편입니다. 필자는 제공된 시민 이름만 사용하고 직업·성격·관심사를 반영하세요. 도시 설정에 없는 중대한 사건을 사실로 만들지 마세요. 각 글은 한국어 180~450자 분량의 완결된 글입니다. 아래 JSON 배열만 출력하고 코드펜스는 쓰지 마세요. 프로필: ' + JSON.stringify(profiles) + ' 형식: [{"genre":"에세이","author":"등록 시민 이름","title":"제목","content":"본문"},{"genre":"시","author":"등록 시민 이름","title":"제목","content":"본문"},{"genre":"SF 단편","author":"등록 시민 이름","title":"제목","content":"본문"},{"genre":"독립 기사","author":"등록 시민 이름","title":"제목","content":"본문"}]';
    const result = await ai.interactions.create({ model: 'gemini-3.5-flash-lite', input: prompt, generation_config: { max_output_tokens: 2600, thinking_level: 'medium' } });
    const raw = result.steps && result.steps.length ? textOf(result.steps[result.steps.length - 1]) : textOf(result);
    const generated = parseJson(raw || textOf(result));
    if (!Array.isArray(generated)) throw new Error('Gemini output was not an array.');
    const allowedNames = new Set(citizens.map(c => String(c.name || '').trim()));
    const genres = new Set(['에세이', '시', 'SF 단편', '독립 기사']);
    const entries = generated.slice(0,4).filter(item => item && genres.has(item.genre) && allowedNames.has(String(item.author || '').trim()) && String(item.title || '').trim() && String(item.content || '').trim()).map((item,index) => ({
      id: 'publication-' + date + '-' + (index + 1), date, issueNo: (publications.length + index + 1) + '호', coverUrl: '', genre: String(item.genre).slice(0,30), author: String(item.author).trim().slice(0,40), title: String(item.title).trim().slice(0,160), content: String(item.content).trim().slice(0,6000), published: true, aiGenerated: true
    }));
    if (entries.length !== 4) throw new Error('Generated publications did not pass validation.');
    const nextConfig = { ...config, archive: { ...archive, publications: [...publications, ...entries].slice(-1000) } };
    const { error: writeError } = await supabase.from('town2070_admin_settings').upsert({ id: 1, config: nextConfig, updated_at: new Date().toISOString() }, { onConflict: 'id' });
    if (writeError) throw writeError;
    return res.status(200).json({ success: true, date, count: entries.length });
  } catch (error) {
    console.error('Citizen publication cron failed:', error);
    return res.status(500).json({ error: 'Citizen publication generation failed.' });
  }
}