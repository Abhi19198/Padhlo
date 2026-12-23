'use strict';

/**
 * Free-only email transports.
 *
 * - memory: local development/tests; messages stay in process memory.
 * - none:   safe default when no provider is configured; nothing is sent.
 * - brevo:  Brevo transactional email HTTP API. Code-ready for the free
 *           tier, but real delivery is NOT verified until the owner creates
 *           the Brevo account, verifies a sender, enters secrets in Render,
 *           and tests inbox placement. No card/paid plan is required by
 *           this code; verify Brevo's current free limits before enabling.
 *
 * Environment (PADHLO_* names take precedence over the shorter aliases):
 *   EMAIL_TRANSPORT / PADHLO_EMAIL_TRANSPORT = memory|none|brevo
 *   BREVO_API_KEY
 *   EMAIL_FROM / PADHLO_EMAIL_FROM
 *   EMAIL_FROM_NAME / PADHLO_EMAIL_FROM_NAME
 *   EMAIL_TIMEOUT_MS / PADHLO_EMAIL_TIMEOUT_MS
 */

const BREVO_ENDPOINT = 'https://api.brevo.com/v3/smtp/email';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function firstEnv(env, names) {
  for (const name of names) {
    if (env[name] !== undefined && String(env[name]).trim() !== '') {
      return String(env[name]).trim();
    }
  }
  return '';
}

function resolveEmailConfig(options = {}, env = process.env) {
  const transport = String(
    options.transport
    || firstEnv(env, ['PADHLO_EMAIL_TRANSPORT', 'EMAIL_TRANSPORT'])
    || (env.NODE_ENV === 'production' ? 'none' : 'memory')
  ).trim().toLowerCase();
  return {
    transport,
    apiKey: options.apiKey || firstEnv(env, ['BREVO_API_KEY']),
    from: options.from || firstEnv(env, ['PADHLO_EMAIL_FROM', 'EMAIL_FROM']),
    fromName: options.fromName
      || firstEnv(env, ['PADHLO_EMAIL_FROM_NAME', 'EMAIL_FROM_NAME'])
      || 'Padhlo',
    timeoutMs: Math.min(
      30000,
      Math.max(1000, Number(
        options.timeoutMs
        || firstEnv(env, ['PADHLO_EMAIL_TIMEOUT_MS', 'EMAIL_TIMEOUT_MS'])
        || 10000
      ) || 10000)
    ),
    endpoint: options.endpoint || BREVO_ENDPOINT,
  };
}

function validateEmailConfig(config, env = process.env) {
  if (!['memory', 'none', 'brevo'].includes(config.transport)) {
    throw new Error('EMAIL_TRANSPORT must be memory, none, or brevo');
  }
  if (config.transport === 'memory' && env.NODE_ENV === 'production') {
    throw new Error('EMAIL_TRANSPORT=memory is not allowed in production');
  }
  if (config.transport === 'brevo') {
    if (!config.apiKey) throw new Error('BREVO_API_KEY is required when EMAIL_TRANSPORT=brevo');
    if (!EMAIL_RE.test(config.from)) {
      throw new Error('EMAIL_FROM must be a valid verified Brevo sender email');
    }
  }
  return config;
}

function logEmailWarning(fields) {
  if (process.env.PADHLO_LOG === '0' || process.env.NODE_ENV === 'test') return;
  // Never include recipient, subject, body, link, token, or API key.
  // eslint-disable-next-line no-console
  console.warn(JSON.stringify({ level: 'warn', ...fields }));
}

function createEmailService(options = {}) {
  const config = validateEmailConfig(resolveEmailConfig(options), options.env || process.env);
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const outbox = [];

  async function send({ to, subject, text, purpose }) {
    if (config.transport === 'memory') {
      outbox.push({
        to,
        subject,
        text,
        purpose,
        queuedAt: new Date().toISOString(),
        transport: config.transport,
      });
      return { queued: true, delivered: false, transport: config.transport };
    }

    if (config.transport === 'none') {
      logEmailWarning({
        msg: 'email_not_sent_provider_not_configured',
        purpose,
        transport: config.transport,
      });
      return {
        queued: false,
        delivered: false,
        transport: config.transport,
        reason: 'provider_not_configured',
      };
    }

    if (typeof fetchImpl !== 'function') {
      logEmailWarning({ msg: 'email_provider_unavailable', purpose, transport: 'brevo' });
      return {
        queued: false,
        delivered: false,
        transport: 'brevo',
        reason: 'provider_unavailable',
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.timeoutMs);
    try {
      const response = await fetchImpl(config.endpoint, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          'api-key': config.apiKey,
        },
        body: JSON.stringify({
          sender: { email: config.from, name: config.fromName },
          to: [{ email: to }],
          subject,
          textContent: text,
        }),
        signal: controller.signal,
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        logEmailWarning({
          msg: 'email_provider_rejected',
          purpose,
          transport: 'brevo',
          status: response.status,
        });
        return {
          queued: false,
          delivered: false,
          transport: 'brevo',
          reason: 'provider_rejected',
          status: response.status,
        };
      }
      return {
        queued: true,
        // Brevo accepting a message is not proof of inbox delivery.
        delivered: false,
        transport: 'brevo',
        providerMessageId: payload.messageId || null,
      };
    } catch (error) {
      logEmailWarning({
        msg: 'email_provider_error',
        purpose,
        transport: 'brevo',
        error: error?.name === 'AbortError' ? 'timeout' : 'network_error',
      });
      return {
        queued: false,
        delivered: false,
        transport: 'brevo',
        reason: error?.name === 'AbortError' ? 'timeout' : 'network_error',
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return { transport: config.transport, outbox, send, config: { ...config, apiKey: undefined } };
}

module.exports = {
  createEmailService,
  resolveEmailConfig,
  validateEmailConfig,
  BREVO_ENDPOINT,
};
