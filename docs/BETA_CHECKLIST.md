# Padhlo closed-beta checklist

This is the owner-gated path from the local production branch to a small
closed beta. The code is prepared for a free stack, but **Render, Neon and
Brevo have not been signed up for, deployed to, or live-verified yet**.

## Non-negotiable free-only rule

- Do not enter a card.
- Do not start a paid plan or paid trial.
- If Render, Neon, Brevo or any other provider asks for payment details,
  stop that signup and re-check the current free terms/alternatives first.
- Re-check free limits on the provider's official pricing/limits page on the
  day of signup; free tiers change.

## Owner setup gates, in order

### 1. GitHub review and PR base

- [ ] Review the accumulated local diff on `production/core-learning-loop`.
- [ ] Confirm the current GitHub default branch and whether
      `upgrade/fullstack` or `main` is the correct PR base.
- [ ] Owner approves commit/push/PR. Nothing is pushed automatically.
- [ ] Confirm the CI workflow appears in GitHub. If workflow-file push
      permission blocks `.github/workflows/ci.yml`, add it through the
      GitHub web UI or approve the extra permission explicitly.
- [ ] CI passes before merge.

### 2. Neon free PostgreSQL

- [ ] Owner creates/logs into Neon.
- [ ] Confirm the selected plan is free and **no card is required**.
- [ ] Create the beta database/project in the closest suitable region.
- [ ] Record the current free storage/compute limits and scale-to-zero
      behaviour from Neon's official docs.
- [ ] Copy `DATABASE_URL` only into Render's secret/environment settings.
      Never paste it into chat, GitHub, screenshots or issues.

### 3. Brevo free email

- [ ] Owner creates/logs into Brevo.
- [ ] Confirm the selected plan is free and **no card is required**.
- [ ] Record the current daily/monthly sending limit.
- [ ] Verify the sender identity/domain Brevo requires for the chosen setup.
- [ ] Create the API key and enter `BREVO_API_KEY` and `EMAIL_FROM` only in
      Render's secret/environment settings.
- [ ] Understand the deliverability risk: without a verified custom domain,
      verification/reset mail may land in spam or be restricted.

### 4. Render free web service

- [ ] Owner creates/logs into Render.
- [ ] Confirm the selected web service is free and **no card is required**.
- [ ] Connect the approved GitHub repo/branch or use `render.yaml`.
- [ ] Confirm the free service has no persistent disk assumption: production
      data must live in Neon, not SQLite.
- [ ] Enter secrets only in Render:
  - `DATABASE_URL`
  - `BREVO_API_KEY`
  - `EMAIL_FROM`
  - `PADHLO_JWT_SECRET` / session secret required by the app configuration
  - `APP_BASE_URL` set to the real Render HTTPS URL
  - Optional Sentry DSN only if Sentry is also confirmed free/no-card
- [ ] Owner explicitly approves the first deploy.

### 5. First-deploy smoke checks

- [ ] `GET /api/health/live` returns OK.
- [ ] `GET /api/health/ready` returns OK and reports the database ready.
- [ ] Home page loads over HTTPS.
- [ ] A roadmap detail page shows outcome, estimated time, practice task and
      completion criteria for each topic.
- [ ] Resource Free/Paid/Hindi/English tags appear only where metadata is
      known.
- [ ] Guest feedback submission succeeds.
- [ ] Guest bookmark survives refresh and merges after login.
- [ ] Signup, login, logout and profile pages work.
- [ ] No fake progress/metrics are shown.

### 6. Email inbox tests

Use real inboxes the owner controls; do not claim success from API responses
alone.

- [ ] Verification email arrives; check inbox, spam and promotions.
- [ ] Verification link works once and cannot be reused.
- [ ] Password-reset email arrives; check inbox, spam and promotions.
- [ ] Reset link works once, expires as designed, and old sessions are
      revoked after password reset/change.
- [ ] Record Brevo quota used by the test.

### 7. Persistence, cold start and quota

