import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

const VERSION = 'v1';
const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const TAG_BYTES = 16;

// Distinct HKDF info labels per secret type so one ciphertext never shares a
// key derivation with another.
export const SECRET_INFOS = {
  facebookPageToken: 'facebook-page-token',
  assemblyAiApiKey: 'assemblyai-api-key',
  elevenLabsApiKey: 'elevenlabs-api-key',
  transcriptApiKey: 'transcript-api-key',
  llmProviderKey: 'llm-provider-key',
  youtubeToken: 'youtube-token',
  tiktokToken: 'tiktok-token',
} as const;

function encryptionKey(info: string, secret?: string): Buffer {
  const master = secret ?? process.env.BETTER_AUTH_SECRET;
  if (!master) {
    throw new Error('BETTER_AUTH_SECRET is required to store encrypted secrets.');
  }
  return Buffer.from(
    hkdfSync('sha256', master, 'ph-news-workbench', info, 32)
  );
}

// Writes always use BETTER_AUTH_SECRET. Reads additionally fall back to
// BETTER_AUTH_SECRET_PREVIOUS so rotating the secret (or pointing a local
// checkout at a database whose tokens were encrypted under an older secret)
// does not strand every stored token as "unreadable".
function decryptionSecrets(): string[] {
  const current = process.env.BETTER_AUTH_SECRET;
  const previous = process.env.BETTER_AUTH_SECRET_PREVIOUS;
  return [...new Set([current, previous].filter((secret): secret is string => Boolean(secret)))];
}

export function encryptSecret(secret: string, info: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, encryptionKey(info), iv);
  const ciphertext = Buffer.concat([
    cipher.update(secret, 'utf8'),
    cipher.final(),
  ]);

  return [
    VERSION,
    iv.toString('base64url'),
    cipher.getAuthTag().toString('base64url'),
    ciphertext.toString('base64url'),
  ].join('.');
}

export function decryptSecret(payload: string, info: string): string {
  const [version, iv, tag, ciphertext] = payload.split('.');
  if (version !== VERSION || !iv || !tag || !ciphertext) {
    throw new Error('Stored secret is not readable.');
  }

  const tagBytes = Buffer.from(tag, 'base64url');
  if (tagBytes.length !== TAG_BYTES) {
    throw new Error('Stored secret is not readable.');
  }

  const secrets = decryptionSecrets();
  if (!secrets.length) {
    throw new Error('BETTER_AUTH_SECRET is required to store encrypted secrets.');
  }

  let firstError: unknown;
  for (const secret of secrets) {
    try {
      const decipher = createDecipheriv(
        ALGORITHM,
        encryptionKey(info, secret),
        Buffer.from(iv, 'base64url')
      );
      decipher.setAuthTag(tagBytes);

      return Buffer.concat([
        decipher.update(Buffer.from(ciphertext, 'base64url')),
        decipher.final(),
      ]).toString('utf8');
    } catch (error) {
      firstError ??= error;
    }
  }
  throw firstError;
}

export function encryptToken(token: string): string {
  return encryptSecret(token, SECRET_INFOS.facebookPageToken);
}

export function decryptToken(payload: string): string {
  return decryptSecret(payload, SECRET_INFOS.facebookPageToken);
}

export function encryptAssemblyAiKey(key: string): string {
  return encryptSecret(key, SECRET_INFOS.assemblyAiApiKey);
}

export function decryptAssemblyAiKey(payload: string): string {
  return decryptSecret(payload, SECRET_INFOS.assemblyAiApiKey);
}

export function encryptElevenLabsKey(key: string): string {
  return encryptSecret(key, SECRET_INFOS.elevenLabsApiKey);
}

export function decryptElevenLabsKey(payload: string): string {
  return decryptSecret(payload, SECRET_INFOS.elevenLabsApiKey);
}

export function encryptTranscriptApiKey(key: string): string {
  return encryptSecret(key, SECRET_INFOS.transcriptApiKey);
}

export function decryptTranscriptApiKey(payload: string): string {
  return decryptSecret(payload, SECRET_INFOS.transcriptApiKey);
}

export function encryptYouTubeSecret(token: string): string {
  return encryptSecret(token, SECRET_INFOS.youtubeToken);
}

export function decryptYouTubeSecret(payload: string): string {
  return decryptSecret(payload, SECRET_INFOS.youtubeToken);
}

export function encryptTikTokSecret(token: string): string {
  return encryptSecret(token, SECRET_INFOS.tiktokToken);
}

export function decryptTikTokSecret(payload: string): string {
  return decryptSecret(payload, SECRET_INFOS.tiktokToken);
}
