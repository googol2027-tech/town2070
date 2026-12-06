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
    const library = Array.isArray(archive.library) ? archive.library : [];
    const monday = new Date(date + 'T00:00:00Z');
    if (monday.getUTCDay() !== 1) return res.status(200).json({ success: true, skipped: true, reason: 'not-monday', date });
    if (publications.some(item => item.autoWeek === date) && library.some(item => item.autoWeek === date)) {
      return res.status(200).json({ success: true, skipped: true, reason: 'already-published', date });
    }
    const profiles = citizens.map(c => ({ name: String(c.name || '').slice(0,40), job: String(c.job || '').slice(0,80), personality: String(c.personality || '').slice(0,300), bio: String(c.bio || '').slice(0,300), interests: String(c.likes || '').slice(0,120) }));
    const topics = [
      { category: '물리학', title: '물리학의 역사와 핵심 개념', focus: '고대 자연철학부터 현대 양자물리학과 우주론까지, 물리학의 발전을 시대별로 설명' },
      { category: '타운 2070 역사', title: '타운 2070의 형성과 도시 문명', focus: '2060년 도시 계획 발표부터 2070년 현재까지의 사회·기술·제도 변화를 공식 타임라인과 일관되게 정리' },
      { category: '철학', title: '인간과 사회를 다시 묻는 철학', focus: '고대 철학부터 현대 윤리·정치철학·기술철학까지 핵심 논쟁과 사상가를 맥락 있게 설명' },
      { category: 'AI 정렬·안전', title: '인공지능 정렬과 안전의 기초', focus: '목표 명세, 보상 해킹, 감독 가능성, 견고성, 평가, 거버넌스와 인간 통제 문제를 균형 있게 설명' },
      { category: '공학', title: '현대 공학의 원리와 시스템 설계', focus: '기계·전기·재료·토목·컴퓨터 공학의 기초 원리와 안전·신뢰성·지속가능한 설계를 설명' },
      { category: '자연과학', title: '자연과학으로 읽는 지구와 생명', focus: '생물학·화학·지구과학·생태학의 주요 발견과 상호 연결을 설명' },
      { category: '의학', title: '의학의 발전과 현대 의료의 원리', focus: '의학사, 인체 생리, 예방의학, 근거중심의학, 공중보건의 원리를 교육적으로 설명하며 개인 진단·치료 지시를 피함' }
    ];
    const epoch = Date.parse('2026-12-07T00:00:00Z');
    const weekIndex = Math.max(0, Math.floor((Date.parse(date + 'T00:00:00Z') - epoch) / 604800000));
    const topic = topics[weekIndex % topics.length];
    const existingIssues = publications.map(item => Number(String(item.issueNo || '').match(/\\d+/)?.[0] || 0));
    const nextIssue = Math.max(0, ...existingIssues) + 1;
    const ai = new GoogleGenAI({ apiKey: GEMINI_API_KEY });
    const prompt = '당신은 TOWN 2070의 편집자이자 전문 교양서 저자입니다. 기준 발행일은 ' + date + '입니다. 다음 JSON 객체 하나만 출력하세요. 코드펜스 금지. 시민 간행물은 등록 시민 프로필을 바탕으로 한 편의 완결된 한국어 글(에세이/시/SF 단편/독립 기사 중 적합한 장르, 500~900자)입니다. 필자는 제공된 시민 이름 중 한 명만 사용합니다. 전문 서적은 아래 주제를 정확하고 깊이 있게 설명하는 한국어 교양 전문서입니다. 주제: ' + topic.category + ' / ' + topic.title + '. 집필 초점: ' + topic.focus + '. 전문 서적은 서문, 목차, 제1장부터 제7장까지, 맺음말을 포함하고, 각 장은 충분한 설명과 구체적 사례를 담아 전체 8,000~12,000자 정도로 작성하세요. 사실과 해석을 구분하고, 불확실하거나 논쟁 중인 내용은 단정하지 마세요. 타운 2070 관련 내용은 제공된 세계관 정보와 모순되지 않게 하고, 허구 설정과 현실 지식을 구분하세요. 형식: {"publication":{"genre":"에세이","author":"등록 시민 이름","title":"글 제목","content":"완결된 글"},"book":{"title":"책 제목","author":"TOWN 2070 전문 편집부","category":"' + topic.category + '","description":"책의 핵심 내용을 2~3문장으로 소개","content":"서문\\n...\\n목차\\n...\\n제1장. ...\\n...\\n제7장. ...\\n맺음말\\n..."}}. 등록 시민 프로필: ' + JSON.stringify(profiles);
    const result = await ai.interactions.create({ model: 'gemini-3.5-flash-lite', input: prompt, generation_config: { max_output_tokens: 10000, thinking_level: 'medium' } });
    const raw = result.steps && result.steps.length ? textOf(result.steps[result.steps.length - 1]) : textOf(result);
    const generated = parseJson(raw || textOf(result));
    const pub = generated?.publication;
    const book = generated?.book;
    const allowedNames = new Set(citizens.map(c => String(c.name || '').trim()));
    if (!pub || !allowedNames.has(String(pub.author || '').trim()) || !String(pub.title || '').trim() || String(pub.content || '').trim().length < 250) throw new Error('Generated citizen publication did not pass validation.');
    if (!book || !String(book.title || '').trim() || !String(book.content || '').trim() || String(book.content).trim().length < 5000) throw new Error('Generated professional book did not pass validation.');
    const publication = {
      id: 'publication-' + date, date, autoWeek: date, issueNo: nextIssue + '호', coverUrl: '',
      genre: String(pub.genre || '에세이').slice(0,30), author: String(pub.author).trim().slice(0,40),
      title: String(pub.title).trim().slice(0,160), content: String(pub.content).trim().slice(0,200000),
      published: true, aiGenerated: true
    };
    const professionalBook = {
      id: 'professional-book-' + date, autoWeek: date, title: String(book.title).trim().slice(0,160),
      author: String(book.author || 'TOWN 2070 전문 편집부').trim().slice(0,100), coverUrl: '',
      category: String(book.category || topic.category).trim().slice(0,60),
      description: String(book.description || topic.focus).trim().slice(0,500),
      content: String(book.content).trim().slice(0,300000), published: true, aiGenerated: true
    };
    const nextConfig = { ...config, archive: {
      ...archive,
      publications: [...publications, publication].slice(-1000),
      library: [...library, professionalBook].slice(-500)
    }};
    const { error: writeError } = await supabase.from('town2070_admin_settings').upsert({ id: 1, config: nextConfig, updated_at: new Date().toISOString() }, { onConflict: 'id' });
    if (writeError) throw writeError;
    return res.status(200).json({ success: true, date, publication: publication.title, issueNo: publication.issueNo, book: professionalBook.title, category: professionalBook.category });
  } catch (error) {
    console.error('Citizen publication cron failed:', error);
    return res.status(500).json({ error: 'Citizen publication generation failed.' });
  }
}