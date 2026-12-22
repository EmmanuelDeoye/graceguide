/* ============================================
   GraceGuide — js/admin.js
   Loaded after js/config.js (Firebase init + BIBLE_API_KEY/
   DEEPSEEK_API_KEY/FCM_VAPID_KEY constants — this file does NOT load
   core.js/community.js/features.js, so it's fully self-contained: its
   own $, escapeHtml, toast, and modal helpers below.

   ACCESS MODEL:
   - godledtech@gmail.com is the permanent "master" admin — hardcoded
     by email, cannot be revoked from this UI.
   - The master can grant other signed-up accounts admin access, stored
     at admins/{uid}. This UI only ever shows itself to permitted users;
     the actual enforcement lives in database.rules.json (deploy that
     for this to be a real security boundary, not just a locked door
     with no wall around it).
   ============================================ */

const MASTER_ADMIN_EMAIL = 'godledtech@gmail.com';

const AdminState = {
    user: null,
    isMaster: false,
    isAdmin: false,
    activeTab: 'overview',
    userDirectory: null,   // cached {uid: {...}} once loaded
    spacePosts: null,      // cached array once loaded
    quizData: null,        // cached quizCompetition/current once loaded
    quizHistory: null,     // cached quizCompetition/history once loaded
    generatedQuestions: [] // AI-generated questions staged before saving
};

/* ============================================
   TINY UTILITIES (self-contained — no core.js dependency)
   ============================================ */
function $(selector, root = document) { return root.querySelector(selector); }
function $$(selector, root = document) { return Array.from(root.querySelectorAll(selector)); }

function escapeHtml(text) {
    if (text === null || text === undefined) return '';
    const div = document.createElement('div');
    div.textContent = String(text);
    return div.innerHTML;
}

function truncate(text, len) {
    if (!text) return '';
    return text.length > len ? text.slice(0, len).trim() + '…' : text;
}

function formatDate(timestamp) {
    if (!timestamp) return '—';
    const date = new Date(timestamp);
    const now = new Date();
    const isToday = date.toDateString() === now.toDateString();
    if (isToday) return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return date.toLocaleDateString([], { month: 'short', day: 'numeric', year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined });
}

function dayKey(timestamp) {
    return new Date(timestamp).toISOString().slice(0, 10);
}

function showAdminToast(message, type = 'info') {
    const container = document.getElementById('admin-toast-container');
    const toast = document.createElement('div');
    toast.className = `admin-toast ${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => toast.remove(), 3500);
}

function showAdminModal(html) {
    const container = document.getElementById('admin-modal-container');
    container.innerHTML = `<div class="admin-modal">${html}</div>`;
    container.classList.remove('hidden');
    container.onclick = (e) => { if (e.target === container) closeAdminModal(); };
}

function closeAdminModal() {
    const container = document.getElementById('admin-modal-container');
    container.classList.add('hidden');
    container.innerHTML = '';
}

document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        const container = document.getElementById('admin-modal-container');
        if (container && !container.classList.contains('hidden')) closeAdminModal();
    }
});

/* ============================================
   ACCESS GATE
   ============================================ */
function showGateMessage(message) {
    $('#admin-gate-message').textContent = message;
}

function showGateSignIn() {
    $('#admin-gate-signin').classList.remove('hidden');
    $('#admin-gate-denied').classList.add('hidden');
}

function showGateDenied(email) {
    showGateMessage(`${email || 'This account'} does not have admin access. Sign in with a permitted account, or ask an existing admin to grant you access.`);
    $('#admin-gate-signin').classList.add('hidden');
    $('#admin-gate-denied').classList.remove('hidden');
}

async function checkAdminAccess(user) {
    if (!user) return { isAdmin: false, isMaster: false };
    if (user.email === MASTER_ADMIN_EMAIL) return { isAdmin: true, isMaster: true };
    try {
        const snap = await database.ref(`admins/${user.uid}`).once('value');
        return { isAdmin: snap.exists(), isMaster: false };
    } catch (error) {
        console.error('Error checking admin access:', error);
        return { isAdmin: false, isMaster: false };
    }
}

function initAccessGate() {
    auth.onAuthStateChanged(async (user) => {
        if (!user) {
            AdminState.user = null;
            showGateMessage('Sign in with an admin account to continue.');
            showGateSignIn();
            $('#admin-dashboard').classList.add('hidden');
            $('#admin-gate').classList.remove('hidden');
            return;
        }

        showGateMessage('Checking your access…');
        const { isAdmin, isMaster } = await checkAdminAccess(user);

        if (!isAdmin) {
            AdminState.user = user;
            showGateDenied(user.email);
            $('#admin-dashboard').classList.add('hidden');
            $('#admin-gate').classList.remove('hidden');
            return;
        }

        AdminState.user = user;
        AdminState.isAdmin = true;
        AdminState.isMaster = isMaster;
        enterDashboard(user, isMaster);
    }, (error) => {
        console.error('Auth error:', error);
        showGateMessage('Something went wrong checking your sign-in. Please try again.');
        showGateSignIn();
    });
}

function enterDashboard(user, isMaster) {
    $('#admin-gate').classList.add('hidden');
    $('#admin-dashboard').classList.remove('hidden');

    $('#admin-current-user-name').textContent = user.displayName || user.email;
    $('#admin-current-user-avatar').textContent = (user.displayName || user.email || 'A')[0].toUpperCase();
    $('#admin-current-user-role').textContent = isMaster ? 'Master Admin' : 'Admin';
    $('#admin-nav-admins').classList.toggle('hidden', !isMaster);
    refreshMessagesCount();

    renderTab('overview');
}

/* ============================================
   SIGN-IN FORM (email/password + Google)
   ============================================ */
function initGateForm() {
    $('#admin-signin-btn').addEventListener('click', async () => {
        const email = $('#admin-email').value.trim();
        const password = $('#admin-password').value;
        const errorEl = $('#admin-gate-error');
        errorEl.classList.add('hidden');

        if (!email || !password) {
            errorEl.textContent = 'Please enter both email and password.';
            errorEl.classList.remove('hidden');
            return;
        }

        try {
            await auth.signInWithEmailAndPassword(email, password);
        } catch (error) {
            errorEl.textContent = error.message || 'Sign-in failed.';
            errorEl.classList.remove('hidden');
        }
    });

    $('#admin-google-btn').addEventListener('click', async () => {
        try {
            const provider = new firebase.auth.GoogleAuthProvider();
            await auth.signInWithPopup(provider);
        } catch (error) {
            const errorEl = $('#admin-gate-error');
            errorEl.textContent = error.message || 'Sign-in failed.';
            errorEl.classList.remove('hidden');
        }
    });

    $('#admin-denied-signout-btn').addEventListener('click', () => auth.signOut());
    $('#admin-signout-btn').addEventListener('click', () => auth.signOut());
}

/* ============================================
   SIDEBAR / TAB NAVIGATION
   ============================================ */
function initSidebarNav() {
    $$('.admin-nav-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            renderTab(btn.dataset.tab);
            $('#admin-sidebar').classList.remove('open');
            $('#admin-sidebar-backdrop').classList.remove('visible');
        });
    });

    $('#admin-menu-toggle').addEventListener('click', () => {
        $('#admin-sidebar').classList.toggle('open');
        $('#admin-sidebar-backdrop').classList.toggle('visible');
    });
    $('#admin-sidebar-backdrop').addEventListener('click', () => {
        $('#admin-sidebar').classList.remove('open');
        $('#admin-sidebar-backdrop').classList.remove('visible');
    });
}

const TAB_TITLES = {
    overview: 'Overview',
    users: 'Users',
    notifications: 'Notifications',
    messages: 'Messages',
    quiz: 'Weekly Quiz',
    space: 'Space Moderation',
    settings: 'App Settings',
    admins: 'Admin Access'
};

function renderTab(tab) {
    AdminState.activeTab = tab;
    $$('.admin-nav-btn').forEach(btn => btn.classList.toggle('active', btn.dataset.tab === tab));
    $('#admin-page-title').textContent = TAB_TITLES[tab] || 'Overview';

    const content = $('#admin-content');
    content.innerHTML = `<div class="admin-loading-row"><i class="fas fa-circle-notch fa-spin"></i> Loading…</div>`;

    const renderers = {
        overview: renderOverviewTab,
        users: renderUsersTab,
        notifications: renderNotificationsTab,
        messages: renderMessagesTab,
        quiz: renderQuizTab,
        challenge: renderChallengeTab,
        space: renderSpaceTab,
        settings: renderSettingsTab,
        admins: renderAdminsTab
    };

    (renderers[tab] || renderOverviewTab)().catch(error => {
        console.error(`Error rendering ${tab} tab:`, error);
        const isPermissionError = /permission/i.test(error?.message || error?.code || '');
        content.innerHTML = `
            <div class="admin-empty-state">
                <i class="fas fa-triangle-exclamation"></i>
                <p>Something went wrong loading this tab.</p>
                ${isPermissionError ? `<p style="font-size:12px; max-width:360px; margin:8px auto 0;">This looks like a database permissions error — make sure <code>database.rules.json</code> has been deployed (<code>firebase deploy --only database</code>).</p>` : ''}
                <button class="btn btn-outline btn-sm mt-2" onclick="renderTab('${tab}')">Retry</button>
            </div>
        `;
    });
}

/* ============================================
   DATA FETCH HELPERS (cached per session, refreshable)
   ============================================ */
async function fetchUserDirectory(force = false) {
    if (AdminState.userDirectory && !force) return AdminState.userDirectory;
    const snap = await database.ref('userDirectory').once('value');
    AdminState.userDirectory = snap.val() || {};
    return AdminState.userDirectory;
}

async function fetchAllSpacePosts(force = false) {
    if (AdminState.spacePosts && !force) return AdminState.spacePosts;
    const snap = await database.ref('spacePosts').once('value');
    const raw = snap.val() || {};
    AdminState.spacePosts = Object.entries(raw).map(([id, post]) => ({ id, ...post }));
    return AdminState.spacePosts;
}

async function fetchQuizData(force = false) {
    if (AdminState.quizData && !force) return AdminState.quizData;
    const snap = await database.ref('quizCompetition/current').once('value');
    AdminState.quizData = snap.val() || {};
    return AdminState.quizData;
}

async function fetchQuizHistory(force = false) {
    if (AdminState.quizHistory && !force) return AdminState.quizHistory;
    const snap = await database.ref('quizCompetition/history').once('value');
    const raw = snap.val() || {};
    AdminState.quizHistory = Object.entries(raw)
        .map(([startTime, round]) => ({ startTime: Number(startTime), ...round }))
        .sort((a, b) => b.startTime - a.startTime);
    return AdminState.quizHistory;
}

async function fetchActiveDays(daysBack = 30) {
    const snap = await database.ref('analytics/activeDays').once('value');
    const raw = snap.val() || {};
    AdminState.activeDaysRaw = raw; // kept for the retention figures below
    const result = [];
    const today = new Date();
    for (let i = daysBack - 1; i >= 0; i--) {
        const d = new Date(today);
        d.setDate(d.getDate() - i);
        const key = d.toISOString().slice(0, 10);
        result.push({ date: key, count: raw[key] ? Object.keys(raw[key]).length : 0 });
    }
    return result;
}

/* ---- Retention: "who comes back" (engagement Phase 1 baseline) ----
   Uses only what both apps already save: each account's join time
   (userDirectory/{uid}/createdAt) and the days each signed-in person opened
   the app (analytics/activeDays/{YYYY-MM-DD}/{uid}, UTC days).
   Day N retention = of the people who joined at least N days ago, the share
   who opened the app again on day N after joining. Only people who joined
   after daily tracking began are counted, so older accounts don't drag the
   numbers down. */
function computeRetention(userDirectory, raw) {
    const DAY = 86400000;
    const days = Object.keys(raw || {}).filter(k => /^\d{4}-\d{2}-\d{2}$/.test(k)).sort();
    if (days.length === 0) return null;
    const firstTracked = days[0];
    const today = dayKey(Date.now());
    const activeOn = (day, uid) => !!(raw[day] && raw[day][uid]);
    const plusDays = (key, n) => dayKey(Date.parse(key + 'T00:00:00Z') + n * DAY);

    const cohort = Object.entries(userDirectory || {})
        .filter(([, u]) => u && u.createdAt)
        .map(([uid, u]) => ({ uid, joined: dayKey(u.createdAt) }))
        .filter(u => u.joined >= firstTracked);

    const dayN = (n) => {
        const eligible = cohort.filter(u => plusDays(u.joined, n) <= today);
        const kept = eligible.filter(u => activeOn(plusDays(u.joined, n), u.uid)).length;
        return { eligible: eligible.length, kept, pct: eligible.length ? Math.round(100 * kept / eligible.length) : null };
    };
    // Came back at least once in days 1–7 (kinder than "exactly day 7" for a small community).
    const week1 = (() => {
        const eligible = cohort.filter(u => plusDays(u.joined, 7) <= today);
        const kept = eligible.filter(u => [1, 2, 3, 4, 5, 6, 7].some(n => activeOn(plusDays(u.joined, n), u.uid))).length;
        return { eligible: eligible.length, kept, pct: eligible.length ? Math.round(100 * kept / eligible.length) : null };
    })();

    const uniqueSince = (n) => {
        const set = new Set();
        for (let i = 0; i < n; i++) Object.keys(raw[plusDays(today, -i)] || {}).forEach(uid => set.add(uid));
        return set.size;
    };
    const wau = uniqueSince(7), mau = uniqueSince(30);
    let dauSum = 0;
    for (let i = 0; i < 30; i++) dauSum += Object.keys(raw[plusDays(today, -i)] || {}).length;
    const stickiness = mau ? Math.round(100 * (dauSum / 30) / mau) : null;

    return { firstTracked, cohortSize: cohort.length, d1: dayN(1), d7: dayN(7), d30: dayN(30), week1, wau, mau, stickiness };
}

function retentionCard(label, r, hint) {
    const value = r.pct === null ? '—' : `${r.pct}%`;
    const sub = r.eligible ? `${r.kept} of ${r.eligible}` : 'not enough people yet';
    return `<div class="admin-stat-card" title="${escapeHtml(hint)}"><div class="value">${value}</div><div class="label">${label}</div><div class="label" style="opacity:.7; font-size:11px;">${sub}</div></div>`;
}

function renderRetentionSection(userDirectory) {
    const r = computeRetention(userDirectory, AdminState.activeDaysRaw);
    if (!r) return '';
    return `
        <div class="admin-chart-card">
            <h3>Who comes back</h3>
            <p style="font-size:13px; color:var(--text-slate); margin:-4px 0 12px;">
                Counts people who joined since ${escapeHtml(r.firstTracked)} (${r.cohortSize} so far). Write these down before each change, then compare a few weeks later.
            </p>
            <div class="admin-stats-grid">
                ${retentionCard('Day 1 return', r.d1, 'Of people who joined at least 1 day ago, the share who opened the app the next day.')}
                ${retentionCard('Came back in week 1', r.week1, 'Opened the app again on any of the 7 days after joining.')}
                ${retentionCard('Day 7 return', r.d7, 'Opened the app exactly 7 days after joining.')}
                ${retentionCard('Day 30 return', r.d30, 'Opened the app exactly 30 days after joining.')}
                <div class="admin-stat-card" title="Different people who opened the app in the last 7 days."><div class="value">${r.wau}</div><div class="label">Active this week</div></div>
                <div class="admin-stat-card" title="Different people who opened the app in the last 30 days."><div class="value">${r.mau}</div><div class="label">Active this month</div></div>
                <div class="admin-stat-card" title="Average daily users ÷ monthly users. Higher means people come back more often."><div class="value">${r.stickiness === null ? '—' : r.stickiness + '%'}</div><div class="label">Stickiness (daily ÷ monthly)</div></div>
            </div>
        </div>`;
}

function bucketSignupsByDay(userDirectory, daysBack = 30) {
    const counts = {};
    Object.values(userDirectory).forEach(u => {
        if (!u.createdAt) return;
        const key = dayKey(u.createdAt);
        counts[key] = (counts[key] || 0) + 1;
    });
    const result = [];
    const today = new Date();
    for (let i = daysBack - 1; i >= 0; i--) {
        const d = new Date(today);
        d.setDate(d.getDate() - i);
        const key = d.toISOString().slice(0, 10);
        result.push({ date: key, count: counts[key] || 0 });
    }
    return result;
}

/* ============================================
   OVERVIEW TAB
   ============================================ */
let overviewChartInstance = null;

async function renderOverviewTab() {
    const results = await Promise.allSettled([
        fetchUserDirectory(),
        fetchAllSpacePosts(),
        fetchActiveDays(30),
        fetchQuizData(),
        fetchQuizHistory()
    ]);

    const [userDirResult, postsResult, activeDaysResult, quizDataResult, quizHistoryResult] = results;
    const userDirectory = userDirResult.status === 'fulfilled' ? userDirResult.value : {};
    const spacePosts = postsResult.status === 'fulfilled' ? postsResult.value : [];
    const activeDays = activeDaysResult.status === 'fulfilled' ? activeDaysResult.value : [];
    const currentQuizData = quizDataResult.status === 'fulfilled' ? quizDataResult.value : {};
    const quizHistory = quizHistoryResult.status === 'fulfilled' ? quizHistoryResult.value : [];

    const failures = results.filter(r => r.status === 'rejected');
    if (failures.length > 0) {
        failures.forEach(f => console.error('Overview data fetch failed:', f.reason));
    }

    const signups = bucketSignupsByDay(userDirectory, 30);
    const totalUsers = Object.keys(userDirectory).length;
    const todayKey = dayKey(Date.now());
    const activeToday = activeDays.find(d => d.date === todayKey)?.count || 0;
    const weekAgo = Date.now() - 7 * 86400000;
    const newThisWeek = Object.values(userDirectory).filter(u => u.createdAt && u.createdAt >= weekAgo).length;

    // "Rounds" counts every archived round plus the current one if it has
    // ever had a startTime set; "Attempts" sums every participant entry
    // across all of them — the same record admin.js's Quiz tab lists in
    // full under "Past Quiz Rounds".
    const totalRounds = quizHistory.length + (currentQuizData.startTime ? 1 : 0);
    const totalQuizAttempts = quizHistory.reduce((sum, r) => sum + Object.keys(r.participants || {}).length, 0)
        + Object.keys(currentQuizData.participants || {}).length;

    $('#admin-content').innerHTML = `
        ${failures.length > 0 ? `
            <div class="admin-empty-state" style="background:#fff3f0; border-radius:12px; padding:16px; margin-bottom:16px; text-align:left;">
                <p style="color:#a8562f; font-weight:600; margin-bottom:4px;"><i class="fas fa-triangle-exclamation"></i> Some data couldn't load</p>
                <p style="font-size:13px; color:var(--text-slate);">This usually means the database rules haven't been deployed yet (<code>firebase deploy --only database</code>) — see SETUP_NOTES.md. Showing whatever loaded successfully below.</p>
            </div>
        ` : ''}
        <div class="admin-stats-grid">
            <div class="admin-stat-card"><div class="value">${totalUsers}</div><div class="label">Total Users</div></div>
            <div class="admin-stat-card"><div class="value">${activeToday}</div><div class="label">Active Today</div></div>
            <div class="admin-stat-card"><div class="value">${newThisWeek}</div><div class="label">New This Week</div></div>
            <div class="admin-stat-card"><div class="value">${spacePosts.length}</div><div class="label">Space Posts</div></div>
            <div class="admin-stat-card"><div class="value">${totalRounds}</div><div class="label">Quiz Rounds</div></div>
            <div class="admin-stat-card"><div class="value">${totalQuizAttempts}</div><div class="label">Quiz Attempts</div></div>
        </div>

        ${renderRetentionSection(userDirectory)}

        <div class="admin-chart-card">
            <h3>Daily Active Users (last 30 days)</h3>
            <div class="admin-chart-wrap"><canvas id="chart-active-users"></canvas></div>
        </div>

        <div class="admin-chart-card">
            <h3>New Signups (last 30 days)</h3>
            <div class="admin-chart-wrap"><canvas id="chart-signups"></canvas></div>
        </div>
    `;

    const labels = signups.map(d => d.date.slice(5)); // MM-DD

    if (overviewChartInstance) { overviewChartInstance.forEach(c => c.destroy()); }
    overviewChartInstance = [];
    try {
        await ensureChartLibrary();
        // The admin may have moved to another tab while the library was loading.
        if (!$('#chart-active-users') || !$('#chart-signups')) return;
        const axes = {
            x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 10 } },
            y: { beginAtZero: true, ticks: { precision: 0 } }
        };
        overviewChartInstance = [
            new Chart($('#chart-active-users'), {
                type: 'line',
                data: {
                    labels,
                    datasets: [{
                        label: 'Active Users',
                        data: activeDays.map(d => d.count),
                        borderColor: '#30483A',
                        backgroundColor: 'rgba(48,72,58,0.12)',
                        fill: true,
                        tension: 0.3
                    }]
                },
                options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: axes }
            }),
            new Chart($('#chart-signups'), {
                type: 'bar',
                data: {
                    labels,
                    datasets: [{
                        label: 'New Signups',
                        data: signups.map(d => d.count),
                        backgroundColor: '#C7A65A'
                    }]
                },
                options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: axes }
            })
        ];
    } catch (error) {
        // Stat cards above are already rendered — a chart library hiccup
        // (CDN blocked, ad-blocker, etc.) should never take those down
        // with it. Just show a small inline note where the charts would be.
        console.error('Error rendering charts:', error);
        $$('.admin-chart-wrap').forEach(wrap => {
            wrap.innerHTML = `<p class="text-muted" style="padding-top:20px;">Charts couldn't load. Check your connection and <a href="#" onclick="renderTab('overview'); return false;">try again</a>.</p>`;
        });
    }
}

