/* ============================================
   GraceGuide — js/shepherd-voice.js  (1.9.6)
   Shepherd's voice: Google Cloud Text-to-Speech, Chirp 3 HD "Charon" (the
   male voice Paddi and Rehablix use). Male only; the browser's own robotic
   voice is NEVER used: if Charon can't be reached (no key, offline), the
   reply stays as text and a small note says the voice couldn't load.

   The key is read from the database next to the other AI keys:
   tokens/ttsApiKey (or tokens/voice/api_key, the Rehablix layout).

   - Replies are spoken sentence by sentence (each fetched as compressed MP3,
     a couple fetched ahead while one plays), so speech starts quickly.
   - Pause and Play continue from exactly where it stopped (Web Audio's own
     clock is suspended and resumed).
   - Voice reply mode: while a reply is still streaming in, finished
     sentences are spoken as they arrive (feed()/finish()).
   Same behaviour in the Android app (data/ShepherdVoice.kt).
   ============================================ */
(function (root) {
    'use strict';

    var VOICE = 'en-US-Chirp3-HD-Charon';
    var AHEAD = 2;
    var MODE_KEY = 'graceguide_voice_mode';
    var ctx = null;
    var key = null, keyCheckedAt = 0;
    var session = null; // { index, sentences: [], buffers: {}, next, playing, paused, finished, source, sourceStarted }
    var noteShownAt = 0;

    function audio() {
        if (!ctx) {
            var AC = window.AudioContext || window.webkitAudioContext;
            if (!AC) return null;
            ctx = new AC();
        }
        return ctx;
    }

    async function getKey() {
        if (key) return key;
        if (keyCheckedAt && Date.now() - keyCheckedAt < 120000) return null;
        try {
            if (window.configReady) await window.configReady;
            var snap = await Promise.race([database.ref('tokens').once('value'), new Promise(function (r) { setTimeout(function () { r(null); }, 8000); })]);
            if (!snap) return 'RETRY';
            keyCheckedAt = Date.now();
            var t = snap.val() || {};
            var v = t.ttsApiKey || (t.voice && (typeof t.voice === 'string' ? t.voice : t.voice.api_key));
            key = v ? String(v).trim() || null : null;
            return key;
        } catch (e) { return 'RETRY'; }
    }

    function note(msg) {
        if (Date.now() - noteShownAt < 60000) return; // once a minute at most
        noteShownAt = Date.now();
        if (typeof showToast === 'function') showToast(msg, 'info');
    }

    /** Plain words to say: no markdown, no action/crisis lines, no verse brackets. */
    function speakable(raw) {
        if (typeof stripMarkdownForSpeech === 'function') return stripMarkdownForSpeech(String(raw || '').replace(/§CRISIS§[\s\S]*$/, ''));
        return String(raw || '').replace(/§[\s\S]*$/, '').trim();
    }

    /** Splits text into speakable sentences; `final` = include the unfinished tail. */
    function sentences(text, final) {
        var out = [], re = /[^.!?]+(?:[.!?]+["'”’)]*|\s*$)/g, m, used = 0;
        while ((m = re.exec(text))) {
            var s = m[0];
            if (!s.trim()) { if (re.lastIndex >= text.length) break; continue; }
            var complete = /[.!?]["'”’)]*\s*$/.test(s);
            if (!complete && !final) break;
            out.push(s.trim()); used = re.lastIndex;
            if (re.lastIndex >= text.length) break;
        }
        // merge very short pieces into the next so speech flows
        var merged = [];
        out.forEach(function (s) { if (merged.length && merged[merged.length - 1].length < 25) merged[merged.length - 1] += ' ' + s; else merged.push(s); });
        return { list: merged, used: used };
    }

    async function synth(text) {
        var k = await getKey();
        if (k === 'RETRY') return { retry: true };
        if (!k) return { noKey: true };
        try {
            var res = await fetch('https://texttospeech.googleapis.com/v1/text:synthesize', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': k },
                body: JSON.stringify({ input: { text: text }, voice: { languageCode: 'en-US', name: VOICE }, audioConfig: { audioEncoding: 'MP3', sampleRateHertz: 24000, speakingRate: 1.0 } })
            });
            if (res.status === 400 || res.status === 403) { key = null; keyCheckedAt = Date.now(); return { refused: true }; }
            if (!res.ok) return { retry: true };
            var data = await res.json();
            if (!data || !data.audioContent) return { retry: true };
            var bin = atob(data.audioContent), bytes = new Uint8Array(bin.length);
            for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            var ac = audio();
            if (!ac) return { unsupported: true };
            var buf = await new Promise(function (ok, fail) { ac.decodeAudioData(bytes.buffer, ok, fail); });
            return { buffer: buf };
        } catch (e) { return { retry: true }; }
    }

    function setState(index, state) {
        var btn = document.getElementById('listen-btn-' + index);
        if (btn) {
            btn.classList.toggle('speaking', state === 'playing');
            btn.classList.toggle('paused', state === 'paused');
            btn.classList.toggle('loading', state === 'loading');
            var label = state === 'playing' ? 'Pause' : (state === 'paused' ? 'Play' : (state === 'loading' ? 'Loading' : 'Listen'));
            var icon = state === 'playing' ? 'fa-pause' : (state === 'loading' ? 'fa-circle-notch fa-spin' : 'fa-volume-high');
            if (state === 'paused') icon = 'fa-play';
            btn.innerHTML = '<i class="fas ' + icon + '"></i> <span>' + label + '</span>';
            btn.setAttribute('aria-label', label);
        }
        if (root.ShepherdFloat && root.ShepherdFloat.onVoiceState) root.ShepherdFloat.onVoiceState(state);
    }

    function fetchAhead(s) {
        for (var i = s.next; i < Math.min(s.sentences.length, s.next + AHEAD + 1); i++) {
            if (s.buffers[i] || s.buffers[i] === null) continue;
            s.buffers[i] = null; // requested
            (function (n) {
                synth(s.sentences[n]).then(function (r) {
                    if (session !== s) return;
                    if (r.buffer) { s.buffers[n] = r.buffer; pump(s); return; }
                    if (r.noKey || r.refused || r.unsupported) {
                        note(r.unsupported ? "Shepherd's voice isn't supported in this browser. The reply is shown as text." : "Shepherd's voice isn't available right now. The reply is shown as text.");
                        stopSession(s);
                        return;
                    }
                    // a connection problem: try this sentence again a little later
                    setTimeout(function () { if (session === s) { delete s.buffers[n]; fetchAhead(s); } }, 2500);
                });
            })(i);
        }
    }

    function pump(s) {
        if (session !== s || s.playing || s.paused) return;
        if (s.next >= s.sentences.length) {
            if (s.finished) { stopSession(s); }
            else setState(s.index, 'loading');
            return;
        }
        var buf = s.buffers[s.next];
        if (!buf) { setState(s.index, 'loading'); fetchAhead(s); return; }
        var ac = audio();
        var src = ac.createBufferSource();
        src.buffer = buf;
        src.connect(ac.destination);
        s.playing = true; s.source = src;
        src.onended = function () {
            if (session !== s || s.source !== src) return;
            s.playing = false; s.source = null; s.next++;
            pump(s);
        };
        setState(s.index, 'playing');
        src.start();
        fetchAhead(s);
    }

    function stopSession(s) {
        if (!s) return;
        if (s.source) { try { s.source.onended = null; s.source.stop(); } catch (e) { /* already stopped */ } }
        if (session === s) session = null;
        if (ctx && ctx.state === 'suspended') ctx.resume().catch(function () {});
        setState(s.index, 'idle');
    }

    function begin(index, text, finished) {
        api.stop();
        var ac = audio();
        if (!ac) { note("Shepherd's voice isn't supported in this browser. The reply is shown as text."); return null; }
        if (ac.state === 'suspended') ac.resume().catch(function () {});
        var s = { index: index, text: '', sentences: [], buffers: {}, next: 0, playing: false, paused: false, finished: !!finished, source: null, consumed: 0 };
        session = s;
        if (text) { s.text = speakable(text); var r = sentences(s.text, !!finished); s.sentences = r.list; s.consumed = r.used; }
        setState(index, 'loading');
        fetchAhead(s);
        pump(s);
        return s;
    }

    var api = {
        voiceName: VOICE,
        /** Voice reply mode: replies are read aloud automatically as they arrive. */
        isMode: function () { try { return localStorage.getItem(MODE_KEY) === 'on'; } catch (e) { return false; } },
        setMode: function (on) { try { localStorage.setItem(MODE_KEY, on ? 'on' : 'off'); } catch (e) { /* private mode */ } if (!on) api.stop(); },
        /** Index of the message being spoken (or paused), else null. */
        currentIndex: function () { return session ? session.index : null; },
        state: function (index) { if (!session || session.index !== index) return 'idle'; return session.paused ? 'paused' : (session.playing ? 'playing' : 'loading'); },

        /** Listen button: start, pause, or continue from where it paused. */
        toggle: function (index, raw) {
            var s = session;
            if (s && s.index === index) {
                if (s.paused) {
                    // Play: continue exactly where it stopped (or start the next sentence if it paused between two).
                    s.paused = false;
                    var go = function () { if (session !== s) return; if (s.playing) setState(index, 'playing'); else pump(s); };
                    if (ctx && ctx.state === 'suspended') ctx.resume().then(go, go); else go();
                    return;
                }
                // Pause: also holds between two sentences (the next one waits until Play).
                s.paused = true;
                setState(index, 'paused');
                if (s.playing && ctx) ctx.suspend().catch(function () {});
                return;
            }
            begin(index, raw, true);
        },
        /** Streaming (voice reply mode): start speaking a reply that is still arriving. */
        startStream: function (index) { return begin(index, '', false); },
        /** More of the streaming reply (the whole text so far). */
        feed: function (index, rawSoFar) {
            var s = session;
            if (!s || s.index !== index || s.finished) return;
            var text = speakable(rawSoFar);
            var r = sentences(text, false);
            if (r.list.length > s.sentences.length) { s.sentences = r.list; fetchAhead(s); pump(s); }
        },
        /** The streaming reply is complete: speak whatever is left. */
        finish: function (index, rawFinal) {
            var s = session;
            if (!s || s.index !== index) return;
            var r = sentences(speakable(rawFinal), true);
            s.sentences = r.list; s.finished = true;
            fetchAhead(s); pump(s);
        },
        stop: function () { if (session) stopSession(session); },
        /** Re-draws the Listen button after the chat list is rendered again. */
        refreshButtons: function () { if (session) setState(session.index, api.state(session.index)); }
    };
    root.ShepherdVoice = api;
})(window);