- [ ] Create a test user, complete a topic, save a bookmark and submit
      feedback.
- [ ] Restart/redeploy the Render service.
- [ ] Confirm the same user can log in and progress/bookmarks remain.
- [ ] Let the free service sleep if it does so, then measure the first-load
      cold start honestly.
- [ ] Check Neon storage/compute usage after the smoke test.
- [ ] Check Brevo sending usage after inbox tests.
- [ ] Decide whether cold start/quota are acceptable for a 10–20 student
      beta. If not, pause rather than paying without owner approval.

### 8. Backup, restore and rollback drill

- [ ] Create a PostgreSQL backup using the provided script/process.
- [ ] Restore it into a throwaway database/branch, never over production.
- [ ] Verify users/progress/bookmarks/feedback counts or sample rows.
- [ ] Document where backups are stored and who can access them.
- [ ] Confirm Render rollback/redeploy of the previous version works.
- [ ] Confirm database migrations are backward-compatible enough for the
      rollback plan, or document the exact recovery step.

### 9. Final content/link review

- [ ] Run `npm run check:links` immediately before inviting beta users.
- [ ] Manually open any link the checker flags; bot-blocked is not the same
      as broken, but a human must confirm.
- [ ] Update `lastReviewedAt` only for roadmaps actually re-reviewed.
- [ ] Check feedback inbox/table before launch and clear test reports.

## 10–20 student closed-beta test script

Invite a small group only after every gate above passes. Ask each student to
use their own phone first, because mobile is the real test.

### Student tasks (20–30 minutes)

1. Open Padhlo from the beta link. Note load time and anything confusing.
2. Take the Path Finder quiz without help.
3. Open the recommended roadmap.
4. Read the first topic's outcome, practice task and “Done when” criteria.
5. Save one roadmap and one resource bookmark.
6. Create an account and verify email.
7. Mark one topic complete only after reading its completion criteria.
8. Log out, log back in, and continue from My Journey.
9. Report one real or test broken-link/content issue through Feedback.
10. Answer three questions:
    - “What would you do next on Padhlo?”
    - “What confused you most?”
    - “Would you return tomorrow? Why or why not?”

### What to observe

- Where students hesitate or tap the wrong thing.
- Whether quiz recommendation feels understandable.
- Whether topic completion criteria stop “visited = learned” behaviour.
- Mobile layout, text size, button size and keyboard behaviour.
- Email arrival time and spam placement.
- Cold-start complaints.

## Success metrics for beta

Track counts manually or from privacy-respecting aggregate logs; do not add
paid analytics.

- Invited students vs students who opened the site.
- Quiz starts vs quiz completions.
- Recommended roadmap opens.
- Signups started vs email-verified accounts.
- First topic completions.
- Students who return on a later day and use Continue Learning.
- Bookmark saves.
- Feedback reports by type, especially broken links.
- Critical errors: login failure, lost progress, email not arriving, 5xx.

Suggested beta pass bar:

- At least 70% of invited students complete the quiz.
- At least 50% create and verify an account.
- At least 40% complete one topic honestly.
- No unresolved critical data-loss/login/email issue.
- Every broken-link report is fixed or the resource is removed.

## Known free-tier limitations

- **Render Free:** may sleep after inactivity, causing slow first load; no
  persistent disk should be assumed; free limits can change.
- **Neon Free:** storage/compute quotas and scale-to-zero can affect latency
  and capacity; monitor usage during beta.
- **Brevo Free:** sending limits and sender/domain restrictions apply;
  deliverability without a verified custom domain is uncertain until inbox
  tests pass.
- **No paid fallback by default:** if a free limit blocks beta, stop and get
  explicit owner approval before spending or entering a card.

## Feedback and retention

- Feedback requires no name/email.
- Logged-in feedback is linked to the account and included in data export.
- Account deletion anonymises linked feedback instead of deleting the report
  immediately, so bug/link reports can still be fixed.
- Review feedback regularly. Delete or anonymise resolved reports during
  maintenance, targeting within 90 days after resolution.
