/* ============================================
   GraceGuide — js/whats-new.js  (1.9.6)
   "What's New": a blinking gift in the top bar until this person opens it,
   then hidden until the next update. Always available in Settings.

   FOR THE NEXT UPDATE: change `id` to the new version and rewrite `items`.
   The gift then comes back for everyone. (Android has the same list in
   ui/shell/WhatsNew.kt: keep the two in step.)
   ============================================ */
(function (root) {
    'use strict';

    var SEEN_KEY = 'graceguide_whats_new_seen';
    var UPDATE = {
        id: '1.9.6',
        items: [
            ['fa-dove', 'Shepherd is on every page', 'Tap the floating dove to ask anything without leaving your page. Drag it to whichever side suits you.'],
            ['fa-volume-high', 'Shepherd can talk', 'Tap Listen under a reply, or turn on the speaker at the top of Shepherd to hear every reply.'],
            ['fa-hands-praying', 'Prayer Wall', 'Ask for prayer, and pray for others.'],
            ['fa-flag-checkered', 'Monthly Challenge', 'Read through a part of the Bible together with everyone, one day at a time.'],
            ['fa-fire', 'One streak, with a Grace Day', 'Any faith action each day keeps your streak going, and one missed day a week is covered.'],
            ['fa-user-group', 'Streaks with Brethren', 'Keep a streak going together with your friends.'],
            ['fa-gamepad', 'GracePlay', 'The Bible games now have their own app. Open it from the foot of the menu.'],
            ['fa-wand-magic-sparkles', 'A fresh look', 'Frosted glass cards, a simpler Home, and a bottom bar that steps aside while you read.']
        ]
    };

    var seenNow = false; // also remembered here, for browsers that block storage
    function seen() {
        if (seenNow) return true;
        try { return localStorage.getItem(SEEN_KEY) === UPDATE.id; } catch (e) { return false; }
    }

    function refresh() {
        var btn = document.getElementById('whats-new-btn');
        if (btn) btn.classList.toggle('hidden', seen());
    }

    root.showWhatsNew = function () {
        seenNow = true;
        try { localStorage.setItem(SEEN_KEY, UPDATE.id); } catch (e) { /* private mode */ }
        refresh();
        showSheet(
            '<div class="whats-new">' +
                '<h3>What\'s New</h3>' +
                '<p class="whats-new-version">GraceGuide ' + escapeHtml(UPDATE.id) + '</p>' +
                UPDATE.items.map(function (i) {
                    return '<div class="whats-new-item"><span class="whats-new-icon"><i class="fas ' + i[0] + '"></i></span>' +
                        '<div><strong>' + escapeHtml(i[1]) + '</strong><p>' + escapeHtml(i[2]) + '</p></div></div>';
                }).join('') +
                '<button class="btn btn-primary btn-block mt-3" onclick="closeSheet()">Got it</button>' +
            '</div>'
        );
    };

    var btn = document.getElementById('whats-new-btn');
    if (btn) btn.addEventListener('click', root.showWhatsNew);
    refresh();
})(window);
