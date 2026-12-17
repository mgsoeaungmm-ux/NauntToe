import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {MaskedKeyStatus} from '../types.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const VAULT_KEY_PATH = path.join(DATA_DIR, '.vault.key');
const SECRETS_PATH = path.join(DATA_DIR, '.secrets.enc');
const SETTINGS_PATH = path.join(DATA_DIR, 'settings.json');

interface EncryptedSecretsPayload {
  iv: string;
  authTag: string;
  ciphertext: string;
}

interface StoredSecrets {
  groqApiKey?: string;
  assemblyAiApiKey?: string;
  hfToken?: string;
}

export interface AppPreferences {
  defaultVoiceId: string;
  groqModel: string;
  naraEndpoint: string;
}

const DEFAULT_VOICE_ID = 'shoon';
export const DEFAULT_GROQ_MODEL = 'llama-3.3-70b-versatile';

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, {recursive: true, mode: 0o700});
  }
}

function getOrCreateVaultKey(): Buffer {
  ensureDataDir();
  if (fs.existsSync(VAULT_KEY_PATH)) {
    const hex = fs.readFileSync(VAULT_KEY_PATH, 'utf8').trim();
    if (/^[0-9a-f]{64}$/i.test(hex)) {
      return Buffer.from(hex, 'hex');
    }
  }
  const key = crypto.randomBytes(32);
  fs.writeFileSync(VAULT_KEY_PATH, key.toString('hex'), {mode: 0o600});
  return key;
}

function readStoredSecrets(): StoredSecrets {
  try {
    if (!fs.existsSync(SECRETS_PATH)) {
      return {};
    }
    const raw = fs.readFileSync(SECRETS_PATH, 'utf8');
    const parsed = JSON.parse(raw) as EncryptedSecretsPayload;
    const key = getOrCreateVaultKey();
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(parsed.iv, 'hex'),
    );
    decipher.setAuthTag(Buffer.from(parsed.authTag, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(parsed.ciphertext, 'hex')),
      decipher.final(),
    ]);
    return JSON.parse(decrypted.toString('utf8')) as StoredSecrets;
  } catch {
    return {};
  }
}

function writeStoredSecrets(secrets: StoredSecrets): void {
  ensureDataDir();
  const key = getOrCreateVaultKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(secrets), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const payload: EncryptedSecretsPayload = {
    iv: iv.toString('hex'),
    authTag: authTag.toString('hex'),
    ciphertext: encrypted.toString('hex'),
  };
  fs.writeFileSync(SECRETS_PATH, JSON.stringify(payload), {mode: 0o600});
}

function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (trimmed.length <= 8) {
    return '••••';
  }
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

export function getGroqApiKey(): string | null {
  const envKey = process.env.GROQ_API_KEY?.trim();
  if (envKey) {
    return envKey;
  }
  const stored = readStoredSecrets();
  return stored.groqApiKey?.trim() || null;
}

export function getAssemblyAiApiKey(): string | null {
  const envKey = process.env.ASSEMBLYAI_API_KEY?.trim();
  if (envKey) {
    return envKey;
  }
  const stored = readStoredSecrets();
  return stored.assemblyAiApiKey?.trim() || null;
}

export function getHfToken(): string | null {
  const envToken = process.env.HF_TOKEN?.trim();
  if (envToken) {
    return envToken;
  }
  const stored = readStoredSecrets();
  return stored.hfToken?.trim() || null;
}

export function getGroqKeyStatus(): MaskedKeyStatus {
  const envKey = process.env.GROQ_API_KEY?.trim();
  if (envKey) {
    return {configured: true, source: 'env', maskedHint: maskApiKey(envKey)};
  }
  const stored = readStoredSecrets().groqApiKey?.trim();
  if (stored) {
    return {configured: true, source: 'settings', maskedHint: maskApiKey(stored)};
  }
  return {configured: false, source: 'none', maskedHint: ''};
}

