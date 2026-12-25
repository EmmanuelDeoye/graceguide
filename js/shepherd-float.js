/* ============================================
   GraceGuide — js/shepherd-float.js  (1.9.6)
   Shepherd as a floating button on every screen.

   - Drag it anywhere up and down; let go and it snaps to the left or right
     edge (remembered on this device). Sized for any screen.
   - Tap it and Shepherd grows out of the button to fill the whole screen,
     over the page that was open (top and bottom bars hidden beneath it).
   - The minimise button in Shepherd's header (or the phone's Back) folds it
     back into the button. The page underneath is exactly as it was left.
   - Shepherd keeps working while folded away: the button shows a turning
     ring while it is thinking and a dot when a reply has arrived.
   navigateTo('ask') (every existing "open Shepherd" link) opens it.
   ============================================ */
(function (root) {
    'use strict';

    var POS_KEY = 'graceguide_shepherd_fab';
    var EDGE = 14;                       // space from the screen edge
    var COMPOSER_ROUTES = ['dm-thread', 'group-chat']; // pages with a message box at the bottom
    var fab, overlay, panel, pos, rendered = false;
    var drag = null, justDragged = false;

    function savedPos() {
        try { var p = JSON.parse(localStorage.getItem(POS_KEY) || 'null'); if (p && (p.side === 'left' || p.side === 'right') && p.y >= 0 && p.y <= 1) return p; } catch (e) { /* ignore */ }
        return { side: 'right', y: 0.78 };
    }
    function size() { return fab ? fab.offsetWidth || 58 : 58; }
    function isDesktop() { return window.innerWidth >= 1024; }

    /** The area the button may sit in: below the top bar, above the bottom bar (or the message box). */
    function bounds() {
        var s = size(), w = window.innerWidth, h = window.innerHeight;
        var left = EDGE, right = w - s - EDGE;
        if (isDesktop()) {
            var drawer = document.getElementById('side-drawer');
            if (drawer) { var r = drawer.getBoundingClientRect(); if (r.right > 0 && r.right < w / 2) left = r.right + EDGE; }
        }
        var top = EDGE, bottom = h - s - EDGE;
        var bar = document.getElementById('top-bar');
        if (bar) top = Math.max(top, bar.getBoundingClientRect().bottom + 10);
        var nav = document.getElementById('bottom-nav');
        // Where the bar rests, not where it is right now: it may be part-way through sliding in or out.
        var rootCls = document.documentElement.classList;
        if (nav && (!rootCls.contains('nav-hidden') || rootCls.contains('nav-peek'))) {
            var ns = getComputedStyle(nav);
            if (ns.display !== 'none' && nav.offsetHeight) bottom = Math.min(bottom, h - nav.offsetHeight - (parseFloat(ns.bottom) || 0) - s - 12);
        }
        if (COMPOSER_ROUTES.indexOf(AppState.currentRoute) !== -1) bottom = Math.min(bottom, h - s - 100);
        if (bottom < top) bottom = top;
        return { left: left, right: right, top: top, bottom: bottom };
    }

    function place(animate) {
        if (!fab) return;
        var b = bounds();
        fab.classList.toggle('no-anim', !animate);
        fab.style.left = (pos.side === 'left' ? b.left : b.right) + 'px';
        fab.style.top = (b.top + (b.bottom - b.top) * pos.y) + 'px';
        fab.classList.toggle('on-left', pos.side === 'left');
    }

    // ---------- dragging ----------
    function onDown(e) {
        if (e.button !== undefined && e.button !== 0) return;
        var r = fab.getBoundingClientRect();
        drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, ox: e.clientX - r.left, oy: e.clientY - r.top, moved: false };
        try { fab.setPointerCapture(e.pointerId); } catch (err) { /* old browser */ }
    }
    function onMove(e) {
        if (!drag || e.pointerId !== drag.id) return;
        if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 8) return;
        drag.moved = true;
        fab.classList.add('dragging');
        var s = size();
        var x = Math.min(window.innerWidth - s, Math.max(0, e.clientX - drag.ox));
        var y = Math.min(window.innerHeight - s, Math.max(0, e.clientY - drag.oy));
        fab.style.left = x + 'px'; fab.style.top = y + 'px';
        e.preventDefault();
    }
    function onUp(e) {
        if (!drag || e.pointerId !== drag.id) return;
        var moved = drag.moved; drag = null;
        fab.classList.remove('dragging');
        if (!moved) return; // a tap: the click handler opens Shepherd
        justDragged = true; setTimeout(function () { justDragged = false; }, 50);
        var r = fab.getBoundingClientRect(), b = bounds();
        pos = { side: (r.left + r.width / 2) < window.innerWidth / 2 ? 'left' : 'right', y: b.bottom > b.top ? Math.min(1, Math.max(0, (r.top - b.top) / (b.bottom - b.top))) : 0 };
        try { localStorage.setItem(POS_KEY, JSON.stringify(pos)); } catch (err) { /* private mode */ }
        place(true);
    }

    // ---------- opening and folding away ----------
    function origin() {
        var r = fab.getBoundingClientRect();
        overlay.style.setProperty('--cx', (r.left + r.width / 2) + 'px');
        overlay.style.setProperty('--cy', (r.top + r.height / 2) + 'px');
    }

    function open() {
        if (!overlay) return;
        if (!rendered || !document.getElementById('chat-messages')) { rendered = true; if (typeof renderAskPage === 'function') renderAskPage(); }
        if (AppState.shepherdOpen) return;
        origin();
        AppState.shepherdOpen = true;
        overlay.classList.add('open');
        overlay.setAttribute('aria-hidden', 'false');
        fab.classList.add('hidden-for-overlay');
        setDot(false);
        history.pushState({ overlay: 'shepherd' }, '');
        setTimeout(function () { if (typeof scrollChatToBottom === 'function') scrollChatToBottom(); }, 60);
        if (typeof updateNavigation === 'function') { /* the page underneath keeps its own title and tabs */ }
    }

    /** Folds Shepherd back into the button. `fromPopstate`: the phone's Back already removed the history entry. */
    function minimize(fromPopstate) {
        if (!AppState.shepherdOpen) return;
        place(false);
        origin();
        AppState.shepherdOpen = false;
        overlay.classList.remove('open');
        overlay.setAttribute('aria-hidden', 'true');
        fab.classList.remove('hidden-for-overlay');
        if (document.activeElement && overlay.contains(document.activeElement)) document.activeElement.blur();
        if (!fromPopstate && history.state && history.state.overlay === 'shepherd') {
            AppState.suppressNextPopstateNav = true;
            history.back();
        }
    }

    function setDot(on) { var d = fab && fab.querySelector('.shepherd-fab-dot'); if (d) d.classList.toggle('hidden', !on); }

    var api = {
        open: open,
        minimize: minimize,
        isOpen: function () { return !!AppState.shepherdOpen; },
        /** Shepherd started or stopped working on a reply. */
        setBusy: function (busy) { if (fab) fab.classList.toggle('thinking', !!busy); },
        /** A reply finished: if Shepherd is folded away, the button shows a dot. */
        replied: function () {
            if (AppState.shepherdOpen) return;
            setDot(true);
            if (typeof showToast === 'function') showToast('🕊️ Shepherd replied. Tap the dove to read it.', 'info');
        },
        onVoiceState: function (state) { if (fab) fab.classList.toggle('speaking', state === 'playing' && !AppState.shepherdOpen); },
        reposition: function () { place(true); }, // glides with the bottom bar as it slides in or out
        /** Forget what was drawn (e.g. after signing out) so the next open draws it fresh. */
        reset: function () { rendered = false; }
    };
    root.ShepherdFloat = api;

    function init() {
        fab = document.getElementById('shepherd-fab');
        overlay = document.getElementById('shepherd-overlay');
        panel = document.getElementById('shepherd-panel');
        if (!fab || !overlay) return;
        // Live straight under <body>: a parent with a transform (the page wrapper animates) would
        // otherwise shift these fixed layers sideways (seen on desktop, beside the sidebar).
        if (fab.parentElement !== document.body) document.body.appendChild(fab);
        if (overlay.parentElement !== document.body) document.body.appendChild(overlay);
        pos = savedPos();
        place(false);
        fab.addEventListener('pointerdown', onDown);
        fab.addEventListener('pointermove', onMove);
        fab.addEventListener('pointerup', onUp);
        fab.addEventListener('pointercancel', function () { drag = null; fab.classList.remove('dragging'); place(true); });
        fab.addEventListener('click', function (e) { if (justDragged) { e.preventDefault(); return; } open(); });
        window.addEventListener('resize', function () { place(false); });
        window.addEventListener('orientationchange', function () { setTimeout(function () { place(false); }, 200); });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(window);
