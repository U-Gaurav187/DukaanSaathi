import { createRemoteJWKSet, decodeProtectedHeader, jwtVerify } from 'jose';

const supabaseUrl = process.env.SUPABASE_URL?.replace(/\/$/, '');
const anonKey = process.env.SUPABASE_ANON_KEY;
let jwks;
if (supabaseUrl) jwks = createRemoteJWKSet(new URL(`${supabaseUrl}/auth/v1/.well-known/jwks.json`), { cooldownDuration: 30_000, cacheMaxAge: 10 * 60_000 });

function unauthenticated(message = 'A valid signed-in account is required.') {
  const error = new Error(message);
  error.status = 401;
  return error;
}

async function resolveUserId(token) {
  if (!supabaseUrl || !anonKey) throw new Error('Supabase Auth is not configured on this server.');
  const header = decodeProtectedHeader(token);
  if (header.alg === 'HS256') {
    // Supabase recommends asking Auth to validate legacy shared-secret tokens.
    const response = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: { apikey: anonKey, authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) throw unauthenticated();
    const user = await response.json();
    if (!user?.id) throw unauthenticated();
    return { id: user.id, email: user.email || '' };
  }
  const { payload } = await jwtVerify(token, jwks, {
    issuer: `${supabaseUrl}/auth/v1`,
    audience: 'authenticated',
    algorithms: ['ES256', 'RS256', 'EdDSA']
  });
  if (typeof payload.sub !== 'string' || !/^[0-9a-f-]{36}$/i.test(payload.sub)) throw unauthenticated();
  return { id: payload.sub, email: typeof payload.email === 'string' ? payload.email : '' };
}

export async function requireAuth(req, _res, next) {
  try {
    const value = req.headers.authorization || '';
    const match = value.match(/^Bearer\s+(.+)$/i);
    if (!match) throw unauthenticated();
    req.user = await resolveUserId(match[1]);
    req.accessToken = match[1];
    next();
  } catch (error) {
    next(error.status ? error : unauthenticated(error.message));
  }
}

export function requireShopId(req, _res, next) {
  const shopId = String(req.headers['x-shop-id'] || '');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(shopId)) {
    const error = new Error('Select a valid shop workspace first.');
    error.status = 400;
    return next(error);
  }
  req.shopId = shopId;
  next();
}
