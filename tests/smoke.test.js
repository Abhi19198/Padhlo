/**
 * Render smoke tests for Padhlo — boots the real index.html + data.js +
 * script.js in jsdom and checks the app actually renders and navigates.
 *
 * Skipped automatically when jsdom is not installed (it is a dev-only
 * dependency: `npm install --no-save jsdom`). CI runs the static tests only.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const root = path.join(__dirname, '..');

let JSDOM;
try {
  ({ JSDOM } = require('jsdom'));
} catch {
  JSDOM = null;
}

const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const dataJs = fs.readFileSync(path.join(root, 'data.js'), 'utf8');
const appJs = fs.readFileSync(path.join(root, 'script.js'), 'utf8');

function boot(url = 'http://localhost/') {
  const errors = [];
  const dom = new JSDOM(html, {
    url,
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    beforeParse(window) {
      window.addEventListener('error', (e) => errors.push(e.message || String(e.error)));
      // jsdom has no IntersectionObserver; the app only uses it for reveal animations.
      window.IntersectionObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      };
      window.scrollTo = () => {};
      window.matchMedia = window.matchMedia || (() => ({
        matches: false, addListener() {}, removeListener() {},
      }));
    },
  });
  const { window } = dom;
  // Load the scripts as <script> elements, like a real browser: separate
  // window.eval() calls do NOT share top-level const/let bindings.
  for (const code of [dataJs, appJs]) {
    const el = window.document.createElement('script');
    el.textContent = code;
    window.document.head.appendChild(el);
  }
  // Top-level const bindings are not window properties; expose for tests.
  window.AppEngine = window.eval('AppEngine');
  window.document.dispatchEvent(new window.Event('DOMContentLoaded', { bubbles: true }));
  return { dom, window, errors };
}

test('home page renders 10 skill cards', { skip: !JSDOM }, (t) => {
  const { dom, window, errors } = boot();
  t.after(() => dom.window.close());
  assert.deepEqual(errors, [], `JS errors on load: ${errors}`);
  const cards = window.document.querySelectorAll('.skill-card[data-id]');
  assert.equal(cards.length, 10, `expected 10 skill cards, got ${cards.length}`);
  assert.ok(window.document.querySelector('#app').textContent.includes('Web Development'));
});

test('clicking a skill card renders its detail page', { skip: !JSDOM }, (t) => {
  const { dom, window } = boot();
  t.after(() => dom.window.close());
  window.document.querySelector('.skill-card[data-id="ai-ml"]').click();
  const text = window.document.querySelector('#app').textContent;
  assert.ok(text.includes('AI & Machine Learning'), 'detail title missing');
  assert.ok(text.includes('Your Learning Roadmap'), 'roadmap missing');
  assert.equal(window.document.querySelectorAll('.topic-checkbox').length, 3, 'topic checklist missing');
  assert.ok(text.includes('Expert Tip:'), 'expert tip missing');
  assert.equal(window.location.pathname, '/roadmaps/ai-ml');
});

test('unknown ?skill= id falls back to the home page', { skip: !JSDOM }, (t) => {
  const { dom, window } = boot('http://localhost/?skill=not-a-skill');
  t.after(() => dom.window.close());
  assert.equal(window.document.querySelectorAll('.skill-card[data-id]').length, 10);
});

test('search finds a skill and hides results on empty query', { skip: !JSDOM }, (t) => {
  const { dom, window } = boot();
  t.after(() => dom.window.close());
  const input = window.document.getElementById('skill-search');
  const results = window.document.getElementById('search-results');
  input.value = 'cyber';
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.equal(results.style.display, 'block');
  assert.ok(results.textContent.includes('Cyber Security'));
  input.value = '';
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.equal(results.style.display, 'none');
});

test('quiz recommendation matches the selected keywords', { skip: !JSDOM }, (t) => {
  const { dom, window } = boot();
  t.after(() => dom.window.close());
  const container = window.document.createElement('div');
  window.document.body.appendChild(container);
  // design + web + logic all match Web Development best.
  window.AppEngine.showQuizResult(container, ['design', 'web', 'logic'], 'Tester', () => {});
  assert.ok(container.textContent.includes('Web Development'),
    `expected Web Development, got: ${container.textContent.slice(0, 200)}`);
  // Negative case: keywords that match nothing well still return a real skill, never crash.
  const container2 = window.document.createElement('div');
  window.document.body.appendChild(container2);
  window.AppEngine.showQuizResult(container2, ['zzz', 'qqq'], 'Tester', () => {});
  assert.ok(container2.textContent.includes('Ready to go, Tester!'));
});

test('journey page renders with zero progress for a new visitor', { skip: !JSDOM }, (t) => {
  const { dom, window } = boot();
  t.after(() => dom.window.close());
  window.AppEngine.navigateTo(null, 'journey');
  const text = window.document.querySelector('#app').textContent;
  assert.ok(text.includes('My Journey'));
  assert.ok(text.includes('0%'), 'expected 0% progress for a fresh visitor');
});

test('completing a topic updates real progress and persists locally', { skip: !JSDOM }, (t) => {
  const { dom, window } = boot();
  t.after(() => dom.window.close());
  window.AppEngine.navigateTo('web-development');
  const box = window.document.querySelector('.topic-checkbox');
  box.checked = true;
  box.dispatchEvent(new window.Event('change', { bubbles: true }));
  const text = window.document.querySelector('#roadmap-progress-text').textContent;
  assert.ok(text.includes('1 of 3'), `expected 1 of 3, got: ${text}`);
  assert.ok(window.localStorage.getItem('padhlo_completed_topics').includes('web-development-basics'));
  window.AppEngine.navigateTo(null, 'journey');
  const journey = window.document.querySelector('#app').textContent;
  assert.ok(journey.includes('Continue Learning'), 'continue learning missing');
  assert.ok(journey.includes('Topics Completed'));
});

test('quiz name is escaped, not injected as HTML', { skip: !JSDOM }, (t) => {
  const { dom, window } = boot();
  t.after(() => dom.window.close());
  const container = window.document.createElement('div');
  window.document.body.appendChild(container);
  window.AppEngine.showQuizResult(container, ['design', 'web'], '<img src=x onerror=alert(1)>', () => {});
  assert.equal(container.querySelector('img'), null, 'quiz name injected as HTML');
  assert.ok(container.textContent.includes('<img'), 'escaped name should show as text');
  const saved = JSON.parse(window.localStorage.getItem('padhlo_quiz_result'));
  assert.equal(saved.recommendedRoadmapId, 'web-development');
});


test('privacy, terms, forgot-password and profile pages render', { skip: !JSDOM }, (t) => {
  const { dom, window, errors } = boot('http://localhost/privacy');
  t.after(() => dom.window.close());
  assert.deepEqual(errors, [], `JS errors on load: ${errors}`);
  assert.ok(window.document.querySelector('#app').textContent.includes('Privacy Policy'));
  window.AppEngine.navigateTo(null, 'terms');
  assert.ok(window.document.querySelector('#app').textContent.includes('Terms of Use'));
  window.AppEngine.navigateTo(null, 'forgot-password');
  assert.ok(window.document.querySelector('#app').textContent.includes('Forgot password'));
  assert.ok(window.document.querySelector('#forgot-email'));
  window.AppEngine.navigateTo(null, 'profile');
  assert.ok(window.document.querySelector('#app').textContent.includes('Log in to view your profile'));
  assert.equal(window.localStorage.getItem('padhlo_token'), null);
});

test('clean roadmap route and legacy query route both render detail', { skip: !JSDOM }, (t) => {
  const clean = boot('http://localhost/roadmaps/web-development');
  t.after(() => clean.window.close());
  assert.ok(clean.window.document.querySelector('#app').textContent.includes('Web Development'));
  assert.equal(clean.window.document.title, 'Web Development Roadmap — Padhlo');

  const legacy = boot('http://localhost/?skill=ai-ml');
  t.after(() => legacy.window.close());
  assert.equal(legacy.window.location.pathname, '/roadmaps/ai-ml');
  assert.ok(legacy.window.document.querySelector('#app').textContent.includes('AI & Machine Learning'));
});

test('search covers topics/resources and difficulty filter narrows cards', { skip: !JSDOM }, (t) => {
  const { dom, window } = boot();
  t.after(() => dom.window.close());
  const topicResults = window.AppEngine.searchRoadmaps('semantic html');
  // Topic text search is field-based; use a known roadmap topic phrase too.
  const frameworkResults = window.AppEngine.searchRoadmaps('frontend frameworks');
  assert.ok(frameworkResults.some((r) => r.skill.id === 'web-development' && r.matchType === 'Topic'));
  const resourceResults = window.AppEngine.searchRoadmaps('CodeWithHarry');
  assert.ok(resourceResults.some((r) => r.skill.id === 'web-development' && r.matchType === 'Channel'));
  const projectResults = window.AppEngine.searchRoadmaps('expense tracker');
  assert.ok(projectResults.some((r) => r.skill.id === 'app-development' && r.matchType === 'Project'));
  assert.ok(Array.isArray(topicResults));

  const filter = window.document.getElementById('difficulty-filter');
  filter.value = 'Beginner Friendly';
  filter.dispatchEvent(new window.Event('change', { bubbles: true }));
  const cards = [...window.document.querySelectorAll('.skill-card[data-id]')];
  assert.ok(cards.length >= 1 && cards.length < 10);
  assert.ok(cards.every((card) => card.dataset.difficulty === 'Beginner Friendly'));
  assert.ok(cards.every((card) => card.tagName === 'A'));
});

test('auth modal traps Escape and returns focus to the opener', { skip: !JSDOM }, async (t) => {
  const { dom, window } = boot();
  t.after(() => dom.window.close());
  const opener = window.document.getElementById('btn-login-trigger');
  opener.focus();
  window.AppEngine.renderAuthModal('login');
  await new Promise((resolve) => window.requestAnimationFrame(resolve));
  const modal = window.document.querySelector('.modal-overlay');
  assert.ok(modal, 'auth modal missing');
  assert.equal(modal.querySelector('[role="dialog"]').getAttribute('aria-modal'), 'true');
  window.document.dispatchEvent(new window.KeyboardEvent('keydown', {
    key: 'Escape', bubbles: true, cancelable: true,
  }));
  assert.equal(window.document.querySelector('.modal-overlay'), null, 'Escape did not close modal');
  assert.equal(window.document.activeElement, opener, 'focus did not return to opener');
});

test('roadmap detail shows topic guidance, resource tags, bookmarks and feedback', { skip: !JSDOM }, (t) => {
  const { dom, window } = boot('http://localhost/roadmaps/web-development');
  t.after(() => dom.window.close());
  const text = window.document.querySelector('#app').textContent;
  for (const expected of ['Estimated time:', 'Before you start:', 'Outcome:', 'Practice task:', 'Done when:']) {
    assert.ok(text.includes(expected), `detail missing ${expected}`);
  }
  assert.ok(text.includes('Hindi'), 'known Hindi tag missing');
  assert.ok(text.includes('Free'), 'known Free tag missing');
  const bookmark = window.document.querySelector('[data-bookmark-id="roadmap:web-development"]');
  assert.ok(bookmark, 'roadmap bookmark button missing');
  bookmark.click();
  assert.ok(window.localStorage.getItem('padhlo_bookmarks').includes('roadmap:web-development'));
  assert.equal(bookmark.getAttribute('aria-pressed'), 'true');
  window.AppEngine.navigateTo(null, 'journey');
  assert.ok(window.document.querySelector('#app').textContent.includes('Saved for Later'));
  assert.ok(window.document.querySelector('#app').textContent.includes('Web Development roadmap'));
  window.AppEngine.navigateTo(null, 'feedback');
  assert.ok(window.document.querySelector('#feedback-form'), 'feedback form missing');
  assert.ok(window.document.querySelector('#feedback-message'));
});
