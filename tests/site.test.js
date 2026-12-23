/**
 * Static site checks for Padhlo — no DOM, no network.
 * Guards the regressions found in the 2026-11-14 audit.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const exists = (p) => fs.existsSync(path.join(root, p));

const html = read('index.html');
const js = read('script.js');
const css = read('style.css');
const data = read('data.js');

test('index.html loads the files that exist at the repo root', () => {
  for (const f of ['style.css', 'data.js', 'script.js']) {
    assert.ok(html.includes(f), `index.html does not reference ${f}`);
    assert.ok(exists(f), `${f} referenced but missing`);
  }
});

test('no leftover ConceptCrush branding or dead og-image domain', () => {
  for (const [name, src] of [['index.html', html], ['script.js', js], ['data.js', data], ['style.css', css]]) {
    assert.ok(!src.includes('ConceptCrush'), `${name} still mentions ConceptCrush`);
    assert.ok(!src.includes('conceptcrush.edu'), `${name} still links conceptcrush.edu`);
  }
});

test('no hard-coded credentials anywhere in the shipped code', () => {
  for (const [name, src] of [['script.js', js], ['data.js', data], ['index.html', html]]) {
    assert.ok(!src.includes('codex@agent.ai'), `${name} has hard-coded admin email`);
    assert.ok(!src.includes('concept_crush'), `${name} has hard-coded admin password`);
  }
});

test('localStorage keys use the padhlo_ prefix; no plain-text password store', () => {
  assert.ok(!/\bcc_/.test(js), 'script.js still uses cc_ localStorage keys');
  for (const k of ['padhlo_visited', 'padhlo_completed_topics', 'padhlo_quiz_result']) {
    assert.ok(js.includes(k), `script.js missing ${k}`);
  }
  // Sprint 2: the session token must never be written to localStorage.
  // Legacy keys may only be removed during one-time cleanup.
  assert.ok(!js.includes("localStorage.setItem('padhlo_token'"), 'session token stored in localStorage');
  assert.ok(!js.includes("localStorage.getItem('padhlo_token'"), 'session token read from localStorage');
  assert.ok(js.includes("localStorage.removeItem('padhlo_token')"), 'legacy token cleanup missing');
  assert.ok(js.includes("credentials: 'same-origin'"), 'cookie credentials missing');
  assert.ok(js.includes('X-CSRF-Token'), 'CSRF header missing');
  // The old demo login stored passwords in plain text under padhlo_users.
  // The only remaining mention must be the one-time cleanup removal.
  assert.ok(!js.includes("localStorage.setItem('padhlo_users'"), 'script.js still writes the plain-text password store');
  assert.ok(!js.includes('u.pass === pass'), 'script.js still compares plain-text passwords');
  assert.ok(js.includes("localStorage.removeItem('padhlo_users')"), 'script.js does not clean up the legacy plain-text store');
});

test('session storage never stores a password', () => {
  // handleLogin/handleSignup must only persist { name, email } as the session.
  assert.ok(!js.includes("localStorage.setItem('padhlo_user', JSON.stringify(foundUser))"));
  assert.ok(!js.includes("localStorage.setItem('padhlo_user', JSON.stringify(newUser))"));
});

test('CSS defines every dynamic class the JS renders', () => {
  // badge-<first word of difficulty, lowercased>
  for (const cls of ['badge-beginner', 'badge-moderate', 'badge-advanced', 'badge-very']) {
    assert.ok(css.includes(`.${cls}`), `style.css missing .${cls}`);
  }
  assert.ok(css.includes('.notification-portal'), 'style.css missing .notification-portal');
  // .modal-overlay is injected at runtime by injectGlobalStyles() in script.js.
  assert.ok(js.includes('.modal-overlay'), 'script.js does not inject .modal-overlay');
});

test('fonts referenced in CSS are loaded in index.html', () => {
  for (const font of ['Orbitron', 'Share+Tech+Mono']) {
    assert.ok(html.includes(font), `index.html does not load ${font}`);
  }
});

test('clean root routes are used for shareable roadmap/page URLs', () => {
  assert.ok(html.includes('href="/"'), 'logo does not link to /');
  assert.ok(html.includes('href="/journey"'), 'journey clean route missing');
  assert.ok(js.includes('/roadmaps/'), 'roadmap clean route missing');
  assert.ok(js.includes('legacySkill'), 'legacy ?skill= compatibility missing');
});

test('README documents how to run and test', () => {
  const readme = read('README.md');
  assert.ok(readme.includes('http.server') || readme.includes('GitHub Pages'));
  assert.ok(readme.includes('npm test'));
});

test('CI workflow runs syntax check and tests on Node 22', () => {
  assert.ok(exists('.github/workflows/ci.yml'), 'CI workflow file missing');
  const ci = read('.github/workflows/ci.yml');
  assert.ok(ci.includes('actions/checkout@v4'));
  assert.ok(ci.includes('node-version: "22"'), 'CI must use Node 22 for node:sqlite');
  assert.ok(ci.includes('npm run check'));
  assert.ok(ci.includes('npm test'));
});

test('core learning loop hooks exist (checklist, saved quiz, guest merge)', () => {
  for (const k of ['padhlo_completed_topics', 'padhlo_quiz_result']) {
    assert.ok(js.includes(k), `script.js missing ${k}`);
  }
  assert.ok(js.includes('topic-checkbox'), 'roadmap topic checklist missing');
  assert.ok(js.includes('/api/quiz-attempts'), 'quiz saving missing');
  assert.ok(js.includes('/api/me/progress/merge'), 'guest progress merge missing');
  assert.ok(js.includes('Continue Learning'), 'continue learning missing');
  assert.ok(!js.includes('74% LOAD'), 'fake load metric still present');
  assert.ok(html.includes('nav-toggle'), 'mobile nav toggle missing');
  for (const cls of ['topic-check', 'progress-track', 'continue-card', 'nav-toggle']) {
    assert.ok(css.includes(`.${cls}`), `style.css missing .${cls}`);
  }
});


test('account trust UI hooks exist (profile, recovery, legal pages)', () => {
  for (const text of [
    'renderProfilePage', 'renderForgotPasswordPage', 'renderResetPasswordPage',
    'renderVerifyEmailPage', 'renderLegalPage', 'Forgot password?',
    'Confirm password', 'Download my data', 'Delete my account',
    '/api/auth/forgot-password', '/api/auth/reset-password',
    '/api/auth/verify-email', '/api/me/export',
  ]) {
    assert.ok(js.includes(text), `script.js missing ${text}`);
  }
  assert.ok(html.includes('href="/privacy"'), 'privacy footer link missing');
  assert.ok(html.includes('href="/terms"'), 'terms footer link missing');
  for (const cls of ['account-page', 'account-card', 'password-field', 'form-status', 'danger-card']) {
    assert.ok(css.includes(`.${cls}`), `style.css missing .${cls}`);
  }
});

test('Sprint 3 accessibility, SEO and deployment files exist', () => {
  for (const file of [
    'favicon.svg', 'og-image.svg', 'robots.txt', 'site.webmanifest',
    '.env.example', 'Dockerfile', '.dockerignore',
    'scripts/backup-db.js', 'scripts/restore-db.js', 'scripts/check-links.js',
  ]) {
    assert.ok(exists(file), `${file} missing`);
  }
  for (const text of [
    'skip-link', 'connection-status', 'aria-controls="search-results"',
    'property="og:image"', 'name="twitter:card"', 'rel="manifest"',
  ]) {
    assert.ok(html.includes(text), `index.html missing ${text}`);
  }
  for (const text of [
    'activateModal', 'prefersReducedMotion', 'searchRoadmaps',
    'difficulty-filter', 'aria-activedescendant', 'resourceTags',
    'lastReviewedAt', 'initConnectionStatus',
  ]) {
    assert.ok(js.includes(text), `script.js missing ${text}`);
  }
  for (const text of [
    '@media (max-width: 860px)', '@media (max-width: 480px)',
    '@media (prefers-reduced-motion: reduce)', '.skip-link',
    '.roadmap-toolbar', '.detail-resource-grid', ':focus-visible',
  ]) {
    assert.ok(css.includes(text), `style.css missing ${text}`);
  }
  const env = read('.env.example');
  assert.ok(env.includes('FREE-ONLY RULE'), '.env.example missing free-only rule');
  assert.ok(env.includes('PADHLO_TRUST_PROXY'), '.env.example missing trust proxy');
  assert.ok(!/PADHLO_SMTP_PASSWORD=\S+/.test(env), '.env.example contains a real-looking secret');
  const dockerfile = read('Dockerfile');
  assert.ok(dockerfile.includes('USER node'), 'Dockerfile must run as non-root');
  assert.ok(dockerfile.includes('/api/health/ready'), 'Dockerfile healthcheck missing');
});

test('Sprint 5 feedback, bookmarks and beta checklist hooks exist', () => {
  for (const text of [
    'padhlo_bookmarks', 'renderFeedbackModal', 'renderFeedbackPage',
    '/api/feedback', '/api/me/bookmarks', 'Saved for Later',
    'Report link', 'Estimated time:', 'Practice task:', 'Done when:',
  ]) {
    assert.ok(js.includes(text), `script.js missing ${text}`);
  }
  assert.ok(html.includes('href="/feedback"'), 'feedback footer link missing');
  for (const cls of ['topic-guidance', 'bookmark-btn', 'resource-card-wrap', 'feedback-form', 'saved-item']) {
    assert.ok(css.includes(`.${cls}`), `style.css missing .${cls}`);
  }
  assert.ok(exists('docs/BETA_CHECKLIST.md'), 'beta checklist missing');
  const beta = read('docs/BETA_CHECKLIST.md');
  for (const text of ['no card', '10–20 student', 'Success metrics', 'cold start', 'rollback']) {
    assert.ok(beta.toLowerCase().includes(text.toLowerCase()), `beta checklist missing ${text}`);
  }
});

test('QA: no inline event handlers; account tokens are scrubbed from the URL', () => {
  assert.ok(!js.includes('onclick='), 'inline onclick requires unsafe-inline CSP');
  assert.ok(!js.includes('onerror='), 'inline onerror requires unsafe-inline CSP');
  assert.ok(js.includes("data-action=\"open-quiz\""));
  assert.ok(js.includes("window.history.replaceState({}, '', '/reset-password')"));
  assert.ok(js.includes("window.history.replaceState({}, '', '/verify-email')"));
  assert.ok(js.includes('pageUrl: window.location.pathname'));
  assert.ok(!js.includes('pageUrl: window.location.pathname + window.location.search'));
});
