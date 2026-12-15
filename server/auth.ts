import crypto from 'node:crypto';

interface ShareTokenPayload {
  kind: 'crew-share';
  weekStart: string;
  exp: number;
}

const SHARE_TTL_SECONDS = 60 * 60 * 24 * 14; // 14 days
const demoShareSigningKey = crypto.randomBytes(32);

function signPayload(payload: object): string {
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', demoShareSigningKey)
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${sig}`;
}

function verifySignedPayload<T>(token: string): T | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, sig] = parts;
  if (!encodedPayload || !sig) return null;

  try {
    const expectedSig = crypto
      .createHmac('sha256', demoShareSigningKey)
      .update(encodedPayload)
      .digest('base64url');
    const sigBuf = Buffer.from(sig, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return null;
    }
    return JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}

export function createReadOnlyShareToken(weekStart: string): { token: string; expiresAt: string } {
  const exp = Math.floor(Date.now() / 1000) + SHARE_TTL_SECONDS;
  const payload: ShareTokenPayload = {
    kind: 'crew-share',
    weekStart,
    exp,
  };
  return {
    token: signPayload(payload),
    expiresAt: new Date(exp * 1000).toISOString(),
  };
}

export function verifyReadOnlyShareToken(token: string): ShareTokenPayload | null {
  const decoded = verifySignedPayload<ShareTokenPayload>(token);
  if (
    !decoded ||
    decoded.kind !== 'crew-share' ||
    typeof decoded.weekStart !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(decoded.weekStart) ||
    typeof decoded.exp !== 'number'
  ) {
    return null;
  }
  if (decoded.exp <= Math.floor(Date.now() / 1000)) {
    return null;
  }
  return decoded;
}
