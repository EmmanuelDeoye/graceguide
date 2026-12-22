/* ============================================
   GraceGuide — js/streaks.js
   The devotion streak, and the Spirit Life score (called "faith" in the code
   and the database). Since v1.8 Spirit Life is three things added together:

     Habits      — the AVERAGE of three daily streaks (Devotion, Study, Play)
                   × 10, up to 500. Averaging on purpose: one long streak
                   cannot carry it. This part falls when the streaks lapse.
     Engagement  — what has been done in the app over time: days it was used,
                   chapters read, study days completed, notes, bookmarks and
                   highlights, Brethren. This part is never lost.
     XP          — one point for every 25 XP earned in Play & Learn and the
                   Weekly Quiz. Never lost either.

   Ten levels are reached at set point totals (FAITH_TITLES). Someone faithful
   every day reaches the middle levels in a few weeks and the top in about ten
   months; nobody can reach it in days, and a broken streak no longer sends a
   long-standing member back to the start.

   The pure functions at the top are shared with the tests (and mirrored in
   the Android app's Faithfulness.kt — keep the two in step).
   Load after features.js.
   ============================================ */
(function (root) {
    'use strict';

    /** [minimum Spirit Life points, title, what it means] — ten levels. */
    var FAITH_TITLES = [
        [0, 'Seeker', 'Just beginning — open the Word today.'],
        [30, 'Starter', 'You have begun.'],
        [100, 'Steady', 'A steady rhythm is forming.'],
        [250, 'Committed', 'You keep showing up.'],
        [500, 'Devoted', 'Daily habits, kept together.'],
        [900, 'Faithful', 'Weeks of faithfulness behind you.'],
        [1500, 'Steadfast', 'It is becoming who you are.'],
        [2400, 'Disciplined', 'Months of walking with Him daily.'],
        [3600, 'Pillar', 'Others can lean on your example.'],
        [5000, 'Unshakeable', 'Well done, good and faithful servant.']
    ];
    /** The most the three streaks can give (an average streak of fifty days). */
    var HABIT_CAP = 500;

    var whole = function (n) { return Math.max(0, Math.floor(Number(n) || 0)); };

    /**
     * Engagement points from what a person has done in the app (lifetime counts; never lost):
     * 2 for each day the app was used, 2 for each chapter read (the Bible has 1,189), 5 for each
     * study-plan day completed, 3 for each note (up to 150 points), 1 for each bookmark or
     * highlight (up to 100) and 5 for each of the first twenty Brethren.
     */
    function engagementPoints(stats) {
        var s = stats || {};
        return 2 * whole(s.activeDays) + 2 * Math.min(1189, whole(s.chapters)) + 5 * whole(s.studyDays) +
            Math.min(150, 3 * whole(s.notes)) + Math.min(100, whole(s.marks)) + Math.min(100, 5 * whole(s.brethren));
    }

    /** One Spirit Life point for every 25 XP earned in Play & Learn and the Weekly Quiz. */
    function xpPoints(gamesXp, quizXp) { return Math.floor((whole(gamesXp) + whole(quizXp)) / 25); }

    function previousDayKey(key) {
        var p = String(key).split('-');
        var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]) - 86400000);
        return d.toISOString().slice(0, 10);
    }

    /**
     * A stored streak { c: count, last: 'YYYY-MM-DD' } only still counts if its last day is
     * today or yesterday — after a missed day it is over, whatever number was saved.
     */
    function liveStreak(streak, todayKey) {
        if (!streak || !(streak.c > 0) || typeof streak.last !== 'string') return 0;
        return streak.last === todayKey || streak.last === previousDayKey(todayKey) ? Math.floor(streak.c) : 0;
    }

    /** The streak after doing the thing on `todayKey`. Doing it twice in a day changes nothing. */
    function extendStreak(streak, todayKey) {
        var s = streak || {};
        var count = s.last === todayKey ? (s.c || 1) : (s.last === previousDayKey(todayKey) ? (s.c || 0) + 1 : 1);
        return { c: count, last: todayKey, best: Math.max(s.best || 0, count) };
    }

    // ---------- the one GraceGuide streak + Grace Day (1.9.6) ----------
    // Any faith action keeps it alive: finishing the devotional, a Study Planner day, reading a
    // Bible chapter, posting in Space, finishing the Weekly Quiz, or playing in GraceGuide Play.
    // Miss ONE day and a Grace Day covers it automatically, once per week (Monday to Sunday).
    // Stored at users/{uid}/dailyStreak = { c, last: 'YYYY-MM-DD' (local day), best, graceWeek }.

    function addDays(key, n) {
        var p = String(key).split('-');
        return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]) + n * 86400000).toISOString().slice(0, 10);
    }
    /** The Monday that starts the week of `key` ('YYYY-MM-DD'). */
    function mondayOf(key) {
        var p = String(key).split('-');
        var dow = (new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay() + 6) % 7; // Monday = 0
        return addDays(key, -dow);
    }

    /**
     * Where the streak stands on `today`: { count, doneToday, graceLeft (0/1 this week),
     * graceCovering (a Grace Day is covering yesterday) }. A streak whose only gap is yesterday,
     * with this week's Grace Day still unused, is still alive.
     */
    function dailyStatus(rec, today) {
        var none = { count: 0, doneToday: false, graceLeft: rec && rec.graceWeek === mondayOf(today) ? 0 : 1, graceCovering: false };
        if (!rec || !(rec.c > 0) || typeof rec.last !== 'string') return none;
        var y = addDays(today, -1);
        if (rec.last === today || rec.last === y) {
            return { count: Math.floor(rec.c), doneToday: rec.last === today, graceLeft: rec.graceWeek === mondayOf(today) ? 0 : 1, graceCovering: false };
        }
        if (rec.last === addDays(today, -2) && rec.graceWeek !== mondayOf(y)) {
            return { count: Math.floor(rec.c), doneToday: false, graceLeft: mondayOf(y) === mondayOf(today) ? 0 : 1, graceCovering: true };
        }
        return none;
    }

    /**
     * The streak after a faith action on `day`. → { rec, usedGrace, grew }.
     * A second action on the same day (or an older day) changes nothing.
     */
    function extendDaily(rec, day) {
        var s = rec || {};
        if (s.last && day <= s.last) return { rec: s, usedGrace: false, grew: false };
        var next = { c: 1, last: day, best: s.best || 0, graceWeek: s.graceWeek || '' }, usedGrace = false;
        if (s.c > 0 && s.last === addDays(day, -1)) next.c = s.c + 1;
        else if (s.c > 0 && s.last === addDays(day, -2) && s.graceWeek !== mondayOf(addDays(day, -1))) {
            next.c = s.c + 1; next.graceWeek = mondayOf(addDays(day, -1)); usedGrace = true;
        }
        next.best = Math.max(next.best, next.c);
        return { rec: next, usedGrace: usedGrace, grew: true };
    }

    /**
     * The first one-streak record for someone who already has the old streaks: the best of them
     * that is still alive (last day today or yesterday), so nobody loses their run.
     * `old` = [{ c, last }, …].
     */
    function seedDaily(old, today) {
        var y = addDays(today, -1), best = null;
        (old || []).forEach(function (s) {
            if (!s || !(s.c > 0) || (s.last !== today && s.last !== y)) return;
            if (!best || s.c > best.c || (s.c === best.c && s.last > best.last)) best = { c: Math.floor(s.c), last: s.last };
        });
        return best ? { c: best.c, last: best.last, best: best.c, graceWeek: '' } : { c: 0, last: '', best: 0, graceWeek: '' };
    }

    /** Milestones that get a little "well done". */
    var DAILY_MILESTONES = [3, 7, 14, 21, 30, 50, 100, 150, 200, 365];

    /** Spirit Life with the one streak: Habits = the streak × 10, up to HABIT_CAP. */
    function faithScoreDaily(daily, extra) {
        var s = faithScore(0, 0, 0, extra);
        var d = Math.max(0, Math.floor(daily || 0));
        var habits = Math.min(HABIT_CAP, d * 10);
        var points = habits + s.engagement + s.xp;
        var level = 0;
        for (var i = 0; i < FAITH_TITLES.length; i++) if (points >= FAITH_TITLES[i][0]) level = i;
        var next = FAITH_TITLES[level + 1];
        return {
            daily: d, devotion: 0, study: 0, games: 0, average: d, habits: habits, engagement: s.engagement, xp: s.xp, points: points,
            level: level + 1, title: FAITH_TITLES[level][1], about: FAITH_TITLES[level][2],
            next: next ? { title: next[1], at: next[0], toGo: next[0] - points } : null
        };
    }

    /**
     * The Spirit Life score. `extra` = { eng, xp }: engagement and XP POINTS (see engagementPoints,
     * xpPoints); left out, the score is the habits alone. (Before 1.9.6: the average of three
     * streaks. Still used for profiles saved by older app versions.)
     * → { devotion, study, games, average, habits, engagement, xp, points, level (1–10), title,
     *     about, next: { title, at, toGo (points) } | null }
     */
    function faithScore(devotion, study, games, extra) {
        var d = Math.max(0, devotion || 0), s = Math.max(0, study || 0), g = Math.max(0, games || 0);
        var average = Math.round(((d + s + g) / 3) * 10) / 10;
        var habits = Math.min(HABIT_CAP, Math.round(average * 10));
        var engagement = whole(extra && extra.eng), xp = whole(extra && extra.xp);
        var points = habits + engagement + xp;
        var level = 0;
        for (var i = 0; i < FAITH_TITLES.length; i++) if (points >= FAITH_TITLES[i][0]) level = i;
        var next = FAITH_TITLES[level + 1];
        return {
            devotion: d, study: s, games: g, average: average, habits: habits, engagement: engagement, xp: xp, points: points,
            level: level + 1, title: FAITH_TITLES[level][1], about: FAITH_TITLES[level][2],
            next: next ? { title: next[1], at: next[0], toGo: next[0] - points } : null
        };
    }

    /** Each Spirit Life level has its own sticker (shown on the profile picture). Level 1 → 10. */
    var SPIRIT_STICKERS = ['🌱', '🕯️', '🌿', '🔥', '🙏', '🛡️', '⚓', '⛰️', '🏛️', '👑'];

    var api = { SPIRIT_STICKERS: SPIRIT_STICKERS, FAITH_TITLES: FAITH_TITLES, HABIT_CAP: HABIT_CAP, previousDayKey: previousDayKey, liveStreak: liveStreak, extendStreak: extendStreak,
        engagementPoints: engagementPoints, xpPoints: xpPoints, faithScore: faithScore,
        addDays: addDays, mondayOf: mondayOf, dailyStatus: dailyStatus, extendDaily: extendDaily, seedDaily: seedDaily, faithScoreDaily: faithScoreDaily, DAILY_MILESTONES: DAILY_MILESTONES };
    if (typeof module === 'object' && module.exports) { module.exports = api; return; }
    root.Streaks = api;

    // ---------- app glue (browser only) ----------

    var utcToday = function () { return new Date().toISOString().slice(0, 10); };
    var localToday = function () { return typeof localDateKey === 'function' ? localDateKey() : utcToday(); };

    /** Marks today's devotional in the streak. Called when a devotional is marked done. */
    root.recordDevotionStreak = async function () {
        if (!AppState.currentUser) return null;
        var ref = database.ref('users/' + AppState.currentUser.uid + '/devotionStreak');
        try {
            var current = (await ref.once('value')).val();
            var next = extendStreak(current, utcToday()); // devotionals are keyed by UTC day
            await ref.set(next);
            AppState.devotionStreak = next;
            publishFaith();
            return next;
        } catch (e) { console.error('Error saving devotion streak:', e); return null; }
    };

    /**
     * Counts today as a day the app was used (once a day, kept at users/{uid}/activeDays as
     * { n, last }). Resolves the number of days so far.
     */
    async function countActiveDay() {
        var ref = database.ref('users/' + AppState.currentUser.uid + '/activeDays'), today = localToday();
        try {
            var cur = (await ref.once('value')).val() || {};
            if (cur.last === today) return whole(cur.n);
            var next = { n: whole(cur.n) + 1, last: today };
            ref.set(next).catch(function () {});
            return next.n;
        } catch (e) { return 0; }
    }

    /** My engagement and XP points, from what the app already knows about me. */
    async function myExtraPoints(gamesXp) {
        var uid = AppState.currentUser.uid;
        var r = await Promise.all([
            countActiveDay(),
            database.ref('quizLeaderboardAllTime/' + uid).once('value').then(function (s) { return s.val(); }, function () { return null; })
        ]);
        var quizXp = r[1] ? (typeof quizXpOf === 'function' ? quizXpOf(r[1]) : r[1].xp) : 0;
        var brethren = 0;
        if (AppState.userConnections) AppState.userConnections.forEach(function (status) { if (status === 'brethren') brethren++; });
        var studyDays = (AppState.plannerData || []).reduce(function (sum, plan) { return sum + whole(plan && plan.completed); }, 0);
        return {
            eng: engagementPoints({
                activeDays: r[0], chapters: (AppState.readingHistory || []).length, studyDays: studyDays, notes: (AppState.notes || []).length,
                marks: (AppState.bookmarks || []).length + (AppState.highlights || []).length, brethren: brethren
            }),
            xp: xpPoints(gamesXp, quizXp)
        };
    }

    /** My three streaks as stored records ({ c, last }) with my engagement and XP points, freshly read. */
    async function myStreakRecords() {
        var uid = AppState.currentUser.uid;
        var study = typeof computeStudyStreak === 'function' ? computeStudyStreak() : { count: 0, doneToday: false };
        var studyLast = study.count > 0 ? (study.doneToday ? localToday() : previousDayKey(localToday())) : '';
        var results = await Promise.all([
            database.ref('users/' + uid + '/devotionStreak').once('value').then(function (s) { return s.val(); }, function () { return null; }),
            database.ref('games/profiles/' + uid).once('value').then(function (s) { return s.val(); }, function () { return null; })
        ]);
        AppState.devotionStreak = results[0];
        var game = results[1] || {};
        var daily = await loadDailyStreak(game);
        var extra = await myExtraPoints(game.xp);
        return {
            // The old three streaks stay in the record so older app versions can still show a level.
            dev: results[0] ? { c: results[0].c || 0, last: results[0].last || '', best: results[0].best || 0 } : { c: 0, last: '' },
            study: { c: study.count, last: studyLast },
            games: { c: game.streak || 0, last: game.lastDay || '' },
            daily: daily ? { c: daily.c || 0, last: daily.last || '', best: daily.best || 0, graceWeek: daily.graceWeek || '' } : null,
            eng: extra.eng, xp: extra.xp
        };
    }

    /** Spirit Life from stored records: the one streak when the record has it, else the old average. */
    function scoreFromRecords(rec) {
        rec = rec || {};
        if (rec.daily) return faithScoreDaily(dailyStatus(rec.daily, localToday()).count, { eng: rec.eng, xp: rec.xp });
        return faithScore(liveStreak(rec.dev, utcToday()), liveStreak(rec.study, localToday()), liveStreak(rec.games, localToday()), { eng: rec.eng, xp: rec.xp });
    }

    // ---------- the one streak: reading and recording ----------

    /**
     * My one-streak record, read fresh. The first time (no record yet) it is started from my best
     * live old streak, so nobody loses their run. A game played in GraceGuide Play (a separate app)
     * counts too: its last play day, if newer, is added here. `game` = games/profiles/{uid}, if read.
     */
    async function loadDailyStreak(game) {
        if (!AppState.currentUser) return null;
        var uid = AppState.currentUser.uid, today = localToday();
        var ref = database.ref('users/' + uid + '/dailyStreak');
        try {
            var rec = (await ref.once('value')).val();
            var changed = false;
            if (!rec) {
                var study = typeof computeStudyStreak === 'function' ? computeStudyStreak() : { count: 0, doneToday: false };
                var space = AppState.spaceStreak || {};
                var dev = AppState.devotionStreak || {};
                rec = seedDaily([
                    { c: dev.c, last: dev.last },
                    { c: study.count, last: study.count > 0 ? (study.doneToday ? today : previousDayKey(today)) : '' },
                    { c: space.count, last: space.lastPostDate },
                    game ? { c: game.streak, last: game.lastDay } : null
                ], today);
                changed = true;
            }
            if (game && typeof game.lastDay === 'string' && (game.lastDay === today || game.lastDay === previousDayKey(today)) && game.lastDay > (rec.last || '')) {
                var r = extendDaily(rec, game.lastDay);
                if (r.grew) { rec = r.rec; changed = true; }
            }
            if (changed) ref.set(rec).catch(function () {});
            AppState.dailyStreak = rec;
            return rec;
        } catch (e) { return AppState.dailyStreak || null; }
    }
    root.loadDailyStreak = loadDailyStreak;

    /**
     * Counts a faith action today (devotional, study, read, post, quiz). Extends the one streak once
     * a day, uses the week's Grace Day if one day was missed, and says so. Resolves the record.
     */
    root.recordFaithAction = async function (kind) {
        if (!AppState.currentUser) return null;
        var ref = database.ref('users/' + AppState.currentUser.uid + '/dailyStreak');
        try {
            var rec = AppState.dailyStreak || (await loadDailyStreak(null));
            var r = extendDaily(rec, localToday());
            if (!r.grew) return rec;
            await ref.set(r.rec);
            AppState.dailyStreak = r.rec;
            if (r.usedGrace) showToast('🙏 Grace Day used: you missed yesterday, but your ' + r.rec.c + '-day streak is safe.', 'success');
            else if (DAILY_MILESTONES.indexOf(r.rec.c) !== -1) showToast('🔥 ' + r.rec.c + '-day streak! Faithful in little things.', 'success');
            root.refreshStreakChips();
            publishFaith();
            return r.rec;
        } catch (e) { console.error('Error saving streak:', e); return null; }
    };

    // ---------- Daily Bread on Home (1.9.6) ----------
    // Today's Word (a verse) with one-tap Amen and a WhatsApp Status share, then three small
    // steps that tick off through the day: Amen, the devotional, and reading or studying.
    // Amen is saved at users/{uid}/amen/{YYYY-MM-DD} (local day) and keeps the streak going.

    root.loadAmenToday = async function () {
        if (!AppState.currentUser) { AppState.amenToday = false; return false; }
        try { AppState.amenToday = !!(await database.ref('users/' + AppState.currentUser.uid + '/amen/' + localToday()).once('value')).val(); }
        catch (e) { /* offline: keep what we had */ }
        return AppState.amenToday;
    };

    root.sayAmenToToday = async function () {
        if (!AppState.currentUser) {
            if (typeof showAuthModal === 'function') showAuthModal('Sign in to say Amen and keep a daily streak.');
            return;
        }
        if (AppState.amenToday) return;
        AppState.amenToday = true;
        root.refreshDailyBread();
        var btn = document.getElementById('daily-amen-btn');
        if (btn) { btn.classList.remove('amen-pulse'); void btn.offsetWidth; btn.classList.add('amen-pulse'); }
        try { await database.ref('users/' + AppState.currentUser.uid + '/amen/' + localToday()).set(true); } catch (e) { /* retried next time */ }
        await root.recordFaithAction('amen');
        root.refreshDailyBread();
    };

    function dailyBreadSteps() {
        var today = localToday();
        var readToday = (AppState.readingHistory || []).some(function (h) { return h && h.timestamp && (typeof localDateKey === 'function' ? localDateKey(new Date(h.timestamp)) : '') === today; });
        var studiedToday = ((AppState.studyLog || {})[today] || 0) > 0;
        return [
            { done: !!AppState.amenToday, label: 'Say Amen to Today\'s Word', action: 'sayAmenToToday()' },
            { done: !!(AppState.todayDevotional && AppState.todayDevotional.completed), label: 'Finish today\'s devotional', action: "navigateTo('devotional')" },
            { done: readToday || studiedToday, label: 'Read a chapter or study', action: "navigateTo('bible')" }
        ];
    }

    root.dailyBreadHTML = function () {
        var v = AppState.todayVerse;
        if (!v) return '';
        var date = new Date().toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
        var amen = !!AppState.amenToday;
        var steps = dailyBreadSteps();
        var done = steps.filter(function (s) { return s.done; }).length;
        return '<section class="card today-word mb-3">' +
            '<span class="today-word-mark" aria-hidden="true">“</span>' +
            '<div class="today-word-kicker"><span>Today\'s Word</span><span class="today-word-date">' + escapeHtml(date) + '</span></div>' +
            '<p class="today-word-verse">' + escapeHtml(v.text) + '</p>' +
            '<div class="today-word-ref">' + escapeHtml(v.reference) + ' · KJV</div>' +
            '<div class="today-word-actions">' +
            '<button class="btn today-word-amen' + (amen ? ' done' : '') + '" id="daily-amen-btn" onclick="sayAmenToToday()"><i class="fas ' + (amen ? 'fa-check' : 'fa-hands-praying') + '"></i> Amen</button>' +
            '<button class="btn today-word-status" onclick="shareDailyVerseStatus(AppState.todayVerse)"><i class="fab fa-whatsapp"></i> Status</button>' +
            '</div></section>' +
            '<section class="card daily-bread mb-4">' +
            '<div class="daily-bread-head"><div class="daily-bread-ring" style="--p:' + Math.round(done / 3 * 100) + '"><i class="fas fa-bread-slice"></i></div>' +
            '<div><div class="daily-bread-title">Daily Bread</div><div class="daily-bread-sub">' + (done === 3 ? 'All done today. Well done, faithful one!' : done + ' of 3 done today') + '</div></div></div>' +
            steps.map(function (s) {
                return '<button class="daily-bread-step' + (s.done ? ' done' : '') + '" onclick="' + s.action + '"><i class="fas ' + (s.done ? 'fa-circle-check' : 'fa-circle') + '"></i><span>' + escapeHtml(s.label) + '</span>' + (s.done ? '' : '<i class="fas fa-chevron-right daily-bread-go"></i>') + '</button>';
            }).join('') +
            '</section>';
    };
    root.refreshDailyBread = function () {
        var slot = document.getElementById('home-daily-bread');
        if (slot) slot.innerHTML = root.dailyBreadHTML();
    };

    /** "🔥 12-day streak · 1 Grace Day" — the small chip shown on Home. */
    root.dailyStreakChipHTML = function () {
        if (!AppState.currentUser) return '';
        var st = dailyStatus(AppState.dailyStreak, localToday());
        var label = st.count > 0 ? st.count + '-day streak' : 'Start your streak today';
        var hint = st.doneToday ? 'Done today' : (st.graceCovering ? 'Grace Day is covering yesterday. Do one thing today to keep it.' : (st.count > 0 ? 'Do one faith action today to keep it' : 'Read, study, pray or post to begin'));
        return '<div class="gg-streak-row" onclick="showStreakInfo()" role="button" tabindex="0" aria-label="Your streak: ' + escapeHtml(label) + '">' +
            '<span class="gg-streak-chip' + (st.doneToday ? ' done' : '') + '"><i class="fas fa-fire"></i> ' + escapeHtml(label) + '</span>' +
            '<span class="gg-grace-chip' + (st.graceLeft ? '' : ' used') + '"><i class="fas fa-shield-heart"></i> ' + (st.graceLeft ? '1 Grace Day' : 'Grace Day used') + '</span>' +
            '<span class="gg-streak-hint">' + escapeHtml(hint) + '</span></div>';
    };
    root.refreshStreakChips = function () {
        document.querySelectorAll('[data-streak-slot]').forEach(function (el) { el.innerHTML = root.dailyStreakChipHTML(); });
    };
    root.showStreakInfo = function () {
        var st = dailyStatus(AppState.dailyStreak, localToday());
        var best = (AppState.dailyStreak && AppState.dailyStreak.best) || 0;
        showSheet('<h3 style="margin-bottom:6px;"><i class="fas fa-fire" style="color:var(--accent-terracotta)"></i> Your GraceGuide streak</h3>' +
            '<p style="font-size:28px; font-weight:800; margin:4px 0;">' + st.count + ' day' + (st.count === 1 ? '' : 's') + '</p>' +
            (best > st.count ? '<p class="text-muted" style="font-size:13px; margin-bottom:10px;">Best: ' + best + ' days</p>' : '') +
            '<p style="font-size:14px; margin:10px 0 6px;"><strong>Any one of these keeps it going each day:</strong></p>' +
            '<p class="text-muted" style="font-size:14px; line-height:1.7;">Say Amen to Today\'s Word<br>Finish the Daily Devotional<br>Complete a Study Planner day<br>Read a Bible chapter<br>Post in Space<br>Pray on the Prayer Wall<br>Finish the Weekly Quiz<br>Play in GraceGuide Play</p>' +
            '<p style="font-size:14px; margin:12px 0 4px;"><strong><i class="fas fa-shield-heart"></i> Grace Day</strong></p>' +
            '<p class="text-muted" style="font-size:14px;">Everyone has a bad day. If you miss one day, a Grace Day covers it on its own, once a week. ' +
            (st.graceLeft ? 'You have one this week.' : 'You have used this week\'s; a new one comes on Monday.') + '</p>');
    };
    root.faithFromProfile = function (profile) { return profile && profile.faith ? scoreFromRecords(profile.faith) : null; };

    /** May the signed-in person see this profile's Spirit Life? (Its owner can limit it to Brethren.) */
    function spiritVisible(uid, profile) {
        if (!profile || !profile.spiritPrivate) return true;
        var me = AppState.currentUser && AppState.currentUser.uid;
        return uid === me || (AppState.userConnections && AppState.userConnections.get(uid) === 'brethren');
    }
    /** The level sticker: a small round badge, unique to each of the ten levels. */
    function stickerHTML(score, extraClass) {
        return '<span class="spirit-sticker spirit-l' + score.level + (extraClass ? ' ' + extraClass : '') + '" title="Spirit Life ' + score.points + ' · ' + escapeHtml(score.title) + '">' + SPIRIT_STICKERS[score.level - 1] + '</span>';
    }
    root.spiritStickerFor = function (uid, profile, extraClass) {
        var score = root.faithFromProfile(profile);
        return score && spiritVisible(uid, profile) ? stickerHTML(score, extraClass) : '';
    };
    /**
     * Wherever a person's avatar appears (posts, comments, chats, lists) their level sticker
     * sits on its corner. Called by hydrateUserNames() with the avatar-initial nodes it resolved.
     */
    root.applySpiritStickers = function (nodes) {
        if (typeof UserNameCache === 'undefined' || !UserNameCache.profiles) return;
        nodes.forEach(function (node) {
            var uid = node.dataset.userInitial, holder = node.parentElement;
            if (!uid || !holder) return;
            var old = holder.querySelector(':scope > .spirit-sticker');
            var html = root.spiritStickerFor(uid, UserNameCache.profiles.get(uid), 'spirit-on-avatar');
            if (old) old.remove();
            if (!html) return;
            holder.classList.add('has-spirit');
            holder.insertAdjacentHTML('beforeend', html);
        });
    };
    /** Settings: show my level to Brethren only. */
    root.setSpiritPrivate = function (on) {
        if (!AppState.currentUser) return;
        database.ref('users/' + AppState.currentUser.uid + '/profile/spiritPrivate').set(!!on).then(function () {
            if (AppState.userProfile) AppState.userProfile.spiritPrivate = !!on;
            showToast(on ? 'Only your Brethren can see your Spirit Life level now.' : 'Everyone can see your Spirit Life level.', 'success');
        }, function () { showToast('Could not save — please try again.', 'error'); });
    };

    /** Saves my streak records on my public profile so others see my title. Best-effort. */
    async function publishFaith() {
        if (!AppState.currentUser) return null;
        try {
            var rec = await myStreakRecords();
            rec.at = Date.now();
            AppState.faith = rec;
            if (AppState.userProfile) AppState.userProfile.faith = rec;
            database.ref('users/' + AppState.currentUser.uid + '/profile/faith').set(rec).catch(function () {});
            var score = scoreFromRecords(rec);
            noteSpiritLevel(AppState.currentUser.uid, score);
            if (typeof updateProfileNavIcon === 'function') updateProfileNavIcon();
            return score;
        } catch (e) { return null; }
    }
    root.publishFaith = publishFaith;

    // ---------- rising to a higher Spirit Life ----------

    /**
     * Remembers the level this device last saw for me and celebrates when it has gone up.
     * (The first time — nothing remembered yet — is only noted: no pop-up for a level I
     * already had. A level that drops is noted too, so climbing back is celebrated again.)
     */
    function noteSpiritLevel(uid, score) {
        if (!score) return;
        var key = 'gg_spirit_level_' + uid, before = null;
        try { var v = localStorage.getItem(key); before = v == null ? null : parseInt(v, 10); } catch (e) { return; }
        if (before !== score.level) { try { localStorage.setItem(key, String(score.level)); } catch (e) { /* private mode */ } }
        if (before != null && !isNaN(before) && score.level > before) showSpiritLevelUp(score);
    }

    /** A short rising fanfare, made on the spot (no sound files). */
    function fanfare() {
        try {
            var Ctx = window.AudioContext || window.webkitAudioContext;
            if (!Ctx) return;
            var ctx = new Ctx(), t0 = ctx.currentTime + 0.02;
            [[392, 0], [523.25, 0.14], [659.25, 0.28], [783.99, 0.42], [1046.5, 0.6], [1318.5, 0.6], [1568, 0.6]].forEach(function (n) {
                var osc = ctx.createOscillator(), gain = ctx.createGain(), at = t0 + n[1], long = n[1] >= 0.6;
                osc.type = 'triangle'; osc.frequency.value = n[0];
                gain.gain.setValueAtTime(0.0001, at);
                gain.gain.exponentialRampToValueAtTime(long ? 0.13 : 0.16, at + 0.02);
                gain.gain.exponentialRampToValueAtTime(0.0001, at + (long ? 1.4 : 0.5));
                osc.connect(gain); gain.connect(ctx.destination);
                osc.start(at); osc.stop(at + (long ? 1.5 : 0.6));
            });
            setTimeout(function () { try { ctx.close(); } catch (e) { /* already closed */ } }, 2600);
        } catch (e) { /* no sound is fine */ }
    }

    /**
     * The celebration for reaching a higher Spirit Life level — shown over whatever page is
     * open. Grander than a game badge: a full-screen glow, turning rays, falling light, the new
     * level's sticker, and a button to share it on the branded GraceGuide card.
     */
    function showSpiritLevelUp(score) {
        if (typeof document === 'undefined' || document.getElementById('spirit-pop')) return;
        var sparks = '';
        for (var i = 0; i < 34; i++) {
            sparks += '<i style="left:' + Math.round(Math.random() * 100) + '%; animation-delay:' + (Math.random() * 2.4).toFixed(2) + 's; animation-duration:' + (2.6 + Math.random() * 2.4).toFixed(2) + 's; --s:' + (0.5 + Math.random()).toFixed(2) + ';"></i>';
        }
        var el = document.createElement('div');
        el.id = 'spirit-pop';
        el.className = 'spirit-pop';
        el.setAttribute('role', 'dialog');
        el.setAttribute('aria-label', 'You reached a higher Spirit Life');
        el.innerHTML =
            '<div class="spirit-pop-sparks">' + sparks + '</div>' +
            '<div class="spirit-pop-card">' +
            '<div class="spirit-pop-halo"><div class="spirit-pop-rays"></div><div class="spirit-pop-rays spirit-pop-rays-2"></div>' +
            '<div class="spirit-pop-ring"></div><div class="spirit-pop-sticker">' + SPIRIT_STICKERS[score.level - 1] + '</div></div>' +
            '<div class="spirit-pop-eyebrow">Spirit Life · Level ' + score.level + ' of 10</div>' +
            '<h2 class="spirit-pop-title">' + escapeHtml(score.title) + '</h2>' +
            '<p class="spirit-pop-about">' + escapeHtml(score.about) + '</p>' +
            '<div class="spirit-pop-points"><strong>' + score.points + '</strong><span>Spirit Life</span></div>' +
            '<p class="spirit-pop-verse">“Well done, good and faithful servant.” <small>Matthew 25:23</small></p>' +
            '<div class="spirit-pop-actions">' +
            '<button class="btn btn-gold btn-block" id="spirit-pop-share"><i class="fas fa-share-nodes"></i> Share</button>' +
            '<button class="btn btn-block spirit-pop-continue" id="spirit-pop-close">Continue</button></div></div>';
        document.body.appendChild(el);
        setTimeout(function () { el.classList.add('on'); }, 30); // (a timer, not an animation frame: frames can be held back while the tab is not in front)
        fanfare();
        var close = function () { el.classList.remove('on'); setTimeout(function () { el.remove(); }, 320); };
        document.getElementById('spirit-pop-close').onclick = close;
        document.getElementById('spirit-pop-share').onclick = function () {
            close();
            if (typeof shareSpiritLifeCard === 'function') shareSpiritLifeCard(score);
        };
        // My avatar's sticker changes with the level.
        var mySticker = document.getElementById('my-spirit-sticker');
        if (mySticker) mySticker.innerHTML = stickerHTML(score);
    }
    root.showSpiritLevelUp = showSpiritLevelUp;
    root.playFanfare = fanfare;

    /** One of the three parts of the score: "Habits 120". */
    function partChip(label, points, icon) {
        return '<span class="faith-part"><i class="fas ' + icon + '"></i><strong>' + points + '</strong><small>' + label + '</small></span>';
    }
    function streakRow(icon, label, days, hint) {
        return '<div class="faith-row"><span class="faith-row-icon"><i class="fas ' + icon + '"></i></span><span class="faith-row-label">' + label +
            '<small>' + hint + '</small></span><span class="faith-row-value"><i class="fas fa-fire"></i> ' + days + '</span></div>';
    }

    /** The Faithfulness card on My Profile. Renders a placeholder, then fills itself in. */
    root.faithCardHTML = function () { setTimeout(root.loadFaithCard, 0); return '<div class="card mb-3 faith-card" id="faith-card"><div class="skeleton" style="height: 120px; border-radius: 12px;"></div></div>'; };
    root.loadFaithCard = async function () {
        var score = await publishFaith();
        var card = document.getElementById('faith-card');
        if (!card || !score) return;
        var pct = score.next ? Math.max(4, Math.min(100, Math.round(100 * (score.points - FAITH_TITLES[score.level - 1][0]) / (score.next.at - FAITH_TITLES[score.level - 1][0])))) : 100;
        // My profile picture carries my level sticker (where the camera icon used to be).
        var mySticker = document.getElementById('my-spirit-sticker');
        if (mySticker) mySticker.innerHTML = stickerHTML(score);
        card.innerHTML =
            '<div class="faith-head"><div class="faith-badge">' + SPIRIT_STICKERS[score.level - 1] + '</div><div class="faith-head-main"><div class="faith-eyebrow">Spirit Life</div><div class="faith-title">' + score.points + ' <span>· ' + escapeHtml(score.title) + '</span></div>' +
            '<div class="faith-sub">Level ' + score.level + ' of 10 · ' + score.points + ' point' + (score.points === 1 ? '' : 's') + '</div></div>' +
            '<button class="icon-btn" onclick="shareMySpiritLife()" aria-label="Share my Spirit Life"><i class="fas fa-share-nodes"></i></button>' +
            '<button class="icon-btn" onclick="showFaithTitles()" aria-label="How Spirit Life works"><i class="fas fa-circle-info"></i></button></div>' +
            '<div class="faith-bar"><div style="width:' + pct + '%"></div></div>' +
            '<div class="faith-next">' + (score.next ? score.next.toGo + ' more point' + (score.next.toGo === 1 ? '' : 's') + ' to reach <strong>' + escapeHtml(score.next.title) + '</strong>' : 'The highest title. Keep going!') + '</div>' +
            '<div class="faith-parts">' + partChip('Habits', score.habits, 'fa-fire') + partChip('Engagement', score.engagement, 'fa-seedling') + partChip('XP', score.xp, 'fa-star') + '</div>' +
            streakRow('fa-fire', 'GraceGuide streak', score.daily || 0, 'Any faith action each day keeps it going') +
            '<div data-streak-slot style="margin-top:8px;">' + root.dailyStreakChipHTML() + '</div>';
    };

    /** Share my Spirit Life on the branded card (the short format). */
    root.shareMySpiritLife = function () {
        var score = AppState.faith ? scoreFromRecords(AppState.faith) : null;
        if (score && typeof shareSpiritLifeCard === 'function') shareSpiritLifeCard(score);
    };

    root.showFaithTitles = function () {
        var mine = AppState.faith ? scoreFromRecords(AppState.faith) : null;
        showSheet('<h3 style="margin-bottom:4px;">Spirit Life</h3>' +
            '<p class="text-muted" style="font-size:13px; margin-bottom:10px;">Your Spirit Life is three things added together. Each level has its own badge, shown on your profile picture.</p>' +
            '<div class="faith-how"><p><strong><i class="fas fa-fire"></i> Habits</strong> — your GraceGuide streak × 10, up to ' + HABIT_CAP + '. Any faith action each day keeps the streak going, and a Grace Day covers one missed day a week. This part falls if the streak ends.</p>' +
            '<p><strong><i class="fas fa-seedling"></i> Engagement</strong> — what you do here over time: each day you use the app, chapters read, study days completed, notes, bookmarks and highlights, and your Brethren. Never lost.</p>' +
            '<p><strong><i class="fas fa-star"></i> XP</strong> — one point for every 25 XP earned in Play &amp; Learn and the Weekly Quiz. Never lost.</p></div>' +
            FAITH_TITLES.map(function (t, i) {
                var on = mine && mine.level === i + 1;
                return '<div class="faith-level' + (on ? ' faith-level-on' : '') + '"><span class="faith-level-num">' + SPIRIT_STICKERS[i] + '</span><span class="faith-level-main"><strong>' + t[1] + '</strong><small>' + t[2] + '</small></span>' +
                    '<span class="faith-level-at">' + (t[0] === 0 ? 'Start' : t[0].toLocaleString() + ' pts') + '</span></div>';
            }).join(''));
    };

    /** One line for someone else's profile: "Faithful · 142 pts". Empty if they have no score yet. */
    root.faithLineHTML = function (profile, uid) {
        var score = root.faithFromProfile(profile);
        if (!score || !spiritVisible(uid, profile)) return '';
        return '<div class="faith-line" onclick="showFaithTitles()">' + SPIRIT_STICKERS[score.level - 1] + ' Spirit Life ' + score.points + ' · ' + escapeHtml(score.title) + '</div>';
    };

    /** "🔥 5-day streak" for the devotional page (the one GraceGuide streak). */
    root.devotionStreakHTML = function () {
        var st = dailyStatus(AppState.dailyStreak, localToday());
        var best = (AppState.dailyStreak && AppState.dailyStreak.best) || 0;
        if (!st.count) return '<div class="devotion-streak devotion-streak-none"><i class="fas fa-fire"></i> Mark today done to start your streak</div>';
        return '<div class="devotion-streak"><i class="fas fa-fire"></i> ' + st.count + '-day streak' +
            (st.doneToday ? '' : ' — mark today done to keep it') + (best > st.count ? ' <small>· best ' + best + '</small>' : '') + '</div>';
    };
    root.loadDevotionStreak = async function () {
        if (!AppState.currentUser) return null;
        var uid = AppState.currentUser.uid, game = null;
        try { AppState.devotionStreak = (await database.ref('users/' + uid + '/devotionStreak').once('value')).val(); } catch (e) { /* offline */ }
        try { game = (await database.ref('games/profiles/' + uid).once('value')).val(); } catch (e) { /* offline */ }
        await loadDailyStreak(game);
        return AppState.devotionStreak;
    };
})(typeof window !== 'undefined' ? window : this);
