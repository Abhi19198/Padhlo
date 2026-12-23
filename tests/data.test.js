/**
 * Data tests for Padhlo.
 * Loads the real data.js (the same file the site ships) in a vm sandbox
 * and validates its structure. No DOM or network needed.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'data.js'), 'utf8');

function loadSkills() {
  const sandbox = {};
  vm.createContext(sandbox);
  // Top-level const is a lexical binding, not a global property, so return
  // it as the script's completion value instead of reading sandbox.skillsData.
  return vm.runInContext(src + '\n;skillsData;', sandbox, { filename: 'data.js' });
}

const skills = loadSkills();

test('data.js defines a skills array with 10 entries', () => {
  assert.ok(Array.isArray(skills));
  assert.equal(skills.length, 10);
});

test('every skill has a unique kebab-case id', () => {
  const ids = skills.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length, `duplicate ids: ${ids}`);
  for (const id of ids) assert.match(id, /^[a-z0-9]+(-[a-z0-9]+)*$/);
});

test('every skill has all required content fields, non-empty', () => {
  const required = ['title', 'icon', 'themeColor', 'difficulty', 'expertTip',
    'shortDesc', 'fullDesc', 'upcomingJobs', 'quizKeywords', 'animation',
    'roadmap', 'youtube', 'courses', 'practice', 'projects', 'sampleCode'];
  for (const s of skills) {
    for (const f of required) {
      assert.ok(s[f] !== undefined && s[f] !== null && s[f] !== '',
        `${s.id}: missing/empty ${f}`);
    }
    assert.ok(s.careers.length >= 1, `${s.id}: no careers`);
    assert.ok(s.quizKeywords.length >= 1, `${s.id}: no quiz keywords`);
    assert.ok(s.sampleCode.length >= 1, `${s.id}: no sample code`);
  }
});

test('every skill has exactly 3 roadmap phases with details', () => {
  for (const s of skills) {
    assert.equal(s.roadmap.length, 3, `${s.id}: expected 3 phases`);
    for (const step of s.roadmap) {
      assert.ok(step.step && step.details, `${s.id}: phase missing step/details`);
      assert.ok(Array.isArray(step.resources), `${s.id}: resources not an array`);
    }
  }
});

test('no dead "#" links; every youtube/course link is a real https URL', () => {
  const bad = [];
  for (const s of skills) {
    for (const link of [...s.youtube, ...s.courses]) {
      if (link.link === '#') bad.push(`${s.id}: ${link.name} -> #`);
      assert.ok(/^https:\/\//.test(link.link),
        `${s.id}: ${link.name} is not https: ${link.link}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('theme colours are valid hex and distinct per skill', () => {
  const colours = skills.map((s) => s.themeColor);
  for (const c of colours) assert.match(c, /^#[0-9a-fA-F]{6}$/, `bad colour ${c}`);
  assert.equal(new Set(colours).size, colours.length,
    `theme colours not distinct: ${colours}`);
});

test('practice difficulties use only known labels', () => {
  const allowed = new Set(['Beginner', 'Intermediate', 'Advanced']);
  for (const s of skills) {
    for (const p of s.practice) {
      assert.ok(allowed.has(p.difficulty),
        `${s.id}: unknown difficulty ${p.difficulty}`);
      assert.ok(p.topic, `${s.id}: practice topic empty`);
    }
  }
});

test('sample code lines are non-empty strings', () => {
  for (const s of skills) {
    for (const line of s.sampleCode) {
      assert.equal(typeof line, 'string');
      assert.ok(line.trim().length > 0, `${s.id}: empty sample line`);
    }
  }
});

test('every roadmap step has a stable, globally unique topicId', () => {
  const topicIds = [];
  for (const s of skills) {
    for (const step of s.roadmap) {
      assert.ok(step.topicId, `${s.id}: step missing topicId`);
      assert.match(step.topicId, /^[a-z0-9]+(-[a-z0-9]+)*$/, `bad topicId ${step.topicId}`);
      assert.ok(step.topicId.startsWith(s.id + '-'), `${step.topicId} not namespaced by ${s.id}`);
      topicIds.push(step.topicId);
    }
  }
  assert.equal(topicIds.length, 30);
  assert.equal(new Set(topicIds).size, topicIds.length, `duplicate topicIds: ${topicIds}`);
});

test('difficulty and content-review metadata are explicit, never guessed', () => {
  const allowed = new Set(['Beginner Friendly', 'Moderate', 'Advanced', 'Very Advanced']);
  for (const skill of skills) {
    assert.ok(allowed.has(skill.difficulty), `${skill.id}: unknown difficulty ${skill.difficulty}`);
    assert.ok(
      skill.lastReviewedAt === null || /^\d{4}-\d{2}-\d{2}$/.test(skill.lastReviewedAt),
      `${skill.id}: lastReviewedAt must be null until reviewed, then YYYY-MM-DD`
    );
  }
});

test('resource names and links are unique within each roadmap', () => {
  for (const skill of skills) {
    const resources = [...skill.youtube, ...skill.courses];
    const names = resources.map((r) => r.name.trim().toLowerCase());
    const links = resources.map((r) => r.link.trim().toLowerCase());
    assert.equal(new Set(names).size, names.length, `${skill.id}: duplicate resource name`);
    assert.equal(new Set(links).size, links.length, `${skill.id}: duplicate resource link`);
    for (const resource of resources) {
      assert.ok(resource.name.trim(), `${skill.id}: empty resource name`);
      assert.equal(new URL(resource.link).protocol, 'https:');
    }
  }
});

test('every topic has outcome, estimate, practice task and completion criteria', () => {
  for (const skill of skills) {
    assert.ok(Number.isInteger(skill.estimatedWeeks) && skill.estimatedWeeks > 0, `${skill.id}: estimatedWeeks`);
    assert.ok(Number.isInteger(skill.weeklyHours) && skill.weeklyHours > 0, `${skill.id}: weeklyHours`);
    assert.ok(Array.isArray(skill.prerequisites) && skill.prerequisites.length >= 1, `${skill.id}: prerequisites`);
    assert.ok(skill.prerequisites.every((x) => typeof x === 'string' && x.trim()));
    for (const step of skill.roadmap) {
      assert.ok(step.outcome?.trim().length >= 20, `${step.topicId}: outcome`);
      assert.ok(Number.isInteger(step.estimatedMinutes) && step.estimatedMinutes >= 60, `${step.topicId}: estimatedMinutes`);
      assert.ok(step.practiceTask?.trim().length >= 20, `${step.topicId}: practiceTask`);
      assert.ok(step.completionCriteria?.trim().length >= 20, `${step.topicId}: completionCriteria`);
    }
  }
});

test('resources have stable unique ids and only known metadata values', () => {
  const ids = [];
  const types = new Set(['channel', 'course', 'documentation', 'book', 'platform']);
  for (const skill of skills) {
    for (const resource of [...skill.youtube, ...skill.courses]) {
      assert.match(resource.resourceId, /^[a-z0-9]+(-[a-z0-9]+)*$/);
      assert.ok(resource.resourceId.startsWith(`${skill.id}-`), `${resource.resourceId} not namespaced`);
      assert.ok(types.has(resource.type), `${resource.resourceId}: type ${resource.type}`);
      if ('language' in resource) assert.ok(['en', 'hi'].includes(resource.language));
      if ('cost' in resource) assert.ok(['free', 'paid'].includes(resource.cost));
      ids.push(resource.resourceId);
    }
  }
  assert.equal(ids.length, 41);
  assert.equal(new Set(ids).size, ids.length);
});

test('career guidance avoids unsupported salary and demand claims', () => {
  const text = JSON.stringify(skills).toLowerCase();
  for (const claim of ['salary', 'lpa', 'highest-paying', 'highest paying', 'jobs are growing', 'demand is growing']) {
    assert.ok(!text.includes(claim), `unsupported claim remains: ${claim}`);
  }
});