/** Chart.js normally arrives with the page (admin.html). If that host was
    unreachable, try a second one before giving up on the graphs. */
let chartLibraryLoading = null;
function ensureChartLibrary() {
    if (typeof Chart !== 'undefined') return Promise.resolve();
    if (!chartLibraryLoading) {
        chartLibraryLoading = new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = 'https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js';
            script.onload = () => (typeof Chart !== 'undefined' ? resolve() : reject(new Error('Chart.js did not load')));
            script.onerror = () => reject(new Error('Chart.js did not load'));
            document.head.appendChild(script);
        }).catch(error => { chartLibraryLoading = null; throw error; });
    }
    return chartLibraryLoading;
}

/* ============================================
   USERS TAB
   ============================================ */
const USER_SORTS = {
    newest: { label: 'Newest first', column: 'createdAt', compare: (a, b) => (b.createdAt || 0) - (a.createdAt || 0) },
    oldest: { label: 'Oldest first', column: 'createdAt', compare: (a, b) => (a.createdAt || Infinity) - (b.createdAt || Infinity) },
    active: { label: 'Recently active', column: 'lastActiveAt', compare: (a, b) => (b.lastActiveAt || 0) - (a.lastActiveAt || 0) },
    inactive: { label: 'Least recently active', column: 'lastActiveAt', compare: (a, b) => (a.lastActiveAt || 0) - (b.lastActiveAt || 0) },
    nameAz: { label: 'Name A–Z', column: 'username', compare: (a, b) => userSortName(a).localeCompare(userSortName(b)) },
    nameZa: { label: 'Name Z–A', column: 'username', compare: (a, b) => userSortName(b).localeCompare(userSortName(a)) },
    emailAz: { label: 'Email A–Z', column: 'email', compare: (a, b) => (!a.email - !b.email) || (a.email || '').toLowerCase().localeCompare((b.email || '').toLowerCase()) },
    emailZa: { label: 'Email Z–A', column: 'email', compare: (a, b) => (b.email || '').toLowerCase().localeCompare((a.email || '').toLowerCase()) }
};
// Tapping a column heading flips between that column's two orders.
const USER_COLUMN_SORTS = { username: ['nameAz', 'nameZa'], email: ['emailAz', 'emailZa'], createdAt: ['newest', 'oldest'], lastActiveAt: ['active', 'inactive'] };
const usersView = { query: '', sort: 'newest' };

function userSortName(u) { return (u.username || 'User').trim().toLowerCase(); }

