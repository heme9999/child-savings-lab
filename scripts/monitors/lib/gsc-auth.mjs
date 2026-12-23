/**
 * Google Service Account RS256 JWT assertion + OAuth2 access token exchange using Node native crypto.
 * Never logs private keys, JWTs, or access tokens; error messages never echo secret material.
 */

import { createSign } from 'node:crypto';
import { DEFAULT_USER_AGENT } from './http.mjs';

export const GSC_READONLY_SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';
export const GOOGLE_TOKEN_URI = 'https://oauth2.googleapis.com/token';

/**
 * Parse and validate a Google service account JSON string without leaking secrets in error messages.
 * @param {string} rawJson
 * @returns {{ client_email: string, private_key: string, token_uri: string }}
 */
export function parseServiceAccountJson(rawJson) {
  let parsed;
  try {
    parsed = JSON.parse(String(rawJson ?? '').trim());
  } catch {
    throw new Error('GSC_SERVICE_ACCOUNT_JSON is not valid JSON (paste the whole downloaded key file).');
  }
  if (!parsed || typeof parsed !== 'object') throw new Error('GSC_SERVICE_ACCOUNT_JSON must be a JSON object.');
  const clientEmail = typeof parsed.client_email === 'string' ? parsed.client_email.trim() : '';
  // Keys pasted through some UIs keep literal "\n" sequences; normalise them.
  const privateKey = typeof parsed.private_key === 'string' ? parsed.private_key.replace(/\\n/g, '\n') : '';
  if (!clientEmail) throw new Error('GSC_SERVICE_ACCOUNT_JSON is missing "client_email".');
  if (!privateKey.includes('PRIVATE KEY')) throw new Error('GSC_SERVICE_ACCOUNT_JSON is missing a PEM "private_key".');
  const tokenUri = typeof parsed.token_uri === 'string' && parsed.token_uri.startsWith('https://') ? parsed.token_uri : GOOGLE_TOKEN_URI;
  return { client_email: clientEmail, private_key: privateKey, token_uri: tokenUri };
}

function base64url(input) {
  return Buffer.from(input).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}

/**
 * Create a signed RS256 JWT assertion for Google OAuth2 service account exchange.
 * @param {{ client_email: string, private_key: string, token_uri?: string }} credentials
 * @param {object} [options]
 * @param {string} [options.scope=GSC_READONLY_SCOPE]
 * @param {number} [options.nowSeconds]
 * @returns {string}
 */
export function createServiceAccountJwt(credentials, options = {}) {
  const iat = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', typ: 'JWT' };
  const claims = {
    iss: credentials.client_email,
    scope: options.scope ?? GSC_READONLY_SCOPE,
    aud: credentials.token_uri ?? GOOGLE_TOKEN_URI,
    iat,
    exp: iat + 3600
  };
  const signingInput = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(claims))}`;
  let signature;
  try {
    signature = createSign('RSA-SHA256').update(signingInput).sign(credentials.private_key);
  } catch {
    throw new Error('Could not sign the service-account JWT (invalid private_key).');
  }
  return `${signingInput}.${base64url(signature)}`;
}

/**
 * Exchange a service-account JWT for a Google OAuth2 bearer access token.
 * @param {{ client_email: string, private_key: string, token_uri?: string }} credentials
 * @param {object} [options]
 * @param {typeof fetch} [options.fetchImpl=globalThis.fetch]
 * @param {number} [options.timeoutMs=15000]
 * @returns {Promise<{ accessToken: string, expiresIn: number }>}
 */
export async function fetchAccessToken(credentials, options = {}) {
  const { fetchImpl = globalThis.fetch, timeoutMs = 15_000 } = options;
  const assertion = createServiceAccountJwt(credentials, options);
  const body = new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }).toString();
  let response;
  try {
    response = await fetchImpl(credentials.token_uri ?? GOOGLE_TOKEN_URI, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': DEFAULT_USER_AGENT },
      body,
      signal: AbortSignal.timeout(timeoutMs)
    });
  } catch {
    throw new Error('Google OAuth2 token request failed (network error or timeout).');
  }
  let json = {};
  try {
    json = await response.json();
  } catch {
    /* non-JSON body */
  }
  if (!response.ok || typeof json.access_token !== 'string') {
    const code = typeof json.error === 'string' ? json.error.replace(/[^\w.\- ]/g, '').slice(0, 80) : 'unknown_error';
    throw new Error(`Google OAuth2 token exchange failed: HTTP ${response.status} (${code}).`);
  }
  return { accessToken: json.access_token, expiresIn: Number(json.expires_in ?? 3600) };
}
