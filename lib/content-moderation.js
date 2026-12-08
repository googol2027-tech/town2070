const normalizeModerationText = value => String(value || '').normalize('NFKC').toLocaleLowerCase('ko-KR')
  .replace(/[\u200b-\u200f\uFEFF]/g, '')
  .replace(/[\s\p{P}\p{S}_]+/gu, '');

const BLOCKED_TERMS = [
  '씨발','시발','ㅅㅂ','ㅆㅂ','좆','병신','개새끼','새끼야','지랄','닥쳐','염병',
  'fuck','shit','bitch','asshole','섹스','성교','자위','오르가즘','보지','자지',
  '음경','질내','유두','강간','강제추행','야동','포르노','성기','발기','사정',
  '성폭행','성희롱','성착취','성매매','유방','가슴골','엉덩이','음부',
  '살인','살해','연쇄살인','유괴','납치','테러','총격','흉기난동','고문','참수',
  '시신','토막살인','집단폭행','강도살인','방화살인'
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