async function renderUsersTab() {
    // Status and last seen are for this page only — members never see "offline" or "last seen".
    const [userDirectory, cards] = await Promise.all([
        fetchUserDirectory(),
        database.ref('publicProfiles').once('value').then(snap => snap.val() || {}).catch(() => ({}))
    ]);
    const now = Date.now();
    const users = Object.entries(userDirectory).map(([uid, u]) => {
        const presence = cards[uid] && cards[uid].presence;
        const status = typeof Presence !== 'undefined' ? Presence.adminStatus(presence, u.lastActiveAt, now) : { state: 'offline', lastSeen: u.lastActiveAt || null };
        return { uid, ...u, status: status.state, lastActiveAt: Math.max(u.lastActiveAt || 0, (presence && typeof presence.at === 'number' && presence.at) || 0) || u.lastActiveAt };
    });
    if (!USER_SORTS[usersView.sort]) usersView.sort = 'newest';

    const heading = (column, label) => `<th class="sortable" data-sort-column="${column}">${label}<i class="fas fa-sort"></i></th>`;

    $('#admin-content').innerHTML = `
        <div class="admin-panel">
            <div class="admin-panel-header">
                <h2 style="margin:0;">Users (${users.length})</h2>
                <button class="btn btn-outline btn-sm" id="users-refresh-btn"><i class="fas fa-rotate-right"></i> Refresh</button>
            </div>
            <div class="admin-users-tools">
                <div class="admin-users-search">
                    <i class="fas fa-magnifying-glass"></i>
                    <input type="search" id="user-search-input" class="admin-search-input" placeholder="Search by name or email…" autocomplete="off" value="${escapeHtml(usersView.query)}">
                </div>
                <select id="user-sort-select" class="admin-sort-select" aria-label="Sort users">
                    ${Object.entries(USER_SORTS).map(([key, s]) => `<option value="${key}">Sort: ${s.label}</option>`).join('')}
                </select>
            </div>
            <div class="admin-users-count" id="users-count"></div>
            <div class="admin-table-wrap">
                <table class="admin-table">
                    <thead>
                        <tr>${heading('username', 'Username')}${heading('email', 'Email')}${heading('createdAt', 'Joined')}<th>Status</th>${heading('lastActiveAt', 'Last Seen')}<th></th></tr>
                    </thead>
                    <tbody id="users-table-body"></tbody>
                </table>
            </div>
        </div>
    `;

    const draw = () => {
        const q = usersView.query.trim().toLowerCase();
        const sort = USER_SORTS[usersView.sort];
        const shown = (!q ? users.slice() : users.filter(u =>
            (u.username || '').toLowerCase().includes(q) || (u.email || '').toLowerCase().includes(q)
        )).sort((a, b) => sort.compare(a, b) || userSortName(a).localeCompare(userSortName(b)));
        $('#users-table-body').innerHTML = usersTableRowsHTML(shown);
        $('#users-count').textContent = q
            ? `Showing ${shown.length} of ${users.length} · ${sort.label}`
            : `${users.length} ${users.length === 1 ? 'user' : 'users'} · ${sort.label}`;
        $('#user-sort-select').value = usersView.sort;
        $$('#admin-content th.sortable').forEach(th => {
            const pair = USER_COLUMN_SORTS[th.dataset.sortColumn];
            const at = pair.indexOf(usersView.sort);
            th.classList.toggle('sorted', at >= 0);
            // "Up" = small-to-large: A–Z for text, oldest first for dates.
            const up = usersView.sort === 'nameAz' || usersView.sort === 'emailAz' || usersView.sort === 'oldest' || usersView.sort === 'inactive';
            th.querySelector('i').className = 'fas ' + (at < 0 ? 'fa-sort' : (up ? 'fa-sort-up' : 'fa-sort-down'));
        });
    };

    $('#user-search-input').addEventListener('input', (e) => { usersView.query = e.target.value; draw(); });
    $('#user-sort-select').addEventListener('change', (e) => { usersView.sort = e.target.value; draw(); });
    $$('#admin-content th.sortable').forEach(th => th.addEventListener('click', () => {
        const pair = USER_COLUMN_SORTS[th.dataset.sortColumn];
        usersView.sort = usersView.sort === pair[0] ? pair[1] : pair[0];
        draw();
    }));
    $('#users-refresh-btn').addEventListener('click', async () => {
        await fetchUserDirectory(true);
        if (AdminState.activeTab === 'users') renderTab('users');
    });
    draw();
}

function usersTableRowsHTML(users) {
    if (users.length === 0) return `<tr><td colspan="6" class="admin-loading-row">No users found.</td></tr>`;
    const statusCell = (u) => u.status === 'online' || u.status === 'away'
        ? `<span class="user-status user-status-${u.status}"><i></i>${u.status === 'online' ? 'Online' : 'Away'}</span>`
        : '<span class="user-status user-status-offline"><i></i>Offline</span>';
    const lastSeen = (u) => u.status === 'online' ? 'Now' : (u.lastActiveAt ? new Date(u.lastActiveAt).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—');
    return users.map(u => `
        <tr>
            <td>${escapeHtml(u.username || 'User')}</td>
            <td>${escapeHtml(u.email || '—')}</td>
            <td>${formatDate(u.createdAt)}</td>
            <td>${statusCell(u)}</td>
            <td>${lastSeen(u)}</td>
            <td><button class="admin-icon-btn" title="Send notification" onclick="jumpToNotifyUser('${u.uid}', '${escapeHtml((u.username || 'User').replace(/'/g, "\\'"))}')"><i class="fas fa-bell"></i></button></td>
        </tr>
    `).join('');
}

function jumpToNotifyUser(uid, username) {
    renderTab('notifications');
    setTimeout(() => openComposeNotificationModal(uid, username), 50);
}

/* ============================================
   NOTIFICATIONS TAB
   ============================================ */
async function renderNotificationsTab() {
    $('#admin-content').innerHTML = `
        <div class="admin-panel">
            <h2>Send Notification</h2>
            <p class="text-muted" style="margin-bottom:16px;">Delivered to each recipient's in-app notifications, and — with "Pop up on phones" ticked — as a pop-up notification on their Android phone and browsers straight away, even when GraceGuide is closed. On Android it uses the "Important Updates" category (users can turn it off there); tapping it opens the screen you choose.</p>
            <button id="compose-notif-btn" class="btn btn-primary"><i class="fas fa-paper-plane"></i> Compose Notification</button>
        </div>
    `;

    $('#compose-notif-btn').addEventListener('click', () => openComposeNotificationModal());
}

/** Opens the notification composer as an actual cancelable modal
    (reusing the shared admin-modal-container) instead of an inline
    form with no way to back out. Pass a uid/username to pre-target a
    specific user (used by the Users tab's quick "notify" action). */
async function openComposeNotificationModal(presetUid = null, presetUsername = null) {
    const [userDirectory, serverPush] = await Promise.all([fetchUserDirectory(), isServerPushActive()]);
    const users = Object.entries(userDirectory).map(([uid, u]) => ({ uid, ...u }))
        .sort((a, b) => (a.username || '').localeCompare(b.username || ''));

    showAdminModal(`
        <h3 style="margin-bottom: 16px;">Compose Notification</h3>
        <div class="admin-form-row">
            <label>Send to</label>
            <select id="notif-target-type" class="form-select">
                <option value="all" ${!presetUid ? 'selected' : ''}>Everyone (general broadcast)</option>
                <option value="specific" ${presetUid ? 'selected' : ''}>A specific user</option>
            </select>
        </div>
        <div class="admin-form-row ${presetUid ? '' : 'hidden'}" id="notif-target-user-row">
            <label>User</label>
            <select id="notif-target-user" class="form-select">
                ${users.map(u => `<option value="${u.uid}" ${u.uid === presetUid ? 'selected' : ''}>${escapeHtml(u.username || 'User')} (${escapeHtml(u.email || '')})</option>`).join('')}
            </select>
        </div>
        <div class="admin-form-row">
            <label>Title (optional)</label>
            <input type="text" id="notif-title" class="form-input" maxlength="60" placeholder="GraceGuide">
        </div>
        <div class="admin-form-row">
            <label>Message</label>
            <textarea id="notif-message" class="form-textarea" rows="3" placeholder="e.g. New study plan just dropped — check it out!"></textarea>
        </div>
        <div class="admin-form-row">
            <label>When tapped, open</label>
            <select id="notif-route" class="form-select">
                ${NOTIFICATION_ROUTES.map(r => `<option value="${r.value}">${escapeHtml(r.label)}</option>`).join('')}
            </select>
        </div>
        ${serverPush ? `
        <div class="admin-push-toggle" style="cursor:default;">
            <i class="fas fa-circle-check" style="color:#30483A; margin-top:3px;"></i>
            <span><strong>Pops up on phones automatically</strong> — the GraceGuide server delivers it as a push notification, even when the app is closed.</span>
        </div>` : `
        <label class="admin-push-toggle">
            <input type="checkbox" id="notif-push" checked>
            <span><strong>Pop up on phones</strong> — also send it as a push notification, so it appears on screen even when GraceGuide is closed.
            ${hasPushAccess() ? '' : 'Google will confirm it\'s you (the project owner) — after the first time this closes by itself. Deploy the push server (deploy-firebase.ps1) to skip this step entirely.'}</span>
        </label>`}
        <div class="flex gap-2" style="display:flex; gap:8px;">
            <button id="notif-cancel-btn" class="btn btn-outline" style="flex:1;">Cancel</button>
            <button id="notif-send-btn" class="btn btn-primary" style="flex:1;"><i class="fas fa-paper-plane"></i> Send</button>
        </div>
    `);

    $('#notif-target-type').addEventListener('change', (e) => {
        $('#notif-target-user-row').classList.toggle('hidden', e.target.value !== 'specific');
    });

    $('#notif-cancel-btn').addEventListener('click', () => closeAdminModal());

    $('#notif-send-btn').addEventListener('click', async () => {
        const message = $('#notif-message').value.trim();
        if (!message) { showAdminToast('Please write a message first.', 'error'); return; }

        const targetType = $('#notif-target-type').value;
        const title = $('#notif-title').value.trim();
        const route = $('#notif-route').value;
        // With the push server deployed it sends the pop-ups; otherwise this page does.
        const wantPush = !serverPush && $('#notif-push') && $('#notif-push').checked;
        const btn = $('#notif-send-btn');
        btn.disabled = true;
        btn.innerHTML = `<i class="fas fa-circle-notch fa-spin"></i> Sending…`;
        const resetBtn = () => { btn.disabled = false; btn.innerHTML = `<i class="fas fa-paper-plane"></i> Send`; };

        // Google's confirmation popup must open straight from this click, before anything else is awaited.
        let pushToken = null;
        if (wantPush) {
            try {
                pushToken = await getPushAccessToken();
            } catch (error) {
                console.warn('Push access not granted:', error);
                const cancelled = /popup-closed|cancelled-popup|user-cancelled/.test(error && error.code || '');
                if (!confirm(`${cancelled ? 'Google confirmation was cancelled' : 'Could not get permission to send pop-ups'}.\n\nSend as an in-app notification only?`)) { resetBtn(); return; }
            }
        }

        try {
            const uids = targetType === 'specific' ? [$('#notif-target-user').value] : Object.keys(userDirectory);
            const results = await runLimited(uids, 8, uid => sendAdminNotification(uid, message, title, route, pushToken));
            const devices = results.reduce((sum, r) => sum + (r ? r.pushed : 0), 0);
            const who = uids.length === 1 ? 'Notification sent' : `Notification sent to ${uids.length} users`;
            showAdminToast(serverPush ? `${who} · pop-ups sent by the server.` : pushToken ? `${who} · popped up on ${devices} device${devices === 1 ? '' : 's'}.` : `${who} (in-app).`, 'success');
            closeAdminModal();
        } catch (error) {
            console.error('Error sending notification:', error);
            showAdminToast(error instanceof PushPermissionError ? error.message : 'Failed to send notification.', 'error');
            resetBtn();
        }
    });
}

/** Screens a notification can open (web hash routes — the Android app
    understands the same routes, so one value works on both). */
const NOTIFICATION_ROUTES = [
    { value: 'home', label: 'Home' },
    { value: 'devotional', label: 'Daily Devotional' },
    { value: 'bible', label: 'Bible' },
    { value: 'planner', label: 'Study Planner' },
    { value: 'quiz', label: 'Weekly Quiz' },
    { value: 'ask', label: 'Shepherd' },
    { value: 'space', label: 'Space' },
    { value: 'community', label: 'Forum' },
    { value: 'messages', label: 'Chats' },
    { value: 'talk-to-someone', label: 'Talk to Someone' },
    { value: 'settings', label: 'Settings' }
];

/** Writes the in-app notification; with `pushToken`, also pops it up on the
    user's phones/browsers right away. Returns { key, pushed } where pushed is
    the number of devices FCM accepted the push for. */
async function sendAdminNotification(uid, message, title = '', route = 'home', pushToken = null) {
    const notification = {
        type: 'admin_broadcast',
        message,
        route: route || 'home',
        fromUid: AdminState.user.uid,
        read: false,
        timestamp: Date.now()
    };
    if (title) notification.title = title;
    const ref = await database.ref(`users/${uid}/notifications`).push(notification);
    let pushed = 0;
    if (pushToken) pushed = await deliverPush(uid, ref.key, notification, pushToken);
    return { key: ref.key, pushed };
}

/* ============================================
   PHONE PUSH (Firebase Cloud Messaging HTTP v1)
   Sends admin notifications as real pop-ups straight from this page, so
   they arrive even when the app is closed — no Cloud Function or paid
   plan needed. Sending requires a Google account with permission on the
   Firebase project (Owner/Editor, or the "Firebase Cloud Messaging Admin"
   role): the admin confirms it with Google once an hour. The Android app
   de-duplicates by notification key, so if the Cloud Function is also
   deployed users still see each notification only once.
   ============================================ */
const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
let pushAuth = { token: null, expiresAt: 0 };

function hasPushAccess() { return !!pushAuth.token && Date.now() < pushAuth.expiresAt; }

/** True once the Cloud Function (functions/index.js) is delivering pushes — it
    stamps appConfig/serverPushLastSeen on every send (deploy-firebase.ps1 sets
    it at deploy time too). Then the page never needs a Google sign-in. */
async function isServerPushActive() {
    try {
        const seen = (await database.ref('appConfig/serverPushLastSeen').once('value')).val();
        return typeof seen === 'number' && Date.now() - seen < 14 * 24 * 60 * 60 * 1000;
    } catch (e) {
        return false;
    }
}

/** Google sign-in in a separate Firebase app instance, so the admin's own
    session on this page is untouched. Must be called straight from a click. */
async function getPushAccessToken() {
    if (hasPushAccess()) return pushAuth.token;
    const app = firebase.apps.find(a => a.name === 'push-sender') || firebase.initializeApp(firebaseConfig, 'push-sender');
    const provider = new firebase.auth.GoogleAuthProvider();
    provider.addScope(FCM_SCOPE);
    // No forced account picker: after the first consent Google completes the
    // popup by itself, so the hourly refresh is just a brief flash.
    const result = await app.auth().signInWithPopup(provider);
    const token = result.credential && result.credential.accessToken;
    app.auth().signOut().catch(() => {});
    if (!token) throw new Error('Google did not grant messaging access.');
    pushAuth = { token, expiresAt: Date.now() + 50 * 60 * 1000 };
    return token;
}

class PushPermissionError extends Error {}

/** Pushes one inbox entry to every device registered under users/{uid}/fcmTokens. */
async function deliverPush(uid, key, n, accessToken) {
    let tokens = {};
    try {
        tokens = (await database.ref(`users/${uid}/fcmTokens`).once('value')).val() || {};
    } catch (e) {
        console.warn('Cannot read push tokens (publish the updated database.rules.json):', e);
        return 0;
    }
    const title = n.title || 'GraceGuide';
    const route = (n.route || 'home').replace(/^\/?#?\/?/, '');
    const webLink = `${location.origin}${location.pathname.replace(/admin\.html$/, '')}#/${route}`;
    let pushed = 0;
    for (const [token, meta] of Object.entries(tokens)) {
        const android = meta && typeof meta === 'object' && meta.platform === 'android';
        const message = android ? {
            token,
            // Data-only + high priority: the app wakes up (even when swiped away) and
            // shows it as a heads-up notification on its "Important Updates" channel.
            android: { priority: 'HIGH', ttl: '86400s' },
            data: {
                notifKey: key, type: n.type, title, body: n.message, route,
                fromUid: n.fromUid || '', timestamp: String(n.timestamp)
            }
        } : {
            token,
            notification: { title, body: n.message },
            webpush: {
                notification: { icon: '/img/icons/icon-192.png', tag: key },
                fcm_options: { link: webLink }
            },
            data: { type: n.type, url: `/#/${route}` }
        };
        const res = await fetch(`https://fcm.googleapis.com/v1/projects/${firebaseConfig.projectId}/messages:send`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ message })
        });
        if (res.ok) { pushed++; continue; }
        if (res.status === 401 || res.status === 403) {
            pushAuth = { token: null, expiresAt: 0 };
            throw new PushPermissionError('That Google account can\'t send notifications for this Firebase project. Use an Owner/Editor account of graceguide-8d9f5.');
        }
        // 404 / UNREGISTERED: an uninstalled app or expired browser token — skip it.
    }
    return pushed;
}

