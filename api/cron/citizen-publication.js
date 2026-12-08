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
function stripEditionMetadata(value) {
  return String(value || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .filter(line => !/TOWN\s*2070\s*[-–—]?\s*EDITION\s*:/i.test(line))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
function containsEditionMetadata(value) {
  return /TOWN\s*2070\s*[-–—]?\s*EDITION\s*:/i.test(String(value || ''));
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
      { category: '철학', title: '동서양 철학사', focus: '고대 그리스부터 현대 서양 철학까지, 인도·중국·한국·일본을 포함한 동양 철학의 흐름을 시대별로 비교한다. 주요 철학자, 핵심 개념, 학파 간 논쟁, 동서양 사상의 교류를 다루는 입문서' },
      { category: '수학', title: '교육 수학: 중학교부터 대학 기초까지', focus: '총 100쪽 구성. 중학교 1·2·3학년, 고등학교 1·2·3학년, 대학 기초 수학 순서로 핵심 개념·대표 공식·개념 간 연결·기초 예제를 간결하게 요약하는 학습 참고서. 각 쪽은 페이지 표기와 학습 목표, 핵심 설명, 예제 또는 확인 문제를 포함' },
      { category: '과학', title: '빅히스토리: 우주의 탄생에서 특이점 이전까지', focus: '빅뱅과 우주 진화, 별과 원소의 탄생, 태양계와 지구, 생명의 기원과 진화, 인류의 출현, 농업혁명, 문명과 과학기술의 발전, 산업혁명, 디지털 시대까지 우주의 역사와 인류사를 하나의 시간축으로 연결' },
      { category: '철학', title: 'AI 정렬과 윤리학', focus: '인공지능 정렬 문제, 가치 다원성, 책임과 권리, 공정성, 설명 가능성, 인간의 통제, 거버넌스와 안전 윤리를 철학적·기술적으로 분석' },
      { category: '과학', title: '과학·철학·사고 실험 사전', focus: '과학과 철학의 핵심 개념, 대표 사고 실험, 제안 배경, 논증 구조, 비판과 현대적 의미를 사전식 항목으로 정리' },
      { category: '공학', title: '공학 기초', focus: '시스템 사고, 설계 과정, 수학·물리 기반, 재료, 에너지, 회로, 구조, 제어, 컴퓨터, 안전·신뢰성·윤리의 기초를 설명하는 통합 입문서' },
      { category: '의학', title: '의학 개론', focus: '인체의 구조와 기능, 질병의 원리, 진단과 치료의 기본 개념, 예방의학, 공중보건, 근거중심의학과 의료윤리를 설명하는 교육용 입문서. 개인별 진단이나 치료 지시가 아닌 일반 지식으로 작성' }
    ];
    const epoch = Date.parse('2026-12-07T00:00:00Z');
    const weekIndex = Math.max(0, Math.floor((Date.parse(date + 'T00:00:00Z') - epoch) / 604800000));
    const topic = topics[weekIndex % topics.length];
    const existingIssues = publications.map(item => Number(String(item.issueNo || '').match(/\d+/)?.[0] || 0));
    const nextIssue = Math.max(0, ...existingIssues) + 1;
    const ai = new GoogleGenAI({ apiKey: GEMINI_API_KEY });
    const prompt = '당신은 TOWN 2070의 편집자이자 전문 교양서 저자입니다. 기준 발행일은 ' + date + '입니다. 다음 JSON 객체 하나만 출력하세요. 코드펜스 금지. 시민 간행물은 등록 시민 프로필을 바탕으로 한 편의 완결된 한국어 글(에세이/시/SF 단편/독립 기사 중 적합한 장르, 500~900자)입니다. 필자는 제공된 시민 이름 중 한 명만 사용합니다. 전문 서적은 아래 주제를 정확하고 깊이 있게 설명하는 한국어 교양 전문서입니다. 주제: ' + topic.category + ' / ' + topic.title + '. 집필 초점: ' + topic.focus + '. 전문 서적은 책 소개(독립된 첫 페이지)와 목차(독립된 둘째 페이지)를 반드시 먼저 작성하고, 이어서 주제에 맞는 장·절과 개념 정의·역사적 맥락·대표 사례·요약을 구성하세요. 총 분량은 내용에 적합하게 정하되 최대 150쪽을 넘기지 말고, 150쪽을 채우려고 내용을 늘리지 마세요. 본문은 각 쪽을 "제 n쪽. 제목" 형식으로 구분하고, 장 제목은 해당 장의 첫 페이지 바로 앞에 "제n장. 장 제목"으로 표시하세요. 특히 교육 수학은 중1~중3, 고1~고3, 대학 기초 수학 순서로 배치하되 정확히 100쪽을 강제하지 말고 학습에 필요한 분량으로 구성하세요. 빅히스토리는 우주 탄생부터 특이점 이전 인류 역사까지 연대기적으로 서술하세요. 사실과 해석을 구분하고, 불확실하거나 논쟁 중인 내용은 단정하지 마세요. 타운 2070 관련 내용은 제공된 세계관 정보와 모순되지 않게 하고, 허구 설정과 현실 지식을 구분하세요. 본문·제목·목차 어디에도 TOWN2070-EDITION 형식의 판본 메타데이터, 내부 식별자, 시스템용 표식을 절대 출력하지 마세요. 형식: {"publication":{"genre":"에세이","author":"등록 시민 이름","title":"글 제목","content":"완결된 글"},"book":{"title":"책 제목","author":"TOWN 2070 전문 편집부","category":"' + topic.category + '","description":"책의 핵심 내용을 2~3문장으로 소개","content":"서문\\n...\\n목차\\n...\\n제1장. ...\\n...\\n제7장. ...\\n맺음말\\n..."}}. 등록 시민 프로필: ' + JSON.stringify(profiles);
    const result = await ai.interactions.create({ model: 'gemini-3.5-flash-lite', input: prompt, generation_config: { max_output_tokens: 10000, thinking_level: 'medium' } });
    const raw = result.steps && result.steps.length ? textOf(result.steps[result.steps.length - 1]) : textOf(result);
    const generated = parseJson(raw || textOf(result));
    const pub = generated?.publication;
    const book = generated?.book;
    const allowedNames = new Set(citizens.map(c => String(c.name || '').trim()));
    if (!pub || !allowedNames.has(String(pub.author || '').trim()) || !String(pub.title || '').trim() || String(pub.content || '').trim().length < 250) throw new Error('Generated citizen publication did not pass validation.');
    const generatedPublicationContent = stripEditionMetadata(pub.content);
    const generatedBookContent = stripEditionMetadata(book?.content);
    const cleanPublicationTitle = stripEditionMetadata(pub.title);
    const cleanBookTitle = stripEditionMetadata(book?.title);
    const cleanBookDescription = stripEditionMetadata(book?.description || topic.focus);
    if ([generatedPublicationContent, cleanPublicationTitle, generatedBookContent, cleanBookTitle, cleanBookDescription].some(containsEditionMetadata)) {
      throw new Error('Generated archive content contains forbidden edition metadata.');
    }
    if (!generatedPublicationContent || generatedPublicationContent.length < 250 || !cleanPublicationTitle) throw new Error('Generated citizen publication became invalid after metadata cleanup.');
    const generatedPublicationPages = [...generatedPublicationContent.matchAll(/(?:^|\\n)제\\s*\\d+\\s*쪽[.．]/g)].length;
    if (generatedPublicationPages > 50) throw new Error('Generated citizen publication exceeded the 50-page maximum.');
    if (!book || !cleanBookTitle || generatedBookContent.length < 5000) throw new Error('Generated professional book became invalid after metadata cleanup.');
    const generatedBookPages = [...generatedBookContent.matchAll(/(?:^|\\n)제\\s*\\d+\\s*쪽[.．]/g)].length;
    if (generatedBookPages > 150) throw new Error('Generated professional book exceeded the 150-page maximum.');
    if (!/책 소개|서문|들어가며/.test(generatedBookContent) || !/목차|차례/.test(generatedBookContent)) {
      throw new Error('Generated professional book must include an introduction and a table of contents.');
    }
    const publication = {
      id: 'publication-' + date, date, autoWeek: date, issueNo: nextIssue + '호', coverUrl: '',
      genre: String(pub.genre || '에세이').slice(0,30), author: String(pub.author).trim().slice(0,40),
      title: cleanPublicationTitle.slice(0,160), content: generatedPublicationContent.slice(0,200000),
      published: true, aiGenerated: true
    };
    const professionalBook = {
      id: 'professional-book-' + date, autoWeek: date, title: cleanBookTitle.slice(0,160),
      author: String(book.author || 'TOWN 2070 전문 편집부').trim().slice(0,100), coverUrl: '',
      category: String(book.category || topic.category).trim().slice(0,60),
      description: cleanBookDescription.slice(0,500),
      content: generatedBookContent.slice(0,300000), published: true, aiGenerated: true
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