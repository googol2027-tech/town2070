const normalizeModerationText = value => String(value || '').normalize('NFKC').toLocaleLowerCase('ko-KR')
  .replace(/[\u200b-\u200f\uFEFF]/g, '')
  .replace(/[\s\p{P}\p{S}_]+/gu, '');

const BLOCKED_TERMS = [
  '씨발', '시발', 'ㅅㅂ', 'ㅆㅂ', '좆', '병신', '개새끼', '새끼야', '지랄', '닥쳐', '염병', 'fuck', 'shit', 'bitch', 'asshole', '섹스', '성교', '자위', '오르가즘', '보지', '자지', '음경', '질내', '유두', '강간', '강제추행', '야동', '포르노', '성기', '발기', '사정', '성폭행', '성희롱', '성착취', '성매매', '유방', '가슴골', '엉덩이', '음부', '살해', '연쇄살인', '유괴', '납치', '테러', '총격', '흉기난동', '고문', '참수', '시신', '토막살인', '집단폭행', '강도살인', '방화살인', '죽여버', '죽인다', '죽여라', '죽이고싶', '살인청부', '시체', '장기적출', '내장', '살점', '피범벅', '목을베', '목을잘라', '폭행', '감금', '인신매매', '폭탄테러', '총기난사', '방화', '꺼져', '죽어', '죽어라', '쓰레기', '벌레같', '인간말종', '개돼지', '역겹', '정신병자', '장애인새끼', '병신같', '애미', '애비', '느금마', '좆같', '한남충', '한녀충', '짱깨', '쪽바리', '깜둥이', '게이새끼', '레즈새끼', '성폭력', '음란', '강제성관계', '성적학대'
];

export function normalizeIdentity(value) {
  return normalizeModerationText(value);
}

export function identityViolation(value) {
  const normalized = normalizeModerationText(value);
  if (!normalized) return false;
  if (normalized.includes('town2070') || normalized.includes('타운2070')) return true;
  return BLOCKED_TERMS.some(term => normalized.includes(normalizeModerationText(term)));
}

export function contentViolation(value) {
  const normalized = normalizeModerationText(value);
  return BLOCKED_TERMS.some(term => normalized.includes(normalizeModerationText(term)));
}
