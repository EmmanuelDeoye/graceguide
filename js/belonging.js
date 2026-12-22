/* ============================================
   GraceGuide — js/belonging.js  (engagement Phase 2, 1.9.6+)
   Load after streaks.js and community.js.

   1. Prayer Wall (#/prayer-wall): anyone signed in can ask for prayer, by
      name or anonymously, and tap "I prayed for you". Requests leave the
      wall after 7 days; the writer can mark one Answered. Reports hide a
      request after three (functions/prayer.js), and admins can remove one.
        prayerWall/{id}        = { text, anon, uid?, name?, createdAt, expiresAt,
                                   answered?, prayed: { uid: time }, prayedCount, reportCount, hidden }
        prayerWallOwners/{id}  = uid of the writer (only they can read it)
        users/{uid}/myPrayers/{id} = createdAt
        prayerReports/{id}/{uid}   = { reason, at }
   2. Streaks with Brethren on Home: the chat streaks that already live in
      each conversation (dmConversations/{id}/streak), shown where people
      look every day, with whose turn it is to share.
   ============================================ */
(function (root) {
    'use strict';

    var WEEK = 7 * 24 * 60 * 60 * 1000;
    var Prayer = { list: null, mine: {}, admin: false, filter: 'all', loading: null };
    root.PrayerWall = Prayer;

    function me() { return AppState.currentUser; }
    function ago(t) {
        var s = Math.max(1, Math.round((Date.now() - t) / 1000));
        if (s < 60) return 'just now';
        var m = Math.round(s / 60); if (m < 60) return m + ' min ago';
        var h = Math.round(m / 60); if (h < 24) return h + ' h ago';
        var d = Math.round(h / 24); return d === 1 ? 'yesterday' : d + ' days ago';
    }
    function prayedCount(p) { return Math.max(p.prayedCount || 0, p.prayed ? Object.keys(p.prayed).length : 0); }
    function iPrayed(p) { return !!(me() && p.prayed && p.prayed[me().uid]); }

    async function checkAdmin() {
        var u = me();
        if (!u) return false;
        if (u.email === 'godledtech@gmail.com') return true;
        try { return (await database.ref('admins/' + u.uid).once('value')).exists(); } catch (e) { return false; }
    }

    /** This week's requests (newest first), what I wrote, and whether I'm an admin. */
    async function loadPrayers() {
        if (Prayer.loading) return Prayer.loading;
        Prayer.loading = (async function () {
            var since = Date.now() - WEEK;
            var results = await Promise.all([
                database.ref('prayerWall').orderByChild('createdAt').startAt(since).limitToLast(150).once('value').then(function (s) { return s.val() || {}; }),
                me() ? database.ref('users/' + me().uid + '/myPrayers').once('value').then(function (s) { return s.val() || {}; }, function () { return {}; }) : {},
                checkAdmin()
            ]);
            Prayer.mine = results[1];
            Prayer.admin = results[2];
            Prayer.list = Object.keys(results[0]).map(function (id) { return Object.assign({ id: id }, results[0][id]); })
                .filter(function (p) { return p && p.text && (p.expiresAt || 0) > Date.now() && (!p.hidden || Prayer.admin || Prayer.mine[p.id]); })
                .sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
            return Prayer.list;
        })();
        try { return await Prayer.loading; } finally { Prayer.loading = null; }
    }
    root.loadPrayers = loadPrayers;

    function prayerCardHTML(p, compact) {
        var mine = !!Prayer.mine[p.id];
        var count = prayedCount(p), prayed = iPrayed(p);
        var who = p.anon ? 'Anonymous' : (p.name || 'A GraceGuide member');
        var initial = p.anon ? '<i class="fas fa-hands-praying"></i>' : escapeHtml(who.charAt(0).toUpperCase());
        var text = compact && p.text.length > 140 ? p.text.slice(0, 140) + '…' : p.text;
        return '<article class="card prayer-card' + (p.answered ? ' answered' : '') + '" data-prayer="' + escapeHtml(p.id) + '">' +
            '<div class="prayer-head">' +
            '<div class="prayer-avatar' + (p.anon ? ' anon' : '') + '"' + (!p.anon && p.uid ? ' onclick="viewUserProfile(\'' + escapeHtml(p.uid) + '\', \'' + escapeHtml(who).replace(/'/g, "\\'") + '\')"' : '') + '>' + initial + '</div>' +
            '<div class="prayer-who"><strong>' + escapeHtml(who) + (mine ? ' <span class="prayer-you">You</span>' : '') + '</strong><small>' + ago(p.createdAt) + '</small></div>' +
            (p.answered ? '<span class="prayer-answered"><i class="fas fa-circle-check"></i> Answered</span>' : '') +
            (compact ? '' : '<button class="icon-btn prayer-more" onclick="prayerMenu(\'' + escapeHtml(p.id) + '\')" aria-label="More"><i class="fas fa-ellipsis"></i></button>') +
            '</div>' +
            '<p class="prayer-text">' + escapeHtml(text) + '</p>' +
            (p.hidden ? '<p class="prayer-hidden-note"><i class="fas fa-eye-slash"></i> Hidden from the wall after reports' + (Prayer.admin ? ' (' + (p.reportCount || 0) + ')' : '') + '</p>' : '') +
            '<div class="prayer-actions">' +
            '<button class="btn prayer-pray' + (prayed ? ' done' : '') + '" onclick="prayForRequest(\'' + escapeHtml(p.id) + '\')"' + (mine ? ' disabled' : '') + '>' +
            '<i class="' + (prayed ? 'fas' : 'far') + ' fa-heart"></i> ' + (mine ? 'Your request' : (prayed ? 'You prayed' : 'I prayed for you')) + '</button>' +
            '<span class="prayer-count">' + (count === 0 ? 'Be the first to pray' : count + (count === 1 ? ' person prayed' : ' people prayed')) + '</span>' +
            '</div></article>';
    }

    // ---------- the page ----------

    root.renderPrayerWallPage = async function () {
        DOM.pageContainer.innerHTML =
            '<div class="prayer-page" style="max-width: 640px; margin: 0 auto; padding: 16px;">' +
            '<div class="prayer-intro"><h2><i class="fas fa-hands-praying"></i> Prayer Wall</h2>' +
            '<p>Share what is on your heart. Others will pray with you this week.</p></div>' +
            (me() ? '<div class="card prayer-compose">' +
                '<textarea id="prayer-text" maxlength="500" rows="3" placeholder="What can we pray with you about?"></textarea>' +
                '<div class="prayer-compose-row"><label class="prayer-anon"><input type="checkbox" id="prayer-anon"> Post anonymously</label>' +
                '<button class="btn btn-primary btn-sm" id="prayer-post" onclick="postPrayerRequest()"><i class="fas fa-paper-plane"></i> Ask for prayer</button></div>' +
                '<small class="prayer-hint">Requests stay on the wall for 7 days. Please don\'t share anyone else\'s private details.</small></div>'
                : '<div class="card prayer-compose prayer-signin"><p>Sign in to ask for prayer and to pray for others.</p><button class="btn btn-primary btn-sm" onclick="showAuthModal()">Sign in</button></div>') +
            '<div class="prayer-tabs"><button class="prayer-tab on" data-f="all" onclick="setPrayerFilter(\'all\')">This week</button>' +
            '<button class="prayer-tab" data-f="mine" onclick="setPrayerFilter(\'mine\')">My requests</button></div>' +
            '<div id="prayer-list"><div class="skeleton" style="height:120px;border-radius:16px;margin-bottom:12px;"></div><div class="skeleton" style="height:120px;border-radius:16px;"></div></div>' +
            '</div>';
        Prayer.filter = 'all';
        try { await loadPrayers(); } catch (e) { console.error('Prayer Wall:', e); }
        if (AppState.currentRoute === 'prayer-wall') drawPrayerList();
    };

    function drawPrayerList() {
        var el = document.getElementById('prayer-list');
        if (!el) return;
        if (!Prayer.list) { el.innerHTML = '<p class="text-muted text-center" style="padding:24px;">The Prayer Wall could not load. Check your connection and try again.</p>'; return; }
        var list = Prayer.filter === 'mine' ? Prayer.list.filter(function (p) { return Prayer.mine[p.id]; }) : Prayer.list;
        document.querySelectorAll('.prayer-tab').forEach(function (b) { b.classList.toggle('on', b.dataset.f === Prayer.filter); });
        el.innerHTML = list.length ? list.map(function (p) { return prayerCardHTML(p, false); }).join('') :
            '<div class="text-center" style="padding:32px 16px;"><i class="fas fa-dove" style="font-size:32px;opacity:.35;margin-bottom:10px;"></i><p class="text-muted">' +
            (Prayer.filter === 'mine' ? 'You have no requests on the wall this week.' : 'No requests yet this week. Be the first to ask, or check back soon.') + '</p></div>';
    }
    root.setPrayerFilter = function (f) { Prayer.filter = f; drawPrayerList(); };

    root.postPrayerRequest = async function () {
        if (!me()) { showAuthModal('Sign in to ask for prayer.'); return; }
        var box = document.getElementById('prayer-text');
        var text = (box && box.value || '').trim();
        if (text.length < 3) { showToast('Write a few words about what to pray for.', 'warning'); return; }
        var anon = !!(document.getElementById('prayer-anon') || {}).checked;
        var btn = document.getElementById('prayer-post');
        if (btn) btn.disabled = true;
        var id = database.ref('prayerWall').push().key, now = Date.now(), uid = me().uid;
        var request = { text: text.slice(0, 500), anon: anon, createdAt: now, expiresAt: now + WEEK, answered: false, prayedCount: 0, reportCount: 0, hidden: false };
        if (!anon) { request.uid = uid; request.name = (AppState.userProfile && AppState.userProfile.username) || 'A GraceGuide member'; }
        var updates = {};
        updates['prayerWall/' + id] = request;
        updates['prayerWallOwners/' + id] = uid;
        updates['users/' + uid + '/myPrayers/' + id] = now;
        try {
            await database.ref().update(updates);
            Prayer.mine[id] = now;
            Prayer.list = [Object.assign({ id: id }, request)].concat(Prayer.list || []);
            if (box) box.value = '';
            showToast('Your request is on the wall. People will pray with you. 🙏', 'success');
            drawPrayerList();
            if (typeof recordFaithAction === 'function') recordFaithAction('prayer');
        } catch (e) {
            console.error('Could not post prayer request:', e);
            showToast('Could not post your request. Please try again.', 'error');
        } finally { if (btn) btn.disabled = false; }
    };

    root.prayForRequest = async function (id) {
        if (!me()) { showAuthModal('Sign in to pray for others.'); return; }
        var p = (Prayer.list || []).find(function (x) { return x.id === id; });
        if (!p || Prayer.mine[id] || iPrayed(p)) return;
        p.prayed = Object.assign({}, p.prayed || {}); p.prayed[me().uid] = Date.now();
        refreshPrayerCards(id);
        try {
            await database.ref('prayerWall/' + id + '/prayed/' + me().uid).set(Date.now());
            if (typeof recordFaithAction === 'function') recordFaithAction('pray');
        } catch (e) {
            delete p.prayed[me().uid]; refreshPrayerCards(id);
            showToast('Could not save — please try again.', 'error');
        }
    };

    function refreshPrayerCards(id) {
        var p = (Prayer.list || []).find(function (x) { return x.id === id; });
        if (!p) return;
        document.querySelectorAll('[data-prayer="' + id + '"]').forEach(function (el) {
            var compact = !!el.closest('#home-prayer-slot');
            var tmp = document.createElement('div'); tmp.innerHTML = prayerCardHTML(p, compact);
            el.replaceWith(tmp.firstChild);
        });
    }

    root.prayerMenu = function (id) {
        var p = (Prayer.list || []).find(function (x) { return x.id === id; });
        if (!p) return;
        var mine = !!Prayer.mine[id];
        var items = [];
        if (mine && !p.answered) items.push('<button class="btn btn-block btn-outline mb-2" onclick="markPrayerAnswered(\'' + id + '\')"><i class="fas fa-circle-check"></i> Mark as answered</button>');
        if (mine || Prayer.admin) items.push('<button class="btn btn-block btn-outline mb-2" onclick="removePrayerRequest(\'' + id + '\')"><i class="fas fa-trash"></i> ' + (mine ? 'Delete my request' : 'Remove (admin)') + '</button>');
        if (!mine) items.push('<button class="btn btn-block btn-outline mb-2" onclick="reportPrayerRequest(\'' + id + '\')"><i class="fas fa-flag"></i> Report</button>');
        items.push('<button class="btn btn-block" onclick="closeSheet()">Cancel</button>');
        showSheet('<h3 style="margin-bottom:12px;">Prayer request</h3>' + items.join(''));
    };

    root.markPrayerAnswered = async function (id) {
        closeSheet();
        try {
            await database.ref('prayerWall/' + id + '/answered').set(true);
            var p = Prayer.list.find(function (x) { return x.id === id; }); if (p) p.answered = true;
            showToast('Praise God! Marked as answered. 🙌', 'success');
            drawPrayerList();
        } catch (e) { showToast('Could not save — please try again.', 'error'); }
    };

    root.removePrayerRequest = async function (id) {
        closeSheet();
        if (!confirm('Remove this prayer request from the wall?')) return;
        var updates = {}; updates['prayerWall/' + id] = null;
        if (Prayer.mine[id]) { updates['prayerWallOwners/' + id] = null; updates['users/' + me().uid + '/myPrayers/' + id] = null; }
        try {
            await database.ref().update(updates);
            Prayer.list = Prayer.list.filter(function (x) { return x.id !== id; });
            delete Prayer.mine[id];
            showToast('Request removed.', 'success');
            drawPrayerList();
        } catch (e) { showToast('Could not remove it — please try again.', 'error'); }
    };

    root.reportPrayerRequest = async function (id) {
        closeSheet();
        var reason = prompt('Why are you reporting this request? (optional)') ;
        if (reason === null) return;
        try {
            await database.ref('prayerReports/' + id + '/' + me().uid).set({ reason: String(reason).slice(0, 200), at: Date.now() });
            Prayer.list = Prayer.list.filter(function (x) { return x.id !== id || Prayer.admin; });
            showToast('Thank you. The team will look at it.', 'success');
            drawPrayerList();
        } catch (e) { showToast('You have already reported this request.', 'warning'); }
    };

    // ---------- on Home: one request to pray for ----------

    root.homePrayerHTML = function () { return '<div id="home-prayer-slot"></div>'; };
    root.loadHomePrayer = async function () {
        try { await loadPrayers(); } catch (e) { return; }
        var slot = document.getElementById('home-prayer-slot');
        if (!slot || !Prayer.list) return;
        var open = Prayer.list.filter(function (p) { return !p.hidden && !p.answered && !Prayer.mine[p.id] && !iPrayed(p); });
        var pick = open.slice().sort(function (a, b) { return prayedCount(a) - prayedCount(b) || b.createdAt - a.createdAt; })[0];
        slot.innerHTML = '<div class="home-prayer">' +
            '<div class="home-prayer-head"><span><i class="fas fa-hands-praying"></i> Prayer Wall</span>' +
            '<button class="btn btn-sm btn-outline" onclick="navigateTo(\'prayer-wall\')">' + (Prayer.list.length ? 'See all ' + Prayer.list.length : 'Open') + '</button></div>' +
            (pick ? prayerCardHTML(pick, true) :
                '<div class="card prayer-card"><p class="prayer-text" style="margin:0 0 10px;">No one is waiting for prayer right now. Is there something we can pray with you about?</p>' +
                '<button class="btn btn-primary btn-sm" onclick="navigateTo(\'prayer-wall\')"><i class="fas fa-paper-plane"></i> Ask for prayer</button></div>') +
            '</div>';
    };

    // ---------- Streaks with Brethren (Home) ----------

    root.loadBrethrenStreaks = async function () {
        var slot = document.getElementById('home-brethren-streaks');
        if (!slot || !me()) return;
        var uid = me().uid, today = new Date().toISOString().slice(0, 10), yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
        var index = {};
        try { index = (await database.ref('users/' + uid + '/dmIndex').once('value')).val() || {}; } catch (e) { return; }
        var withStreak = Object.keys(index).filter(function (o) { return index[o] && index[o].streak > 0 && index[o].conversationId; });
        var rows = (await Promise.all(withStreak.map(async function (other) {
            try {
                var s = (await database.ref('dmConversations/' + index[other].conversationId + '/streak').once('value')).val();
                if (!s || !(s.count > 0) || (s.lastCompletedDate !== today && s.lastCompletedDate !== yesterday)) return null;
                var active = s.activeDates || {};
                var state = s.lastCompletedDate === today ? 'done' : (active[uid] === today ? 'waiting' : 'yours');
                return { other: other, name: (typeof getDisplayName === 'function' ? getDisplayName(other, index[other].otherUserName) : index[other].otherUserName) || 'Brethren', count: s.count, state: state };
            } catch (e) { return null; }
        }))).filter(Boolean).sort(function (a, b) { return (a.state === 'yours' ? 0 : 1) - (b.state === 'yours' ? 0 : 1) || b.count - a.count; });
        if (AppState.currentRoute !== 'home') return;
        if (!rows.length) { slot.innerHTML = ''; return; }
        slot.innerHTML = '<div class="brethren-streaks"><div class="brethren-streaks-title"><i class="fas fa-user-group"></i> Streaks with Brethren</div><div class="brethren-streaks-row">' +
            rows.map(function (r) {
                var label = r.state === 'done' ? 'Done today' : (r.state === 'waiting' ? 'Waiting for ' + r.name.split(' ')[0] : 'Your turn to share');
                return '<button class="card brethren-streak ' + r.state + '" onclick="openConversation(\'' + escapeHtml(r.other) + '\', \'' + escapeHtml(r.name).replace(/'/g, "\\'") + '\')">' +
                    '<span class="brethren-streak-count"><i class="fas fa-fire"></i> ' + r.count + '</span>' +
                    '<strong>' + escapeHtml(r.name) + '</strong><small>' + escapeHtml(label) + '</small></button>';
            }).join('') + '</div></div>';
    };
})(window);
