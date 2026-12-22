/* ============================================
   GraceGuide Play — js/play-app.js
   Load AFTER games.js and BEFORE pwa.js.

   GraceGuide Play is the Bible games on their own, at /play/. It reuses
   GraceGuide's shell (sign-in, profile, Brethren, settings, the Bible
   reader for "see the verse" links) and the same Firebase project, so a
   player's XP, badges, wins and Brethren are the same in both apps.

   This file turns that shell into the games app:
   - Home is the games hub, and only the pages the games need can open.
     Anything else (Shepherd, Space, chats …) opens in GraceGuide itself.
   - The bottom bar and menu point at the games, Daily Challenge and
     leaderboard, with the right tab lit.
   - Notification taps that belong to GraceGuide go to GraceGuide.
   ============================================ */
(function () {
    'use strict';

    window.GG_APP = 'play';
    window.GRACEGUIDE_PLAY_VERSION = '1.0.0';

    // Pages that open inside GraceGuide Play. Everything else goes to GraceGuide.
    var PLAY_ROUTES = ['play', 'profile', 'view-profile', 'settings', 'terms', 'about', 'bible'];
    // Routes that just mean "the start page" here.
    var HOME_ROUTES = ['home', ''];
    // Where a GraceGuide-only page lives in GraceGuide.
    var GRACEGUIDE_PATHS = {
        ask: 'ask', space: 'space', community: 'community', planner: 'planner', messages: 'messages',
        'talk-to-someone': 'talk-to-someone', quiz: 'quiz', devotional: 'devotional'
    };

    function openInGraceGuide(route) {
        window.location.href = '/#/' + (GRACEGUIDE_PATHS[route] || '');
    }

    var baseNavigateTo = navigateTo;
    var entered = false; // set once the first page has opened (GraceGuide starts on Shepherd; Play starts on the games)
    navigateTo = function (route, options) {
        route = route || 'home';
        if (HOME_ROUTES.indexOf(route) !== -1) route = 'play';
        if (PLAY_ROUTES.indexOf(route) === -1) {
            // Start-up restores the last page from storage this site shares with GraceGuide
            // (e.g. "ask"): opening Play must land on the games, never bounce to GraceGuide.
            // Only a tap inside the running app opens a GraceGuide page.
            if (GRACEGUIDE_PATHS[route] && entered) { openInGraceGuide(route); return; }
            route = 'play';
        }
        entered = true;
        var result = baseNavigateTo(route, options);
        highlightPlayTab();
        return result;
    };
    window.navigateTo = navigateTo;

    // The games hub, Daily Challenge and leaderboard are all the 'play' route; light the
    // tab that matches the address (#/play, #/play/daily, #/play/leaderboard).
    function currentPlayTab() {
        if (AppState.currentRoute !== 'play') return null;
        var sub = String(window.location.hash || '').replace(/^#\/?/, '').split('/')[1] || '';
        if (sub === 'daily') return 'daily';
        if (sub === 'leaderboard') return 'leaderboard';
        return 'hub';
    }
    function highlightPlayTab() {
        var tab = currentPlayTab();
        document.querySelectorAll('[data-play-tab]').forEach(function (el) {
            el.classList.toggle('active', tab !== null && el.dataset.playTab === tab);
        });
    }
    window.addEventListener('hashchange', highlightPlayTab);

    // The shell's own menu/tab handler only knows the route name ('play'), which would always
    // open the hub. Catch these taps first and open the exact Play page instead.
    document.addEventListener('click', function (e) {
        var link = e.target.closest && e.target.closest('[data-play-tab]');
        if (!link) return;
        e.preventDefault();
        e.stopPropagation();
        navigateToHash(link.getAttribute('href'));
    }, true);

    // Page titles for this app ("Classics": the original five games).
    var baseUpdateNavigation = updateNavigation;
    updateNavigation = function (route) {
        baseUpdateNavigation(route);
        if (route === 'play' && DOM.topBarTitle) DOM.topBarTitle.innerHTML = 'Classics';
        highlightPlayTab();
    };
    // The games hub is the main tab here: no Back button on it.
    if (typeof MAIN_TAB_ROUTES !== 'undefined' && MAIN_TAB_ROUTES.indexOf('play') === -1) MAIN_TAB_ROUTES.push('play');

    // Notification taps: game invitations stay here; anything else is GraceGuide's.
    window.playAppOpenUrl = function (url) {
        url = String(url || '');
        var m = url.match(/^\/play\/(?:classic\/)?(#\/.*)$/);
        if (m) { navigateToHash(m[1]); return; }
        if (/^\/?#\/play(\/|$)/.test(url)) { navigateToHash(url.replace(/^\//, '')); return; }
        window.location.href = url || '/';
    };
})();
