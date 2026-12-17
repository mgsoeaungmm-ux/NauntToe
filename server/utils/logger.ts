const SENSITIVE_KEY_PATTERN =
  /(gsk_[A-Za-z0-9_-]{8,}|hf_[A-Za-z0-9_-]{8,}|Bearer\s+[A-Za-z0-9._-]{8,}|[0-9a-f]{32,})/gi;

const SECRET_FIELD_NAMES = new Set([
  'apikey',
  'groqapikey',
  'assemblyaiapikey',
  'hftoken',
  'token',
  'secret',
  'authorization',
  'password',
]);

export function redactSensitiveString(input: string): string {
  return input.replace(SENSITIVE_KEY_PATTERN, '[REDACTED]');
}

function sanitizeMeta(value: unknown, depth = 0): unknown {
  if (depth > 4) {
    return '[MAX_DEPTH]';
  }
  if (typeof value === 'string') {
    return redactSensitiveString(value);
  }
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactSensitiveString(value.message),
    };
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeMeta(item, depth + 1));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_FIELD_NAMES.has(k.toLowerCase())) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeMeta(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

export const logger = {
  info(scope: string, message: string, meta?: Record<string, unknown>): void {
    const safeMsg = redactSensitiveString(message);
    if (meta) {
      console.log(`[NT Recap][${scope}] ${safeMsg}`, sanitizeMeta(meta));
    } else {
      console.log(`[NT Recap][${scope}] ${safeMsg}`);
    }
  },
  warn(scope: string, message: string, meta?: Record<string, unknown>): void {
    const safeMsg = redactSensitiveString(message);
    if (meta) {
      console.warn(`[NT Recap][${scope}] ${safeMsg}`, sanitizeMeta(meta));
    } else {
      console.warn(`[NT Recap][${scope}] ${safeMsg}`);
    }
  },
  error(scope: string, message: string, meta?: unknown): void {
    const safeMsg = redactSensitiveString(message);
    if (meta !== undefined) {
      console.error(`[NT Recap][${scope}] ${safeMsg}`, sanitizeMeta(meta));
    } else {
      console.error(`[NT Recap][${scope}] ${safeMsg}`);
    }
  },
};
