/* ============================================
   GraceGuide — js/challenge.js  (engagement Phase 3)
   Load after belonging.js and sharecards.js.

   One monthly group challenge at a time, chosen in the admin dashboard:
     challenges/current = { id, title, about, passages: [{ b, c }], days, startDate, goal }
     challengeProgress/{id}/{uid} = { joinedAt, name, days: { "1": time, ... }, finishedAt? }
   Day N has one chapter (passages[N-1]). Reading it in the Bible reader ticks the day off
   (missed days can be caught up; future days can't be read ahead). Everyone's ticked days
   add up to one shared bar: "1,240 of 2,000 chapters read together". Finishing brings a
   celebration, a WhatsApp Status card and a Finisher mark on the profile
   (users/{uid}/profile/finished/{id} = { title, days, at }).
   Same rules in the Android app's data/Challenges.kt.
   ============================================ */
(function (root) {
    'use strict';

    var GRACE_DAYS_AFTER = 3; // the challenge stays on Home a few days after it ends, for catching up
    var C = { def: null, mine: null, joined: 0, chapters: 0, finished: 0, loaded: false };
    root.ChallengeState = C;

    function localKey(d) { return typeof localDateKey === 'function' ? localDateKey(d || new Date()) : new Date().toISOString().slice(0, 10); }
    /** Day number today (1 = first day; < 1 = not started; > days = over). */
    function dayNumber(def) {
        if (!def || !def.startDate) return 0;
        var p = def.startDate.split('-'), t = localKey().split('-');
        var start = Date.UTC(+p[0], +p[1] - 1, +p[2]), now = Date.UTC(+t[0], +t[1] - 1, +t[2]);
        return Math.floor((now - start) / 86400000) + 1;
    }
    function visible(def) { var n = dayNumber(def); return !!def && n >= -6 && n <= def.days + GRACE_DAYS_AFTER; }
    function doneCount() { return C.mine && C.mine.days ? Object.keys(C.mine.days).length : 0; }
    function label(p) { return p.b + ' ' + p.c; }
    root.challengeDayNumber = dayNumber;

    root.loadChallenge = async function () {
        try {
            var def = (await database.ref('challenges/current').once('value')).val();
            C.def = def && def.id && Array.isArray(def.passages) ? def : null;
            C.mine = null; C.joined = 0; C.chapters = 0; C.finished = 0;
            if (C.def) {
                var all = (await database.ref('challengeProgress/' + C.def.id).once('value')).val() || {};
                var people = Object.keys(all);
                C.joined = people.length;
                people.forEach(function (uid) {
                    var p = all[uid] || {};
                    C.chapters += Object.keys(p.days || {}).length;
                    if (p.finishedAt) C.finished++;
                });
                if (AppState.currentUser) C.mine = all[AppState.currentUser.uid] || null;
            }
        } catch (e) { C.def = C.def || null; }
        C.loaded = true;
        root.refreshChallengeNavDot();
        return C;
    };

    // ---------- Home card ----------

    root.challengeHomeHTML = function () { return '<div id="home-challenge-slot"></div>'; };
    root.refreshChallengeHome = function () {
        var slot = document.getElementById('home-challenge-slot');
        if (!slot) return;
        var def = C.def;
        if (!def || !visible(def)) { slot.innerHTML = ''; return; }
        var n = dayNumber(def), done = doneCount(), joined = !!C.mine;
        var today = n >= 1 && n <= def.days ? def.passages[n - 1] : null;
        var readToday = today && C.mine && C.mine.days && C.mine.days[n];
        var pct = Math.min(100, Math.round(100 * C.chapters / Math.max(1, def.goal || def.days * 50)));
        var status = n < 1 ? 'Starts in ' + (1 - n) + ' day' + (1 - n === 1 ? '' : 's') :
            n > def.days ? 'Ended — you can still catch up for a few days' : 'Day ' + n + ' of ' + def.days;
        var action;
        if (!AppState.currentUser) action = '<button class="btn btn-primary btn-sm" onclick="showAuthModal(\'Sign in to join the challenge.\')">Sign in to join</button>';
        else if (!joined) action = '<button class="btn btn-primary btn-sm" onclick="joinChallenge()"><i class="fas fa-flag-checkered"></i> Join the challenge</button>';
        else if (C.mine.finishedAt) action = '<button class="btn btn-gold btn-sm" onclick="shareChallengeFinish()"><i class="fas fa-share-nodes"></i> Share that you finished</button>';
        else if (today && !readToday) action = '<button class="btn btn-primary btn-sm" onclick="openBibleChapter(\'' + escapeHtml(today.b).replace(/'/g, "\\'") + '\', ' + today.c + ')"><i class="fas fa-book-open"></i> Read ' + escapeHtml(label(today)) + '</button>';
        else action = '<button class="btn btn-outline btn-sm" onclick="navigateTo(\'challenge\')">See all days</button>';
        slot.innerHTML = '<section class="card challenge-card mb-4" onclick="if (!event.target.closest(\'button\')) navigateTo(\'challenge\')">' +
            '<div class="challenge-kicker"><span><i class="fas fa-flag-checkered"></i> Monthly challenge</span><span>' + escapeHtml(status) + '</span></div>' +
            '<h3 class="challenge-title">' + escapeHtml(def.title) + '</h3>' +
            (def.about ? '<p class="challenge-about">' + escapeHtml(def.about) + '</p>' : '') +
            '<div class="challenge-bar"><div style="width:' + Math.max(2, pct) + '%"></div></div>' +
            '<div class="challenge-bar-label"><strong>' + C.chapters.toLocaleString() + '</strong> of ' + (def.goal || def.days * 50).toLocaleString() + ' chapters read together · ' + C.joined + ' joined</div>' +
            (joined ? '<div class="challenge-mine">You: ' + done + ' of ' + def.days + ' days' + (C.mine.finishedAt ? ' · Finished 🏁' : (readToday ? ' · Today done ✓' : '')) + '</div>' : '') +
            '<div class="challenge-actions">' + action + '</div></section>';
    };

    root.joinChallenge = async function () {
        if (!AppState.currentUser || !C.def) return;
        var rec = { joinedAt: Date.now(), name: ((AppState.userProfile && AppState.userProfile.username) || 'A GraceGuide member').slice(0, 60) };
        try {
            await database.ref('challengeProgress/' + C.def.id + '/' + AppState.currentUser.uid).set(rec);
            C.mine = rec; C.joined++;
            showToast('You joined "' + C.def.title + '". Read one chapter a day with everyone. 🙌', 'success');
            refreshAll();
        } catch (e) { showToast('Could not join — please try again.', 'error'); }
    };

    // ---------- ticking days off when a chapter is read ----------

    /** Called by markChapterRead (core.js) whenever a chapter is finished in the reader. */
    root.onChallengeChapterRead = async function (book, chapter) {
        if (!AppState.currentUser) return;
        if (!C.loaded) await root.loadChallenge();
        var def = C.def;
        if (!def || !C.mine || C.mine.finishedAt) return;
        var n = dayNumber(def);
        if (n < 1) return;
        var day = 0;
        for (var i = 0; i < Math.min(def.days, n); i++) {
            var p = def.passages[i];
            if (p && p.b === book && Number(p.c) === Number(chapter) && !(C.mine.days && C.mine.days[i + 1])) { day = i + 1; break; }
        }
        if (!day) return;
        var base = 'challengeProgress/' + def.id + '/' + AppState.currentUser.uid;
        try {
            await database.ref(base + '/days/' + day).set(Date.now());
            C.mine.days = Object.assign({}, C.mine.days || {}); C.mine.days[day] = Date.now(); C.chapters++;
            if (doneCount() >= def.days) {
                var at = Date.now();
                await database.ref(base + '/finishedAt').set(at);
                C.mine.finishedAt = at; C.finished++;
                var mark = { title: def.title, days: def.days, at: at };
                database.ref('users/' + AppState.currentUser.uid + '/profile/finished/' + def.id).set(mark).catch(function () {});
                if (AppState.userProfile) { AppState.userProfile.finished = Object.assign({}, AppState.userProfile.finished || {}); AppState.userProfile.finished[def.id] = mark; }
                showChallengeFinished();
            } else {
                showToast('🏁 Challenge day ' + day + ' done: ' + label(def.passages[day - 1]) + '. ' + (def.days - doneCount()) + ' to go!', 'success');
            }
            refreshAll();
        } catch (e) { /* retried the next time the chapter is read */ }
    };

    /**
     * The Challenge tab's dot (bottom bar, and the desktop menu): gold when a challenge is on that
     * I haven't joined; terracotta when I have joined but missed days I can still catch up.
     */
    root.challengeNavState = function () {
        var def = C.def;
        if (!def || !visible(def)) return null;
        var n = dayNumber(def);
        if (!C.mine) return n <= def.days ? 'new' : null;
        if (C.mine.finishedAt || n < 2) return null;
        var missed = 0;
        for (var d = 1; d <= Math.min(n - 1, def.days); d++) if (!(C.mine.days && C.mine.days[d])) missed++;
        return missed > 0 ? 'behind' : null;
    };
    root.refreshChallengeNavDot = function () {
        var state = root.challengeNavState();
        document.querySelectorAll('.challenge-nav-dot').forEach(function (dot) {
            dot.classList.toggle('hidden', !state);
            dot.classList.toggle('new', state === 'new');
            dot.classList.toggle('behind', state === 'behind');
        });
        var tab = document.querySelector('.nav-item[data-route="challenge"]');
        if (tab) tab.setAttribute('aria-label', 'Challenge' + (state === 'new' ? ' (a new challenge is on)' : state === 'behind' ? ' (days to catch up)' : ''));
    };

    function refreshAll() {
        root.refreshChallengeNavDot();
        root.refreshChallengeHome();
        if (AppState.currentRoute === 'challenge') root.renderChallengePage();
    }

    function showChallengeFinished() {
        var def = C.def;
        if (typeof playFanfare === 'function') playFanfare();
        showModal('<div class="challenge-finish">' +
            '<div class="challenge-finish-flag">🏁</div>' +
            '<h2>You finished!</h2>' +
            '<p class="challenge-finish-title">' + escapeHtml(def.title) + '</p>' +
            '<p class="text-muted">' + def.days + ' chapters in ' + def.days + ' days, alongside ' + Math.max(0, C.joined - 1) + ' others. “I have fought a good fight, I have finished my course, I have kept the faith.” <small>2 Timothy 4:7</small></p>' +
            '<button class="btn btn-gold btn-block mb-2" onclick="closeModal(); shareChallengeFinish()"><i class="fab fa-whatsapp"></i> Share on Status</button>' +
            '<button class="btn btn-block" onclick="closeModal()">Continue</button></div>');
    }

    root.shareChallengeFinish = function () {
        var def = C.def;
        if (!def || typeof openShareSheet !== 'function') return;
        openShareSheet({
            kind: 'plan', status: true, eyebrow: 'Challenge complete', icon: '🏁', title: def.title,
            body: 'I read ' + def.days + ' chapters in ' + def.days + ' days with the GraceGuide community. Join the next one!',
            tagline: 'Monthly Challenge'
        }, { shareTitle: 'GraceGuide — ' + def.title, shareText: 'I finished "' + def.title + '" on GraceGuide! Join the next challenge.' });
    };

    // ---------- the challenge page (#/challenge) ----------

    root.renderChallengePage = async function () {
        if (!C.loaded) { DOM.pageContainer.innerHTML = '<div style="padding:16px;"><div class="skeleton" style="height:160px;border-radius:16px;"></div></div>'; await root.loadChallenge(); }
        if (AppState.currentRoute !== 'challenge') return;
        var def = C.def;
        if (!def) {
            DOM.pageContainer.innerHTML = '<div class="text-center" style="padding:60px 24px;"><i class="fas fa-flag-checkered" style="font-size:36px;opacity:.35;margin-bottom:12px;"></i><h3>No challenge right now</h3><p class="text-muted">A new monthly challenge will appear here and on Home.</p></div>';
            return;
        }
        var n = dayNumber(def);
        var days = def.passages.map(function (p, i) {
            var d = i + 1, done = !!(C.mine && C.mine.days && C.mine.days[d]), locked = d > n, isToday = d === n;
            var cls = done ? 'done' : (locked ? 'locked' : (isToday ? 'today' : 'missed'));
            return '<button class="challenge-day ' + cls + '"' + (locked ? ' disabled' : ' onclick="openBibleChapter(\'' + escapeHtml(p.b).replace(/'/g, "\\'") + '\', ' + p.c + ')"') + '>' +
                '<span class="challenge-day-n">' + (done ? '<i class="fas fa-check"></i>' : d) + '</span>' +
                '<span class="challenge-day-ref">' + escapeHtml(label(p)) + '</span>' +
                '<small>' + (done ? 'Read' : locked ? 'Day ' + d : isToday ? 'Today' : 'Catch up') + '</small></button>';
        }).join('');
        DOM.pageContainer.innerHTML = '<div style="max-width:640px;margin:0 auto;padding:16px;">' +
            '<div id="home-challenge-slot"></div>' +
            (C.mine ? '<h3 style="margin:4px 2px 10px;font-size:16px;">Your days</h3><div class="challenge-days">' + days + '</div>' : '') +
            '<p class="text-muted" style="font-size:13px;margin-top:12px;">Each day has one chapter. Reading it in the Bible ticks it off. You can catch up on days you missed, but not read ahead.</p>' +
            '</div>';
        root.refreshChallengeHome();
    };

    // ---------- Finisher marks on profiles ----------

    root.finisherChipsHTML = function (profile) {
        var f = profile && profile.finished;
        if (!f) return '';
        var list = Object.keys(f).map(function (k) { return f[k]; }).filter(function (x) { return x && x.title; }).sort(function (a, b) { return (b.at || 0) - (a.at || 0); }).slice(0, 6);
        if (!list.length) return '';
        return '<div class="finisher-chips">' + list.map(function (x) { return '<span class="finisher-chip" title="Finished ' + escapeHtml(new Date(x.at || 0).toLocaleDateString()) + '">🏁 ' + escapeHtml(x.title) + '</span>'; }).join('') + '</div>';
    };
})(window);
