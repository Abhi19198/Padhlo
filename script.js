/**
 * Padhlo. Engine v2.0
 * Pure JS Component-Based Architecture for High Scalability
 */

const AppEngine = {
    state: null, // Initialized as Proxy
    rawState: {
        currentRoute: null,
        particles: [],
        observer: null,
        isBooting: true,
        isLoggedIn: false,
        user: null,
        visited: [], // roadmap ids, from localStorage (guest) or the server
        completedTopics: [], // "roadmapId:topicId" keys — the real progress
        recommendedRoadmapId: null,
        dashboard: null,
        dailyTarget: 3, // Target skills per day
        visitedToday: 0,
        difficultyFilter: 'all',
        bookmarks: [] // roadmap:<id> or resourceId values
    },

    escapeHtml(value) {
        return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
        }[ch]));
    },

    safeHttpsUrl(value, fallback = '#') {
        try {
            const url = new URL(String(value));
            return url.protocol === 'https:' ? url.href : fallback;
        } catch { return fallback; }
    },

    prefersReducedMotion() {
        return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    },

    shouldReduceEffects() {
        return this.prefersReducedMotion()
            || Boolean(window.matchMedia?.('(max-width: 860px)').matches)
            || Boolean(window.matchMedia?.('(pointer: coarse)').matches);
    },

    currentPage() {
        return window.location.pathname.replace(/^\/+|\/+$/g, '');
    },

    routePath(skillId = null, page = null) {
        if (skillId) return `/roadmaps/${encodeURIComponent(skillId)}`;
        if (page) return `/${encodeURIComponent(page)}`;
        return '/';
    },

    updateDocumentMeta(title, description) {
        document.title = title;
        const setMeta = (selector, value) => {
            const el = document.querySelector(selector);
            if (el && value) el.setAttribute('content', value);
        };
        setMeta('meta[name="description"]', description);
        setMeta('meta[property="og:title"]', title);
        setMeta('meta[property="og:description"]', description);
        setMeta('meta[name="twitter:title"]', title);
        setMeta('meta[name="twitter:description"]', description);
    },

    // Only label metadata recorded in data.js. Unknown language/cost stays
    // unlabelled instead of being guessed from a platform name.
    resourceTags(resource) {
        const tags = [];
        const data = typeof resource === 'string' ? { name: resource } : (resource || {});
        if (data.cost === 'free' || /\(Free\)/i.test(data.name || '')) tags.push('Free');
        if (data.cost === 'paid') tags.push('Paid');
        if (data.language === 'hi' || /\(Hindi\)/i.test(data.name || '')) tags.push('Hindi');
        if (data.language === 'en') tags.push('English');
        return tags;
    },

    formatMinutes(minutes) {
        const value = Number(minutes) || 0;
        if (value < 60) return `${value} min`;
        const hours = Math.round((value / 60) * 10) / 10;
        return `about ${hours} hours`;
    },

    readGuestBookmarks() {
        try {
            const value = JSON.parse(localStorage.getItem('padhlo_bookmarks') || '[]');
            return Array.isArray(value) ? value.filter((x) => typeof x === 'string') : [];
        } catch { return []; }
    },

    saveGuestBookmarks() {
        localStorage.setItem('padhlo_bookmarks', JSON.stringify(this.state.bookmarks));
    },

    isBookmarked(bookmarkId) {
        return this.state.bookmarks.includes(bookmarkId);
    },

    bookmarkButton(bookmarkId, label) {
        const saved = this.isBookmarked(bookmarkId);
        return `<button type="button" class="bookmark-btn" data-bookmark-id="${this.escapeHtml(bookmarkId)}"
            aria-pressed="${saved}" aria-label="${saved ? 'Remove bookmark for' : 'Bookmark'} ${this.escapeHtml(label)}">
            ${saved ? '★ Saved' : '☆ Save'}</button>`;
    },

    refreshBookmarkButtons() {
        document.querySelectorAll('[data-bookmark-id]').forEach((button) => {
            const saved = this.isBookmarked(button.dataset.bookmarkId);
            button.setAttribute('aria-pressed', String(saved));
            button.textContent = saved ? '★ Saved' : '☆ Save';
        });
    },

    async toggleBookmark(bookmarkId) {
        const saved = this.isBookmarked(bookmarkId);
        const next = saved
            ? this.state.bookmarks.filter((id) => id !== bookmarkId)
            : [...new Set([...this.state.bookmarks, bookmarkId])];
        this.state.bookmarks = next;
        this.saveGuestBookmarks();
        this.refreshBookmarkButtons();
        if (!this.state.isLoggedIn) return;
        const res = saved
            ? await this.apiRequest(`/api/me/bookmarks/${encodeURIComponent(bookmarkId)}`, { method: 'DELETE', auth: true })
            : await this.apiRequest('/api/me/bookmarks', { method: 'POST', auth: true, body: { resourceId: bookmarkId } });
        if (res?.ok && Array.isArray(res.data.bookmarks)) {
            this.state.bookmarks = res.data.bookmarks.map((b) => b.resourceId);
            this.saveGuestBookmarks();
            this.refreshBookmarkButtons();
        } else {
            this.showNotification('Bookmark saved on this device; account sync failed.', 'info');
        }
    },

    bindBookmarkButtons(root = document) {
        root.querySelectorAll('[data-bookmark-id]').forEach((button) => {
            button.addEventListener('click', () => this.toggleBookmark(button.dataset.bookmarkId));
        });
        root.querySelectorAll('[data-feedback-resource]').forEach((button) => {
            button.addEventListener('click', () => this.renderFeedbackModal({
                type: 'broken_link',
                roadmapId: button.dataset.feedbackRoadmap || null,
                resourceId: button.dataset.feedbackResource || null,
                contextLabel: button.dataset.feedbackLabel || 'this resource',
            }));
        });
    },

    resourceCard(resource, skill, icon, secondary = false) {
        const tags = this.resourceTags(resource)
            .map((tag) => ` <span class="resource-meta">${tag}</span>`).join('');
        return `
            <div class="resource-card-wrap">
                <a href="${this.escapeHtml(this.safeHttpsUrl(resource.link))}" target="_blank" rel="noopener noreferrer"
                    class="resource-card ${secondary ? 'secondary' : ''}"
                    aria-label="${this.escapeHtml(resource.name)} (opens in a new tab)">
                    <span class="icon" aria-hidden="true">${icon}</span>
                    <span>${this.escapeHtml(resource.name)}${tags}</span>
                </a>
                <div class="resource-actions">
                    ${this.bookmarkButton(resource.resourceId, resource.name)}
                    <button type="button" class="report-link-btn"
                        data-feedback-resource="${this.escapeHtml(resource.resourceId)}"
                        data-feedback-roadmap="${this.escapeHtml(skill.id)}"
                        data-feedback-label="${this.escapeHtml(resource.name)}">Report link</button>
                </div>
            </div>`;
    },

    searchRoadmaps(query, difficulty = 'all') {
        const q = String(query || '').trim().toLowerCase();
        return skillsData
            .filter((skill) => difficulty === 'all' || skill.difficulty === difficulty)
            .map((skill) => {
                const fields = [
                    ['Roadmap', skill.title], ['Roadmap', skill.shortDesc],
                    ['Roadmap', skill.fullDesc], ['Difficulty', skill.difficulty],
                    ...skill.roadmap.flatMap((step) => [
                        ['Topic', step.step], ['Topic', step.details],
                        ['Outcome', step.outcome], ['Practice', step.practiceTask],
                        ...(step.resources || []).map((r) => ['Resource', r]),
                    ]),
                    ...skill.youtube.map((r) => ['Channel', r.name]),
                    ...skill.courses.map((r) => ['Course', r.name]),
                    ...skill.practice.map((r) => ['Practice', r.topic]),
                    ...skill.projects.map((r) => ['Project', r]),
                    ...skill.careers.map((r) => ['Career', r]),
                ];
                const hit = q ? fields.find(([, value]) => String(value).toLowerCase().includes(q)) : null;
                return { skill, matchType: hit?.[0] || 'Roadmap', matchText: hit?.[1] || skill.shortDesc, matched: !q || Boolean(hit) };
            })
            .filter((result) => result.matched);
    },

    // Shared modal behaviour: Escape closes, Tab stays inside, focus returns
    // to the element that opened the modal.
    activateModal(modal, closeFn, initialSelector = 'input, button') {
        const previouslyFocused = document.activeElement;
        const close = () => {
            document.removeEventListener('keydown', onKeyDown, true);
            document.body.classList.remove('modal-open');
            closeFn();
            previouslyFocused?.focus?.();
        };
        const onKeyDown = (event) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                close();
                return;
            }
            if (event.key !== 'Tab') return;
            const focusable = [...modal.querySelectorAll(
                'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
            )].filter((el) => el.offsetParent !== null || el === document.activeElement);
            if (!focusable.length) return;
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault(); last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault(); first.focus();
            }
        };
        document.addEventListener('keydown', onKeyDown, true);
        document.body.classList.add('modal-open');
        modal.querySelector('.modal-close')?.addEventListener('click', close);
        modal.addEventListener('click', (event) => { if (event.target === modal) close(); });
        requestAnimationFrame(() => modal.querySelector(initialSelector)?.focus());
        return close;
    },

    topicKey(roadmapId, topicId) { return `${roadmapId}:${topicId}`; },

    isTopicCompleted(roadmapId, topicId) {
        return this.state.completedTopics.includes(this.topicKey(roadmapId, topicId));
    },

    roadmapProgress(skill) {
        const total = skill.roadmap.length;
        const completed = skill.roadmap.filter((step) => this.isTopicCompleted(skill.id, step.topicId)).length;
        return { completed, total, percent: total ? Math.round((completed / total) * 100) : 0 };
    },

    readGuestCompletedTopics() {
        try {
            const v = JSON.parse(localStorage.getItem('padhlo_completed_topics') || '[]');
            return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
        } catch { return []; }
    },

    saveGuestCompletedTopics() {
        localStorage.setItem('padhlo_completed_topics', JSON.stringify(this.state.completedTopics));
    },

    readGuestQuiz() {
        try { return JSON.parse(localStorage.getItem('padhlo_quiz_result') || 'null'); }
        catch { return null; }
    },

    // Initialization
    init() {
        console.log("%c🚀 Padhlo. Engine v3.0 (Complex Mode)", "color: #ff003c; font-weight: bold; font-size: 1.2rem;");
        this.initStateManagement();
        this.cacheDOM();
        this.initComplexSystems();
        this.handleInitialRoute();
    },

    initStateManagement() {
        const handler = {
            set: (target, prop, value) => {
                target[prop] = value;
                if (prop === 'currentRoute') this.onRouteChange();
                if (prop === 'isLoggedIn') this.updateAuthUI();
                return true;
            }
        };
        this.state = new Proxy(this.rawState, handler);
    },

    initComplexSystems() {
        if (!this.shouldReduceEffects()) this.initParticles();
        this.initIntersectionObserver();
        this.injectGlobalStyles();
        this.initSearch();
        this.initNavLinks();
        this.initNavToggle();
        this.trackProgress();
        if (!this.shouldReduceEffects()) this.initDataStream();
        this.bindGlobalEvents();
        this.initConnectionStatus();
        this.initAuth();
        this.initAIMentor();
    },

    initConnectionStatus() {
        const status = document.getElementById('connection-status');
        if (!status) return;
        const update = () => {
            const offline = navigator.onLine === false;
            status.hidden = !offline;
            status.textContent = offline
                ? 'You are offline. Saved progress on this device is still available; account sync will retry when you reconnect.'
                : '';
        };
        window.addEventListener('offline', update);
        window.addEventListener('online', update);
        update();
    },

    cacheDOM() {
        this.app = document.getElementById('app');
        this.body = document.body;
        this.searchInput = document.getElementById('skill-search');
        this.searchResults = document.getElementById('search-results');
        this.authContainer = document.getElementById('auth-container');
    },



    initDataStream() {
        const overlay = document.createElement('div');
        overlay.className = 'data-grid-overlay';
        this.body.appendChild(overlay);
    },

    bindGlobalEvents() {
        window.addEventListener('popstate', () => this.handleRoute());
        // Delegated actions keep CSP script-src free of 'unsafe-inline'.
        document.addEventListener('click', (event) => {
            const button = event.target.closest?.('[data-action]');
            if (!button) return;
            const action = button.dataset.action;
            if (action === 'explore-skills') {
                document.getElementById('skills')?.scrollIntoView({
                    behavior: this.prefersReducedMotion() ? 'auto' : 'smooth',
                });
            } else if (action === 'open-quiz') this.renderQuiz();
            else if (action === 'go-home') this.navigateTo(null);
            else if (action === 'continue-roadmap') this.navigateTo(button.dataset.roadmapId);
            else if (action === 'retry-news') this.renderNewsPage();
        });
        document.addEventListener('error', (event) => {
            const img = event.target;
            if (img?.tagName === 'IMG' && img.dataset.fallbackSrc
                && img.src !== img.dataset.fallbackSrc) {
                img.src = img.dataset.fallbackSrc;
            }
        }, true);
        if (!this.shouldReduceEffects()) {
            const scanline = document.createElement('div');
            scanline.className = 'scanline';
            scanline.setAttribute('aria-hidden', 'true');
            this.body.appendChild(scanline);
        }
    },

    onRouteChange() {
        this.app.classList.remove('page-transition');
        requestAnimationFrame(() => {
            this.app.classList.add('page-transition');
        });
    },

    // --- ROUTING SYSTEM ---
    handleInitialRoute() {
        this.handleRoute();
    },

    // --- THEME SYSTEM ---
    setDynamicTheme(color) {
        const root = document.documentElement;
        const defaultColor = '#ff003c';
        const targetColor = color || defaultColor;
        
        root.style.setProperty('--primary', targetColor);
        root.style.setProperty('--primary-glow', `${targetColor}66`); // 40% opacity
        
        // Dynamic Glow matching
        this.body.style.textShadow = `0 0 20px ${targetColor}33`;
    },

    handleRoute() {
        const params = new URLSearchParams(window.location.search);
        const legacySkill = params.get('skill');
        const legacyPage = params.get('page');
        const path = window.location.pathname.replace(/\/+$/, '') || '/';

        // Legacy query URLs keep working, then upgrade to clean shareable URLs.
        if (legacySkill || legacyPage) {
            const clean = this.routePath(legacySkill, legacyPage);
            const token = params.get('token');
            const suffix = token && ['reset-password', 'verify-email'].includes(legacyPage)
                ? `?token=${encodeURIComponent(token)}` : '';
            window.history.replaceState({}, '', `${clean}${suffix}`);
            return this.handleRoute();
        }

        const roadmapMatch = /^\/roadmaps\/([^/]+)$/.exec(path);
        if (roadmapMatch) {
            const skill = skillsData.find((s) => s.id === decodeURIComponent(roadmapMatch[1]));
            if (skill) {
                window.dispatchEvent(new CustomEvent('skillVisited', { detail: skill }));
                this.setDynamicTheme(skill.themeColor);
                this.updateDocumentMeta(
                    `${skill.title} Roadmap — Padhlo`,
                    `${skill.shortDesc} Follow the step-by-step ${skill.title} roadmap and track your progress.`
                );
                this.renderSkillDetail(skill);
                return;
            }
        }

        const page = path.slice(1);
        const pages = ['journey', 'news', 'profile', 'settings', 'privacy', 'terms',
            'forgot-password', 'reset-password', 'verify-email', 'path-finder', 'feedback'];
        if (pages.includes(page)) {
            this.setDynamicTheme(null);
            const titles = {
                journey: 'My Journey — Padhlo', news: 'Tech Pulse — Padhlo',
                profile: 'Profile — Padhlo', settings: 'Settings — Padhlo',
                privacy: 'Privacy Policy — Padhlo', terms: 'Terms of Use — Padhlo',
                'forgot-password': 'Forgot Password — Padhlo',
                'reset-password': 'Reset Password — Padhlo',
                'verify-email': 'Verify Email — Padhlo',
                'path-finder': 'Path Finder — Padhlo', feedback: 'Feedback — Padhlo',
            };
            this.updateDocumentMeta(titles[page], 'Padhlo coding career roadmaps and learning progress for students.');
            if (page === 'journey') this.renderJourneyPage();
            else if (page === 'news') this.renderNewsPage();
            else if (page === 'profile' || page === 'settings') this.renderProfilePage();
            else if (page === 'privacy') this.renderLegalPage('privacy');
            else if (page === 'terms') this.renderLegalPage('terms');
            else if (page === 'forgot-password') this.renderForgotPasswordPage();
            else if (page === 'reset-password') this.renderResetPasswordPage();
            else if (page === 'verify-email') this.renderVerifyEmailPage();
            else if (page === 'path-finder') { this.renderHome(); this.renderQuiz(); }
            else if (page === 'feedback') this.renderFeedbackPage();
            return;
        }

        this.setDynamicTheme(null);
        this.updateDocumentMeta(
            'Padhlo — Coding Career Roadmaps for Students',
            'Choose a coding career path, follow a step-by-step roadmap, and track your learning progress with Padhlo.'
        );
        this.renderHome();
    },

    navigateTo(skillId, page = null) {
        const url = this.routePath(skillId, page);
        window.history.pushState({ skillId, page }, '', url);
        this.state.currentRoute = url;
        this.handleRoute();
        window.scrollTo({ top: 0, behavior: this.prefersReducedMotion() ? 'auto' : 'smooth' });
    },

    // --- COMPONENTS ---
    components: {
        laptopMockup(sampleCode) {
            const codeLines = [...sampleCode, ...sampleCode] // Loop buffer
                .map(line => `<div class="code-line">${line}</div>`)
                .join('');

            return `
                <div class="hero-left detail-laptop" aria-hidden="true">
                    <div class="laptop-mockup" style="transform: rotateY(-15deg) rotateX(10deg);">
                        <div class="laptop-screen">
                            <div class="terminal-header">
                                <div class="terminal-dot red"></div>
                                <div class="terminal-dot yellow"></div>
                                <div class="terminal-dot green"></div>
                            </div>
                            <div class="code-editor">${codeLines}</div>
                        </div>
                        <div class="laptop-base"></div>
                    </div>
                </div>
            `;
        },

        skillAnimation(skill) {
            const style = skill.animation || 'animation: float 8s ease-in-out infinite;';
            return `<div aria-hidden="true" class="skill-bg-animation" style="font-size: 30rem; animation: ${style}; color: ${skill.themeColor}; opacity: 0.06; filter: blur(15px);">${skill.icon}</div>`;
        }
    },

    // --- RENDERERS ---
    renderHome() {
        this.app.innerHTML = `
            <div class="hero">
                <div class="container hero-container">
                    <div class="hero-left" aria-hidden="true">
                        <div class="laptop-mockup" style="transform: rotateY(15deg) rotateX(10deg);">
                            <div class="laptop-screen">
                                <div class="terminal-header">
                                    <div class="terminal-dot red"></div><div class="terminal-dot yellow"></div><div class="terminal-dot green"></div>
                                </div>
                                <div class="code-editor">
                                    <div class="code-line"><span>const</span> project = "Padhlo";</div>
                                    <div class="code-line"><span>function</span> build() { return "Growth"; }</div>
                                    <div class="code-line">console.log("Future Ready...");</div>
                                    <!-- Loop Buffer -->
                                    <div class="code-line"><span>const</span> project = "Padhlo";</div>
                                    <div class="code-line"><span>function</span> build() { return "Growth"; }</div>
                                </div>
                            </div>
                            <div class="laptop-base"></div>
                        </div>
                    </div>
                    <div class="hero-content">
                        <h1 class="text-gradient glitch-hover">Confused? Coding Roadmap is Here.</h1>
                        <p>From Beginner to Pro – Step by Step Career Guide for Computer Science Students.</p>
                        <div class="hero-cta">
                            <button type="button" class="btn btn-primary" data-action="explore-skills">Explore Skills</button>
                            <button type="button" class="btn btn-secondary" data-action="open-quiz">Find Career Path</button>
                        </div>
                    </div>
                </div>
                <div class="hero-visuals" aria-hidden="true">
                    <div class="floating-icon icon-1 glitch-hover">💻</div>
                    <div class="floating-icon icon-2 glitch-hover">🚀</div>
                    <div class="floating-icon icon-3 glitch-hover">🧠</div>
                </div>
            </div>

            <div id="skills" class="skills-section">
                <div class="container">
                    <div class="section-header">
                        <h2>Explore <span class="text-gradient">Tech Skills</span></h2>
                        <p>Choose a path and start learning step by step.</p>
                    </div>
                    <div class="roadmap-toolbar">
                        <label for="difficulty-filter">Difficulty</label>
                        <select id="difficulty-filter">
                            <option value="all">All levels</option>
                            ${[...new Set(skillsData.map((skill) => skill.difficulty))].map((difficulty) => `
                                <option value="${this.escapeHtml(difficulty)}" ${this.state.difficultyFilter === difficulty ? 'selected' : ''}>${this.escapeHtml(difficulty)}</option>`).join('')}
                        </select>
                        <p id="roadmap-count" role="status"></p>
                    </div>
                    <div class="skills-grid" id="skills-grid"></div>
                    <div id="skills-empty" class="empty-state" hidden>
                        <h3>No roadmaps at this level yet</h3>
                        <p>Try another difficulty level.</p>
                    </div>
                </div>
            </div>
        `;

        this.postRender();
    },

    renderSkillDetail(skill) {
        const badgeClass = `badge-${skill.difficulty.toLowerCase().split(' ')[0]}`;
        
        this.app.innerHTML = `
            <div class="container detail-page">
                <button class="btn btn-secondary" id="back-btn" type="button">← Back to Home</button>
                
                <div class="hero detail-hero">
                    ${this.components.skillAnimation(skill)}
                    <div class="container hero-container detail-hero-container">
                        <div class="hero-content detail-hero-content">
                            <span class="badge ${badgeClass}">${skill.difficulty}</span>
                            <div class="skill-icon detail-skill-icon" aria-hidden="true" style="filter: drop-shadow(0 0 15px ${skill.themeColor});">${skill.icon}</div>
                            <h1 class="text-gradient detail-title">${this.escapeHtml(skill.title)}</h1>
                            <p class="detail-description">${this.escapeHtml(skill.fullDesc)}</p>
                            ${skill.lastReviewedAt ? `<p class="content-reviewed">Content and links last reviewed: ${this.escapeHtml(skill.lastReviewedAt)}. Please report anything outdated.</p>` : '<p class="content-reviewed">Content review pending — report outdated links from the roadmap resources.</p>'}
                            <div class="roadmap-estimate" aria-label="Roadmap time estimate">
                                <strong>Estimated time:</strong> about ${skill.estimatedWeeks} weeks at ${skill.weeklyHours} hours/week.
                                <span>Guidance only — your pace can be faster or slower.</span>
                            </div>
                            <div class="roadmap-prereqs">
                                <strong>Before you start:</strong>
                                <ul>${(skill.prerequisites || []).map((item) => `<li>${this.escapeHtml(item)}</li>`).join('')}</ul>
                            </div>
                            <div class="detail-actions">
                                ${this.bookmarkButton(`roadmap:${skill.id}`, `${skill.title} roadmap`)}
                                <button type="button" class="btn btn-secondary" id="roadmap-feedback">Report a problem</button>
                            </div>
                            
                            <div class="expert-tip-card" style="margin-top: 30px; background: rgba(255,0,60,0.05); border: 1px solid rgba(255,0,60,0.2);">
                                <p><strong>Expert Tip:</strong> ${this.escapeHtml(skill.expertTip)}</p>
                            </div>
                        </div>
                        <div class="detail-laptop-wrap">
                            ${this.components.laptopMockup(skill.sampleCode)}
                        </div>
                    </div>
                </div>

                <div class="roadmap-container">
                    <div class="roadmap-heading">
                        <h2 class="hud-title">Your Learning Roadmap</h2>
                        <div class="scanning-bar roadmap-scanning" aria-hidden="true"></div>
                    </div>
                    
                    <div class="roadmap-progress-summary">
                        <div class="roadmap-progress-head">
                            <strong>Your progress</strong>
                            <span id="roadmap-progress-text">${this.roadmapProgress(skill).completed} of ${this.roadmapProgress(skill).total} topics complete (${this.roadmapProgress(skill).percent}%)</span>
                        </div>
                        <div class="progress-track" role="progressbar" aria-label="Roadmap progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${this.roadmapProgress(skill).percent}" id="roadmap-progress-bar-wrap">
                            <div class="progress-fill" id="roadmap-progress-fill" style="width: ${this.roadmapProgress(skill).percent}%"></div>
                        </div>
                        <p class="progress-hint">${this.state.isLoggedIn ? 'Progress is saved to your account.' : 'Progress is saved on this device. Log in to sync it.'}</p>
                    </div>
                    <div class="roadmap-grid">
                        ${skill.roadmap.map((step, index) => `
                            <div class="roadmap-step reveal ${this.isTopicCompleted(skill.id, step.topicId) ? 'topic-done' : ''}" style="--order: ${index}">
                                <div class="step-marker" aria-hidden="true">${index + 1}</div>
                                <div class="step-content shimmer-effect">
                                    <label class="topic-check">
                                        <input type="checkbox" class="topic-checkbox" data-roadmap-id="${skill.id}" data-topic-id="${step.topicId}" ${this.isTopicCompleted(skill.id, step.topicId) ? 'checked' : ''} aria-label="Mark ${this.escapeHtml(step.step)} complete">
                                        <span>Mark complete</span>
                                    </label>
                                    <h3>${this.escapeHtml(step.step)}</h3>
                                    <p>${this.escapeHtml(step.details)}</p>
                                    <div class="topic-guidance">
                                        <p><strong>Outcome:</strong> ${this.escapeHtml(step.outcome)}</p>
                                        <p><strong>Estimated time:</strong> ${this.formatMinutes(step.estimatedMinutes)} <span>(guidance, not a deadline)</span></p>
                                        <p><strong>Practice task:</strong> ${this.escapeHtml(step.practiceTask)}</p>
                                        <p><strong>Done when:</strong> ${this.escapeHtml(step.completionCriteria)}</p>
                                    </div>
                                    ${step.resources?.length ? `
                                        <div class="step-resources">
                                            ${step.resources.map(res => `
                                                <span class="resource-tag">${this.escapeHtml(res)}${this.resourceTags(res).map((tag) => ` <span class="resource-meta">${tag}</span>`).join('')}</span>
                                            `).join('')}
                                        </div>
                                    ` : ''}
                                </div>
                            </div>
                        `).join('')}
                    </div>
                </div>

                <section class="career-outlook" aria-labelledby="career-heading">
                    <h2 id="career-heading">Career Paths &amp; Future Trends</h2>
                    <div class="detail-card-grid">
                        <div class="skill-card static-card">
                            <h3>Career Roles</h3>
                            <ul class="plain-list">
                                ${skill.careers.map(role => `<li>${this.escapeHtml(role)}</li>`).join('')}
                            </ul>
                        </div>
                        <div class="skill-card static-card">
                            <h3>Job Outlook &amp; Trends</h3>
                            <p>${this.escapeHtml(skill.upcomingJobs)}</p>
                            <p class="content-reviewed">General guidance only; verify current openings and requirements with employers.</p>
                        </div>
                    </div>
                </section>

                <div class="grid-2 detail-resource-grid">
                    <div>
                        <h3>Recommended Channels</h3>
                        <div class="resource-grid">
                            ${skill.youtube.map((ch) => this.resourceCard(ch, skill, '▶')).join('')}
                        </div>
                    </div>
                    <div>
                        <h3>Recommended Courses</h3>
                        <div class="resource-grid">
                            ${skill.courses.map((c) => this.resourceCard(c, skill, '🎓', true)).join('')}
                        </div>
                    </div>
                </div>

                <section class="practice-section" aria-labelledby="practice-heading">
                    <h3 id="practice-heading">Practice &amp; Projects</h3>
                    <div class="detail-card-grid practice-grid">
                        <div class="skill-card static-card">
                            <h4>Practice Topics</h4>
                            <ul class="detail-list">
                                ${skill.practice.map(p => `<li>${this.escapeHtml(p.topic)} (${this.escapeHtml(p.difficulty)})</li>`).join('')}
                            </ul>
                        </div>
                        <div class="skill-card static-card">
                            <h4>Project Ideas</h4>
                            <ul class="detail-list">
                                ${skill.projects.map(p => `<li>${this.escapeHtml(p)}</li>`).join('')}
                            </ul>
                        </div>
                    </div>
                </section>
            </div>
        `;

        document.getElementById('back-btn').addEventListener('click', () => this.navigateTo(null));
        document.querySelectorAll('.topic-checkbox').forEach((box) => {
            box.addEventListener('change', () => {
                this.toggleTopic(box.dataset.roadmapId, box.dataset.topicId, box.checked, skill);
            });
        });
        this.bindBookmarkButtons(this.app);
        document.getElementById('roadmap-feedback')?.addEventListener('click', () => {
            this.renderFeedbackModal({ type: 'content', roadmapId: skill.id, contextLabel: `${skill.title} roadmap` });
        });
        
        // Trigger roadmap entrance animation
        setTimeout(() => {
            document.querySelectorAll('.roadmap-step').forEach(el => {
                el.style.opacity = '1';
                el.style.transform = 'translateX(0)';
            });
        }, 50);
    },

    // --- SYSTEMS ---
    renderSkillCards() {
        const grid = document.getElementById('skills-grid');
        if (!grid) return;
        const results = this.searchRoadmaps('', this.state.difficultyFilter);
        grid.innerHTML = results.map(({ skill }, index) => {
            const progress = this.roadmapProgress(skill);
            return `
                <a class="skill-card reveal shimmer-effect" data-id="${skill.id}"
                    data-difficulty="${this.escapeHtml(skill.difficulty)}"
                    href="${this.routePath(skill.id)}" style="--order: ${index}"
                    aria-label="Open ${this.escapeHtml(skill.title)} roadmap, ${this.escapeHtml(skill.difficulty)}">
                    <span class="skill-icon" aria-hidden="true">${skill.icon}</span>
                    <h3>${this.escapeHtml(skill.title)}</h3>
                    <p>${this.escapeHtml(skill.shortDesc)}</p>
                    <span class="skill-card-meta">${this.escapeHtml(skill.difficulty)} · ${progress.completed}/${progress.total} topics complete</span>
                </a>`;
        }).join('');
        const count = document.getElementById('roadmap-count');
        if (count) count.textContent = `${results.length} roadmap${results.length === 1 ? '' : 's'} shown`;
        const empty = document.getElementById('skills-empty');
        if (empty) empty.hidden = results.length !== 0;
        grid.querySelectorAll('.skill-card[data-id]').forEach((card) => {
            card.addEventListener('click', (event) => {
                event.preventDefault();
                this.navigateTo(card.dataset.id);
            });
        });
        this.observeElements();
    },

    postRender() {
        const filter = document.getElementById('difficulty-filter');
        if (filter) {
            filter.addEventListener('change', () => {
                this.state.difficultyFilter = filter.value;
                this.renderSkillCards();
            });
            this.renderSkillCards();
            return;
        }
        this.observeElements();
    },

    initParticles() {
        const pContainer = document.createElement('div');
        pContainer.className = 'particles';
        pContainer.setAttribute('aria-hidden', 'true');
        this.body.appendChild(pContainer);

        for (let i = 0; i < 30; i++) {
            const p = document.createElement('div');
            p.className = 'particle';
            p.style.cssText = `
                left: ${Math.random() * 100}vw;
                animation-duration: ${Math.random() * 8 + 4}s;
                opacity: ${Math.random() * 0.4};
                transform: scale(${Math.random() * 1.5});
            `;
            pContainer.appendChild(p);
        }
    },

    initIntersectionObserver() {
        this.state.observer = new IntersectionObserver((entries) => {
            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    entry.target.classList.add('active');
                }
            });
        }, { threshold: 0.1, rootMargin: '0px 0px -50px 0px' });
    },

    observeElements() {
        const elements = document.querySelectorAll('.reveal');
        if (this.shouldReduceEffects() || !this.state.observer) {
            elements.forEach((el) => el.classList.add('active'));
        } else {
            elements.forEach((el) => this.state.observer.observe(el));
        }
        this.initTiltEffect();
    },

    initTiltEffect() {
        if (this.shouldReduceEffects()) return;
        document.querySelectorAll('.skill-card, .news-card, .journey-card').forEach(card => {
            card.addEventListener('mousemove', (e) => {
                const rect = card.getBoundingClientRect();
                const x = e.clientX - rect.left;
                const y = e.clientY - rect.top;
                
                const centerX = rect.width / 2;
                const centerY = rect.height / 2;
                
                const rotateX = (y - centerY) / 10;
                const rotateY = (centerX - x) / 10;
                
                card.style.transform = `perspective(1000px) scale(1.02) rotateX(${rotateX}deg) rotateY(${rotateY}deg)`;
            });
            
            card.addEventListener('mouseleave', () => {
                card.style.transform = `perspective(1000px) scale(1) rotateX(0deg) rotateY(0deg)`;
            });
        });
    },

    // --- SEARCH SYSTEM ---
    initSearch() {
        if (!this.searchInput || !this.searchResults) return;
        let activeIndex = -1;

        const close = () => {
            this.searchResults.style.display = 'none';
            this.searchInput.setAttribute('aria-expanded', 'false');
            this.searchInput.removeAttribute('aria-activedescendant');
            activeIndex = -1;
        };
        const items = () => [...this.searchResults.querySelectorAll('.search-item[data-id]')];
        const setActive = (index) => {
            const options = items();
            if (!options.length) return;
            activeIndex = (index + options.length) % options.length;
            options.forEach((option, i) => {
                option.classList.toggle('active', i === activeIndex);
                option.setAttribute('aria-selected', String(i === activeIndex));
            });
            this.searchInput.setAttribute('aria-activedescendant', options[activeIndex].id);
            options[activeIndex].scrollIntoView({ block: 'nearest' });
        };

        this.searchInput.addEventListener('input', (e) => {
            const query = e.target.value.trim();
            activeIndex = -1;
            if (!query) { close(); return; }
            this.renderSearchResults(this.searchRoadmaps(query, this.state.difficultyFilter));
            this.searchInput.setAttribute('aria-expanded', 'true');
        });
        this.searchInput.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') { close(); return; }
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                setActive(activeIndex + (event.key === 'ArrowDown' ? 1 : -1));
            } else if (event.key === 'Enter' && activeIndex >= 0) {
                event.preventDefault();
                items()[activeIndex]?.click();
            }
        });
        document.addEventListener('click', (e) => {
            if (!this.searchInput.contains(e.target) && !this.searchResults.contains(e.target)) close();
        });
        this.closeSearchResults = close;
    },

    renderSearchResults(results) {
        if (!results.length) {
            this.searchResults.innerHTML = '<div class="search-item search-empty" role="option" aria-selected="false">No roadmaps, topics or resources found. Try another keyword.</div>';
        } else {
            this.searchResults.innerHTML = results.slice(0, 10).map(({ skill, matchType, matchText }, index) => `
                <button type="button" class="search-item" id="search-option-${index}" role="option"
                    aria-selected="false" data-id="${skill.id}">
                    <span class="icon" aria-hidden="true">${skill.icon}</span>
                    <span class="search-item-text">
                        <span class="search-item-title">${this.escapeHtml(skill.title)}</span>
                        <span class="search-item-meta">${this.escapeHtml(matchType)}: ${this.escapeHtml(matchText)} · ${this.escapeHtml(skill.difficulty)}</span>
                    </span>
                </button>
            `).join('');
        }
        this.searchResults.style.display = 'block';
        this.searchResults.querySelectorAll('.search-item[data-id]').forEach((item) => {
            item.addEventListener('click', () => {
                this.navigateTo(item.dataset.id);
                this.searchInput.value = '';
                this.closeSearchResults?.();
            });
        });
    },

    initNavToggle() {
        const toggle = document.getElementById('nav-toggle');
        const links = document.getElementById('nav-links');
        if (!toggle || !links) return;
        toggle.addEventListener('click', () => {
            const open = links.classList.toggle('open');
            toggle.setAttribute('aria-expanded', String(open));
            toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
        });
        links.addEventListener('click', (e) => {
            if (e.target.closest('a, button')) {
                links.classList.remove('open');
                toggle.setAttribute('aria-expanded', 'false');
                toggle.setAttribute('aria-label', 'Open menu');
            }
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && links.classList.contains('open')) {
                links.classList.remove('open');
                toggle.setAttribute('aria-expanded', 'false');
                toggle.setAttribute('aria-label', 'Open menu');
                toggle.focus();
            }
        });
    },

    // --- NAV LINK SYSTEMS ---
    initNavLinks() {
        document.getElementById('nav-quiz').addEventListener('click', (e) => {
            e.preventDefault();
            this.renderQuiz();
        });

        document.getElementById('nav-progress').addEventListener('click', (e) => {
            e.preventDefault();
            this.navigateTo(null, 'journey');
        });

        document.getElementById('nav-news').addEventListener('click', (e) => {
            e.preventDefault();
            this.navigateTo(null, 'news');
        });

        document.getElementById('btn-login-trigger')?.addEventListener('click', () => {
            this.renderAuthModal('login');
        });
    },

    // --- AUTH SYSTEM (server-backed) ---
    // The browser session lives in an HttpOnly cookie set by the server.
    // Frontend JavaScript never reads or stores the session token. The
    // separate CSRF cookie is readable by design and is sent back as a
    // header on state-changing requests (double-submit check).

    readCsrfToken() {
        const match = document.cookie.match(/(?:^|;\s*)padhlo_csrf=([^;]*)/);
        return match ? decodeURIComponent(match[1]) : '';
    },

    async apiRequest(path, { method = 'GET', body = null, auth = false } = {}) {
        if (typeof fetch !== 'function') return null; // jsdom / no network
        const headers = { 'Content-Type': 'application/json' };
        if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
            const csrf = this.readCsrfToken();
            if (csrf) headers['X-CSRF-Token'] = csrf;
        }
        try {
            const res = await fetch(path, {
                method,
                headers,
                credentials: 'same-origin',
                body: body ? JSON.stringify(body) : undefined,
            });
            const data = await res.json().catch(() => ({}));
            return { ok: res.ok, status: res.status, data };
        } catch {
            return null; // server down — caller falls back to guest mode
        }
    },

    async initAuth() {
        // One-time cleanup of legacy browser credential stores. The session
        // itself is now an HttpOnly cookie that JavaScript cannot read.
        localStorage.removeItem('padhlo_users');
        localStorage.removeItem('padhlo_token');
        localStorage.removeItem('padhlo_user');

        // Guest progress is always available, even without a server.
        this.state.visited = this.readGuestVisited();
        this.state.completedTopics = this.readGuestCompletedTopics();
        this.state.bookmarks = this.readGuestBookmarks();
        const guestQuiz = this.readGuestQuiz();
        if (guestQuiz?.recommendedRoadmapId) {
            this.state.recommendedRoadmapId = guestQuiz.recommendedRoadmapId;
        }

        const me = await this.apiRequest('/api/auth/me', { auth: true });
        if (!me || !me.ok) return;
        this.state.user = me.data.user;
        this.state.isLoggedIn = true;
        await this.loadServerJourney();
        await this.mergeGuestProgress();
        await this.loadDashboard();
        this.refreshJourneyPage();
        const page = this.currentPage();
        if (page === 'profile' || page === 'settings') this.renderProfilePage();
    },

    readGuestVisited() {
        try {
            const visited = JSON.parse(localStorage.getItem('padhlo_visited') || '[]');
            return Array.isArray(visited) ? visited : [];
        } catch {
            return [];
        }
    },

    async toggleTopic(roadmapId, topicId, completed, skill) {
        const key = this.topicKey(roadmapId, topicId);
        const set = new Set(this.state.completedTopics);
        if (completed) set.add(key); else set.delete(key);
        this.state.completedTopics = [...set];
        this.saveGuestCompletedTopics();
        // Update progress UI in place.
        if (skill) {
            const prog = this.roadmapProgress(skill);
            const text = document.getElementById('roadmap-progress-text');
            const fill = document.getElementById('roadmap-progress-fill');
            const wrap = document.getElementById('roadmap-progress-bar-wrap');
            if (text) text.textContent = `${prog.completed} of ${prog.total} topics complete (${prog.percent}%)`;
            if (fill) fill.style.width = `${prog.percent}%`;
            if (wrap) wrap.setAttribute('aria-valuenow', String(prog.percent));
        }
        document.querySelectorAll('.topic-checkbox').forEach((box) => {
            box.closest('.roadmap-step')?.classList.toggle('topic-done', box.checked);
        });
        if (this.state.isLoggedIn) {
            const res = await this.apiRequest(
                `/api/me/roadmaps/${encodeURIComponent(roadmapId)}/topics/${encodeURIComponent(topicId)}`,
                { method: 'PUT', auth: true, body: { status: completed ? 'completed' : 'not_started' } });
            if (res?.ok && res.data.dashboard) {
                this.state.dashboard = res.data.dashboard;
                this.state.completedTopics = res.data.dashboard.completedTopicKeys || this.state.completedTopics;
                this.saveGuestCompletedTopics();
            } else {
                this.showNotification('Could not sync progress to the server. It is saved on this device.', 'info');
            }
        }
    },

    async loadDashboard() {
        if (!this.state.isLoggedIn) return;
        const res = await this.apiRequest('/api/dashboard', { auth: true });
        if (res?.ok && res.data.dashboard) {
            this.state.dashboard = res.data.dashboard;
            this.state.recommendedRoadmapId = res.data.dashboard.recommendedRoadmapId;
            const merged = [...new Set([
                ...this.state.completedTopics,
                ...(res.data.dashboard.completedTopicKeys || []),
            ])];
            this.state.completedTopics = merged;
            this.saveGuestCompletedTopics();
            if (Array.isArray(res.data.dashboard.bookmarks)) {
                this.state.bookmarks = [...new Set([
                    ...this.state.bookmarks,
                    ...res.data.dashboard.bookmarks.map((b) => b.resourceId),
                ])];
                this.saveGuestBookmarks();
            }
        }
    },

    async mergeGuestProgress() {
        if (!this.state.isLoggedIn) return;
        const completedTopics = this.state.completedTopics
            .map((key) => {
                const [roadmapId, topicId] = key.split(':');
                return roadmapId && topicId ? { roadmapId, topicId } : null;
            })
            .filter(Boolean);
        const quiz = this.readGuestQuiz();
        const res = await this.apiRequest('/api/me/progress/merge', {
            method: 'POST', auth: true,
            body: { visited: this.state.visited, completedTopics, quiz, bookmarks: this.state.bookmarks },
        });
        if (res?.ok) {
            if (Array.isArray(res.data.visited)) {
                this.state.visited = res.data.visited;
                localStorage.setItem('padhlo_visited', JSON.stringify(res.data.visited));
            }
            if (res.data.dashboard) {
                this.state.dashboard = res.data.dashboard;
                this.state.recommendedRoadmapId = res.data.dashboard.recommendedRoadmapId;
                this.state.completedTopics = res.data.dashboard.completedTopicKeys || this.state.completedTopics;
                this.saveGuestCompletedTopics();
            }
            if (Array.isArray(res.data.bookmarks)) {
                this.state.bookmarks = res.data.bookmarks.map((b) => b.resourceId);
                this.saveGuestBookmarks();
            }
            if (quiz) localStorage.removeItem('padhlo_quiz_result');
        }
    },

    async loadServerJourney() {
        const res = await this.apiRequest('/api/journey', { auth: true });
        if (!res || !res.ok) return;
        // Union: keep anything the guest explored before logging in.
        const merged = [...new Set([...this.state.visited, ...res.data.visited])];
        this.state.visited = merged;
        localStorage.setItem('padhlo_visited', JSON.stringify(merged));
        if (merged.length !== res.data.visited.length) {
            await this.apiRequest('/api/journey', { method: 'POST', auth: true, body: { visited: merged } });
        }
        this.refreshJourneyPage();
    },

    refreshJourneyPage() {
        const page = this.currentPage();
        if (page === 'journey') this.renderJourneyPage();
    },

    // Fire-and-forget sync of journey progress to the server (logged in only).
    syncJourneyToServer() {
        if (!this.state.isLoggedIn) return;
        this.apiRequest('/api/journey', { method: 'POST', auth: true, body: { visited: this.state.visited } });
    },

    updateAuthUI() {
        if (!this.authContainer) return;

        if (this.state.isLoggedIn && this.state.user) {
            const initial = this.escapeHtml(this.state.user.name.charAt(0).toUpperCase());
            this.authContainer.innerHTML = `
                <button class="user-badge" id="btn-profile" type="button" aria-label="Open profile">
                    <span class="avatar">${initial}</span>
                    <span style="font-size: 0.9rem; font-weight: 600;">${this.escapeHtml(this.state.user.name)}</span>
                </button>
                <button class="logout-btn" id="btn-logout" type="button">Logout</button>
            `;
            document.getElementById('btn-profile')?.addEventListener('click', () => {
                this.navigateTo(null, 'profile');
            });
            document.getElementById('btn-logout')?.addEventListener('click', () => this.logout());
        } else {
            this.authContainer.innerHTML = `
                <button class="btn btn-secondary btn-sm" id="btn-login-trigger">Login</button>
            `;
            document.getElementById('btn-login-trigger')?.addEventListener('click', () => {
                this.renderAuthModal('login');
            });
        }
    },

    async logout() {
        await this.apiRequest('/api/auth/logout', { method: 'POST', auth: true });
        localStorage.removeItem('padhlo_token');
        localStorage.removeItem('padhlo_user');
        this.state.user = null;
        this.state.isLoggedIn = false;
        this.state.dashboard = null;
        this.navigateTo(null); // Back to home
    },

    passwordField(id, label, autocomplete) {
        return `
            <div class="form-group">
                <label class="auth-label" for="${id}">${label}</label>
                <div class="password-field">
                    <input type="password" id="${id}" required minlength="8"
                        autocomplete="${autocomplete}" placeholder="At least 8 characters">
                    <button type="button" class="password-toggle" data-target="${id}"
                        aria-label="Show ${label.toLowerCase()}">Show</button>
                </div>
            </div>`;
    },

    bindPasswordToggles(root = document) {
        root.querySelectorAll('.password-toggle').forEach((button) => {
            button.addEventListener('click', () => {
                const input = document.getElementById(button.dataset.target);
                if (!input) return;
                const show = input.type === 'password';
                input.type = show ? 'text' : 'password';
                button.textContent = show ? 'Hide' : 'Show';
                button.setAttribute('aria-label', `${show ? 'Hide' : 'Show'} password`);
            });
        });
    },

    setFormStatus(form, message, type = 'error') {
        const status = form?.querySelector('.form-status');
        if (!status) return;
        status.textContent = message || '';
        status.className = `form-status ${type}`;
        status.style.display = message ? 'block' : 'none';
    },

    setFormLoading(form, loading, loadingText = 'Please wait…') {
        const button = form?.querySelector('button[type="submit"]');
        if (!button) return;
        if (loading) {
            button.dataset.originalText = button.textContent;
            button.textContent = loadingText;
            button.disabled = true;
        } else {
            button.textContent = button.dataset.originalText || button.textContent;
            button.disabled = false;
        }
    },

    renderAuthModal(mode = 'login') {
        document.querySelector('.modal-overlay')?.remove();
        const modal = document.createElement('div');
        modal.className = 'modal-overlay';
        modal.innerHTML = `
            <div class="modal-content auth-modal" role="dialog" aria-modal="true" aria-labelledby="auth-title">
                <button class="modal-close" type="button" aria-label="Close">×</button>
                <div class="auth-modal-head">
                    <h2 id="auth-title">Welcome to Padhlo</h2>
                    <p>Learn step by step. Your progress is saved to your account.</p>
                </div>
                <div class="auth-modal-body">
                    <div class="auth-tabs" role="tablist">
                        <button type="button" role="tab" aria-selected="${mode === 'login'}" aria-controls="auth-form-container" class="auth-tab ${mode === 'login' ? 'active' : ''}" id="tab-login">Login</button>
                        <button type="button" role="tab" aria-selected="${mode === 'signup'}" aria-controls="auth-form-container" class="auth-tab ${mode === 'signup' ? 'active' : ''}" id="tab-signup">Sign up</button>
                    </div>
                    <div id="auth-form-container"></div>
                    <p class="auth-legal">By continuing, you agree to the
                        <a href="/terms">Terms</a> and
                        <a href="/privacy">Privacy Policy</a>.</p>
                </div>
            </div>`;
        this.body.appendChild(modal);
        const closeFn = this.activateModal(modal, () => modal.remove());

        const renderForm = (m) => {
            const container = document.getElementById('auth-form-container');
            document.getElementById('tab-login').classList.toggle('active', m === 'login');
            document.getElementById('tab-signup').classList.toggle('active', m === 'signup');
            document.getElementById('tab-login').setAttribute('aria-selected', String(m === 'login'));
            document.getElementById('tab-signup').setAttribute('aria-selected', String(m === 'signup'));
            if (m === 'login') {
                container.innerHTML = `
                    <form class="auth-form" id="login-form">
                        <div class="form-group">
                            <label class="auth-label" for="login-email">Email</label>
                            <input type="email" id="login-email" required autocomplete="email" placeholder="you@example.com">
                        </div>
                        ${this.passwordField('login-pass', 'Password', 'current-password')}
                        <button type="button" class="auth-link" id="forgot-link">Forgot password?</button>
                        <p class="form-status" role="alert" style="display:none"></p>
                        <button type="submit" class="btn btn-primary auth-submit">Login</button>
                    </form>`;
                document.getElementById('forgot-link').onclick = () => {
                    closeFn();
                    this.navigateTo(null, 'forgot-password');
                };
            } else if (m === 'signup') {
                container.innerHTML = `
                    <form class="auth-form" id="signup-form">
                        <div class="form-group">
                            <label class="auth-label" for="signup-name">Full name</label>
                            <input type="text" id="signup-name" required maxlength="100" autocomplete="name" placeholder="Your name">
                        </div>
                        <div class="form-group">
                            <label class="auth-label" for="signup-email">Email</label>
                            <input type="email" id="signup-email" required autocomplete="email" placeholder="you@example.com">
                        </div>
                        ${this.passwordField('signup-pass', 'Create password', 'new-password')}
                        ${this.passwordField('signup-pass-confirm', 'Confirm password', 'new-password')}
                        <p class="form-status" role="alert" style="display:none"></p>
                        <button type="submit" class="btn btn-primary auth-submit">Create account</button>
                    </form>`;
            }
            this.bindPasswordToggles(container);
            container.querySelector('form').onsubmit = async (e) => {
                e.preventDefault();
                if (m === 'login') await this.handleLogin(e.currentTarget, closeFn);
                else await this.handleSignup(e.currentTarget, closeFn);
            };
            container.querySelector('input')?.focus();
        };

        document.getElementById('tab-login').onclick = () => renderForm('login');
        document.getElementById('tab-signup').onclick = () => renderForm('signup');
        renderForm(mode === 'signup' ? 'signup' : 'login');
    },

    async afterAuthSuccess(user) {
        this.state.user = user;
        this.state.isLoggedIn = true;
        await this.loadServerJourney();
        await this.mergeGuestProgress();
        await this.loadDashboard();
        this.refreshJourneyPage();
    },

    async handleLogin(form, closeFn) {
        const email = document.getElementById('login-email').value.trim();
        const pass = document.getElementById('login-pass').value;
        this.setFormStatus(form, '');
        this.setFormLoading(form, true, 'Logging in…');
        const res = await this.apiRequest('/api/auth/login', {
            method: 'POST', body: { email, password: pass },
        });
        this.setFormLoading(form, false);
        if (!res) {
            this.setFormStatus(form, 'Server is offline. Start the backend with npm start.');
            return;
        }
        if (!res.ok) {
            this.setFormStatus(form, res.data.error || 'Invalid email or password.');
            return;
        }
        await this.afterAuthSuccess(res.data.user);
        this.showNotification('Welcome back, ' + this.state.user.name, 'ai');
        closeFn();
    },

    async handleSignup(form, closeFn) {
        const name = document.getElementById('signup-name').value.trim();
        const email = document.getElementById('signup-email').value.trim();
        const pass = document.getElementById('signup-pass').value;
        const confirm = document.getElementById('signup-pass-confirm').value;
        if (pass !== confirm) {
            this.setFormStatus(form, 'Passwords do not match.');
            return;
        }
        this.setFormStatus(form, '');
        this.setFormLoading(form, true, 'Creating account…');
        const res = await this.apiRequest('/api/auth/signup', {
            method: 'POST', body: { name, email, password: pass },
        });
        this.setFormLoading(form, false);
        if (!res) {
            this.setFormStatus(form, 'Server is offline. Start the backend with npm start.');
            return;
        }
        if (!res.ok) {
            this.setFormStatus(form, res.data.error || 'Signup failed.');
            return;
        }
        await this.afterAuthSuccess(res.data.user);
        this.showNotification(res.data.message || `Account created. Welcome, ${name}.`, 'ai');
        closeFn();
        if (!res.data.user.emailVerified) this.navigateTo(null, 'profile');
    },

    renderForgotPasswordPage() {
        this.app.innerHTML = `
            <div class="container account-page">
                <button class="btn btn-secondary" id="account-back">← Back to Home</button>
                <section class="account-card">
                    <h1>Forgot password</h1>
                    <p>Enter your account email. If an account exists, we will send a reset link.</p>
                    <form class="auth-form" id="forgot-form">
                        <div class="form-group">
                            <label class="auth-label" for="forgot-email">Email</label>
                            <input type="email" id="forgot-email" required autocomplete="email" placeholder="you@example.com">
                        </div>
                        <p class="form-status" role="status" style="display:none"></p>
                        <button type="submit" class="btn btn-primary auth-submit">Send reset link</button>
                    </form>
                </section>
            </div>`;
        document.getElementById('account-back').onclick = () => this.navigateTo(null);
        const form = document.getElementById('forgot-form');
        form.onsubmit = async (e) => {
            e.preventDefault();
            this.setFormLoading(form, true, 'Sending…');
            const res = await this.apiRequest('/api/auth/forgot-password', {
                method: 'POST',
                body: { email: document.getElementById('forgot-email').value.trim() },
            });
            this.setFormLoading(form, false);
            this.setFormStatus(form,
                res?.data?.message || 'Server is offline. Please try again later.',
                res?.ok ? 'success' : 'error');
        };
    },

    renderResetPasswordPage() {
        const token = new URLSearchParams(window.location.search).get('token') || '';
        if (token) window.history.replaceState({}, '', '/reset-password');
        this.app.innerHTML = `
            <div class="container account-page">
                <button class="btn btn-secondary" id="account-back">← Back to Home</button>
                <section class="account-card">
                    <h1>Reset password</h1>
                    <p>Choose a new password. All existing login sessions will be signed out.</p>
                    <form class="auth-form" id="reset-form">
                        ${this.passwordField('reset-pass', 'New password', 'new-password')}
                        ${this.passwordField('reset-pass-confirm', 'Confirm new password', 'new-password')}
                        <p class="form-status" role="alert" style="display:none"></p>
                        <button type="submit" class="btn btn-primary auth-submit">Update password</button>
                    </form>
                </section>
            </div>`;
        document.getElementById('account-back').onclick = () => this.navigateTo(null);
        this.bindPasswordToggles(this.app);
        const form = document.getElementById('reset-form');
        form.onsubmit = async (e) => {
            e.preventDefault();
            const password = document.getElementById('reset-pass').value;
            const confirm = document.getElementById('reset-pass-confirm').value;
            if (!token) {
                this.setFormStatus(form, 'This reset link is missing its token. Request a new link.');
                return;
            }
            if (password !== confirm) {
                this.setFormStatus(form, 'Passwords do not match.');
                return;
            }
            this.setFormLoading(form, true, 'Updating…');
            const res = await this.apiRequest('/api/auth/reset-password', {
                method: 'POST', body: { token, password },
            });
            this.setFormLoading(form, false);
            if (!res?.ok) {
                this.setFormStatus(form, res?.data?.error || 'Server is offline. Please try again later.');
                return;
            }
            this.state.user = null;
            this.state.isLoggedIn = false;
            this.setFormStatus(form, res.data.message, 'success');
            form.querySelector('button[type="submit"]').disabled = true;
            setTimeout(() => this.renderAuthModal('login'), 700);
        };
    },

    async renderVerifyEmailPage() {
        const token = new URLSearchParams(window.location.search).get('token') || '';
        if (token) window.history.replaceState({}, '', '/verify-email');
        this.app.innerHTML = `
            <div class="container account-page">
                <section class="account-card">
                    <h1>Verify email</h1>
                    <p id="verify-status">Checking your verification link…</p>
                    <button class="btn btn-primary" id="verify-home">Go to Padhlo</button>
                </section>
            </div>`;
        document.getElementById('verify-home').onclick = () => this.navigateTo(null);
        const status = document.getElementById('verify-status');
        if (!token) {
            status.textContent = 'This verification link is missing its token. Request a new link from your profile.';
            return;
        }
        const res = await this.apiRequest('/api/auth/verify-email', {
            method: 'POST', body: { token },
        });
        if (res?.ok) {
            status.textContent = res.data.message;
            if (this.state.isLoggedIn) this.state.user = res.data.user;
            this.updateAuthUI();
        } else {
            status.textContent = res?.data?.error || 'Server is offline. Please try again later.';
        }
    },

    feedbackFormHtml(context = {}) {
        const type = context.type || 'other';
        return `
            <form class="auth-form feedback-form" id="feedback-form" novalidate>
                <div class="form-group">
                    <label class="auth-label" for="feedback-type">What is this about?</label>
                    <select id="feedback-type" required>
                        <option value="broken_link" ${type === 'broken_link' ? 'selected' : ''}>Broken or outdated link</option>
                        <option value="content" ${type === 'content' ? 'selected' : ''}>Roadmap content</option>
                        <option value="bug" ${type === 'bug' ? 'selected' : ''}>Website bug</option>
                        <option value="other" ${type === 'other' ? 'selected' : ''}>Other feedback</option>
                    </select>
                </div>
                <div class="form-group">
                    <label class="auth-label" for="feedback-message">Message</label>
                    <textarea id="feedback-message" required minlength="3" maxlength="2000" rows="5"
                        placeholder="Tell us what is wrong or what would help. Do not include passwords or private information.">${context.contextLabel ? `About ${this.escapeHtml(context.contextLabel)}: ` : ''}</textarea>
                    <p class="field-hint">No name or email is required. If you are logged in, the report is linked to your account and included in your data export.</p>
                </div>
                <div class="visually-hidden" aria-hidden="true">
                    <label>Leave this field empty <input type="text" id="feedback-website" tabindex="-1" autocomplete="off"></label>
                </div>
                <p class="form-status" role="status" style="display:none"></p>
                <button type="submit" class="btn btn-primary auth-submit">Send feedback</button>
            </form>`;
    },

    bindFeedbackForm(context = {}, onSuccess = null) {
        const form = document.getElementById('feedback-form');
        if (!form) return;
        form.onsubmit = async (event) => {
            event.preventDefault();
            const message = document.getElementById('feedback-message').value.trim();
            if (message.length < 3) {
                this.setFormStatus(form, 'Write a short message first.');
                return;
            }
            this.setFormLoading(form, true, 'Sending…');
            const res = await this.apiRequest('/api/feedback', {
                method: 'POST',
                body: {
                    type: document.getElementById('feedback-type').value,
                    message,
                    pageUrl: window.location.pathname,
                    roadmapId: context.roadmapId || null,
                    resourceId: context.resourceId || null,
                    website: document.getElementById('feedback-website').value,
                },
            });
            this.setFormLoading(form, false);
            if (res?.ok) {
                form.reset();
                this.setFormStatus(form, res.data.message || 'Thanks — your feedback was received.', 'success');
                if (onSuccess) setTimeout(onSuccess, 900);
            } else {
                this.setFormStatus(form, res?.data?.error || 'Could not send feedback. Check your connection and try again.');
            }
        };
    },

    renderFeedbackModal(context = {}) {
        document.querySelector('.modal-overlay')?.remove();
        const modal = document.createElement('div');
        modal.className = 'modal-overlay';
        modal.innerHTML = `
            <div class="modal-content feedback-modal" role="dialog" aria-modal="true" aria-labelledby="feedback-title">
                <button class="modal-close" type="button" aria-label="Close">×</button>
                <h2 id="feedback-title">Send feedback</h2>
                <p class="field-hint">Report a broken link, content problem or bug. This helps improve Padhlo before beta.</p>
                ${this.feedbackFormHtml(context)}
            </div>`;
        this.body.appendChild(modal);
        const closeFn = this.activateModal(modal, () => modal.remove(), '#feedback-type');
        this.bindFeedbackForm(context, closeFn);
    },

    renderFeedbackPage() {
        this.app.innerHTML = `
            <div class="container account-page">
                <button class="btn btn-secondary" id="feedback-back">← Back to Home</button>
                <section class="account-card">
                    <h1>Feedback</h1>
                    <p>Report a broken link, outdated roadmap content, a bug, or anything that confused you.</p>
                    ${this.feedbackFormHtml({ type: 'other' })}
                </section>
            </div>`;
        document.getElementById('feedback-back').onclick = () => this.navigateTo(null);
        this.bindFeedbackForm({ type: 'other' });
    },

    renderProfilePage() {
        if (!this.state.isLoggedIn || !this.state.user) {
            this.app.innerHTML = `
                <div class="container account-page">
                    <section class="account-card">
                        <h1>Profile</h1>
                        <p>Log in to view your profile, change your password, export your data, or delete your account.</p>
                        <button class="btn btn-primary" id="profile-login">Login</button>
                    </section>
                </div>`;
            document.getElementById('profile-login').onclick = () => this.renderAuthModal('login');
            return;
        }
        const user = this.state.user;
        this.app.innerHTML = `
            <div class="container account-page">
                <button class="btn btn-secondary" id="account-back">← Back to Home</button>
                <h1 class="account-title">Profile & settings</h1>
                ${user.emailVerified ? '' : `
                <section class="account-card account-alert">
                    <h2>Verify your email</h2>
                    <p>Your email is not verified yet. Verification helps you recover your account.</p>
                    <button class="btn btn-secondary" id="resend-verification">Resend verification email</button>
                    <p class="form-status" id="verify-resend-status" role="status" style="display:none"></p>
                </section>`}
                <section class="account-card">
                    <h2>Your details</h2>
                    <form class="auth-form" id="profile-form">
                        <div class="form-group">
                            <label class="auth-label" for="profile-name">Full name</label>
                            <input type="text" id="profile-name" required maxlength="100"
                                autocomplete="name" value="${this.escapeHtml(user.name)}">
                        </div>
                        <div class="form-group">
                            <label class="auth-label" for="profile-email">Email</label>
                            <input type="email" id="profile-email" value="${this.escapeHtml(user.email)}" disabled>
                            <p class="field-hint">${user.emailVerified ? 'Email verified.' : 'Email not verified.'}</p>
                        </div>
                        <p class="form-status" role="status" style="display:none"></p>
                        <button type="submit" class="btn btn-primary auth-submit">Save profile</button>
                    </form>
                </section>
                <section class="account-card">
                    <h2>Change password</h2>
                    <form class="auth-form" id="change-password-form">
                        ${this.passwordField('current-pass', 'Current password', 'current-password')}
                        ${this.passwordField('new-pass', 'New password', 'new-password')}
                        ${this.passwordField('new-pass-confirm', 'Confirm new password', 'new-password')}
                        <p class="form-status" role="alert" style="display:none"></p>
                        <button type="submit" class="btn btn-primary auth-submit">Update password</button>
                    </form>
                </section>
                <section class="account-card">
                    <h2>Your data</h2>
                    <p>Download your profile, quiz attempts, roadmaps and topic progress as JSON.</p>
                    <button class="btn btn-secondary" id="export-data">Download my data</button>
                    <p class="form-status" id="export-status" role="status" style="display:none"></p>
                </section>
                <section class="account-card danger-card">
                    <h2>Delete account</h2>
                    <p>This permanently deletes your account and saved progress. This cannot be undone.</p>
                    <form class="auth-form" id="delete-account-form">
                        ${this.passwordField('delete-pass', 'Enter your password to confirm', 'current-password')}
                        <p class="form-status" role="alert" style="display:none"></p>
                        <button type="submit" class="btn danger-btn auth-submit">Delete my account</button>
                    </form>
                </section>
            </div>`;
        document.getElementById('account-back').onclick = () => this.navigateTo(null);
        this.bindPasswordToggles(this.app);

        document.getElementById('resend-verification')?.addEventListener('click', async (e) => {
            e.currentTarget.disabled = true;
            const res = await this.apiRequest('/api/auth/resend-verification', {
                method: 'POST', body: { email: user.email },
            });
            const status = document.getElementById('verify-resend-status');
            status.textContent = res?.data?.message || 'Server is offline. Please try again later.';
            status.className = `form-status ${res?.ok ? 'success' : 'error'}`;
            status.style.display = 'block';
            e.currentTarget.disabled = false;
        });

        const profileForm = document.getElementById('profile-form');
        profileForm.onsubmit = async (e) => {
            e.preventDefault();
            this.setFormLoading(profileForm, true, 'Saving…');
            const res = await this.apiRequest('/api/me/profile', {
                method: 'PATCH', auth: true,
                body: { name: document.getElementById('profile-name').value.trim() },
            });
            this.setFormLoading(profileForm, false);
            if (res?.ok) {
                this.state.user = res.data.user;
                this.updateAuthUI();
                this.setFormStatus(profileForm, 'Profile saved.', 'success');
            } else {
                this.setFormStatus(profileForm, res?.data?.error || 'Could not save profile.');
            }
        };

        const passwordForm = document.getElementById('change-password-form');
        passwordForm.onsubmit = async (e) => {
            e.preventDefault();
            const newPassword = document.getElementById('new-pass').value;
            if (newPassword !== document.getElementById('new-pass-confirm').value) {
                this.setFormStatus(passwordForm, 'New passwords do not match.');
                return;
            }
            this.setFormLoading(passwordForm, true, 'Updating…');
            const res = await this.apiRequest('/api/auth/change-password', {
                method: 'POST', auth: true,
                body: {
                    currentPassword: document.getElementById('current-pass').value,
                    newPassword,
                },
            });
            this.setFormLoading(passwordForm, false);
            if (res?.ok) {
                this.state.user = res.data.user;
                passwordForm.reset();
                this.setFormStatus(passwordForm, 'Password updated. Other sessions were signed out.', 'success');
            } else {
                this.setFormStatus(passwordForm, res?.data?.error || 'Could not update password.');
            }
        };

        document.getElementById('export-data').onclick = async () => {
            const status = document.getElementById('export-status');
            try {
                const res = await fetch('/api/me/export', { credentials: 'same-origin' });
                if (!res.ok) throw new Error('export failed');
                const blob = await res.blob();
                const url = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = url;
                link.download = 'padhlo-data-export.json';
                link.click();
                URL.revokeObjectURL(url);
                status.textContent = 'Your data download has started.';
                status.className = 'form-status success';
            } catch {
                status.textContent = 'Could not export your data. Please try again.';
                status.className = 'form-status error';
            }
            status.style.display = 'block';
        };

        const deleteForm = document.getElementById('delete-account-form');
        deleteForm.onsubmit = async (e) => {
            e.preventDefault();
            if (!window.confirm('Delete your Padhlo account and saved progress permanently?')) return;
            this.setFormLoading(deleteForm, true, 'Deleting…');
            const res = await this.apiRequest('/api/me', {
                method: 'DELETE', auth: true,
                body: { password: document.getElementById('delete-pass').value },
            });
            this.setFormLoading(deleteForm, false);
            if (!res?.ok) {
                this.setFormStatus(deleteForm, res?.data?.error || 'Could not delete account.');
                return;
            }
            this.state.user = null;
            this.state.isLoggedIn = false;
            this.state.dashboard = null;
            this.showNotification(res.data.message, 'ai');
            this.navigateTo(null);
        };
    },

    renderLegalPage(kind) {
        const isPrivacy = kind === 'privacy';
        this.app.innerHTML = `
            <div class="container account-page legal-page">
                <button class="btn btn-secondary" id="legal-back">← Back to Home</button>
                <section class="account-card">
                    <h1>${isPrivacy ? 'Privacy Policy' : 'Terms of Use'}</h1>
                    <p class="field-hint">Last updated: 23 December 2026</p>
                    ${isPrivacy ? `
                    <h2>What Padhlo stores</h2>
                    <p>If you create an account, Padhlo stores your name, email address, a hashed password, email-verification status, quiz attempts, selected roadmaps, visited roadmaps, completed topics, bookmarks and feedback reports you submit while logged in. Guest progress may be stored in your browser until you log in and merge it.</p>
                    <h2>How it is used</h2>
                    <p>This data is used to log you in, recommend a roadmap, save progress and help you continue learning. Padhlo does not sell personal data.</p>
                    <h2>Cookies and browser storage</h2>
                    <p>Padhlo uses a secure session cookie for login, a CSRF cookie to protect account actions, and browser storage for guest progress. The session token is not stored in localStorage.</p>
                    <h2>Email</h2>
                    <p>Verification and password-reset emails require an email provider. No provider has been chosen yet, so real email delivery is not active until a free provider is verified and configured.</p>
                    <h2>Feedback reports</h2>
                    <p>Feedback does not require a name or email. Reports sent while logged in are linked to your account and included in your export. If you delete your account, linked reports are anonymised. Reports are reviewed for fixes; resolved reports should be deleted or anonymised during regular maintenance, with a target of within 90 days after resolution.</p>
                    <h2>Your choices</h2>
                    <p>From your profile you can update your name, download your saved data as JSON, change your password, or delete your account and saved progress.</p>
                    <h2>Current status</h2>
                    <p>Padhlo is still being prepared for public production. Hosting and email providers have not been chosen yet, and this page will be updated before a public launch if data handling changes.</p>`
                    : `
                    <h2>Using Padhlo</h2>
                    <p>Padhlo provides career roadmaps and learning guidance for students. You are responsible for keeping your account password safe and for the accuracy of information you provide.</p>
                    <h2>Learning content</h2>
                    <p>Roadmaps and external resources are guidance, not a guarantee of a job, admission, salary or exam result. External websites have their own terms and privacy policies.</p>
                    <h2>Acceptable use</h2>
                    <p>Do not misuse the service, attempt to access another user's account, overload the server, or submit unlawful content. Accounts used for abuse may be restricted or removed.</p>
                    <h2>Availability</h2>
                    <p>Padhlo is currently in development and may change, pause or lose features while production hosting and email services are being prepared. Keep your own copy of important learning notes.</p>
                    <h2>Account deletion</h2>
                    <p>You can delete your account from your profile. Deletion removes your account and saved progress from the active database.</p>`}
                </section>
            </div>`;
        document.getElementById('legal-back').onclick = () => this.navigateTo(null);
    },

    // --- Notifications / daily tips ---
    initAIMentor() {
        this.notifPortal = document.createElement('div');
        this.notifPortal.className = 'notification-portal';
        this.body.appendChild(this.notifPortal);

        // Track daily visits
        const today = new Date().toDateString();
        const lastVisit = localStorage.getItem('padhlo_last_visit');
        if (lastVisit !== today) {
            localStorage.setItem('padhlo_last_visit', today);
            this.state.visitedToday = 0;
            setTimeout(() => this.showNotification("New day, new topic. Continue your roadmap when you are ready.", "ai"), 2000);
        }

        // Periodic motivation (desktop, motion-safe only)
        if (!this.shouldReduceEffects()) setInterval(() => {
            if (Math.random() > 0.7 && !window.location.pathname.startsWith('/roadmaps/')) {
                const randomSkill = skillsData[Math.floor(Math.random()*skillsData.length)];
                this.showNotification("Try exploring " + randomSkill.title + " today.", "info");
            }
        }, 120000); // Every 2 minutes
    },

    showNotification(msg, type = 'info') {
        if (!this.notifPortal) return;
        const notif = document.createElement('div');
        notif.className = 'jarvis-notif';
        notif.setAttribute('role', 'status');
        notif.setAttribute('aria-live', 'polite');
        notif.innerHTML = `
            <div class="notif-header">
                <div class="pulse-ai" style="${type === 'ai' ? 'background: #ff9d00;' : 'background: #ff003c;'}"></div>
                <span>${type === 'ai' ? 'Padhlo tip' : 'Notice'}</span>
            </div>
            <div class="hud-text" style="font-size: 0.85rem;">${this.escapeHtml(msg)}</div>
            <div class="scanning-bar" aria-hidden="true"></div>
        `;
        this.notifPortal.appendChild(notif);
        setTimeout(() => {
            notif.style.opacity = '0';
            notif.style.transform = 'translateY(-20px) scale(0.9)';
            setTimeout(() => notif.remove(), 500);
        }, 6000);
    },

    getAITip(completedCount) {
        const tips = [
            "Small steps daily beat one long session once a week.",
            "Finish one topic, then build a tiny project with it.",
            "Stuck on a topic? Re-read the outcome and try the practice task.",
            "Consistency matters more than speed. Keep going.",
        ];
        return tips[completedCount % tips.length];
    },

    trackProgress() {
        window.addEventListener('skillVisited', (e) => {
            let visited = JSON.parse(localStorage.getItem('padhlo_visited') || '[]');
            if (!visited.includes(e.detail.id)) {
                visited.push(e.detail.id);
                localStorage.setItem('padhlo_visited', JSON.stringify(visited));
                this.state.visited = visited;
                this.state.visitedToday++;
                this.showNotification(`You opened ${e.detail.title}. Mark topics complete as you learn.`, "ai");
                this.syncJourneyToServer();
            }
        });
    },

    renderQuiz() {
        this.showNotification("Answer 3 questions to find your path.", "ai");
        
        const modal = document.createElement('div');
        modal.className = 'modal-overlay';
        modal.innerHTML = `
            <div class="modal-content quiz-modal shimmer-effect" role="dialog" aria-modal="true" aria-labelledby="quiz-title">
                <button class="modal-close" type="button" aria-label="Close quiz">×</button>
                <div id="quiz-container">
                    <div style="text-align: center; margin-bottom: 30px;">
                        <div class="arc-reactor quiz-reactor" aria-hidden="true">
                            <div class="ring ring-1"></div>
                            <div class="ring ring-3" style="animation-duration: 1s;"></div>
                        </div>
                        <h2 class="hud-title" id="quiz-title">Path Finder</h2>
                        <p style="color: var(--text-muted); font-family: 'Share Tech Mono', monospace;">3 quick questions</p>
                    </div>
                    <div style="display: flex; flex-direction: column; gap: 20px; background: rgba(0,0,0,0.3); padding: 30px; border-radius: 20px; border: 1px solid rgba(255,255,255,0.05);">
                        <label for="user-name" class="quiz-name-label">Tell us your name to start.</label>
                        <input type="text" id="user-name" autocomplete="name" placeholder="Your name" class="quiz-name-input">
                        <button type="button" class="btn btn-primary shimmer-effect quiz-start" id="start-quiz-btn">Start quiz</button>
                    </div>
                </div>
            </div>
        `;
        this.body.appendChild(modal);

        const quizContainer = document.getElementById('quiz-container');
        const closeModal = this.activateModal(modal, () => modal.remove(), '#user-name');

        document.getElementById('start-quiz-btn').onclick = () => {
            const userName = document.getElementById('user-name').value || "UNKNOWN_SUBJECT";
            this.showNotification(`Hi ${userName}, let us find your path.`, "ai");
            this.runQuizFlow(quizContainer, userName, closeModal);
        };
    },

    runQuizFlow(container, userName, closeFn) {
        const questions = [
            {
                q: `Hello <span>${this.escapeHtml(userName)}</span>! What excites you more?`,
                options: [
                    { text: "🎨 Building beautiful interfaces", val: "design" },
                    { text: "📂 Managing data and logic", val: "logic" }
                ]
            },
            {
                q: "What kind of projects do you dream of building?",
                options: [
                    { text: "📱 Mobile Apps for millions", val: "app" },
                    { text: "🧠 Intelligent AI systems", val: "ai" },
                    { text: "🔗 Secure Decentralized Webs", val: "blockchain" },
                    { text: "💻 Modern Web Platforms", val: "web" }
                ]
            },
            {
                q: "How do you prefer solving problems?",
                options: [
                    { text: "🛡️ By securing and Protecting", val: "security" },
                    { text: "🚂 By Automating and Scaling", val: "devops" },
                    { text: "📊 By Analyzing Patterns", val: "data" },
                    { text: "🎮 By Creating Worlds", val: "game" }
                ]
            }
        ];

        let currentStep = 0;
        let selectedScores = [];

        const renderStep = () => {
            const step = questions[currentStep];
            container.innerHTML = `
                <p class="quiz-progress" role="status">Question ${currentStep + 1} of ${questions.length}</p>
                <div class="progress-track" role="progressbar" aria-label="Quiz progress" aria-valuemin="0" aria-valuemax="${questions.length}" aria-valuenow="${currentStep}">
                    <div class="progress-fill" style="width: ${(currentStep / questions.length) * 100}%"></div>
                </div>
                <h2 class="quiz-question" tabindex="-1">${step.q}</h2>
                <div class="quiz-options" role="group" aria-label="Quiz answers">
                    ${step.options.map(opt => `<button type="button" class="btn btn-secondary quiz-opt" data-val="${opt.val}">${opt.text}</button>`).join('')}
                </div>
            `;

            container.querySelector('.quiz-question')?.focus();
            container.querySelectorAll('.quiz-opt').forEach(btn => {
                btn.onclick = () => {
                    selectedScores.push(btn.dataset.val);
                    currentStep++;
                    if (currentStep < questions.length) {
                        renderStep();
                    } else {
                        this.showQuizResult(container, selectedScores, userName, closeFn);
                    }
                };
            });
        };

        renderStep();
    },

    showQuizResult(container, scores, userName, closeFn) {
        // Dynamic matching logic
        const allScores = skillsData.map(skill => {
            let matches = 0;
            scores.forEach(s => {
                if (skill.quizKeywords.includes(s)) matches++;
            });
            return { skill, matches };
        });

        // Rank all roadmaps by keyword matches; keep the top pick and
        // the next closest ones so the user sees WHY it was recommended.
        const ranked = allScores.sort((a, b) => b.matches - a.matches);
        const recommendation = ranked[0].skill;
        const runnersUp = ranked.slice(1, 3).filter(r => r.matches > 0);

        // Save the recommendation: account for logged-in users, device for guests.
        const quizPayload = {
            answers: scores,
            recommendedRoadmapId: recommendation.id,
            runnerUpIds: runnersUp.map((r) => r.skill.id),
            quizVersion: 1,
        };
        this.state.recommendedRoadmapId = recommendation.id;
        if (this.state.isLoggedIn) {
            this.apiRequest('/api/quiz-attempts', { method: 'POST', auth: true, body: quizPayload })
                .then(() => this.loadDashboard());
        } else {
            localStorage.setItem('padhlo_quiz_result', JSON.stringify(quizPayload));
        }

        container.innerHTML = `
            <div style="text-align: center;">
                <p style="text-transform: uppercase; color: var(--primary); font-weight: 700; letter-spacing: 2px; font-size: 0.8rem; margin-bottom: 10px;">Your Personalized Roadmap</p>
                <h2 class="text-gradient" style="font-size: 2.2rem;">Ready to go, ${this.escapeHtml(userName)}!</h2>
                
                <div style="font-size: 5.5rem; margin: 20px 0; filter: drop-shadow(0 0 20px ${recommendation.themeColor}44);">${recommendation.icon}</div>
                
                <h3 style="font-size: 1.5rem; margin-bottom: 10px;">${recommendation.title}</h3>
                <p style="margin: 0 auto 30px auto; color: var(--text-muted); max-width: 400px; line-height: 1.5;">${recommendation.shortDesc}</p>
                <p style="margin: -18px auto 30px auto; color: var(--primary); font-size: 0.8rem; font-family: 'Share Tech Mono', monospace;">Matched ${ranked[0].matches} of ${scores.length} answers</p>
                ${runnersUp.length ? `
                <div style="margin: 0 auto 30px auto; max-width: 400px; text-align: left;">
                    <h4 style="margin-bottom: 10px; color: var(--text-muted); font-size: 0.9rem;">Also close for you:</h4>
                    ${runnersUp.map(r => `
                        <p style="font-size: 0.9rem; color: var(--text-muted); margin: 6px 0;">${r.skill.icon} ${r.skill.title} — matched ${r.matches} of ${scores.length} answers</p>
                    `).join('')}
                </div>` : ''}
                
                <div style="background: rgba(10, 10, 10, 0.4); border: 1px solid rgba(255, 255, 255, 0.05); border-radius: 20px; padding: 25px; text-align: left;">
                    <h4 style="margin-bottom: 15px; color: var(--secondary); display: flex; align-items: center; gap: 10px;">
                        <span style="font-size: 1.2rem;">🎓</span> Recommended Courses for You:
                    </h4>
                    <div style="display: flex; flex-direction: column; gap: 10px;">
                        ${recommendation.courses.map(c => `
                            <a href="${this.escapeHtml(this.safeHttpsUrl(c.link))}" target="_blank" rel="noopener noreferrer" class="resource-card" aria-label="${this.escapeHtml(c.name)} (opens in a new tab)">
                                <span class="icon" style="font-size: 1rem;">🔗</span>
                                <span>${this.escapeHtml(c.name)}${this.resourceTags(c).map((tag) => ` <span class="resource-meta">${tag}</span>`).join('')}</span>
                            </a>
                        `).join('')}
                    </div>
                </div>

                <div style="display: flex; gap: 15px; margin-top: 35px; justify-content: center;">
                    <button type="button" class="btn btn-primary" id="quiz-go-skill">View Full Roadmap</button>
                    <button type="button" class="btn btn-secondary" id="quiz-retry">Try Again</button>
                </div>
            </div>
        `;

        document.getElementById('quiz-go-skill').onclick = () => {
            this.navigateTo(recommendation.id);
            closeFn();
        };
        document.getElementById('quiz-retry').onclick = () => { closeFn(); this.renderQuiz(); };
    },

    resolveBookmark(bookmarkId) {
        if (bookmarkId.startsWith('roadmap:')) {
            const skill = skillsData.find((sk) => sk.id === bookmarkId.slice('roadmap:'.length));
            return skill ? {
                title: `${skill.title} roadmap`,
                subtitle: skill.shortDesc,
                href: this.routePath(skill.id),
                external: false,
            } : null;
        }
        for (const skill of skillsData) {
            const resource = [...skill.youtube, ...skill.courses]
                .find((item) => item.resourceId === bookmarkId);
            if (resource) {
                return {
                    title: resource.name,
                    subtitle: `${skill.title} resource`,
                    href: this.safeHttpsUrl(resource.link),
                    external: true,
                };
            }
        }
        return null;
    },

    renderJourneyPage() {
        const visited = this.state.visited || [];
        const totalTopics = skillsData.reduce((sum, sk) => sum + sk.roadmap.length, 0);
        const completedCount = this.state.completedTopics.length;
        const progressPercent = totalTopics ? Math.round((completedCount / totalTopics) * 100) : 0;

        const recommended = skillsData.find((sk) => sk.id === this.state.recommendedRoadmapId) || null;
        // Continue learning: recommended roadmap first, else any started roadmap.
        const ordered = recommended
            ? [recommended, ...skillsData.filter((sk) => sk.id !== recommended.id)]
            : skillsData;
        let continueTarget = null;
        for (const sk of ordered) {
            const started = visited.includes(sk.id) || sk.id === this.state.recommendedRoadmapId
                || sk.roadmap.some((step) => this.isTopicCompleted(sk.id, step.topicId));
            if (!started) continue;
            const next = sk.roadmap.find((step) => !this.isTopicCompleted(sk.id, step.topicId));
            if (next) { continueTarget = { skill: sk, step: next }; break; }
        }

        const achievements = [
            { id: 'first-topic', title: 'First Topic Done', desc: 'Complete your first topic', icon: '🐣', req: 1 },
            { id: 'five-topics', title: 'Getting Serious', desc: 'Complete 5 topics', icon: '🛰️', req: 5 },
            { id: 'one-roadmap', title: 'Roadmap Finisher', desc: 'Complete 3 topics in one roadmap', icon: '🪐', req: 3 },
            { id: 'all-topics', title: 'All Roadmaps', desc: 'Complete every topic', icon: '🏛️', req: totalTopics },
        ];
        const roadmapsFinished = skillsData.filter((sk) => this.roadmapProgress(sk).percent === 100).length;
        const achievementMet = (a) => (a.id === 'one-roadmap'
            ? roadmapsFinished >= 1
            : completedCount >= a.req);

        this.app.innerHTML = `
            <div class="container journey-page">
                <button type="button" class="btn btn-secondary" data-action="go-home">← Back to Home</button>
                <div class="section-header" style="text-align: left; margin: 50px 0;">
                    <h1 class="text-gradient journey-title">My Journey<span>.</span></h1>
                    <p style="font-size: 1.2rem; margin-top: 15px; color: var(--text-muted); max-width: 600px;">
                        ${this.state.isLoggedIn
                            ? `Hi ${this.escapeHtml(this.state.user.name)}, your progress is saved to your account.`
                            : 'Your progress is saved on this device. Log in to sync it across devices.'}
                    </p>
                </div>

                ${continueTarget ? `
                <div class="continue-card">
                    <div>
                        <p class="continue-label">${recommended && continueTarget.skill.id === recommended.id ? 'Your recommended roadmap' : 'Continue learning'}</p>
                        <h2>${this.escapeHtml(continueTarget.skill.title)}</h2>
                        <p style="color: var(--text-muted);">Next topic: <strong>${this.escapeHtml(continueTarget.step.step)}</strong></p>
                        <p style="color: var(--text-muted);">${this.roadmapProgress(continueTarget.skill).completed} of ${this.roadmapProgress(continueTarget.skill).total} topics complete (${this.roadmapProgress(continueTarget.skill).percent}%)</p>
                    </div>
                    <button type="button" class="btn btn-primary" data-action="continue-roadmap" data-roadmap-id="${this.escapeHtml(continueTarget.skill.id)}">Continue Learning</button>
                </div>` : `
                <div class="continue-card">
                    <div>
                        <p class="continue-label">Start here</p>
                        <h2>Find your path</h2>
                        <p style="color: var(--text-muted);">Take the 3-question Path Finder quiz and we will recommend a roadmap.</p>
                    </div>
                    <button type="button" class="btn btn-primary" data-action="open-quiz">Take the Quiz</button>
                </div>`}

                <div class="journey-stats-grid">
                    <div class="stat-card-premium" style="justify-content: center;">
                        <div style="font-size: 3.5rem; font-weight: 800; color: var(--primary);">${progressPercent}%</div>
                        <h3 style="margin-top: 10px;">Overall Progress</h3>
                        <p style="font-size: 0.85rem; color: var(--text-muted); margin-top: 5px;">${completedCount} of ${totalTopics} topics complete</p>
                    </div>
                    <div class="stat-card-premium" style="justify-content: center;">
                        <div style="font-size: 3.5rem; font-weight: 800; color: var(--primary);">${completedCount}</div>
                        <h3 style="margin-top: 10px;">Topics Completed</h3>
                        <p style="font-size: 0.85rem; color: var(--text-muted); margin-top: 5px;">Real completion, not just page visits</p>
                    </div>
                    <div class="stat-card-premium" style="justify-content: center;">
                        <div style="font-size: 3.5rem; font-weight: 800; color: var(--secondary);">${visited.length}</div>
                        <h3 style="margin-top: 10px;">Roadmaps Explored</h3>
                        <p style="font-size: 0.85rem; color: var(--text-muted); margin-top: 5px;">${roadmapsFinished} roadmap(s) fully complete</p>
                    </div>
                </div>

                <p style="margin-top: 30px; color: var(--text-muted); font-style: italic;">"${this.escapeHtml(this.getAITip(completedCount))}"</p>

                <div style="margin-top: 60px;">
                    <div class="milestone-header">
                        <h2 style="font-size: 1.8rem;">Achievements</h2>
                        <div class="milestone-line"></div>
                    </div>
                    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 20px;">
                        ${achievements.map((a) => `
                            <div class="achievement-badge ${achievementMet(a) ? 'unlocked' : ''}">
                                <div class="achievement-icon">${a.icon}</div>
                                <div class="achievement-info">
                                    <h4>${a.title}</h4>
                                    <p>${a.desc}</p>
                                </div>
                            </div>
                        `).join('')}
                    </div>
                </div>


                <div class="milestone-section">
                    <div class="milestone-header">
                        <h2 style="font-size: 1.8rem;">Saved for Later</h2>
                        <div class="milestone-line"></div>
                    </div>
                    ${this.state.bookmarks.length ? `
                    <div class="saved-list">
                        ${this.state.bookmarks.map((bookmarkId) => {
                            const item = this.resolveBookmark(bookmarkId);
                            if (!item) return '';
                            return `
                                <div class="saved-item">
                                    <a href="${this.escapeHtml(item.href)}" ${item.external ? 'target="_blank" rel="noopener noreferrer"' : ''}>
                                        <strong>${this.escapeHtml(item.title)}</strong>
                                        <span>${this.escapeHtml(item.subtitle)}</span>
                                    </a>
                                    ${this.bookmarkButton(bookmarkId, item.title)}
                                </div>`;
                        }).join('')}
                    </div>` : '<p class="field-hint">No bookmarks yet. Use Save on a roadmap or resource to keep it here.</p>'}
                </div>

                <div class="milestone-section">
                    <div class="milestone-header">
                        <h2 style="font-size: 1.8rem;">Your Roadmaps</h2>
                        <div class="milestone-line"></div>
                    </div>
                    <div style="display: flex; flex-direction: column; gap: 15px;">
                        ${visited.length || recommended ? [...new Set([...(recommended ? [recommended.id] : []), ...visited])].map((id) => {
                            const skill = skillsData.find((sk) => sk.id === id);
                            if (!skill) return '';
                            const prog = this.roadmapProgress(skill);
                            return `
                                <a class="journey-card" href="${this.routePath(skill.id)}" data-roadmap-link="${skill.id}" aria-label="Open ${this.escapeHtml(skill.title)} roadmap">
                                    <div class="journey-card-icon" aria-hidden="true">${skill.icon}</div>
                                    <div style="flex-grow: 1;">
                                        <h3 style="font-size: 1.2rem; margin-bottom: 5px;">${this.escapeHtml(skill.title)}${recommended && skill.id === recommended.id ? ' · Recommended' : ''}</h3>
                                        <p style="font-size: 0.85rem; color: var(--text-muted);">${prog.completed} of ${prog.total} topics complete (${prog.percent}%)</p>
                                        <div class="progress-track"><div class="progress-fill" style="width: ${prog.percent}%"></div></div>
                                    </div>
                                    <div class="journey-open" aria-hidden="true">OPEN &gt;&gt;</div>
                                </a>
                            `;
                        }).join('') : `
                            <div style="text-align: center; padding: 60px; background: rgba(255,255,255,0.02); border: 2px dashed rgba(255,255,255,0.05); border-radius: 30px;">
                                <div style="font-size: 4rem; opacity: 0.3; margin-bottom: 20px;">🛰️</div>
                                <h3 style="color: var(--text-muted);">Nothing here yet. Explore a roadmap to start.</h3>
                                <button type="button" class="btn btn-primary" style="margin-top: 25px;" data-action="go-home">Explore Roadmaps</button>
                            </div>
                        `}
                    </div>
                </div>
            </div>
        `;

        this.app.querySelectorAll('[data-roadmap-link]').forEach((link) => {
            link.addEventListener('click', (event) => {
                event.preventDefault();
                this.navigateTo(link.dataset.roadmapLink);
            });
        });
        this.bindBookmarkButtons(this.app);
        this.postRender();
    },

    async renderNewsPage() {
        this.app.innerHTML = `
            <div class="container news-page">
                <button type="button" class="btn btn-secondary" style="margin-bottom: 40px;" data-action="go-home">← Back to Home</button>
                
                <div class="section-header" style="text-align: left; display: flex; justify-content: space-between; align-items: flex-end; flex-wrap: wrap; gap: 20px;">
                    <div>
                        <p style="color: var(--primary); font-weight: 700; text-transform: uppercase; letter-spacing: 2px;">Tech News</p>
                        <h1 class="text-gradient news-title">Tech Pulse<span>.</span></h1>
                        <p style="font-size: 1.2rem; margin-top: 10px; color: var(--text-muted);">Latest technology headlines from public sources.</p>
                    </div>
                    <div id="ai-status" style="background: rgba(0,255,255,0.05); border: 1px solid rgba(0,255,255,0.2); padding: 10px 20px; border-radius: 12px; display: flex; align-items: center; gap: 10px;">
                        <span class="pulse" style="width: 10px; height: 10px; background: #00ffff; margin: 0;"></span>
                        <span style="font-family: monospace; font-size: 0.8rem; color: #00ffff;">Loading…</span>
                    </div>
                </div>

                <div id="news-feed" class="news-grid" aria-live="polite" aria-busy="true">
                    <div class="news-loader">
                        <div class="pulse"></div>
                        <p>Loading headlines…</p>
                    </div>
                </div>
            </div>
        `;

        this.postRender();
        
        try {
            // Using a free CORS-friendly news aggregator API
            const response = await fetch('https://ok.surf/api/v1/cors/news-feed');
            const data = await response.json();
            
            // Extract 'Technology' category
            const techNews = data.Technology || [];

            const feed = document.getElementById('news-feed');
            if (techNews.length === 0) throw new Error("No news found");

            const fallbackImg = 'https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=800';
            feed.innerHTML = techNews.slice(0, 12).map(news => `
                <a class="news-card" href="${this.escapeHtml(this.safeHttpsUrl(news.link))}" target="_blank" rel="noopener noreferrer" aria-label="${this.escapeHtml(news.title || 'Tech news')} (opens in a new tab)">
                    <img src="${this.escapeHtml(this.safeHttpsUrl(news.image, fallbackImg))}"
                         alt="${this.escapeHtml(news.title || 'Tech news')}"
                         loading="lazy"
                         data-fallback-src="${this.escapeHtml(fallbackImg)}">
                    <div class="news-content">
                        <span class="news-tag">${this.escapeHtml(news.source || 'Unknown source')}</span>
                        <h3 class="news-title">${this.escapeHtml(news.title || 'Untitled')}</h3>
                        <p class="news-desc">Source: ${this.escapeHtml(news.source || 'Unknown source')}</p>
                        <div class="read-more">Read article →</div>
                    </div>
                </a>
            `).join('');
            feed.setAttribute('aria-busy', 'false');
            // Update AI status
            document.getElementById('ai-status').innerHTML = `
                <span class="pulse" style="width: 10px; height: 10px; background: #00ff62; margin: 0; box-shadow: 0 0 10px #00ff62;"></span>
                <span style="font-family: monospace; font-size: 0.8rem; color: #00ff62;">Loaded ${techNews.length} articles</span>
            `;

        } catch (error) {
            console.error("News load error:", error);
            const failedFeed = document.getElementById('news-feed');
            failedFeed.setAttribute('aria-busy', 'false');
            failedFeed.innerHTML = `
                <div style="grid-column: 1 / -1; text-align: center; padding: 50px;">
                    <h2 style="color: var(--primary);">News Unavailable</h2>
                    <p style="color: var(--text-muted); margin-top: 10px;">We could not load the news feed. Check your internet connection.</p>
                    <button type="button" class="btn btn-primary" style="margin-top: 20px;" data-action="retry-news">Retry</button>
                </div>
            `;
        }
    },

    injectGlobalStyles() {
        const style = document.createElement('style');
        style.innerHTML = `
            .reveal { opacity: 1 !important; transform: translateY(0) !important; }
            .btn-sm { padding: 8px 16px; font-size: 0.85rem; }
            .modal-overlay {
                position: fixed;
                top: 0; left: 0;
                width: 100%; height: 100%;
                background: rgba(0,0,0,0.85);
                backdrop-filter: blur(10px);
                z-index: 9999;
                display: flex;
                align-items: center;
                justify-content: center;
                animation: fadeIn 0.3s ease;
            }
            .modal-content {
                background: var(--bg-card);
                border: 1px solid var(--primary-glow);
                padding: 40px;
                border-radius: 24px;
                max-width: 500px;
                width: 90%;
                position: relative;
                box-shadow: 0 0 50px rgba(255,0,60,0.1);
            }
            .modal-close {
                position: absolute;
                top: 20px; right: 20px;
                background: none; border: none;
                color: var(--text-muted);
                font-size: 2rem;
                cursor: pointer;
            }
            .modal-close:hover { color: var(--primary); }
            @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }

            .resource-item {
                display: block;
                padding: 15px;
                background: rgba(255,255,255,0.03);
                border-radius: 12px;
                margin-bottom: 10px;
                border: 1px solid rgba(255,255,255,0.05);
                transition: all 0.3s ease;
                color: var(--text-main);
            }
            .resource-item:hover {
                background: rgba(255,0,60,0.1);
                border-color: var(--primary);
                transform: translateX(10px);
            }
            .resource-item.secondary:hover {
                background: rgba(255,77,0,0.1);
                border-color: var(--secondary);
            }
            .resource-item span { color: var(--primary); margin-right: 10px; }
            .resource-item.secondary span { color: var(--secondary); }
        `;
        document.head.appendChild(style);
    }
};

// Initialize App
document.addEventListener('DOMContentLoaded', () => AppEngine.init());