export function getAssemblyAiKeyStatus(): MaskedKeyStatus {
  const envKey = process.env.ASSEMBLYAI_API_KEY?.trim();
  if (envKey) {
    return {configured: true, source: 'env', maskedHint: maskApiKey(envKey)};
  }
  const stored = readStoredSecrets().assemblyAiApiKey?.trim();
  if (stored) {
    return {configured: true, source: 'settings', maskedHint: maskApiKey(stored)};
  }
  return {configured: false, source: 'none', maskedHint: ''};
}

export function getHfTokenStatus(): MaskedKeyStatus {
  const envToken = process.env.HF_TOKEN?.trim();
  if (envToken) {
    return {configured: true, source: 'env', maskedHint: maskApiKey(envToken)};
  }
  const stored = readStoredSecrets().hfToken?.trim();
  if (stored) {
    return {configured: true, source: 'settings', maskedHint: maskApiKey(stored)};
  }
  return {configured: false, source: 'none', maskedHint: ''};
}

export function saveApiKeys(input: {
  groqApiKey?: string;
  assemblyAiApiKey?: string;
  hfToken?: string;
  clearGroq?: boolean;
  clearAssemblyAi?: boolean;
  clearHfToken?: boolean;
}): void {
  const current = readStoredSecrets();
  if (input.clearGroq) {
    delete current.groqApiKey;
  } else if (typeof input.groqApiKey === 'string' && input.groqApiKey.trim()) {
    current.groqApiKey = input.groqApiKey.trim();
  }

  if (input.clearAssemblyAi) {
    delete current.assemblyAiApiKey;
  } else if (typeof input.assemblyAiApiKey === 'string' && input.assemblyAiApiKey.trim()) {
    current.assemblyAiApiKey = input.assemblyAiApiKey.trim();
  }

  if (input.clearHfToken) {
    delete current.hfToken;
  } else if (typeof input.hfToken === 'string' && input.hfToken.trim()) {
    current.hfToken = input.hfToken.trim();
  }

  writeStoredSecrets(current);
}

export function getPreferences(): AppPreferences {
  const envGroqModel = process.env.GROQ_MODEL?.trim() || DEFAULT_GROQ_MODEL;
  const envNaraEndpoint = process.env.NARA_MINI_ENDPOINT?.trim() || '';
  try {
    if (!fs.existsSync(SETTINGS_PATH)) {
      return {
        defaultVoiceId: DEFAULT_VOICE_ID,
        groqModel: envGroqModel,
        naraEndpoint: envNaraEndpoint,
      };
    }
    const parsed = JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf8')) as Partial<AppPreferences>;
    return {
      defaultVoiceId:
        typeof parsed.defaultVoiceId === 'string' && parsed.defaultVoiceId.trim()
          ? parsed.defaultVoiceId.trim()
          : DEFAULT_VOICE_ID,
      groqModel:
        typeof parsed.groqModel === 'string' && parsed.groqModel.trim()
          ? parsed.groqModel.trim()
          : envGroqModel,
      naraEndpoint:
        typeof parsed.naraEndpoint === 'string'
          ? parsed.naraEndpoint.trim()
          : envNaraEndpoint,
    };
  } catch {
    return {
      defaultVoiceId: DEFAULT_VOICE_ID,
      groqModel: envGroqModel,
      naraEndpoint: envNaraEndpoint,
    };
  }
}

export function savePreferences(patch: Partial<AppPreferences>): AppPreferences {
  ensureDataDir();
  const current = getPreferences();
  const next: AppPreferences = {
    defaultVoiceId:
      typeof patch.defaultVoiceId === 'string' && patch.defaultVoiceId.trim()
        ? patch.defaultVoiceId.trim()
        : current.defaultVoiceId,
    groqModel:
      typeof patch.groqModel === 'string' && patch.groqModel.trim()
        ? patch.groqModel.trim()
        : current.groqModel,
    naraEndpoint:
      typeof patch.naraEndpoint === 'string'
        ? patch.naraEndpoint.trim()
        : current.naraEndpoint,
  };
  fs.writeFileSync(SETTINGS_PATH, JSON.stringify(next, null, 2), 'utf8');
  return next;
}