/** Runs `fn` over `items` with limited parallelism (large broadcasts). */
async function runLimited(items, limit, fn) {
    const results = [];
    let i = 0;
    const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (i < items.length) {
            const idx = i++;
            results[idx] = await fn(items[idx]);
        }
    });
    await Promise.all(workers);
    return results;
}

/* ============================================
   QUIZ TAB
   ============================================ */
async function renderQuizTab() {
    const data = await fetchQuizData();
    const history = await fetchQuizHistory();
    const startTime = data.startTime || null;
    const timerMinutes = data.timerMinutes || 25;
    const concentration = data.concentration || [];
    const questions = data.questions || [];
    const participants = Object.entries(data.participants || {}).map(([uid, p]) => ({ uid, ...p }))
        .sort((a, b) => (b.score - a.score) || ((a.timeTakenSeconds ?? 9e9) - (b.timeTakenSeconds ?? 9e9)));

    const startTimeLocal = startTime ? new Date(startTime - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '';

    $('#admin-content').innerHTML = `
        <div class="admin-panel">
            <h2>Quiz Schedule</h2>
            <div class="admin-form-grid">
                <div class="admin-form-row">
                    <label>Start date &amp; time (D-Day)</label>
                    <input type="datetime-local" id="quiz-start-time" class="form-input" value="${startTimeLocal}">
                </div>
                <div class="admin-form-row">
                    <label>Per-attempt timer (minutes)</label>
                    <input type="number" id="quiz-timer-minutes" class="form-input" value="${timerMinutes}" min="1" max="180">
                </div>
            </div>
            <p class="text-muted" style="font-size:12px; margin-bottom:12px;">Saving a NEW date automatically archives the current round's participants and starts a fresh leaderboard.</p>
            <button id="quiz-save-schedule-btn" class="btn btn-primary"><i class="fas fa-floppy-disk"></i> Save Schedule</button>
        </div>

        <div class="admin-panel">
            <div class="admin-panel-header">
                <h2>Area of Concentration</h2>
                <button class="btn btn-outline btn-sm" onclick="addConcentrationRow()"><i class="fas fa-plus"></i> Add</button>
            </div>
            <div class="admin-form-row mb-2">
                <label>Generate with AI — pick a theme, AI stays on it</label>
                <div style="display:flex; gap:8px;">
                    <input type="text" id="concentration-ai-theme" class="form-input" placeholder="e.g. Faith under trial, The life of David, Forgiveness" style="flex:1;">
                    <input type="number" id="concentration-ai-count" class="form-input" value="6" min="2" max="12" style="max-width:76px;" title="Number of items">
                </div>
                <button id="concentration-ai-generate-btn" class="btn btn-gold btn-sm mt-2"><i class="fas fa-wand-magic-sparkles"></i> Generate with AI</button>
                <p class="text-muted" style="font-size:11px; margin-top:6px;">Replaces the list below with a fresh set of chapters all tied to the theme — review/edit before saving.</p>
            </div>
            <div id="concentration-list">
                ${concentration.map((c, i) => concentrationRowHTML(c, i)).join('') || '<p class="text-muted">No prep items yet.</p>'}
            </div>
            <button id="quiz-save-concentration-btn" class="btn btn-outline btn-sm mt-2">Save Concentration List</button>
        </div>

        <div class="admin-panel">
            <h2>Generate Questions with AI</h2>
            <div class="admin-form-grid">
                <div class="admin-form-row">
                    <label>Difficulty</label>
                    <select id="ai-difficulty" class="form-select">
                        <option value="easy">Easy</option>
                        <option value="medium" selected>Medium</option>
                        <option value="hard">Hard</option>
                    </select>
                </div>
                <div class="admin-form-row">
                    <label>Number of questions</label>
                    <input type="number" id="ai-question-count" class="form-input" value="10" min="1" max="30">
                </div>
            </div>
            <div class="admin-form-row">
                <label>Topic / scope (optional — defaults to the Area of Concentration above)</label>
                <input type="text" id="ai-topic" class="form-input" placeholder="e.g. The Exodus story, Moses' life">
            </div>
            <button id="ai-generate-btn" class="btn btn-gold"><i class="fas fa-wand-magic-sparkles"></i> Generate</button>
            <div id="ai-generated-preview" class="mt-3"></div>
        </div>

        <div class="admin-panel">
            <div class="admin-panel-header">
                <h2>Questions (${questions.length})</h2>
                <button class="btn btn-outline btn-sm" onclick="addManualQuestion()"><i class="fas fa-plus"></i> Add Manually</button>
            </div>
            <div id="questions-list">
                ${questions.map((q, i) => questionCardHTML(q, i)).join('') || '<p class="text-muted">No questions yet.</p>'}
            </div>
            <button id="quiz-save-questions-btn" class="btn btn-primary mt-2"><i class="fas fa-floppy-disk"></i> Save Questions</button>
        </div>

        <div class="admin-panel">
            <div class="admin-panel-header">
                <h2>Leaderboard (${participants.length})</h2>
                <button class="btn btn-outline btn-sm" onclick="clearLeaderboard()"><i class="fas fa-broom"></i> Clear</button>
            </div>
            <div class="admin-table-wrap">
                <table class="admin-table">
                    <thead><tr><th>#</th><th>Name</th><th>Score</th><th>Time Taken</th></tr></thead>
                    <tbody>
                        ${participants.length > 0 ? participants.map((p, i) => `
                            <tr>
                                <td>${i + 1}</td>
                                <td>${escapeHtml(p.name || 'Anonymous')}</td>
                                <td>${p.score}/${p.total}</td>
                                <td>${p.timeTakenSeconds ? Math.round(p.timeTakenSeconds / 60) + ' min' : '—'}</td>
                            </tr>
                        `).join('') : `<tr><td colspan="4" class="admin-loading-row">No participants yet.</td></tr>`}
                    </tbody>
                </table>
            </div>
        </div>

        <div class="admin-panel">
            <h2>Past Quiz Rounds (${history.length})</h2>
            <p class="text-muted" style="font-size:12px; margin-bottom:12px;">Every round that's been archived — a new round is archived here automatically each time you save a new schedule date above.</p>
            <div class="admin-table-wrap">
                <table class="admin-table">
                    <thead><tr><th>Date</th><th>Questions</th><th>Concentration</th><th>Participants</th><th></th></tr></thead>
                    <tbody>
                        ${history.length > 0 ? history.map(round => `
                            <tr>
                                <td>${formatDate(round.startTime)}</td>
                                <td>${(round.questions || []).length}</td>
                                <td>${(round.concentration || []).length}</td>
                                <td>${Object.keys(round.participants || {}).length}</td>
                                <td><button class="btn btn-outline btn-sm" onclick="viewQuizHistoryRound(${round.startTime})">View</button></td>
                            </tr>
                        `).join('') : `<tr><td colspan="5" class="admin-loading-row">No past rounds yet.</td></tr>`}
                    </tbody>
                </table>
            </div>
        </div>
    `;

    $('#quiz-save-schedule-btn').addEventListener('click', saveQuizSchedule);
    $('#quiz-save-concentration-btn').addEventListener('click', saveConcentrationList);
    $('#concentration-ai-generate-btn').addEventListener('click', generateConcentrationWithAI);
    $('#quiz-save-questions-btn').addEventListener('click', saveQuestionsList);
    $('#ai-generate-btn').addEventListener('click', generateQuestionsWithAI);

    AdminState.generatedQuestions = [];
    workingQuestions = null;
}

function concentrationRowHTML(c, i) {
    return `
        <div class="admin-form-grid mb-2" data-concentration-row="${i}" style="align-items:center;">
            <input type="text" class="form-input concentration-character" placeholder="Character (e.g. Moses)" value="${escapeHtml(c.character || '')}">
            <input type="text" class="form-input concentration-book" placeholder="Book (e.g. Exodus)" value="${escapeHtml(c.book || '')}">
            <input type="number" class="form-input concentration-chapter" placeholder="Chapter" value="${c.chapter || ''}">
            <input type="text" class="form-input concentration-reference" placeholder="Reference label (e.g. Exodus 1-14)" value="${escapeHtml(c.reference || '')}">
            <button class="admin-icon-btn danger" onclick="this.closest('[data-concentration-row]').remove()"><i class="fas fa-trash"></i></button>
        </div>
    `;
}

function addConcentrationRow() {
    const list = $('#concentration-list');
    if (list.querySelector('.text-muted')) list.innerHTML = '';
    const i = $$('[data-concentration-row]', list).length;
    list.insertAdjacentHTML('beforeend', concentrationRowHTML({}, i));
}

/** Generates a fresh Area of Concentration list, all tied to one
    admin-supplied theme, via AI. Replaces the currently staged rows
    (not yet saved to Firebase — same as any other manual edit, nothing
    persists until "Save Concentration List" is clicked) so the admin
    can review/tweak the generated set before committing it. */
async function generateConcentrationWithAI() {
    const theme = $('#concentration-ai-theme').value.trim();
    if (!theme) { showAdminToast('Enter a theme first.', 'warning'); return; }
    const count = Math.min(12, Math.max(2, parseInt($('#concentration-ai-count').value) || 6));

    const btn = $('#concentration-ai-generate-btn');
    btn.disabled = true;
    btn.innerHTML = `<i class="fas fa-circle-notch fa-spin"></i> Generating…`;

    const promptText = `Create a Bible study "Area of Concentration" reading list of exactly ${count} items, all staying tightly focused on one unifying theme: "${theme}".
Every single item must clearly illustrate this theme — do not drift into unrelated topics. Choose a good spread of different Bible characters/books/testaments where possible, as long as each one still fits the theme.
Respond with ONLY a JSON array (no markdown, no code fences, no commentary) of exactly ${count} objects, each with these exact fields:
- "character": the key Bible character or figure central to this passage (e.g. "Moses")
- "book": the Bible book name exactly as it appears in a standard Bible (e.g. "Exodus")
- "chapter": the chapter NUMBER (integer) where this passage begins
- "reference": a short human-readable reference label (e.g. "Exodus 14" or "Exodus 1-14")`;

    try {
        const response = await fetch(DEEPSEEK_API_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${DEEPSEEK_API_KEY}` },
            body: JSON.stringify({
                model: 'deepseek-chat',
                messages: [
                    { role: 'system', content: 'You generate structured Bible study reading lists. You always respond with strictly valid JSON only — no markdown formatting, no code fences, no extra text before or after the JSON array.' },
                    { role: 'user', content: promptText }
                ],
                temperature: 0.75,
                max_tokens: Math.min(2000, count * 120)
            })
        });

        if (!response.ok) throw new Error('AI request failed');
        const data = await response.json();
        let raw = data.choices[0].message.content.trim();
        raw = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
        const arrayMatch = raw.match(/\[[\s\S]*\]/);
        const parsed = JSON.parse(arrayMatch ? arrayMatch[0] : raw);

        const clean = parsed
            .filter(item => item && item.book && item.chapter)
            .slice(0, count)
            .map(item => ({
                character: typeof item.character === 'string' ? item.character.trim() : '',
                book: typeof item.book === 'string' ? item.book.trim() : '',
                chapter: parseInt(item.chapter) || 1,
                reference: (typeof item.reference === 'string' && item.reference.trim())
                    ? item.reference.trim()
                    : `${item.book} ${item.chapter}`.trim()
            }));

        if (clean.length === 0) throw new Error('No usable items in AI response');

        const list = $('#concentration-list');
        list.innerHTML = clean.map((c, i) => concentrationRowHTML(c, i)).join('');
        showAdminToast(`Generated ${clean.length} items on "${theme}" — review below, then Save.`, 'success');
    } catch (error) {
        console.error(error);
        showAdminToast('AI generation failed. Please try again.', 'error');
    } finally {
        btn.disabled = false;
        btn.innerHTML = `<i class="fas fa-wand-magic-sparkles"></i> Generate with AI`;
    }
}

async function saveConcentrationList() {
    const rows = $$('[data-concentration-row]');
    const concentration = rows.map(row => ({
        character: $('.concentration-character', row).value.trim(),
        book: $('.concentration-book', row).value.trim(),
        chapter: parseInt($('.concentration-chapter', row).value) || 1,
        reference: $('.concentration-reference', row).value.trim()
    })).filter(c => c.character || c.reference);

    try {
        await database.ref('quizCompetition/current/concentration').set(concentration);
        AdminState.quizData.concentration = concentration;
        showAdminToast('Concentration list saved.', 'success');
    } catch (error) {
        console.error(error);
        showAdminToast('Failed to save.', 'error');
    }
}

function questionCardHTML(q, i, context = 'bank') {
    const readOnly = context === 'history';
    return `
        <div class="admin-question-card" data-question-index="${i}">
            <div class="q-text">${i + 1}. ${escapeHtml(q.question)}</div>
            <div class="admin-question-options">
                ${(q.options || []).map((opt, oi) => `
                    <div class="admin-question-option ${oi === q.correctIndex ? 'correct' : ''}">${escapeHtml(opt)}</div>
                `).join('')}
            </div>
            <div class="admin-question-verse">
                <i class="fas fa-book-bible"></i>
                ${q.verseReference ? `<span>${escapeHtml(q.verseReference)}${q.verseText ? ` — "${escapeHtml(q.verseText)}"` : ''}</span>` : `<span class="text-muted">No supporting verse set</span>`}
                ${readOnly ? '' : `<button class="admin-icon-btn" title="Edit supporting verse" onclick="editQuestionVerse(${i}, '${context}')"><i class="fas fa-pen"></i></button>`}
            </div>
            ${readOnly ? '' : `
                <div class="admin-question-actions">
                    <button class="admin-icon-btn danger" onclick="removeQuestion(${i})"><i class="fas fa-trash"></i></button>
                </div>
            `}
        </div>
    `;
}

async function editQuestionVerse(index, context) {
    const targetList = context === 'preview' ? AdminState.generatedQuestions : await ensureWorkingQuestions();
    const q = targetList[index];
    if (!q) return;

    const reference = prompt('Supporting verse reference (e.g. "John 3:16"), or leave blank to remove:', q.verseReference || '');
    if (reference === null) return; // cancelled
    q.verseReference = reference.trim();

    if (q.verseReference) {
        const verseText = prompt('Optional short verse text to show alongside the reference (leave blank to skip):', q.verseText || '');
        q.verseText = verseText === null ? (q.verseText || '') : verseText.trim();
    } else {
        q.verseText = '';
    }

    if (context === 'preview') {
        renderGeneratedPreview(AdminState.generatedQuestions);
    } else {
        refreshQuestionsList(targetList);
    }
}

let workingQuestions = null;

async function ensureWorkingQuestions() {
    if (!workingQuestions) {
        const data = await fetchQuizData();
        workingQuestions = [...(data.questions || [])];
    }
    return workingQuestions;
}

async function removeQuestion(index) {
    const questions = await ensureWorkingQuestions();
    questions.splice(index, 1);
    refreshQuestionsList(questions);
}

function refreshQuestionsList(questions) {
    const list = $('#questions-list');
    const header = $('h2', list.closest('.admin-panel'));
    if (header) header.textContent = `Questions (${questions.length})`;
    list.innerHTML = questions.map((q, i) => questionCardHTML(q, i)).join('') || '<p class="text-muted">No questions yet.</p>';
}

async function addManualQuestion() {
    const question = prompt('Question text:');
    if (!question) return;
    const options = [];
    for (let i = 1; i <= 4; i++) {
        const opt = prompt(`Option ${i}:`);
        if (!opt) { showAdminToast('All 4 options are required — cancelled.', 'warning'); return; }
        options.push(opt);
    }
    const correctInput = prompt('Which option is correct? Enter 1-4:', '1');
    const correctIndex = Math.min(3, Math.max(0, (parseInt(correctInput) || 1) - 1));
    const verseReference = (prompt('Supporting verse reference (optional, e.g. "John 3:16"):', '') || '').trim();
    const verseText = verseReference ? (prompt('Optional short verse text to show with it (leave blank to skip):', '') || '').trim() : '';

    const questions = await ensureWorkingQuestions();
    questions.push({ question, options, correctIndex, verseReference, verseText });
    refreshQuestionsList(questions);
}

async function saveQuestionsList() {
    const questions = workingQuestions || (await fetchQuizData()).questions || [];
    try {
        await database.ref('quizCompetition/current/questions').set(questions);
        AdminState.quizData.questions = questions;
        workingQuestions = null;
        showAdminToast('Questions saved.', 'success');
    } catch (error) {
        console.error(error);
        showAdminToast('Failed to save questions.', 'error');
    }
}

async function saveQuizSchedule() {
    const localValue = $('#quiz-start-time').value;
    const timerMinutes = parseInt($('#quiz-timer-minutes').value) || 25;
    if (!localValue) { showAdminToast('Please pick a start date and time.', 'error'); return; }

    const newStartTime = new Date(localValue).getTime();
    const oldData = await fetchQuizData(true);
    const oldStartTime = oldData.startTime;
    const isNewRound = oldStartTime && oldStartTime !== newStartTime;

    try {
        if (isNewRound) {
            // Archive the OUTGOING round's full record — questions,
            // concentration list, and whatever participants it had
            // (even none) — before resetting current for the new round.
            await database.ref(`quizCompetition/history/${oldStartTime}`).set({
                startTime: oldStartTime,
                questions: oldData.questions || [],
                concentration: oldData.concentration || [],
                participants: oldData.participants || {}
            });
            // .update() with null clears each field entirely — the new
            // round starts with a clean slate rather than inheriting the
            // previous round's prep list/questions.
            await database.ref('quizCompetition/current').update({
                startTime: newStartTime,
                timerMinutes,
                questions: null,
                concentration: null,
                participants: null
            });
        } else {
            // Same date (e.g. just editing the timer) — not a new round,
            // so nothing to archive or reset.
            await database.ref('quizCompetition/current').update({
                startTime: newStartTime,
                timerMinutes
            });
        }
        AdminState.quizData = null;
        AdminState.quizHistory = null; // force a refetch so the new archived round shows up
        showAdminToast(isNewRound ? 'New round started — previous questions and concentration list archived.' : 'Quiz schedule saved.', 'success');
        renderTab('quiz');
    } catch (error) {
        console.error(error);
        showAdminToast('Failed to save schedule.', 'error');
    }
}

function viewQuizHistoryRound(startTime) {
    const round = (AdminState.quizHistory || []).find(r => r.startTime === startTime);
    if (!round) return;

    const participants = Object.entries(round.participants || {}).map(([uid, p]) => ({ uid, ...p }))
        .sort((a, b) => (b.score - a.score) || ((a.timeTakenSeconds ?? 9e9) - (b.timeTakenSeconds ?? 9e9)));
    const questions = round.questions || [];
    const concentration = round.concentration || [];

    showAdminModal(`
        <h3 style="margin-bottom: 4px;">Round — ${formatDate(startTime)}</h3>
        <p class="text-muted" style="font-size:12px; margin-bottom:16px;">${questions.length} question${questions.length === 1 ? '' : 's'} • ${concentration.length} concentration item${concentration.length === 1 ? '' : 's'} • ${participants.length} participant${participants.length === 1 ? '' : 's'}</p>

        <h4 style="font-size:13px; font-weight:700; margin-bottom:8px;">Leaderboard</h4>
        <div class="admin-table-wrap" style="margin-bottom:20px;">
            <table class="admin-table">
                <thead><tr><th>#</th><th>Name</th><th>Score</th><th>Time Taken</th></tr></thead>
                <tbody>
                    ${participants.length > 0 ? participants.map((p, i) => `
                        <tr>
                            <td>${i + 1}</td>
                            <td>${escapeHtml(p.name || 'Anonymous')}</td>
                            <td>${p.score}/${p.total}</td>
                            <td>${p.timeTakenSeconds ? Math.round(p.timeTakenSeconds / 60) + ' min' : '—'}</td>
                        </tr>
                    `).join('') : `<tr><td colspan="4" class="admin-loading-row">No participants took part.</td></tr>`}
                </tbody>
            </table>
        </div>

        ${concentration.length > 0 ? `
            <h4 style="font-size:13px; font-weight:700; margin-bottom:8px;">Area of Concentration</h4>
            <div class="admin-table-wrap" style="margin-bottom:20px;">
                <table class="admin-table">
                    <thead><tr><th>Character</th><th>Reference</th></tr></thead>
                    <tbody>
                        ${concentration.map(c => `
                            <tr>
                                <td>${escapeHtml(c.character || '—')}</td>
                                <td>${escapeHtml(c.reference || `${c.book || ''} ${c.chapter || ''}`.trim() || '—')}</td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>
        ` : ''}

        <h4 style="font-size:13px; font-weight:700; margin-bottom:8px;">Questions</h4>
        ${questions.length > 0 ? questions.map((q, i) => questionCardHTML(q, i, 'history')).join('') : `<p class="text-muted">No questions were recorded for this round.</p>`}

        <button class="btn btn-outline btn-block mt-3" onclick="closeAdminModal()">Close</button>
    `);
}

async function clearLeaderboard() {
    if (!confirm('Clear all participants for the current round? This cannot be undone.')) return;
    try {
        await database.ref('quizCompetition/current/participants').remove();
        AdminState.quizData = null;
        showAdminToast('Leaderboard cleared.', 'success');
        renderTab('quiz');
    } catch (error) {
        console.error(error);
        showAdminToast('Failed to clear leaderboard.', 'error');
    }
}

/** Calls DeepSeek to generate MCQ questions at the chosen difficulty,
    scoped to the topic field or (if blank) the current Area of
    Concentration list, and stages them in a preview the admin can
    review/edit before appending to the real question bank. */
async function generateQuestionsWithAI() {
    const difficulty = $('#ai-difficulty').value;
    const count = Math.min(30, Math.max(1, parseInt($('#ai-question-count').value) || 10));
    let topic = $('#ai-topic').value.trim();

    if (!topic) {
        const rows = $$('[data-concentration-row]');
        const fromConcentration = rows.map(row => $('.concentration-reference', row).value.trim() || $('.concentration-character', row).value.trim()).filter(Boolean);
        topic = fromConcentration.length > 0 ? fromConcentration.join(', ') : 'general Bible knowledge (Old and New Testament)';
    }

    const btn = $('#ai-generate-btn');
    btn.disabled = true;
    btn.innerHTML = `<i class="fas fa-circle-notch fa-spin"></i> Generating…`;

    const promptText = `Create ${count} multiple-choice Bible quiz questions at ${difficulty} difficulty, focused on: ${topic}.
Respond with ONLY a JSON array (no markdown, no code fences, no commentary) of exactly ${count} objects, each with these exact fields:
- "question": the question text
- "options": an array of exactly 4 short answer strings
- "correctIndex": the 0-based index (0-3) of the correct option in "options"
- "verseReference": a short Bible reference that supports the correct answer (e.g. "Exodus 14:21")
- "verseText": a brief (under 25 words) quote or paraphrase of that verse
Vary which index is correct across questions — do not always make it 0.`;

    try {
        const response = await fetch(DEEPSEEK_API_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${DEEPSEEK_API_KEY}` },
            body: JSON.stringify({
                model: 'deepseek-chat',
                messages: [
                    { role: 'system', content: 'You generate structured Bible quiz questions. You always respond with strictly valid JSON only — no markdown formatting, no code fences, no extra text before or after the JSON array.' },
                    { role: 'user', content: promptText }
                ],
                temperature: 0.8,
                max_tokens: Math.min(4000, count * 150)
            })
        });

        if (!response.ok) throw new Error('AI request failed');
        const data = await response.json();
        let raw = data.choices[0].message.content.trim();
        raw = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
        const arrayMatch = raw.match(/\[[\s\S]*\]/);
        const parsed = JSON.parse(arrayMatch ? arrayMatch[0] : raw);

        const clean = parsed
            .filter(q => q && q.question && Array.isArray(q.options) && q.options.length === 4 && typeof q.correctIndex === 'number')
            .slice(0, count)
            .map(q => ({
                question: q.question,
                options: q.options,
                correctIndex: q.correctIndex,
                verseReference: typeof q.verseReference === 'string' ? q.verseReference.trim() : '',
                verseText: typeof q.verseText === 'string' ? q.verseText.trim() : ''
            }));

        AdminState.generatedQuestions = clean;
        renderGeneratedPreview(clean);
        showAdminToast(`Generated ${clean.length} questions — review below before adding.`, 'success');
    } catch (error) {
        console.error('Error generating questions:', error);
        showAdminToast('Failed to generate questions. Please try again.', 'error');
    } finally {
        btn.disabled = false;
        btn.innerHTML = `<i class="fas fa-wand-magic-sparkles"></i> Generate`;
    }
}

function renderGeneratedPreview(questions) {
    const container = $('#ai-generated-preview');
    if (questions.length === 0) { container.innerHTML = ''; return; }
    container.innerHTML = `
        <div class="admin-panel" style="background: rgba(199,166,90,0.08); box-shadow:none; border:1px dashed rgba(199,166,90,0.4);">
            <div class="admin-panel-header">
                <h3 style="margin:0;">Preview (${questions.length})</h3>
                <button class="btn btn-primary btn-sm" onclick="addGeneratedToQuestionBank()"><i class="fas fa-check"></i> Add All to Question Bank</button>
            </div>
            ${questions.map((q, i) => questionCardHTML(q, i, 'preview')).join('')}
        </div>
    `;
}

async function addGeneratedToQuestionBank() {
    const questions = await ensureWorkingQuestions();
    questions.push(...AdminState.generatedQuestions);
    refreshQuestionsList(questions);
    AdminState.generatedQuestions = [];
    $('#ai-generated-preview').innerHTML = '';
    showAdminToast('Added to question bank below — remember to Save Questions.', 'success');
}

/* ============================================
   SPACE MODERATION TAB
   ============================================ */
/** Current profile name for a uid (userDirectory is kept in sync whenever a
    user renames themselves) — the name stored on an old post/comment is
    only a fallback, matching how the app itself now displays names. */
function adminDisplayName(uid, fallback) {
    const dir = AdminState.userDirectory || {};
    return (uid && dir[uid] && dir[uid].username) || fallback || 'Anonymous';
}

/* ============================================
   CHALLENGE TAB (engagement Phase 3)
   One monthly group challenge at a time, at challenges/current:
     { id, title, about, passages: [{ b: book, c: chapter }], days, startDate: 'YYYY-MM-DD', goal, createdAt }
   People join in the app (challengeProgress/{id}/{uid}); reading a day's chapter ticks it off.
   Rules: challenge.rules.json (paste into the Firebase console).
   ============================================ */
function chapterRun(book, from, count) { return Array.from({ length: count }, (_, i) => ({ b: book, c: from + i })); }
const CHALLENGE_PRESETS = [
    { key: 'john21', title: '21 Days in John', about: 'Walk with Jesus through the Gospel of John, one chapter a day.', passages: chapterRun('John', 1, 21) },
    { key: 'proverbs31', title: 'Proverbs in a Month', about: 'A chapter of wisdom for every day of the month.', passages: chapterRun('Proverbs', 1, 31) },
    { key: 'psalms30', title: '30 Days in the Psalms', about: 'Pray and sing through the first thirty Psalms.', passages: chapterRun('Psalm', 1, 30) },
    { key: 'mark16', title: 'Mark in 16 Days', about: 'The fastest-moving Gospel, start to finish.', passages: chapterRun('Mark', 1, 16) },
    { key: 'romans16', title: 'Romans in 16 Days', about: 'Grace, faith and new life, chapter by chapter.', passages: chapterRun('Romans', 1, 16) },
    { key: 'lent40', title: 'Lent 40: Luke and Acts', about: 'Forty days from the birth of Jesus to the growth of the early church.', passages: chapterRun('Luke', 1, 24).concat(chapterRun('Acts', 1, 16)) },
    { key: 'advent', title: 'Advent: The Promised King', about: 'Prophecy and fulfilment for the season before Christmas.', passages: chapterRun('Isaiah', 40, 16).concat(chapterRun('Matthew', 1, 2), chapterRun('Luke', 1, 2), [{ b: 'John', c: 1 }]) }
];
function passageLabel(p) { return p.b + ' ' + p.c; }

async function renderChallengeTab() {
    const cur = (await database.ref('challenges/current').once('value')).val();
    let stats = null;
    if (cur && cur.id) {
        const prog = (await database.ref('challengeProgress/' + cur.id).once('value').catch(() => null))?.val() || {};
        const people = Object.values(prog);
        stats = {
            joined: people.length,
            chapters: people.reduce((n, p) => n + Object.keys((p && p.days) || {}).length, 0),
            finished: people.filter(p => p && p.finishedAt).length
        };
    }
    const today = new Date().toISOString().slice(0, 10);
    $('#admin-content').innerHTML = `
        <div class="admin-panel">
            <h2>Current challenge</h2>
            ${cur && cur.id ? `
                <p style="font-size:18px; font-weight:700; margin-bottom:4px;">${escapeHtml(cur.title)}</p>
                <p class="text-muted" style="margin-bottom:12px;">${escapeHtml(cur.about || '')}<br>Starts ${escapeHtml(cur.startDate)} · ${cur.days} days · ${escapeHtml(passageLabel(cur.passages[0]))} to ${escapeHtml(passageLabel(cur.passages[cur.passages.length - 1]))}</p>
                <div class="admin-stats-grid">
                    <div class="admin-stat-card"><div class="value">${stats.joined}</div><div class="label">Joined</div></div>
                    <div class="admin-stat-card"><div class="value">${stats.chapters} / ${cur.goal}</div><div class="label">Chapters read together</div></div>
                    <div class="admin-stat-card"><div class="value">${stats.finished}</div><div class="label">Finished</div></div>
                </div>
                <button class="btn btn-outline btn-sm" id="challenge-end"><i class="fas fa-stop"></i> End this challenge</button>
            ` : '<p class="text-muted">No challenge is running. Choose one below.</p>'}
        </div>
        <div class="admin-panel">
            <h2>Start a new challenge</h2>
            <p class="text-muted" style="margin-bottom:12px; font-size:13px;">Starting a new one replaces the current challenge. People who join read one chapter a day; reading it in the Bible ticks the day off.</p>
            <div class="admin-form-grid">
                <div class="admin-form-row">
                    <label>Challenge</label>
                    <select id="challenge-preset" class="form-input">
                        ${CHALLENGE_PRESETS.map(p => `<option value="${p.key}">${escapeHtml(p.title)} (${p.passages.length} days)</option>`).join('')}
                        <option value="custom">Custom: one book, chapter by chapter</option>
                    </select>
                </div>
                <div class="admin-form-row">
                    <label>Start date</label>
                    <input type="date" id="challenge-start" class="form-input" value="${today}">
                </div>
            </div>
            <div id="challenge-custom" class="admin-form-grid hidden">
                <div class="admin-form-row"><label>Title</label><input type="text" id="challenge-title" class="form-input" maxlength="60" placeholder="e.g. 10 Days in James and Jude"></div>
                <div class="admin-form-row"><label>Book</label><input type="text" id="challenge-book" class="form-input" placeholder="e.g. Philippians (as in the app's Bible: Psalm, 1 John, Song of Solomon)"></div>
                <div class="admin-form-row"><label>First chapter</label><input type="number" id="challenge-from" class="form-input" min="1" value="1"></div>
                <div class="admin-form-row"><label>Number of days</label><input type="number" id="challenge-count" class="form-input" min="3" max="60" value="10"></div>
                <div class="admin-form-row"><label>One-line description</label><input type="text" id="challenge-about" class="form-input" maxlength="140"></div>
            </div>
            <div class="admin-form-row">
                <label>Community goal (chapters read together)</label>
                <input type="number" id="challenge-goal" class="form-input" min="10" placeholder="Leave blank for days × 50">
            </div>
            <button class="btn btn-primary" id="challenge-start-btn"><i class="fas fa-flag-checkered"></i> Start challenge</button>
        </div>`;

    $('#challenge-preset').addEventListener('change', (e) => $('#challenge-custom').classList.toggle('hidden', e.target.value !== 'custom'));
    const end = $('#challenge-end');
    if (end) end.addEventListener('click', async () => {
        if (!confirm('End "' + cur.title + '" now? It leaves the app straight away.')) return;
        await database.ref('challenges/history/' + cur.id).set(Object.assign({}, cur, { endedAt: Date.now() }));
        await database.ref('challenges/current').remove();
        showToast('Challenge ended.', 'success');
        renderChallengeTab();
    });
    $('#challenge-start-btn').addEventListener('click', async () => {
        const key = $('#challenge-preset').value;
        let preset = CHALLENGE_PRESETS.find(p => p.key === key);
        if (key === 'custom') {
            const book = $('#challenge-book').value.trim(), from = parseInt($('#challenge-from').value, 10), count = parseInt($('#challenge-count').value, 10);
            const title = $('#challenge-title').value.trim();
            if (!book || !title || !(from >= 1) || !(count >= 3 && count <= 60)) { showToast('Fill in the title, book, first chapter and number of days (3 to 60).', 'warning'); return; }
            preset = { title, about: $('#challenge-about').value.trim(), passages: chapterRun(book, from, count) };
        }
        const startDate = $('#challenge-start').value;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) { showToast('Choose a start date.', 'warning'); return; }
        const goal = parseInt($('#challenge-goal').value, 10) || preset.passages.length * 50;
        if (cur && cur.id && !confirm('This replaces "' + cur.title + '". Continue?')) return;
        const id = 'ch_' + startDate.replace(/-/g, '') + '_' + Math.random().toString(36).slice(2, 7);
        if (cur && cur.id) await database.ref('challenges/history/' + cur.id).set(Object.assign({}, cur, { endedAt: Date.now() }));
        await database.ref('challenges/current').set({ id, title: preset.title, about: preset.about || '', passages: preset.passages, days: preset.passages.length, startDate, goal, createdAt: Date.now() });
        showToast('"' + preset.title + '" is set. It shows in the app on ' + startDate + '.', 'success');
        renderChallengeTab();
    });
}

async function renderSpaceTab() {
    const [posts] = await Promise.all([fetchAllSpacePosts(), fetchUserDirectory().catch(() => ({}))]);
    posts.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

    $('#admin-content').innerHTML = `
        <div class="admin-panel">
            <div class="admin-panel-header">
                <h2>Space Posts (${posts.length})</h2>
                <div class="admin-pill-group" id="space-mod-filters">
                    <button class="admin-pill active" data-type="all">All</button>
                    <button class="admin-pill" data-type="text">Reflections</button>
                    <button class="admin-pill" data-type="note">Notes</button>
                    <button class="admin-pill" data-type="plan">Study Plans</button>
                    <button class="admin-pill" data-type="video">Videos</button>
                </div>
            </div>
            <div id="space-mod-list" class="admin-space-mod-grid">${spaceModListHTML(posts)}</div>
        </div>
    `;

    $$('#space-mod-filters .admin-pill').forEach(pill => {
        pill.addEventListener('click', () => {
            $$('#space-mod-filters .admin-pill').forEach(p => p.classList.remove('active'));
            pill.classList.add('active');
            const type = pill.dataset.type;
            const filtered = type === 'all' ? posts : posts.filter(p => (p.type || 'text') === type);
            $('#space-mod-list').innerHTML = spaceModListHTML(filtered);
        });
    });
}

/** A self-contained copy of the main app's renderSpaceCard/renderSpaceSlides/
    renderEmbed (js/features.js) so admin.html — which deliberately doesn't
    load features.js/community.js, see the file header comment — can still
    show posts exactly as they appear in the app. Interactive engagement
    (Amen/Save/Comment) is shown as read-only counts here since moderators
    reviewing content shouldn't be able to accidentally act as the post's
    author; the one live action is the admin-only Delete button. */
function adminRenderSpaceEmbed(url) {
    if (url && (url.includes('youtube.com') || url.includes('youtu.be'))) {
        const videoId = url.match(/(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=)|youtu\.be\/)([^"&?\/\s]{11})/)?.[1];
        if (videoId) {
            return `
                <div class="space-yt-wrap">
                    <img class="space-yt-thumb" src="https://img.youtube.com/vi/${videoId}/hqdefault.jpg" alt="" loading="lazy">
                    <div class="space-yt-play"><i class="fas fa-play"></i></div>
                </div>
            `;
        }
    }
    if (url && (url.includes('twitter.com') || url.includes('x.com'))) {
        return `<div class="space-tweet-wrap"><blockquote class="twitter-tweet" data-dnt="true"><a href="${url}"></a></blockquote></div>`;
    }
    return `<div class="space-link-card"><i class="fas fa-link" style="font-size: 28px;"></i><a href="${url}" target="_blank" rel="noopener">View Link</a></div>`;
}

function adminRenderSpaceSlides(post) {
    const slides = post.slides && post.slides.length > 0 ? post.slides : [{ kind: 'text', text: post.content || post.text || post.caption || '' }];
    return `
        <div class="space-carousel">
            <div class="space-carousel-track">
                ${slides.map(slide => `
                    <div class="space-slide">
                        ${slide.kind === 'verse' ? `
                            <i class="fas fa-book-bible space-slide-icon"></i>
                            <p class="space-slide-text">"${escapeHtml(slide.text || '')}"</p>
                            <p class="space-slide-ref">${escapeHtml(slide.book || '')} ${slide.chapter || ''}:${slide.verse || ''} • ${escapeHtml(slide.version || 'KJV')}</p>
                        ` : `
                            ${slide.label ? `<div class="space-slide-label">${escapeHtml(slide.label)}</div>` : ''}
                            <p class="space-slide-text">${escapeHtml(slide.text || '')}</p>
                        `}
                    </div>
                `).join('')}
            </div>
        </div>
        ${slides.length > 1 ? `
            <div class="space-carousel-dots">
                ${slides.map((_, i) => `<span class="space-dot ${i === 0 ? 'active' : ''}"></span>`).join('')}
            </div>
        ` : ''}
    `;
}

function adminRenderSpaceCard(post) {
    const amenCount = post.amens ? Object.keys(post.amens).length : 0;
    const commentCount = post.comments ? Object.keys(post.comments).length : 0;
    const authorName = escapeHtml(adminDisplayName(post.authorId, post.authorName));
    const comments = Object.entries(post.comments || {})
        .map(([id, c]) => ({ id, ...c }))
        .sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));

    const typeIcon = {
        verses: 'fa-book-bible',
        note: 'fa-sticky-note',
        plan: 'fa-calendar-check',
        shepherd: 'fa-dove',
        video: 'fa-video',
        text: 'fa-quote-left'
    }[post.type] || 'fa-quote-left';

    const mediaHTML = (post.type === 'video' && post.videoUrl)
        ? `<div class="space-video-wrap">${adminRenderSpaceEmbed(post.videoUrl)}</div>`
        : adminRenderSpaceSlides(post);

    const readChapterBtn = post.sourceBook ? `
        <div class="space-chapter-btn" style="cursor:default;">
            <i class="fas fa-book-bible"></i> ${escapeHtml(post.sourceBook)} ${post.sourceChapter || ''}
        </div>
    ` : '';

    return `
        <div class="space-card admin-space-card" data-post-id="${post.id}">
            <div class="space-card-header">
                <div class="post-avatar space-author-avatar">${authorName[0]?.toUpperCase() || 'U'}</div>
                <div style="flex:1;">
                    <div class="space-author-name">${authorName}</div>
                    <div class="space-author-time">${formatDate(post.timestamp)}</div>
                </div>
                <i class="fas ${typeIcon}" style="color: var(--text-slate); opacity:0.6;"></i>
            </div>

            ${mediaHTML}
            ${readChapterBtn}

            <div class="space-actions">
                <span class="space-action-btn" style="cursor:default;">
                    <i class="fas fa-hands-praying"></i> <span>Amen${amenCount > 0 ? ` · ${amenCount}` : ''}</span>
                </span>
                <span class="space-action-btn" style="cursor:default;">
                    <i class="fas fa-comment"></i> <span>${commentCount > 0 ? commentCount : 'Comment'}</span>
                </span>
                <button class="admin-icon-btn danger" title="Delete post" onclick="deleteSpacePost('${post.id}')"><i class="fas fa-trash"></i></button>
            </div>
            ${comments.length > 0 ? `
                <div class="admin-comment-list">
                    ${comments.map(c => `
                        <div class="admin-comment-row" data-comment-id="${escapeHtml(c.id)}">
                            <div class="admin-comment-body">
                                <span class="admin-comment-author">${escapeHtml(adminDisplayName(c.authorId, c.authorName))}</span>
                                ${escapeHtml(c.content || '')}
                                <div class="text-muted" style="font-size:11px;">${formatDate(c.timestamp)}</div>
                            </div>
                            <button class="admin-icon-btn danger" title="Delete comment" onclick="deleteSpaceComment('${post.id}', '${escapeHtml(c.id)}')"><i class="fas fa-trash"></i></button>
                        </div>
                    `).join('')}
                </div>
            ` : ''}
        </div>
    `;
}

async function deleteSpaceComment(postId, commentId) {
    if (!confirm('Delete this comment?')) return;
    try {
        await database.ref(`spacePosts/${postId}/comments/${commentId}`).remove();
        const post = (AdminState.spacePosts || []).find(p => p.id === postId);
        if (post && post.comments) delete post.comments[commentId];
        document.querySelector(`[data-post-id="${postId}"] [data-comment-id="${commentId}"]`)?.remove();
        showAdminToast('Comment deleted.', 'success');
    } catch (error) {
        console.error(error);
        showAdminToast('Failed to delete comment.', 'error');
    }
}

/* ============================================
   APP SETTINGS TAB — /appConfig (read by the web app and the Android app)
   ============================================ */
async function renderSettingsTab() {
    const snap = await database.ref('appConfig').once('value');
    const cfg = snap.val() || {};

    $('#admin-content').innerHTML = `
        <div class="admin-panel">
            <h2>Support &amp; Contact</h2>
            <div class="admin-form-grid">
                <div class="admin-form-row">
                    <label>Support email</label>
                    <input type="email" id="cfg-support-email" class="form-input" value="${escapeHtml(cfg.supportEmail || 'support@graceguide.com.ng')}">
                    <p class="admin-settings-note">Shown in the Android app's Settings → Contact Support.</p>
                </div>
                <div class="admin-form-row">
                    <label>GraceGuide WhatsApp line</label>
                    <input type="tel" id="cfg-contact-whatsapp" class="form-input" placeholder="e.g. 2348012345678 (country code, digits only)" value="${escapeHtml(cfg.contactWhatsApp || '')}">
                    <p class="admin-settings-note">Used by About Us → “Send on WhatsApp” and by the Weekly Quiz winner's “Claim your prize” button. If left blank, the Talk to Someone number below is used.</p>
                </div>
                <div class="admin-form-row">
                    <label>"Talk to Someone" WhatsApp number</label>
                    <input type="tel" id="cfg-whatsapp" class="form-input" placeholder="e.g. 2348012345678 (country code, digits only)" value="${escapeHtml(cfg.talkToSomeoneWhatsApp || '')}">
                    <p class="admin-settings-note">Where the Talk to Someone page connects people (web and Android). Leave blank to hide the WhatsApp hand-off.</p>
                </div>
            </div>
        </div>

        <div class="admin-panel">
            <h2>Android App Updates</h2>
            <p class="text-muted" style="margin-bottom:12px; font-size:13px;">When the latest version code here is higher than the one installed, the Android app shows an "Update available" card in Settings linking to the download below.</p>
            <div class="admin-form-grid">
                <div class="admin-form-row">
                    <label>Latest version code</label>
                    <input type="number" id="cfg-android-code" class="form-input" min="1" value="${cfg.androidLatestVersionCode || ''}">
                </div>
                <div class="admin-form-row">
                    <label>Latest version name</label>
                    <input type="text" id="cfg-android-name" class="form-input" placeholder="e.g. 1.1.0" value="${escapeHtml(cfg.androidLatestVersionName || '')}">
                </div>
            </div>
            <div class="admin-form-row">
                <label>Download link (Play Store or APK URL)</label>
                <input type="url" id="cfg-android-url" class="form-input" placeholder="https://play.google.com/store/apps/details?id=com.graceguide.app" value="${escapeHtml(cfg.androidDownloadUrl || '')}">
            </div>
            <div class="admin-form-row">
                <label>Update message (optional)</label>
                <input type="text" id="cfg-android-msg" class="form-input" maxlength="140" value="${escapeHtml(cfg.androidUpdateMessage || '')}">
            </div>
        </div>

        <button id="cfg-save-btn" class="btn btn-primary"><i class="fas fa-floppy-disk"></i> Save App Settings</button>
    `;

    $('#cfg-save-btn').addEventListener('click', async () => {
        const whatsapp = $('#cfg-whatsapp').value.replace(/\D/g, '');
        const contactWhatsapp = $('#cfg-contact-whatsapp').value.replace(/\D/g, '');
        if (contactWhatsapp && contactWhatsapp.length < 7) { showAdminToast('The GraceGuide WhatsApp line looks too short.', 'error'); return; }
        const code = parseInt($('#cfg-android-code').value, 10);
        const update = {
            supportEmail: $('#cfg-support-email').value.trim() || 'support@graceguide.com.ng',
            talkToSomeoneWhatsApp: whatsapp || null,
            contactWhatsApp: contactWhatsapp || null,
            androidLatestVersionCode: Number.isFinite(code) && code > 0 ? code : null,
            androidLatestVersionName: $('#cfg-android-name').value.trim() || null,
            androidDownloadUrl: $('#cfg-android-url').value.trim() || null,
            androidUpdateMessage: $('#cfg-android-msg').value.trim() || null,
            updatedAt: Date.now(),
            updatedBy: AdminState.user.email || AdminState.user.uid
        };
        if (whatsapp && whatsapp.length < 7) { showAdminToast('That WhatsApp number looks too short.', 'error'); return; }
        try {
            await database.ref('appConfig').update(update);
            showAdminToast('App settings saved.', 'success');
        } catch (error) {
            console.error(error);
            showAdminToast('Failed to save settings — check the database rules are deployed.', 'error');
        }
    });
}

function spaceModListHTML(posts) {
    if (posts.length === 0) return `<p class="admin-loading-row">No posts.</p>`;
    return posts.map(post => adminRenderSpaceCard(post)).join('');
}

async function deleteSpacePost(postId) {
    if (!confirm('Delete this Space post permanently?')) return;
    try {
        await database.ref(`spacePosts/${postId}`).remove();
        AdminState.spacePosts = (AdminState.spacePosts || []).filter(p => p.id !== postId);
        const el = document.querySelector(`[data-post-id="${postId}"]`);
        if (el) el.remove();
        showAdminToast('Post deleted.', 'success');
    } catch (error) {
        console.error(error);
        showAdminToast('Failed to delete post.', 'error');
    }
}

/* ============================================
   ADMINS TAB (master only)
   ============================================ */
async function renderAdminsTab() {
    if (!AdminState.isMaster) {
        $('#admin-content').innerHTML = `<div class="admin-empty-state"><i class="fas fa-lock"></i><p>Only the master admin can manage admin access.</p></div>`;
        return;
    }

    const [adminsSnap, userDirectory] = await Promise.all([
        database.ref('admins').once('value'),
        fetchUserDirectory()
    ]);
    const admins = adminsSnap.val() || {};

    $('#admin-content').innerHTML = `
        <div class="admin-panel">
            <h2>Master Admin</h2>
            <p><span class="admin-badge admin-badge-gold"><i class="fas fa-crown"></i> ${MASTER_ADMIN_EMAIL}</span> — permanent, cannot be revoked here.</p>
        </div>

        <div class="admin-panel">
            <h2>Grant Access</h2>
            <div class="admin-form-row">
                <label>User email (must already have a GraceGuide account)</label>
                <input type="email" id="grant-admin-email" class="form-input" placeholder="someone@example.com">
            </div>
            <button id="grant-admin-btn" class="btn btn-primary"><i class="fas fa-user-plus"></i> Grant Admin Access</button>
        </div>

        <div class="admin-panel">
            <h2>Granted Admins (${Object.keys(admins).length})</h2>
            <div id="granted-admins-list">
                ${grantedAdminsHTML(admins, userDirectory)}
            </div>
        </div>
    `;

    $('#grant-admin-btn').addEventListener('click', async () => {
        const email = $('#grant-admin-email').value.trim().toLowerCase();
        if (!email) { showAdminToast('Please enter an email.', 'error'); return; }

        const dir = await fetchUserDirectory(true);
        const match = Object.entries(dir).find(([, u]) => (u.email || '').toLowerCase() === email);
        if (!match) {
            showAdminToast('No GraceGuide account found with that email. They need to sign up first.', 'error');
            return;
        }

        const [uid, u] = match;
        try {
            await database.ref(`admins/${uid}`).set({
                email: u.email,
                grantedBy: AdminState.user.email,
                grantedAt: Date.now()
            });
            showAdminToast(`Admin access granted to ${u.email}.`, 'success');
            renderTab('admins');
        } catch (error) {
            console.error(error);
            showAdminToast('Failed to grant access.', 'error');
        }
    });
}

function grantedAdminsHTML(admins, userDirectory) {
    const entries = Object.entries(admins);
    if (entries.length === 0) return `<p class="text-muted">No additional admins yet.</p>`;
    return entries.map(([uid, info]) => `
        <div class="flex items-center justify-between p-2" style="border-bottom: 1px solid rgba(0,0,0,0.06); display:flex; align-items:center; justify-content:space-between;">
            <div>
                <div style="font-weight:600;">${escapeHtml((userDirectory[uid] && userDirectory[uid].username) || info.email || uid)}</div>
                <div style="font-size:12px; color:var(--text-slate);">${escapeHtml(info.email || '')} • granted ${formatDate(info.grantedAt)}</div>
            </div>
            <button class="admin-icon-btn danger" title="Revoke" onclick="revokeAdmin('${uid}')"><i class="fas fa-user-minus"></i></button>
        </div>
    `).join('');
}

async function revokeAdmin(uid) {
    if (!confirm('Revoke admin access for this user?')) return;
    try {
        await database.ref(`admins/${uid}`).remove();
        showAdminToast('Access revoked.', 'success');
        renderTab('admins');
    } catch (error) {
        console.error(error);
        showAdminToast('Failed to revoke access.', 'error');
    }
}

/* ============================================
   INIT
   ============================================ */
document.addEventListener('DOMContentLoaded', () => {
    initGateForm();
    initSidebarNav();
    initAccessGate();
});

/* ============================================
   MESSAGES TAB — /contactMessages
   What people send from About Us → "Send to the GraceGuide team" (web and
   Android): inquiries, partnership requests, feedback and complaints.
   ============================================ */
const MESSAGE_CATEGORIES = { inquiry: 'Inquiry', partnership: 'Partnership', feedback: 'Feedback', complaint: 'Complaint' };
const messagesView = { category: 'all', status: 'open', query: '' };

async function fetchContactMessages() {
    const snap = await database.ref('contactMessages').orderByChild('createdAt').limitToLast(500).once('value');
    const list = [];
    snap.forEach(child => { list.push({ id: child.key, ...child.val() }); });
    return list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

/** The little number beside "Messages" in the sidebar: messages nobody has opened yet. */
async function refreshMessagesCount(known) {
    const badge = $('#admin-nav-messages-count');
    if (!badge) return;
    try {
        const list = known || await fetchContactMessages();
        const fresh = list.filter(m => (m.status || 'new') === 'new').length;
        badge.textContent = fresh > 99 ? '99+' : String(fresh);
        badge.classList.toggle('hidden', fresh === 0);
    } catch (error) {
        badge.classList.add('hidden'); // not readable yet (rule not added): the tab itself explains
    }
}

async function renderMessagesTab() {
    let messages;
    try {
        messages = await fetchContactMessages();
    } catch (error) {
        console.error('Error loading contact messages:', error);
        $('#admin-content').innerHTML = `
            <div class="admin-empty-state">
                <i class="fas fa-envelope-open-text"></i>
                <p>Messages can't be read yet.</p>
                <p style="font-size:12px; max-width:420px; margin:8px auto 0;">Add the <code>"contactMessages"</code> block from <code>contact.rules.json</code> to your live database rules (see PLAY-AND-LEARN-SETUP.md), then reload this page.</p>
                <button class="btn btn-outline btn-sm mt-2" onclick="renderTab('messages')">Retry</button>
            </div>`;
        return;
    }
    refreshMessagesCount(messages);
    await fetchUserDirectory().catch(() => ({}));

    $('#admin-content').innerHTML = `
        <div class="admin-panel">
            <div class="admin-panel-header">
                <h2 style="margin:0;">Messages (${messages.length})</h2>
                <button class="btn btn-outline btn-sm" onclick="renderTab('messages')"><i class="fas fa-rotate-right"></i> Refresh</button>
            </div>
            <div class="admin-users-tools">
                <div class="admin-users-search">
                    <i class="fas fa-magnifying-glass"></i>
                    <input type="search" id="msg-search-input" class="admin-search-input" placeholder="Search messages or names…" autocomplete="off" value="${escapeHtml(messagesView.query)}">
                </div>
                <select id="msg-category-select" class="admin-sort-select" aria-label="Kind of message">
                    <option value="all">All kinds</option>
                    ${Object.entries(MESSAGE_CATEGORIES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}
                </select>
                <select id="msg-status-select" class="admin-sort-select" aria-label="Status">
                    <option value="open">Open (new + read)</option>
                    <option value="new">New only</option>
                    <option value="resolved">Resolved</option>
                    <option value="all">Everything</option>
                </select>
            </div>
            <div class="admin-users-count" id="msg-count"></div>
            <div id="msg-list"></div>
        </div>
    `;

    const draw = () => {
        const q = messagesView.query.trim().toLowerCase();
        const shown = messages.filter(m => {
            const status = m.status || 'new';
            if (messagesView.category !== 'all' && m.category !== messagesView.category) return false;
            if (messagesView.status === 'open' && status === 'resolved') return false;
            if ((messagesView.status === 'new' || messagesView.status === 'resolved') && status !== messagesView.status) return false;
            return !q || (m.message || '').toLowerCase().includes(q) || adminDisplayName(m.uid, m.name || '').toLowerCase().includes(q);
        });
        $('#msg-count').textContent = `Showing ${shown.length} of ${messages.length}`;
        $('#msg-list').innerHTML = shown.length ? shown.map(messageCardHTML).join('') : `<p class="admin-loading-row">No messages here.</p>`;
    };
    $('#msg-category-select').value = messagesView.category;
    $('#msg-status-select').value = messagesView.status;
    $('#msg-search-input').addEventListener('input', (e) => { messagesView.query = e.target.value; draw(); });
    $('#msg-category-select').addEventListener('change', (e) => { messagesView.category = e.target.value; draw(); });
    $('#msg-status-select').addEventListener('change', (e) => { messagesView.status = e.target.value; draw(); });
    draw();
}

function messageCardHTML(m) {
    const status = m.status || 'new';
    const name = adminDisplayName(m.uid, m.name || 'GraceGuide member');
    const safeName = escapeHtml(name.replace(/'/g, "\\'"));
    const kind = MESSAGE_CATEGORIES[m.category] || 'Message';
    const email = m.replyEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m.replyEmail) ? m.replyEmail : '';
    return `
        <div class="admin-message-card ${status}">
            <div class="admin-message-head">
                <span class="admin-badge ${m.category === 'complaint' ? 'admin-badge-danger' : m.category === 'partnership' ? 'admin-badge-gold' : ''}">${escapeHtml(kind)}</span>
                <strong>${escapeHtml(name)}</strong>
                <span class="admin-message-when">${formatDate(m.createdAt)} · ${escapeHtml(m.platform || 'app')}</span>
                ${status === 'new' ? '<span class="admin-badge admin-badge-danger">New</span>' : status === 'resolved' ? '<span class="admin-badge">Resolved</span>' : ''}
            </div>
            <p class="admin-message-body">${escapeHtml(m.message || '')}</p>
            ${email ? `<p class="admin-message-email"><i class="fas fa-envelope"></i> Reply to: ${escapeHtml(email)}</p>` : ''}
            <div class="admin-message-actions">
                <button class="btn btn-primary btn-sm" onclick="replyToMessage('${m.id}', '${escapeHtml(m.uid || '')}', '${safeName}')"><i class="fas fa-bell"></i> Reply in the app</button>
                ${email ? `<a class="btn btn-outline btn-sm" href="mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent('Re: your GraceGuide ' + kind.toLowerCase())}"><i class="fas fa-envelope"></i> Reply by email</a>` : ''}
                ${status === 'new' ? `<button class="btn btn-outline btn-sm" onclick="setMessageStatus('${m.id}', 'read')"><i class="fas fa-envelope-open"></i> Mark read</button>` : ''}
                ${status !== 'resolved' ? `<button class="btn btn-outline btn-sm" onclick="setMessageStatus('${m.id}', 'resolved')"><i class="fas fa-check"></i> Resolve</button>`
                    : `<button class="btn btn-outline btn-sm" onclick="setMessageStatus('${m.id}', 'read')"><i class="fas fa-rotate-left"></i> Reopen</button>`}
                <button class="admin-icon-btn danger" title="Delete" onclick="deleteContactMessage('${m.id}')"><i class="fas fa-trash"></i></button>
            </div>
        </div>`;
}

async function setMessageStatus(id, status) {
    try {
        await database.ref(`contactMessages/${id}`).update({ status, handledBy: AdminState.user.email || AdminState.user.uid, handledAt: Date.now() });
        if (AdminState.activeTab === 'messages') renderTab('messages');
    } catch (error) {
        console.error(error);
        showAdminToast('Could not update that message.', 'error');
    }
}

/** Opens the notification composer addressed to the sender (and marks the message read). */
async function replyToMessage(id, uid, name) {
    if (!uid) { showAdminToast('This message has no account to reply to.', 'error'); return; }
    database.ref(`contactMessages/${id}`).update({ status: 'read', handledBy: AdminState.user.email || AdminState.user.uid, handledAt: Date.now() }).catch(() => {});
    jumpToNotifyUser(uid, name);
}

async function deleteContactMessage(id) {
    if (!confirm('Delete this message? This cannot be undone.')) return;
    try {
        await database.ref(`contactMessages/${id}`).remove();
        showAdminToast('Message deleted.', 'success');
        if (AdminState.activeTab === 'messages') renderTab('messages');
    } catch (error) {
        console.error(error);
        showAdminToast('Could not delete that message.', 'error');
    }
}
