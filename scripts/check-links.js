'use strict';

/**
 * Check every YouTube/course URL in data.js.
 *
 * Usage: npm run check:links
 *
 * This makes real network requests, so it is intentionally NOT part of
 * `npm test` or CI. Run it manually during a content review, fix failures,
 * and only then set that roadmap's lastReviewedAt date in data.js.
 * Some sites block automated checks; a failure means "review manually",
 * not automatically "delete the resource".
 */

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadSkills() {
  const code = fs.readFileSync(path.join(__dirname, '..', 'data.js'), 'utf8');
  const sandbox = {};
  vm.createContext(sandbox);
  return vm.runInContext(`${code}\nskillsData;`, sandbox);
}

function collectLinks(skills) {
  const links = [];
  for (const skill of skills) {
    for (const item of [...skill.youtube, ...skill.courses]) {
      links.push({ roadmapId: skill.id, resourceId: item.resourceId, name: item.name, url: item.link });
    }
  }
  return links;
}

async function checkLink(link, fetchImpl = fetch) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const headers = {
      // Some education sites reject HEAD or obvious bot requests even
      // though the page works in a browser. A browser-like UA plus a GET
      // fallback reduces false broken-link reports.
      'user-agent': 'Mozilla/5.0 (compatible; PadhloLinkCheck/1.0)',
      accept: 'text/html,application/xhtml+xml',
    };
    let response = await fetchImpl(link.url, {
      method: 'HEAD', redirect: 'follow', signal: controller.signal, headers,
    });
    if ([403, 404, 405].includes(response.status)) {
      response = await fetchImpl(link.url, {
        method: 'GET', redirect: 'follow', signal: controller.signal, headers,
      });
    }
    return { ...link, ok: response.status < 400, status: response.status };
  } catch (error) {
    return { ...link, ok: false, status: 0, error: error.message };
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  const links = collectLinks(loadSkills());
  const results = [];
  for (const link of links) {
    // Sequential on purpose: be gentle with free/third-party sites.
    results.push(await checkLink(link));
  }
  const failures = results.filter((r) => !r.ok);
  for (const failure of failures) {
    console.log(`FAIL ${failure.status || 'network'} ${failure.roadmapId} — ${failure.name}: ${failure.url}${failure.error ? ` (${failure.error})` : ''}`);
  }
  console.log(`Checked ${results.length} links: ${results.length - failures.length} ok, ${failures.length} need review.`);
  if (failures.length) process.exitCode = 1;
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`Link check failed: ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = { collectLinks, checkLink };
