import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const COOKIE = 'town2070_citizen';
const SESSION_SECONDS = 30 * 24 * 60 * 60;

export function citizenDb() {
  const { SUPABASE_URL, SUPABASE_SECRET_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) throw new Error('Supabase 환경변수가 설정되지 않았습니다.');
  return createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
}

function sessionSecret() {
  const value = process.env.CITIZEN_SESSION_SECRET || process.env.ADMIN_SESSION_SECRET;
  if (!value || value.length < 32) throw new Error('시민 세션 서명용 비밀키가 설정되지 않았습니다.');
  return value;
}
function sign(payload) {
  return crypto.createHmac('sha256', sessionSecret()).update(payload).digest('base64url');
}
function parseCookies(req) {
  return Object.fromEntries(String(req.headers.cookie || '').split(';').map(part => {
    const index = part.indexOf('=');
    if (index < 0) return ['', ''];
    try { return [part.slice(0, index).trim(), decodeURIComponent(part.slice(index + 1).trim())]; }
    catch { return ['', '']; }
  }).filter(([key]) => key));
}

export function setCitizenCookie(res, account) {
  const payload = Buffer.from(JSON.stringify({
    sub: account.id,
    ver: account.token_version,
    exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS
  })).toString('base64url');
  const token = payload + '.' + sign(payload);
  res.setHeader('Set-Cookie', COOKIE + '=' + encodeURIComponent(token) +
    '; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=' + SESSION_SECONDS);
}
export function clearCitizenCookie(res) {
  res.setHeader('Set-Cookie', COOKIE + '=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0');
}

export async function readCitizenSession(req) {
  const token = parseCookies(req)[COOKIE];
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const expected = Buffer.from(sign(parts[0]));
  const actual = Buffer.from(parts[1]);
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) return null;
  let payload;
  try { payload = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')); }
  catch { return null; }
  if (!payload?.sub || Number(payload.exp) <= Math.floor(Date.now() / 1000)) return null;

  const { data, error } = await citizenDb().from('town2070_citizen_accounts')
    .select('id,username,nickname,avatar_data_url,status,citizenship_type,citizenship_issued_at,token_version,created_at')
    .eq('id', payload.sub).maybeSingle();
  if (error) throw error;
  if (!data || data.status !== 'active' || Number(data.token_version) !== Number(payload.ver)) return null;
  return data;
}

export async function hashCitizenPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (error, key) => error ? reject(error) : resolve(key));
  });
  return 'scrypt$16384$8$1$' + salt + '$' + Buffer.from(derived).toString('hex');
}
export async function verifyCitizenPassword(password, encoded) {
  const parts = String(encoded || '').split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const salt = parts[4];
  const expected = Buffer.from(parts[5], 'hex');
  const actual = await new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, expected.length, { N: Number(parts[1]), r: Number(parts[2]), p: Number(parts[3]) },
      (error, key) => error ? reject(error) : resolve(key));
  });
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

export function koreaDateKey() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date());
}

export async function recordCitizenConversation(req) {
  try {
    const account = await readCitizenSession(req);
    if (!account) return false;
    const client = citizenDb();
    const { error } = await client.from('town2070_citizen_conversations')
      .insert({ account_id: account.id });
    if (error) throw error;
    const { error: dayError } = await client.from('town2070_citizen_conversation_days')
      .upsert({ account_id: account.id, conversation_date: koreaDateKey() }, { onConflict: 'account_id,conversation_date', ignoreDuplicates: true });
    if (dayError) throw dayError;
    return true;
  } catch (error) {
    console.error('Citizen conversation count failed:', error?.message);
    return false;
  }
}

function citizenRequestIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  return String(req.headers['x-real-ip'] || (Array.isArray(forwarded) ? forwarded[0] : String(forwarded || '').split(',')[0]) || 'unknown').trim().slice(0, 128);
}
function citizenIpHash(req) {
  return crypto.createHmac('sha256', sessionSecret()).update('signup-ip:' + citizenRequestIp(req)).digest('hex');
}
export async function checkCitizenAuthRate(req, action, limit, windowSeconds, subject = '') {
  const identity = subject ? 'subject:' + String(subject).slice(0, 64).toLocaleLowerCase('ko-KR') : 'ip:' + citizenRequestIp(req);
  const key = crypto.createHmac('sha256', sessionSecret()).update(identity).digest('hex');
  const { data, error } = await citizenDb().rpc('town2070_check_citizen_auth_rate', {
    p_key: key, p_action: action, p_limit: limit, p_window_seconds: windowSeconds
  });
  if (error) throw error;
  return data === true;
}
const DEVICE_COOKIE = 'town2070_device';
export function ensureCitizenDevice(req, res) {
  let token = parseCookies(req)[DEVICE_COOKIE];
  if (!token || !/^[A-Za-z0-9_-]{40,100}$/.test(token)) {
    token = crypto.randomBytes(32).toString('base64url');
    const deviceCookie = DEVICE_COOKIE + '=' + encodeURIComponent(token) +
      '; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=31536000';
    const previous = res.getHeader('Set-Cookie');
    res.setHeader('Set-Cookie', previous ? (Array.isArray(previous) ? [...previous, deviceCookie] : [previous, deviceCookie]) : deviceCookie);
  }
  return crypto.createHmac('sha256', sessionSecret()).update('device:' + token).digest('hex');
}

export async function reserveCitizenSignup(req) {
  const { data, error } = await citizenDb().rpc('town2070_reserve_citizen_signup', { p_ip_hash: citizenIpHash(req) });
  if (error) throw error;
  return String(data || 'error');
}
export async function finishCitizenSignup(req, success) {
  const { error } = await citizenDb().rpc('town2070_finish_citizen_signup', {
    p_ip_hash: citizenIpHash(req), p_success: success === true
  });
  if (error) throw error;
}
