'use strict';

/**
 * Optional, dependency-light Sentry error reporting.
 *
 * Disabled unless SENTRY_DSN (or PADHLO_SENTRY_DSN) is set. Only the error
 * type/message, request id, method and path are sent — never request bodies,
 * cookies, tokens, email addresses, or account links. Verify Sentry's
 * current free Developer-plan limits before enabling it.
 */

function sanitizeErrorMessage(error) {
  return String(error?.message || error || 'Unknown error')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
    .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, '[database-url]')
    .replace(/https?:\/\/[^\s'"]+/gi, '[url]')
    .replace(/\b(token|password|secret|api[-_ ]?key|authorization)\b\s*[:=]\s*[^\s,;]+/gi, '$1=[redacted]')
    .slice(0, 500);
}

function parseSentryDsn(dsn) {
  if (!dsn) return null;
  let parsed;
  try {
    parsed = new URL(dsn);
  } catch {
    throw new Error('SENTRY_DSN is not a valid URL');
  }
  const projectId = parsed.pathname.replace(/^\/+/, '');
  if (!parsed.username || !projectId) {
    throw new Error('SENTRY_DSN is missing its public key or project id');
  }
  return {
    publicKey: parsed.username,
    projectId,
    envelopeUrl: `${parsed.protocol}//${parsed.host}/api/${projectId}/envelope/`,
  };
}

function createErrorReporter(options = {}) {
  const dsn = options.dsn || process.env.PADHLO_SENTRY_DSN || process.env.SENTRY_DSN || '';
  const parsed = parseSentryDsn(dsn);
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const timeoutMs = Math.min(10000, Math.max(500, Number(options.timeoutMs || 3000) || 3000));

  async function captureException(error, context = {}) {
    if (!parsed || typeof fetchImpl !== 'function') return { sent: false, reason: 'disabled' };
    const event = {
      event_id: String(context.requestId || '').replace(/-/g, '').slice(0, 32).padEnd(32, '0'),
      timestamp: new Date().toISOString(),
      platform: 'node',
      level: 'error',
      environment: process.env.NODE_ENV || 'development',
      exception: {
        values: [{
          type: error?.name || 'Error',
          value: sanitizeErrorMessage(error),
        }],
      },
      request: {
        method: context.method || undefined,
        url: context.path || undefined,
      },
      tags: { requestId: context.requestId || undefined },
    };
    const envelope = [
      JSON.stringify({ event_id: event.event_id, sent_at: event.timestamp }),
      JSON.stringify({ type: 'event' }),
      JSON.stringify(event),
    ].join('\n');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(parsed.envelopeUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-sentry-envelope',
          'x-sentry-auth': [
            'Sentry sentry_version=7',
            `sentry_key=${parsed.publicKey}`,
            'sentry_client=padhlo/1.0',
          ].join(', '),
        },
        body: envelope,
        signal: controller.signal,
      });
      return { sent: response.ok, status: response.status };
    } catch {
      return { sent: false, reason: 'network_error' };
    } finally {
      clearTimeout(timer);
    }
  }

  return { enabled: Boolean(parsed), captureException };
}

module.exports = { createErrorReporter, parseSentryDsn, sanitizeErrorMessage };
