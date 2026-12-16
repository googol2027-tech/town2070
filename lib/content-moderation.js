const normalizeModerationBase = value => String(value || '').normalize('NFKC').toLocaleLowerCase('ko-KR');
const compactModerationText = normalized => normalized
  .replace(/[\u200b-\u200f\uFEFF]/g, '')
  .replace(/[\s\p{P}\p{S}_]+/gu, '');
const normalizeModerationText = value => compactModerationText(normalizeModerationBase(value));

const BLOCKED_TERMS = [
  '씨발', '시발', 'ㅅㅂ', 'ㅆㅂ', '좆', '병신', '개새끼', '새끼야', '지랄', '닥쳐', '염병', 'fuck', 'shit', 'bitch', 'asshole', '섹스', '성교', '성관계', '성행위', '성교장면', '성기노출', '성적묘사', '음란물', '나체', '알몸', '자위', '자위행위', '오르가즘', '보지', '자지', '음경', '질내', '유두', '강간', '강제추행', '야동', '포르노', '성기', '발기', '사정', '성폭행', '성희롱', '성착취', '성매매', '유방', '가슴골', '엉덩이', '음부', '살해', '연쇄살인', '유괴', '납치', '테러', '총격', '흉기난동', '고문', '참수', '시신', '시체훼손', '시신훼손', '토막살인', '집단폭행', '강도살인', '방화살인', '죽여버', '죽인다', '죽여라', '죽이고싶', '살인청부', '장기적출', '내장', '내장을꺼내', '살점', '피범벅', '피투성이', '유혈낭자', '난도질', '난도질해', '사지절단', '절단된신체', '목을베', '목을잘라', '목을졸라', '목졸라', '고어', '폭행', '감금', '인신매매', '폭탄테러', '총기난사', '방화', '꺼져', '죽어', '죽어라', '쓰레기', '벌레같', '인간말종', '개돼지', '역겹', '정신병자', '장애인새끼', '병신같', '애미', '애비', '느금마', '좆같', '한남충', '한녀충', '짱깨', '쪽바리', '깜둥이', '게이새끼', '레즈새끼', '성폭력', '음란', '강제성관계', '성적학대'
];

// Normalize immutable moderation terms once at module initialization rather than
// repeating Unicode normalization for every term on every incoming message.
const NORMALIZED_BLOCKED_TERMS = BLOCKED_TERMS.map(normalizeModerationText);

export function normalizeIdentity(value) {
  return normalizeModerationText(value);
}

export function identityViolation(value) {
  const normalized = normalizeModerationText(value);
  if (!normalized) return false;
  if (normalized.includes('town2070') || normalized.includes('타운2070')) return true;
  return NORMALIZED_BLOCKED_TERMS.some(term => normalized.includes(term));
}

const EDUCATIONAL_CONTEXT = [
  /역사(적)?(사건|기록|자료|맥락|배경|평가|수업|교육|연구|분석)/,
  /(전쟁|세계대전|혁명|식민지|독재|학살|대량학살|홀로코스트|폭력|범죄|살인|테러|성폭력|성범죄).{0,32}(역사|인류사|원인|배경|결과|영향|피해|예방|방지|대응|비판|반대|분석|연구|교육|수업|법률|제도|민간인|난민|인권|사회적)/,
  /(역사|인류사|원인|배경|결과|영향|피해|예방|방지|대응|비판|반대|분석|연구|교육|수업|법률|제도|민간인|난민|인권|사회적).{0,32}(전쟁|세계대전|혁명|식민지|독재|학살|대량학살|홀로코스트|폭력|범죄|살인|테러|성폭력|성범죄)/,
  /(범죄학|사회학|정치사|전쟁사|법학|인권|피해자 보호|안전 교육|폭력 예방|성범죄 예방)/,
  /(소설|문학|영화|작품|서사).{0,24}(전쟁|폭력|범죄|잔혹|학살|살인).{0,24}(비평|분석|해석|묘사|표현|주제)/,
  /(왜|어떻게).{0,18}(전쟁|폭력|범죄|학살|살인).{0,18}(발생|일어났|초래|예방|막을|비판)/,
];

const DIRECT_HARM_OR_ABUSE = [
  /(너|당신|네놈|저놈|저 사람|저 시민).{0,12}(죽여|죽인다|죽이겠다|살해하겠다|때리겠다|해치겠다|강간하겠다|납치하겠다)/,
  /(죽여버리|죽여라|죽이고싶|살해하겠|강간하겠|납치하겠|폭행하겠|테러하겠)/,
  /(씨발|시발|ㅅㅂ|ㅆㅂ|좆|병신|개새끼|느금마|한남충|한녀충|짱깨|쪽바리|깜둥이|게이새끼|레즈새끼)/,
];

function isClearlyEducationalContext(normalizedText) {
  if (!normalizedText || DIRECT_HARM_OR_ABUSE.some(pattern => pattern.test(normalizedText))) return false;
  return EDUCATIONAL_CONTEXT.some(pattern => pattern.test(normalizedText));
}

export function contentViolation(value) {
  // Normalize Unicode and case once, then reuse the same text for context checks
  // and compact matching instead of repeating the expensive normalization pass.
  const normalizedSource = normalizeModerationBase(value);
  const normalized = compactModerationText(normalizedSource);
  if (!normalized) return false;

  // 역사·교육·연구·비판 맥락의 단순 언급은 금칙어 일치만으로 제재하지 않습니다.
  // 직접적인 위협, 모욕, 혐오 표현은 교육적 단어가 함께 있어도 예외로 처리하지 않습니다.
  if (isClearlyEducationalContext(normalizedSource)) return false;

  return NORMALIZED_BLOCKED_TERMS.some(term => normalized.includes(term));
}
