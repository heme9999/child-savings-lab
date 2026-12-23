/**
 * Google Service Account RS256 JWT assertion + OAuth2 access token exchange using Node native crypto.
 * Never logs private keys, JWTs, or access tokens.
 */

export const GSC_READONLY_SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';
export const GOOGLE_TOKEN_URI = 'https://oauth2.googleapis.com/token';

/**
 * Parse and validate a Google service account JSON string without leaking secrets in error messages.
 * @param {string} rawJson
 * @returns {{ client_email: string, private_key: string, token_uri: string }}
 */
export function parseServiceAccountJson(rawJson) {
  void rawJson;
  throw new Error('TODO(phase-2): implement parseServiceAccountJson');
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
  void credentials;
  void options;
  throw new Error('TODO(phase-2): implement createServiceAccountJwt');
}

/**
 * Exchange a service-account JWT for a Google OAuth2 bearer access token.
 * @param {{ client_email: string, private_key: string, token_uri?: string }} credentials
 * @param {object} [options]
 * @param {typeof fetch} [options.fetchImpl=globalThis.fetch]
 * @returns {Promise<{ accessToken: string, expiresIn: number }>}
 */
export async function fetchAccessToken(credentials, options = {}) {
  void credentials;
  void options;
  throw new Error('TODO(phase-2): implement fetchAccessToken');
}
