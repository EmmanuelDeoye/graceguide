/* ============================================
   GraceGuide — js/features.js
   Load AFTER config.js and core.js.
   Contains: Shepherd AI chat, conversation history,
   the Bible reading planner, personalization engine, and Space.
   ============================================ */

/* ============================================
   PERSONALIZATION ENGINE
   ============================================
   A lightweight, on-device "interest profile" built from what the user
   actually does in the app — books they read, topics they ask Shepherd
   about, and Space posts they engage with. Nothing here calls an external
   ML service; it's simple, transparent weighted-keyword scoring, which
   keeps it fast, free, and easy to reason about. The same profile powers
   both the Space feed ranking and the homepage "Recommended for You" list. */

const TOPIC_KEYWORDS = {
    faith: ['faith', 'believe', 'trust god', 'doubt'],
    fear: ['fear', 'afraid', 'anxious', 'anxiety', 'worry', 'worried'],
    peace: ['peace', 'calm', 'rest', 'anxiety'],
    love: ['love', 'relationship', 'marriage', 'spouse'],
    hope: ['hope', 'future', 'discourage', 'despair'],
    wisdom: ['wisdom', 'guidance', 'decision', 'direction'],
    strength: ['strength', 'strong', 'weak', 'tired', 'burnout', 'exhausted'],
    forgiveness: ['forgive', 'forgiveness', 'grudge', 'bitterness'],
    prayer: ['pray', 'prayer', 'praying'],
    grace: ['grace', 'mercy', 'shame', 'guilt'],
    patience: ['patience', 'patient', 'waiting'],
    joy: ['joy', 'happy', 'happiness', 'gratitude', 'thankful'],
    purpose: ['purpose', 'calling', 'career', 'work'],
    grief: ['grief', 'loss', 'death', 'mourning', 'sad'],
    family: ['family', 'parent', 'children', 'kids']
};

// A small curated pool of passages per topic, used to build personalized
// homepage recommendations without needing a server-side content index.
const TOPIC_PASSAGES = {
    faith: { book: 'Hebrews', chapter: 11, title: 'The Faith Chapter', duration: 9 },
    fear: { book: 'Philippians', chapter: 4, title: "Don't Be Anxious", duration: 6 },
    peace: { book: 'John', chapter: 14, title: 'Peace I Leave With You', duration: 6 },
    love: { book: '1 Corinthians', chapter: 13, title: 'The Way of Love', duration: 4 },
    hope: { book: 'Romans', chapter: 15, title: 'The God of Hope', duration: 7 },
    wisdom: { book: 'James', chapter: 1, title: 'Wisdom That Comes from Above', duration: 6 },
    strength: { book: 'Isaiah', chapter: 40, title: 'Those Who Wait Will Renew Their Strength', duration: 8 },
    forgiveness: { book: 'Colossians', chapter: 3, title: 'Bearing With One Another', duration: 6 },
    prayer: { book: 'Matthew', chapter: 6, title: 'The Lord\'s Prayer', duration: 7 },
    grace: { book: 'Ephesians', chapter: 2, title: 'Saved by Grace', duration: 6 },
    patience: { book: 'James', chapter: 5, title: 'Patience in Suffering', duration: 5 },
    joy: { book: 'Nehemiah', chapter: 8, title: 'The Joy of the Lord', duration: 8 },
    purpose: { book: 'Jeremiah', chapter: 29, title: 'Plans to Prosper You', duration: 5 },
    grief: { book: 'Psalm', chapter: 34, title: 'Close to the Brokenhearted', duration: 4 },
    family: { book: 'Ephesians', chapter: 6, title: 'Instructions for Households', duration: 6 }
};

function extractTags(text) {
    if (!text) return [];
    const lower = text.toLowerCase();
    return Object.keys(TOPIC_KEYWORDS).filter(topic => TOPIC_KEYWORDS[topic].some(kw => lower.includes(kw)));
}

function getInterestProfile() {
    if (!AppState.interestProfile) {
        AppState.interestProfile = { books: {}, tags: {}, updatedAt: Date.now() };
    }
    return AppState.interestProfile;
}

let interestSaveTimer = null;
function persistInterestProfileSoon() {
    // Debounced write — interest signals fire often (every message, every
    // scroll-triggered like), so batch them into occasional saves instead
    // of hammering the database.
    clearTimeout(interestSaveTimer);
    interestSaveTimer = setTimeout(() => {
        if (!AppState.currentUser) {
            localStorage.setItem('graceguide_interest_profile', JSON.stringify(AppState.interestProfile));
            return;
        }
        database.ref(`users/${AppState.currentUser.uid}/interestProfile`).set(AppState.interestProfile).catch(() => {});
    }, 2500);
}

/**
 * Records a single interest signal. category is 'book' or 'tag';
 * weight reflects how strong the signal is (a view is weak, creating
 * content is strong).
 */
function recordInterestSignal(category, key, weight) {
    if (!key) return;
    const profile = getInterestProfile();
    const bucket = category === 'book' ? profile.books : profile.tags;
    bucket[key] = (bucket[key] || 0) + weight;
    profile.updatedAt = Date.now();
    persistInterestProfileSoon();
}

async function loadInterestProfile() {
    try {
        if (AppState.currentUser) {
            const snapshot = await database.ref(`users/${AppState.currentUser.uid}/interestProfile`).once('value');
            const data = snapshot.val();
            AppState.interestProfile = normalizeInterestProfile(data);
            // Self-heal: if the node was missing altogether, or was written by
            // the old buggy path and only ever got "books" (RTDB drops keys
            // whose value is an empty object, so "tags" would never have been
            // persisted), write the normalized shape straight back so both
            // "books" and "tags" exist in the database going forward.
            const needsHeal = !data || !data.books || !data.tags
                || Object.keys(data.books).length === 0 || Object.keys(data.tags).length === 0;
            if (needsHeal) {
                database.ref(`users/${AppState.currentUser.uid}/interestProfile`).set(AppState.interestProfile).catch(() => {});
            }
        } else {
            const local = localStorage.getItem('graceguide_interest_profile');
            AppState.interestProfile = normalizeInterestProfile(local ? JSON.parse(local) : null);
        }
    } catch (error) {
        console.error('Error loading interest profile:', error);
        AppState.interestProfile = { books: { _seed: 0 }, tags: { _seed: 0 }, updatedAt: Date.now() };
    }
}

/** Ensures an interest profile object always has non-empty "books" and
 * "tags" maps (Realtime Database drops keys whose value is {} on write,
 * so without a placeholder they can silently vanish from the database
 * for brand-new users who haven't triggered both signal types yet). */
function normalizeInterestProfile(data) {
    const books = (data && data.books && Object.keys(data.books).length > 0) ? data.books : { _seed: 0 };
    const tags = (data && data.tags && Object.keys(data.tags).length > 0) ? data.tags : { _seed: 0 };
    return { books, tags, updatedAt: (data && data.updatedAt) || Date.now() };
}

/** Scores a piece of content (a Space post or a passage) against the
 * user's interest profile: tag/book affinity + a mild recency boost +
 * a small popularity nudge, so the feed favors what a user cares about
 * without becoming an total echo chamber of only-old-favorites. */
function scoreForInterest(tags, book, timestamp, engagementCount) {
    const profile = getInterestProfile();
    let score = 0;

    (tags || []).forEach(tag => { score += (profile.tags[tag] || 0); });
    if (book && profile.books[book]) score += profile.books[book] * 0.6;

    if (timestamp) {
        const ageHours = (Date.now() - timestamp) / 36e5;
        score += Math.max(0, 6 - Math.log2(ageHours + 1)); // fresher content nudged up
    }
    if (engagementCount) score += Math.log2(engagementCount + 1) * 0.5;

    return score;
}

function getPersonalizedRecommendations() {
    const profile = getInterestProfile();
    const topTagEntries = Object.entries(profile.tags).sort((a, b) => b[1] - a[1]);

    const picks = [];
    const usedBooks = new Set();

    for (const [tag] of topTagEntries) {
        const passage = TOPIC_PASSAGES[tag];
        if (passage && !usedBooks.has(passage.book + passage.chapter)) {
            picks.push({ ...passage, reference: `${passage.book} ${passage.chapter}` });
            usedBooks.add(passage.book + passage.chapter);
        }
        if (picks.length >= 4) break;
    }

    // Cold start / not enough signal yet — fall back to well-loved defaults.
    const defaults = [
        { book: 'Matthew', chapter: 5, title: 'The Beatitudes', reference: 'Matthew 5', duration: 5 },
        { book: 'Psalm', chapter: 23, title: 'The Lord is My Shepherd', reference: 'Psalm 23', duration: 3 },
        { book: 'Romans', chapter: 8, title: 'Life in the Spirit', reference: 'Romans 8', duration: 8 },
        { book: 'Proverbs', chapter: 3, title: 'Trust in the Lord', reference: 'Proverbs 3', duration: 5 }
    ];
    for (const d of defaults) {
        if (picks.length >= 4) break;
        if (!usedBooks.has(d.book + d.chapter)) { picks.push(d); usedBooks.add(d.book + d.chapter); }
    }

    return picks.slice(0, 4);
}

/* ============================================
   SHEPHERD (ASK AI) PAGE
   ============================================ */
const pendingAIActions = {};

function renderAskPage() {
    // Shepherd lives in the floating overlay (js/shepherd-float.js), over whatever page is open.
    const shepherdHost = document.getElementById('shepherd-panel') || DOM.pageContainer;
    const voiceOn = window.ShepherdVoice && ShepherdVoice.isMode();
    shepherdHost.innerHTML = `
        <div class="chat-container">
            <div class="chat-header">
                <div class="chat-header-title">
                    <i class="fas fa-dove"></i>
                    ${AppState.shepherdPrivate ? '<i class="fas fa-lock shepherd-private-lock" title="Private: not saved"></i>' : ''}<span id="chat-conversation-title">${AppState.shepherdPrivate ? 'Private question' : AppState.currentConversationId ? escapeHtml(AppState.aiConversations.find(c => c.id === AppState.currentConversationId)?.title || 'Shepherd') : 'Shepherd'}</span>
                </div>
                <div class="chat-header-actions">
                    <button class="icon-btn chat-voice-mode ${voiceOn ? 'on' : ''}" id="chat-voice-btn" aria-label="${voiceOn ? 'Voice replies on' : 'Voice replies off'}" aria-pressed="${voiceOn ? 'true' : 'false'}" title="Voice replies: Shepherd reads each reply aloud">
                        <i class="fas ${voiceOn ? 'fa-volume-high' : 'fa-volume-xmark'}"></i>
                    </button>
                    <button class="icon-btn" id="chat-new-btn" aria-label="New conversation">
                        <i class="fas fa-plus"></i>
                    </button>
                    <button class="icon-btn" id="chat-history-btn" aria-label="Conversation history">
                        <i class="fas fa-clock-rotate-left"></i>
                    </button>
                    <button class="icon-btn" id="chat-minimize-btn" aria-label="Minimise Shepherd" title="Minimise">
                        <i class="fas fa-down-left-and-up-right-to-center"></i>
                    </button>
                </div>
            </div>

            <div class="chat-messages" id="chat-messages">
                ${AppState.aiChatHistory.length === 0 ? `
                    ${renderShepherdGreeting()}
                ` : ''}
            </div>
            
            ${AppState.aiChatHistory.length === 0 ? `
                <div class="shepherd-quick" id="shepherd-quick">
                    <button class="btn btn-secondary btn-sm" onclick="navigateTo('bible')"><i class="fas fa-book-bible"></i> Read Bible</button>
                    <button class="btn btn-gold btn-sm" onclick="navigateTo('planner')"><i class="fas fa-calendar-check"></i> Study Planner</button>
                </div>
            ` : ''}
            <div class="chat-input-container">
                <textarea id="chat-input" class="chat-input" placeholder="Ask your question..." rows="1" enterkeyhint="enter" onkeydown="handleChatInputKeydown(event)" oninput="autoGrowTextarea(this)" style="max-height: 120px; resize: none;"></textarea>
                <button class="chat-send-btn" onclick="sendChatMessage()" aria-label="Send">
                    <i class="fas fa-paper-plane"></i>
                </button>
            </div>
        </div>
    `;

    $('#chat-new-btn').addEventListener('click', startNewConversation);
    $('#chat-history-btn').addEventListener('click', showConversationHistory);
    $('#chat-voice-btn').addEventListener('click', toggleVoiceReplyMode);
    $('#chat-minimize-btn').addEventListener('click', () => { if (window.ShepherdFloat) ShepherdFloat.minimize(); });

    // Render existing chat history
    renderChatHistory();
    // Long-press (touch) / click (desktop) a message for its actions.
    bindShepherdMessageGestures();
    shepherdReplyTo = null;

    // Scroll to bottom
    scrollChatToBottom();

    // Warm the conversation list cache for the history sheet
    if (AppState.currentUser) loadAIConversationsList();
}

function renderChatHistory() {
    const chatMessages = $('#chat-messages');
    if (!chatMessages || AppState.aiChatHistory.length === 0) return;
    closeMessageActions();

    chatMessages.innerHTML = AppState.aiChatHistory.map((msg, index) => `
        <div class="chat-message ${msg.role === 'user' ? 'user' : 'ai'}" id="chat-msg-${index}" data-index="${index}">
            ${msg.role === 'assistant' ? `
                ${msg.streaming ? '' : `<button class="chat-listen-btn" id="listen-btn-${index}" onclick="toggleSpeakMessage(${index})" aria-label="Listen">
                    <i class="fas fa-volume-high"></i> <span>Listen</span>
                </button>`}
            ` : ''}
            ${msg.role === 'user' && msg.replyTo ? `
                <div class="msg-reply-quote">
                    <div class="msg-reply-name">Shepherd</div>
                    <div class="msg-reply-text">${escapeHtml(msg.replyTo.preview || '')}</div>
                </div>
            ` : ''}
            <div class="chat-message-body">${msg.role === 'user' ? renderRichMessageText(msg.content) : (msg.streaming ? streamingBodyHTML(msg.content) : linkifyBibleReferences(formatAIText(msg.content)))}</div>
            ${msg.role === 'user' ? renderVerseCardsHTML(msg.content) : ''}
            ${msg.role === 'user' && msg.editedAt ? '<div class="msg-meta"><span class="msg-edited">edited</span></div>' : ''}
            ${msg.bibleRefs ? `
                <div class="message-bible-ref">
                    <i class="fas fa-book-bible"></i> ${escapeHtml(msg.bibleRefs)}
                </div>
            ` : ''}
            ${msg.action ? renderActionWidget(msg.action, msg.actionId) : ''}
            ${msg.crisis ? renderCrisisBanner(msg.crisis) : ''}
            ${msg.role === 'assistant' && !msg.streaming ? `
                <div class="chat-message-toolbar">
                    <button class="icon-btn" onclick="copyMessageText(${index})" aria-label="Copy"><i class="fas fa-copy"></i></button>
                    <button class="icon-btn" onclick="shareMessageText(${index})" aria-label="Share"><i class="fas fa-share-nodes"></i></button>
                    <button class="icon-btn" onclick="postMessageToReels(${index})" aria-label="Post to Space"><i class="fas fa-bullhorn"></i></button>
                </div>
            ` : ''}
        </div>
    `).join('');
    hydrateVerseCards(chatMessages);
    if (window.ShepherdVoice) ShepherdVoice.refreshButtons();
}

/** The visible part of a reply that is still arriving: never the machine-readable §ACTION§/§CRISIS§ lines. */
function visibleReplyText(raw) { const i = String(raw || '').indexOf('§'); return i === -1 ? String(raw || '') : String(raw).slice(0, i); }
function streamingBodyHTML(raw) {
    const text = visibleReplyText(raw);
    return (text.trim() ? formatAIText(text) : '') + '<span class="stream-caret" aria-hidden="true"></span>';
}

/** Voice replies on/off (Shepherd's header). When on, each reply is read aloud as it types out. */
function toggleVoiceReplyMode() {
    if (!window.ShepherdVoice) return;
    const on = !ShepherdVoice.isMode();
    ShepherdVoice.setMode(on);
    const btn = document.getElementById('chat-voice-btn');
    if (btn) {
        btn.classList.toggle('on', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        btn.setAttribute('aria-label', on ? 'Voice replies on' : 'Voice replies off');
        btn.innerHTML = `<i class="fas ${on ? 'fa-volume-high' : 'fa-volume-xmark'}"></i>`;
    }
    showToast(on ? 'Voice replies on: Shepherd will read each reply aloud.' : 'Voice replies off.', 'success');
}

function linkifyBibleReferences(html) {
    const pattern = /\b((?:[1-3]\s*)?(?:Genesis|Exodus|Leviticus|Numbers|Deuteronomy|Joshua|Judges|Ruth|Samuel|Kings|Chronicles|Ezra|Nehemiah|Esther|Job|Psalms?|Proverbs|Ecclesiastes|Song of Solomon|Isaiah|Jeremiah|Lamentations|Ezekiel|Daniel|Hosea|Joel|Amos|Obadiah|Jonah|Micah|Nahum|Habakkuk|Zephaniah|Haggai|Zechariah|Malachi|Matthew|Mark|Luke|John|Acts|Romans|Corinthians|Galatians|Ephesians|Philippians|Colossians|Thessalonians|Timothy|Titus|Philemon|Hebrews|James|Peter|Jude|Revelation)\s+\d+(?::\d+(?:\s*[-–]\s*\d+)?)?)\b/g;
    return html.replace(pattern, (match) => {
        const safe = match.replace(/'/g, "\\'");
        return `<a href="javascript:void(0)" class="bible-ref-link" onclick="openPassageReference('${safe}')">${match}</a>`;
    });
}

function copyMessageText(index) {
    const msg = AppState.aiChatHistory[index];
    if (!msg) return;

    navigator.clipboard.writeText(msg.content).then(() => {
        showToast('Copied to clipboard', 'success');
    }).catch(() => {
        showToast('Could not copy', 'error');
    });
}

function shareMessageText(index) {
    const msg = AppState.aiChatHistory[index];
    if (!msg) return;

    if (navigator.share) {
        navigator.share({ title: 'Shepherd — GraceGuide', text: msg.content }).catch(() => {});
    } else {
        navigator.clipboard.writeText(msg.content).then(() => showToast('Copied for sharing', 'success'));
    }
}

async function postMessageToReels(index) {
    if (!requireAuth('Sign in to post.')) return;

    const msg = AppState.aiChatHistory[index];
    if (!msg) return;

    const post = buildSpacePostObject({
        type: 'shepherd',
        slides: splitTextIntoSlides(msg.content, 'Shepherd says'),
        tags: extractTags(msg.content)
    });

    try {
        await database.ref(`spacePosts/${post.id}`).set(post);
        recordInterestSignal('tag', 'own_post', 2.5);
        (post.tags || []).forEach(tag => recordInterestSignal('tag', tag, 2.5));
        showToast('Posted to Space!', 'success');
        navigateTo('space');
    } catch (error) {
        showToast('Failed to post', 'error');
        console.error(error);
    }
}

function renderCrisisBanner(crisis) {
    const category = crisis?.category || 'This sounds serious';
    return `
        <div class="crisis-banner">
            <div class="crisis-banner-title"><i class="fas fa-hand-holding-heart"></i> You don't have to go through this alone</div>
            <p>${escapeHtml(crisis?.message || "What you're describing matters, and a real person — a pastor, Christian counselor, or mentor — can support you better than I can here.")}</p>
            <button class="btn btn-block" onclick="navigateTo('talk-to-someone')">
                <i class="fas fa-comments"></i> Talk to Someone
            </button>
        </div>
    `;
}

function scrollChatToBottom() {
    const chatMessages = $('#chat-messages');
    if (chatMessages) {
        chatMessages.scrollTop = chatMessages.scrollHeight;
    }
}

/**
 * Scrolls so the start of a given message (usually a fresh AI reply) is at
 * the top of the visible chat area, rather than jumping to the bottom where
 * only the tail of a long response would be visible.
 */
function scrollToMessageTop(index) {
    const chatMessages = $('#chat-messages');
    const el = document.getElementById(`chat-msg-${index}`);
    if (chatMessages && el) {
        chatMessages.scrollTop = el.offsetTop - 12;
    }
}

function askSuggestedQuestion(question) {
    const chatInput = $('#chat-input');
    if (chatInput) {
        chatInput.value = question;
        sendChatMessage();
    }
}

/** Coarse pointer = touch-primary (phones/tablets). Preferred over
    feature-detecting touch events, which false-positive on hybrid
    laptops that have a touchscreen but are primarily used with a
    keyboard — where Enter-to-send is still the expected behavior. */
function isTouchPrimaryDevice() {
    return !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
}

function handleChatInputKeydown(event) {
    const textarea = event.target;

    // Enter without Shift = send — but only on non-touch input. On a
    // phone's on-screen keyboard there's no comfortable Shift+Enter to
    // reach for, so treating Enter as "send" there means a return in the
    // middle of a multi-line thought fires the message early. Touch
    // devices get plain default behavior: Enter just inserts a newline,
    // and sending happens only via the send button.
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && !isTouchPrimaryDevice()) {
        event.preventDefault();
        sendChatMessage();
        return;
    }
    if (event.key === 'Escape' && typeof cancelShepherdReply === 'function') cancelShepherdReply();

    // After any input, auto-grow the textarea to fit content
    setTimeout(() => {
        textarea.style.height = 'auto';
        textarea.style.height = Math.min(textarea.scrollHeight, 120) + 'px';
    }, 0);
}

async function sendChatMessage(override) {
    const chatInput = $('#chat-input');

    let displayText;
    let apiText;
    let replyTo = null;
    let edited = false;

    if (override && typeof override === 'object') {
        displayText = override.displayText;
        apiText = override.apiText || override.displayText;
        replyTo = override.replyTo || null;
        edited = !!override.edited;
    } else {
        displayText = apiText = (override || chatInput?.value.trim());
    }

    if (!displayText) return;
    if (AppState.shepherdBusy) {
        showToast('Please wait for Shepherd to finish replying.', 'info');
        return;
    }
    if (chatInput && !(override && typeof override === 'object')) {
        chatInput.value = '';
        chatInput.style.height = 'auto';
    }

    // Replying to one of Shepherd's earlier messages: quote it for the AI
    // so the follow-up is answered in that context.
    if (!replyTo && typeof consumeShepherdReply === 'function') {
        replyTo = consumeShepherdReply();
        if (replyTo) apiText = `(Replying to your earlier message: "${replyTo.preview}")\n\n${apiText}`;
    }

    // Add user message to chat (what the user sees)
    const userMessage = {
        role: 'user',
        content: displayText,
        timestamp: Date.now()
    };
    if (apiText !== displayText) userMessage.apiText = apiText;
    if (replyTo) userMessage.replyTo = { preview: replyTo.preview };
    if (edited) userMessage.editedAt = Date.now();
    AppState.aiChatHistory.push(userMessage);
    AppState.shepherdBusy = true;
    // The shortcuts belong to a NEW conversation only: once a prompt is sent they go.
    document.getElementById('shepherd-quick')?.remove();

    // Feed the personalization engine — what topics is the user asking about?
    extractTags(apiText).forEach(tag => recordInterestSignal('tag', tag, 1.5));
    
    renderChatHistory();
    scrollChatToBottom();

    // Shepherd's reply types out as it arrives (streamed), and keeps going if Shepherd is folded away.
    const replyMsg = { role: 'assistant', content: '', streaming: true, timestamp: Date.now() };
    AppState.aiChatHistory.push(replyMsg);
    const replyIndex = AppState.aiChatHistory.length - 1;
    renderChatHistory();
    scrollChatToBottom();
    if (window.ShepherdFloat) ShepherdFloat.setBusy(true);
    const speakAlong = window.ShepherdVoice && ShepherdVoice.isMode();
    if (speakAlong) ShepherdVoice.startStream(replyIndex);
    // Typewriter: the words on screen catch up with what has arrived at a steady pace
    // (the network delivers in bursts), so the reply visibly types out.
    let firstWords = true, received = '', shown = 0, streamDone = false, typedOut = null;
    const typingFinished = new Promise(resolve => { typedOut = resolve; });
    const paint = (text) => {
        if (AppState.aiChatHistory[replyIndex] !== replyMsg) return; // the conversation was changed meanwhile
        const body = document.querySelector(`#chat-msg-${replyIndex} .chat-message-body`);
        if (body) body.innerHTML = streamingBodyHTML(text);
        if (firstWords && text.trim()) { firstWords = false; scrollToMessageTop(replyIndex); }
        else if (shepherdNearBottom()) scrollChatToBottom();
    };
    const typer = setInterval(() => {
        const target = visibleReplyText(received);
        if (shown < target.length) {
            const gap = target.length - shown;
            shown = Math.min(target.length, shown + Math.max(2, Math.ceil(gap / 7)));
            paint(target.slice(0, shown));
        } else if (streamDone) {
            clearInterval(typer);
            typedOut();
        }
    }, 28);
    const onDelta = (soFar) => {
        if (AppState.aiChatHistory[replyIndex] !== replyMsg) return;
        received = soFar;
        replyMsg.content = soFar;
        if (speakAlong) ShepherdVoice.feed(replyIndex, visibleReplyText(soFar));
    };

    try {
        // Call DeepSeek AI with the (possibly richer) API-facing text
        let aiResponse;
        try {
            aiResponse = await callDeepSeekAI(apiText, onDelta);
        } finally {
            streamDone = true;
        }
        // Let the words finish typing out (quick catch-up) before the reply is finalised.
        await Promise.race([typingFinished, new Promise(r => setTimeout(r, 4000))]);
        clearInterval(typer);

        let actionId = null;
        if (aiResponse.action) {
            actionId = generateId();
            pendingAIActions[actionId] = aiResponse.action;
        }

        // The finished reply replaces the streaming one in place.
        Object.assign(replyMsg, {
            content: aiResponse.text,
            bibleRefs: aiResponse.bibleRefs,
            action: aiResponse.action || null,
            actionId,
            crisis: aiResponse.crisis || null,
            timestamp: Date.now()
        });
        delete replyMsg.streaming;

        AppState.shepherdBusy = false;
        if (window.ShepherdFloat) { ShepherdFloat.setBusy(false); ShepherdFloat.replied(); }
        if (AppState.aiChatHistory[replyIndex] === replyMsg) {
            renderChatHistory();
            if (speakAlong) ShepherdVoice.finish(replyIndex, aiResponse.text);
        }

        // Save conversation to the database with a refined title
        saveCurrentConversation();
    } catch (error) {
        clearInterval(typer);
        AppState.shepherdBusy = false;
        if (window.ShepherdFloat) ShepherdFloat.setBusy(false);
        if (speakAlong) ShepherdVoice.stop();

        showToast('Failed to get AI response', 'error');
        console.error('AI error:', error);

        // The reply becomes the connection message (keeping anything that already arrived).
        const got = visibleReplyText(replyMsg.content).trim();
        replyMsg.content = got
            ? got + "\n\n(The connection dropped before I finished. Please ask again.)"
            : "I'm having trouble connecting right now. Please try again in a moment.";
        delete replyMsg.streaming;
        replyMsg.timestamp = Date.now();

        renderChatHistory();
        scrollToMessageTop(replyIndex);
    }
}

/** True while the reader is at (or near) the bottom of the chat, so streaming can follow along without yanking them. */
function shepherdNearBottom() {
    const el = document.getElementById('chat-messages');
    return !el || el.scrollHeight - el.scrollTop - el.clientHeight < 120;
}

function discussReflectionWithShepherd() {
    const reflection = AppState.todayReflection || '';
    navigateTo('ask');
    setTimeout(() => {
        sendChatMessage({
            displayText: "Let's talk about today's reflection.",
            apiText: `Today's devotional reflection is: "${reflection}" The user wants to discuss this reflection and go deeper into it. Respond directly about its themes and application without asking the user to restate or repeat the reflection to you.`
        });
    }, 400);
}

function discussDevotionalWithShepherd() {
    const devotional = AppState.todayDevotional;
    if (!devotional) {
        navigateTo('ask');
        return;
    }
    navigateTo('ask');
    setTimeout(() => {
        sendChatMessage({
            displayText: "Let's talk about today's devotional.",
            apiText: `Today's devotional is titled "${devotional.title}". Content: "${devotional.body}"${devotional.verseReference ? ` Supporting verse: ${devotional.verseReference}${devotional.verseText ? ` — "${devotional.verseText}"` : ''}.` : ''} The user wants to discuss this devotional and go deeper into it. Respond directly about its themes and application without asking the user to restate or repeat it to you.`
        });
    }, 400);
}

/**
 * Builds a compact summary of the signed-in user's profile and app
 * activity so Shepherd can personalize its responses (e.g. reference
 * their current study plan, streak, or recent reading) — including
 * their activity in Space, Forum, Chats, and Notifications.
 */
async function buildShepherdUserContext() {
    if (!AppState.currentUser) {
        return 'The user is browsing as a guest (not signed in). Do not reference personal data that has not been shared in this conversation.';
    }

    const profile = AppState.userProfile || {};
    const plan = AppState.currentPlan;
    const recentBooks = AppState.readingHistory.slice(-5).map(h => `${h.book} ${h.chapter}`).join(', ') || 'none yet';
    const groupCount = AppState.communityGroups?.filter(g => g.members && AppState.currentUser && g.members[AppState.currentUser.uid]).length || 0;
    const brethrenCount = Array.from(AppState.userConnections.values()).filter(s => s === 'brethren').length;

    const lines = [
        `Signed-in user profile: username "${profile.username || 'Unknown'}"${profile.bio ? `, bio: "${profile.bio}"` : ''}.`,
        `Bible reading: ${AppState.readingHistory.length} chapters read historically; most recently read: ${recentBooks}.`,
        `Bookmarks: ${AppState.bookmarks.length}. Notes saved: ${AppState.notes.length}. Highlights: ${AppState.highlights.length}.`,
        plan
            ? `Active study plan: "${plan.name}" (${plan.type}), ${plan.completed || 0}/${plan.total || 0} days completed (${plan.progress || 0}%), current streak ${plan.streak || 0} days.`
            : 'No active study plan yet.',
        `Total study plans saved: ${AppState.plannerData.length}.`,
        `Forum groups joined: ${groupCount}. Brethren (accepted connections): ${brethrenCount}.`,
        `Prior Shepherd conversations saved: ${AppState.aiConversations.length}.`
    ];

    // --- Space activity (fetched fresh so this works even if the user
    // hasn't opened the Space tab yet this session) ---
    const spaceSummary = await getSpaceSummaryForShepherd();
    const streak = AppState.spaceStreak || { count: 0, lastPostDate: null };
    const postedToday = streak.lastPostDate === (typeof getTodayDateString === 'function' ? getTodayDateString() : null);
    lines.push(`Space posting streak: ${streak.count || 0} day(s)${postedToday ? ' (posted today)' : ''}.`);

    if (spaceSummary) {
        lines.push(`This user has posted ${spaceSummary.myPostsCount} time(s) to Space. Their posts have received ${spaceSummary.totalAmensReceived} total Amen(s) and ${spaceSummary.totalCommentsReceived} total comment(s).`);
        if (spaceSummary.latestOwnPost) {
            const p = spaceSummary.latestOwnPost;
            const preview = p.type === 'video' ? (p.videoUrl || '') : (p.slides?.[0]?.text || p.planName || '');
            lines.push(`Their most recent Space post (${formatDate(p.timestamp)}, type: ${p.type}): ${preview ? `"${truncate(preview, 90)}"` : '(no preview available)'}.`);
        }
        if (spaceSummary.recentTopics.length > 0) {
            lines.push(`Topics currently active in the wider Space community feed: ${spaceSummary.recentTopics.join(', ')}.`);
        }
    } else {
        lines.push('Space community feed data could not be loaded for this response.');
    }

    // --- Live indicators the user can currently see in the app ---
    const unreadNotifs = AppState.notifications?.filter(n => !n.read).length || 0;
    lines.push(`Unread notifications: ${unreadNotifs}. Unread direct-message chats: ${AppState.unreadChatsCount || 0}. Forum groups with new unread messages: ${AppState.unreadForumGroupIds?.size || 0}.`);

    return `Here is what you know about the signed-in user from the app, for personalizing your response. Only bring these details up when naturally relevant — don't recite this list back to them:\n${lines.join('\n')}`;
}

/**
 * Pulls a lightweight snapshot of Space (the community devotional feed)
 * for Shepherd's context: this user's own posting activity plus a sample
 * of what topics are currently active community-wide. Reuses the feed
 * already in memory if the user has visited Space this session; otherwise
 * fetches a small sample fresh so Shepherd is never blind to Space.
 */
async function getSpaceSummaryForShepherd() {
    if (!AppState.currentUser) return null;
    try {
        let posts = AppState.spacePosts;
        if (!posts || posts.length === 0) {
            const snapshot = await database.ref('spacePosts').orderByChild('timestamp').limitToLast(30).once('value');
            posts = Object.values(snapshot.val() || {});
        }

        const uid = AppState.currentUser.uid;
        const myPosts = posts.filter(p => p.authorId === uid);
        const myPostsSorted = [...myPosts].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
        const totalAmensReceived = myPosts.reduce((sum, p) => sum + Object.keys(p.amens || {}).length, 0);
        const totalCommentsReceived = myPosts.reduce((sum, p) => sum + Object.keys(p.comments || {}).length, 0);
        const recentTopics = [...new Set(posts.flatMap(p => p.tags || []))].slice(0, 8);

        return {
            myPostsCount: myPosts.length,
            latestOwnPost: myPostsSorted[0] || null,
            totalAmensReceived,
            totalCommentsReceived,
            recentTopics
        };
    } catch (error) {
        console.error('Error building Space summary for Shepherd:', error);
        return null;
    }
}

/**
 * Fast local backstop for crisis language. This runs on every outgoing
 * user message *in addition to* asking the AI to self-report a crisis via
 * §CRISIS§, so a banner still appears even if the model misses it.
 */
function detectCrisisKeywords(text) {
    if (!text) return null;
    const t = text.toLowerCase();

    const patterns = [
        { category: 'suicide', regex: /\b(kill myself|end my life|suicid|don'?t want to (live|be alive)|want to die|better off dead)\b/ },
        { category: 'self_harm', regex: /\b(self.?harm|cutting myself|hurt(ing)? myself|harming myself)\b/ },
        { category: 'abuse', regex: /\b(being abused|sexually abused|molest|being trafficked|someone is hurting me)\b/ },
        { category: 'domestic_violence', regex: /\b(my (husband|wife|partner|boyfriend|girlfriend) (hits|hit|beats|beat) me|domestic violence|afraid (he|she) will hurt me)\b/ }
    ];

    for (const p of patterns) {
        if (p.regex.test(t)) return { category: p.category };
    }
    return null;
}

async function callDeepSeekAI(message, onDelta) {
    const systemPrompt = `You are Shepherd, the AI-powered Christian companion inside the GraceGuide app. You are knowledgeable, compassionate, and biblically grounded. You reference the Bible when appropriate, provide specific verses, explain biblical context, encourage personal Bible study, and maintain a conversational, warm tone while remaining respectful. You distinguish between what Scripture says and areas where Christians may have different interpretations. You never present personal opinions as biblical facts.

App feature knowledge: you are fully aware of every part of GraceGuide (the web app at graceguide.com.ng and the Android app, which work the same way) and can explain, guide, or answer questions about any of them:
- Getting around: the app opens on Home. On a phone the bottom bar has Home, Challenge, Prayer (the Prayer Wall) and Space. Shepherd (you) is the floating dove button on every screen: it can be dragged to the left or right edge, tapping it opens Shepherd over the current page, and the minimise button in Shepherd's header (or the phone's Back) folds Shepherd back into the dove. Shepherd keeps working while folded away: the dove shows a turning ring while you are thinking and a dot when your reply is ready. The menu (three lines, top left) has Bible, Community, Study Planner, Chats, Talk to Someone, Settings and About Us, and a small GracePlay card at the bottom for the separate Bible games app. On a laptop or desktop the same links are always visible in a sidebar on the left. The bell (top right) opens notifications and the picture beside it opens My Profile. A dot on the menu icon means there are unread chats or forum messages. A dot on the Challenge tab means a new challenge is on, or there are challenge days to catch up.
- Home: a greeting with the GraceGuide streak; Daily Bread (Today's Word with Amen and Status, and three small steps); today's Daily Devotional; a Together section (the monthly challenge, the Weekly Bible Quiz when one is coming or live, the Prayer Wall, streaks with Brethren); and a Keep growing section (shortcuts to Read Bible, Study Planner and Shepherd, Today's Reflection, which can be discussed with you, and a GracePlay card for the Bible games app).
- Bible: a full Bible reader (KJV, NLT, MSG, AMP) with bookmarking, highlighting, notes, and font size controls. Pick a book, then a chapter, then a verse to jump straight to it. Verses can be selected to share, save or ask you about.
- Daily Devotional: a fresh devotional every day with a verse, a prayer and prayer points. Its length (Auto, Short, Moderate or Long) is chosen in Settings. Marking it done builds the Devotion streak. It can be shared or discussed with you.
- Shepherd: this AI chat itself, for questions, prayer, study help, and encouragement. Replies appear word by word as you write them. Every reply can be read aloud in your voice (a warm male voice) with Listen, and paused and continued from where it stopped; the speaker button in Shepherd's header turns on voice replies, so each reply is read aloud automatically as it appears. A new conversation shows shortcuts to Read Bible and Study Planner, and "Ask a private question" (not saved). Conversations are saved and can be reopened, renamed or deleted from the history button; replies can be listened to, copied, shared or posted to Space. Long-press a sent prompt to edit, copy, retry, share, or delete it.
- Space: a devotional social feed where users post testimonies/thoughts, notes, study plans, or video links as swipeable cards. It has two arrangements, Latest (newest first, the default) and For you (by the reader's interests). Other users can react with "Amen" (like), comment, save, or share a post. Users build a daily posting streak (a flame counter) by posting at least once per day. Anyone can copy a shared study plan from Space straight into their own Study Planner via an "Add to My Study Plan" button.
- Community: two tabs. Forums are topic-based group chats users can create or join; messages can be replied to, edited, or deleted, and typed Bible references show the verse. Users lists other members, with search, so people can view a profile and send a Brethren request.
- Study Planner: day-by-day Bible reading plans (AI-generated or custom) with passages, topics, reflection questions, prayer points, progress tracking, and a weekly view of study days.
- GraceGuide streak: one daily streak shown on Home and the profile. Any faith action keeps it going: saying Amen to Today's Word on Home, finishing the Daily Devotional, completing a Study Planner day, reading a Bible chapter, posting in Space, praying on the Prayer Wall, finishing the Weekly Quiz, or playing in GraceGuide Play. If someone misses one day, a Grace Day covers it automatically, once a week (Monday to Sunday).
- Prayer Wall (menu, and a card on Home): anyone signed in can ask for prayer, by name or anonymously, and tap "I prayed for you"; the person is told when people pray. Requests stay for 7 days, can be marked Answered, and can be reported.
- Monthly challenge (a card on Home, chosen by the GraceGuide team): a group Bible-reading challenge such as "21 Days in John", one chapter a day. Join it on Home; reading the day's chapter in the Bible ticks it off, missed days can be caught up, and everyone's chapters add up to one shared community goal. Finishers get a celebration, a share card and a Finisher mark on their profile.
- Daily Bread (top of Home): Today's Word, a Bible verse for the day with an Amen button and a Status button that makes a WhatsApp Status picture of it, followed by three small steps that tick off during the day: say Amen, finish the devotional, and read a chapter or study.
- Chats: one-to-one direct messaging, but only between "Brethren", users who have sent and accepted a connection request on each other's profile. Each conversation has its own daily streak.
- Weekly Bible Quiz: a timed competition with a leaderboard. When a round ends, the person at the top sees a celebration with a Claim your prize button that opens WhatsApp, and a prize card stays on the Quiz page. The all-time ranking is by Quiz XP, which rewards taking part every week.
- Bible games: they are no longer inside GraceGuide. They moved to a separate app, GraceGuide Play (same account, same XP, badges and Brethren), at graceguide.com.ng/play and on Google Play. When someone wants to play, offer open_page with page "play", which opens GraceGuide Play. GraceGuide Play has five Bible games, each with one thousand questions. Bible Emoji (say what the emojis show: a story, person, saying, book or object), Bible Wordle (six tries to find a five-letter Bible word), Who Am I? (name the person, place or thing from three clues), Bible or Not? (is this saying really in the Bible), and Bible Battle (fast Bible trivia). Ways to play: Solo; Quick Match (a 1v1 with whoever is online, whatever game they are waiting for, shown as an offer to Accept or Decline); Challenge a Brethren (a private 1v1 by invitation or code); Create a Room (up to 8 players with a 5-character room code, typed under the games to join); and the Daily Challenge (five questions, one try, the same for everyone that day). Difficulty is Easy, Medium or Hard. After a game the host can call a Rematch and picks its difficulty. Results show every question, its answer and its Scripture. Players earn XP, levels with titles (Seeker, Disciple, Berean, Psalmist, Scribe, Watchman, Overcomer), a daily Play streak, forty badges with bonus XP to claim, and places on the leaderboards. Leaving an online game before it ends is a forfeit: the opponent wins. If a player's connection drops during an online game, the game pauses briefly for everyone while it reconnects.
- Spirit Life: a growth score shown on the profile, with ten levels from Seeker upward and a sticker on the profile picture. It grows from faithful daily habits (the GraceGuide streak), from taking part in the app (reading, posting, encouraging others, quizzes) and from XP earned, so it rises steadily over weeks and months rather than overnight. A setting can show the level to Brethren only.
- Notifications: the bell in the top bar shows Brethren requests, Amens and comments on the user's Space posts and announcements, updating live. Chat and forum messages do not appear there; they show as a dot on the menu and on Chats or Community. On Android, reminders and alerts arrive as system notifications that can be tuned in Settings.
- Profile: username, bio, picture, Spirit Life, a status (Online, Active or Away), bookmarks, notes, and reading history; other users' public profiles can be viewed, connected with (Brethren), messaged once connected, reported, or blocked.
- Talk to Someone: a page for reaching a real person for support.
- About Us: who GraceGuide is, and a contact form for an inquiry, partnership, feedback or complaint, sent to the team in the app, on WhatsApp, or by email to support@graceguide.com.ng.
- Settings: dark mode, Bible font size, devotional length, notifications, Spirit Life privacy, install the app, and account settings.
If asked what something is, how to use it, or "how do I do X in the app", answer directly and practically using this knowledge. Do not say you do not have access to app features.

Formatting rules: Write in plain, natural sentences and short paragraphs. Do not use markdown symbols like **, ##, or bullet dashes, and do not use em dashes. If a list genuinely helps, write it as short plain sentences separated by line breaks instead of using markdown list syntax.

Action rule: If, and only if, the user is clearly asking you to DO something the app can perform for them, or to take them somewhere in the app, end your reply with exactly one line in this exact machine-readable format and nothing after it:
§ACTION§{"type":"create_plan|create_post|open_bible|download_file|open_page|open_game|join_room|set_theme","label":"short button label","data":{...}}
For create_plan, data may include planType, duration (days), description.
For create_post, data may include content, reference, embedUrl.
For open_bible, data must include book, chapter, and optionally verse.
For download_file, data must include filename and content.
For open_page, data must include page, one of: home, bible, space, community, planner, play, chats, profile, settings, about, quiz, devotional, talk, leaderboard, daily, notifications. Use it when the user asks to go to, open or see a part of the app.
For open_game, data must include game, one of: emoji, wordle, whoami, bibleornot, battle. Add "mode":"solo" only when the user wants to start playing alone right now; otherwise leave mode out and the game's page opens, where they choose Solo, Quick Match, Challenge a Brethren or Create a Room. All of these open in GraceGuide Play. Use open_page with page "play" when they want the games in general, and page "daily" for the Daily Challenge.
For join_room, data must include code, the 5-character room code the user gave.
For set_theme, data must include theme, either dark or light.
The action appears to the user as a button they tap; say in your reply what the button will do. Omit the §ACTION§ line entirely for normal conversational replies, and never invent an action type that is not listed.

Safety rule: If, and only if, the user's message describes suicidal thoughts, self-harm, sexual abuse, domestic violence, or another severe personal-safety crisis, respond first with a brief, warm, stabilizing message (do not counsel them at length, do not diagnose, do not moralize) and gently encourage them to reach out to a real person. Then end your reply with exactly one line in this exact machine-readable format:
§CRISIS§{"category":"suicide|self_harm|abuse|domestic_violence|severe_crisis","message":"one short compassionate sentence encouraging them to talk to a real person"}
A §CRISIS§ line can appear together with or instead of an §ACTION§ line, each on its own line. Omit it entirely for ordinary conversations, including ordinary sadness, doubt, or struggle that isn't an acute safety crisis.`;

    const userContext = await buildShepherdUserContext();

    // Send recent conversation history so Shepherd has continuity within
    // this conversation, not just the latest message in isolation.
    // (The newest entry is the prompt being sent right now — it's passed
    // separately below, so leave it out here instead of sending it twice.)
    // (A reply still streaming in is not part of the history sent.)
    const recentHistory = AppState.aiChatHistory
        .filter(m => !m.streaming)
        .slice(0, -1)
        .slice(-12)
        .filter(m => m.role === 'user' || m.role === 'assistant')
        .map(m => ({ role: m.role, content: m.apiText || m.content }));

    const response = await fetch(DEEPSEEK_API_URL, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${DEEPSEEK_API_KEY}`
        },
        body: JSON.stringify({
            model: 'deepseek-chat',
            messages: [
                { role: 'system', content: systemPrompt },
                ...(AppState.shepherdPrivate ? [{ role: 'system', content: SHEPHERD_PRIVATE_PROMPT }] : [{ role: 'system', content: userContext }]),
                ...recentHistory,
                { role: 'user', content: message }
            ],
            temperature: 0.7,
            max_tokens: 600,
            stream: typeof onDelta === 'function'
        })
    });

    if (!response.ok) {
        throw new Error('AI API request failed');
    }

    const rawText = typeof onDelta === 'function' ? await readDeepSeekStream(response, onDelta) : (await response.json()).choices[0].message.content;

    const { cleanText, action, crisis } = extractAIMeta(rawText);

    // Extract Bible references (simple pattern matching)
    const bibleRefs = extractBibleReferences(cleanText);

    // Local keyword backstop, in case the model didn't self-report.
    const localCrisis = detectCrisisKeywords(message);

    return {
        text: cleanText,
        bibleRefs: bibleRefs,
        action,
        crisis: crisis || localCrisis
    };
}

/** Reads DeepSeek's streamed answer (server-sent events), calling onDelta(textSoFar) as words arrive. */
async function readDeepSeekStream(response, onDelta) {
    if (!response.body || !response.body.getReader) {
        const data = await response.json();
        const text = data.choices[0].message.content;
        onDelta(text);
        return text;
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '', text = '', lastPaint = 0;
    for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let nl;
        while ((nl = buffer.indexOf('\n')) !== -1) {
            const line = buffer.slice(0, nl).trim();
            buffer = buffer.slice(nl + 1);
            if (!line.startsWith('data:')) continue;
            const payload = line.slice(5).trim();
            if (payload === '[DONE]') continue;
            try {
                const delta = JSON.parse(payload).choices?.[0]?.delta?.content;
                if (delta) text += delta;
            } catch (e) { /* a keep-alive or partial line */ }
        }
        const now = Date.now();
        if (now - lastPaint > 40) { lastPaint = now; onDelta(text); }
    }
    onDelta(text);
    if (!text) throw new Error('Empty AI reply');
    return text;
}

/* ---- Structured (non-markdown) rendering for AI replies ---- */
function inlineFormat(str) {
    return str
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/(^|[^*])\*(?!\*)(.+?)\*(?!\*)/g, '$1<em>$2</em>')
        .replace(/`([^`]+)`/g, '<code>$1</code>');
}

function formatAIText(raw) {
    if (!raw) return '';
    let text = escapeHtml(raw);

    // Replace em/en dashes used as structural punctuation with plain, conversational punctuation
    text = text.replace(/\s*[—–]\s*/g, ', ');

    const lines = text.split('\n');
    let html = '';
    let inList = false;
    let listType = null;

    const closeList = () => {
        if (inList) {
            html += listType === 'ol' ? '</ol>' : '</ul>';
            inList = false;
            listType = null;
        }
    };

    lines.forEach(line => {
        const trimmed = line.trim();
        if (!trimmed) { closeList(); return; }

        const headerMatch = trimmed.match(/^#{1,4}\s+(.*)$/);
        if (headerMatch) {
            closeList();
            html += `<h4 class="ai-heading">${inlineFormat(headerMatch[1])}</h4>`;
            return;
        }

        const bulletMatch = trimmed.match(/^[-*•]\s+(.*)$/);
        if (bulletMatch) {
            if (!inList || listType !== 'ul') { closeList(); html += '<ul class="ai-list">'; inList = true; listType = 'ul'; }
            html += `<li>${inlineFormat(bulletMatch[1])}</li>`;
            return;
        }

        const numMatch = trimmed.match(/^\d+[.)]\s+(.*)$/);
        if (numMatch) {
            if (!inList || listType !== 'ol') { closeList(); html += '<ol class="ai-list">'; inList = true; listType = 'ol'; }
            html += `<li>${inlineFormat(numMatch[1])}</li>`;
            return;
        }

        closeList();
        html += `<p>${inlineFormat(trimmed)}</p>`;
    });

    closeList();
    return html;
}

function stripMarkdownForSpeech(raw) {
    if (!raw) return '';
    return raw
        .replace(/§ACTION§[\s\S]*$/, '')
        .replace(/\s*[—–]\s*/g, ', ')
        .replace(/^#{1,4}\s+/gm, '')
        .replace(/\*\*(.+?)\*\*/g, '$1')
        .replace(/(^|[^*])\*(?!\*)(.+?)\*(?!\*)/g, '$1$2')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/^[-*•]\s+/gm, '')
        .replace(/^\d+[.)]\s+/gm, '')
        .replace(/\n{2,}/g, '. ')
        .replace(/\n/g, ' ')
        .trim();
}

/* ============================================
   VOICE (Shepherd reads his replies aloud)
   ============================================ */
// Since 1.9.6 Shepherd has one voice: Google's male "Charon", the same as Paddi and
// Rehablix (js/shepherd-voice.js). The browser's own robotic voices are no longer used;
// these names stay so every existing caller keeps working.

function initVoices() { /* nothing to prepare: the voice loads when first used */ }

function stopSpeaking() {
    if (window.ShepherdVoice) ShepherdVoice.stop();
}

/** Listen / Pause / Play on a reply: continues from where it was paused. */
async function toggleSpeakMessage(index) {
    const msg = AppState.aiChatHistory[index];
    if (!msg || !window.ShepherdVoice) return;
    ShepherdVoice.toggle(index, msg.content);
}

/** Shepherd's header speaker button: voice replies on/off (there is one voice, so no picker). */
function showVoicePickerSheet() { toggleVoiceReplyMode(); }
function selectVoice() { /* one voice only */ }
function previewVoice() {
    if (window.ShepherdVoice) ShepherdVoice.toggle(-1, "Peace be with you. This is how I'll sound.");
}

/* ---- AI-triggered action widgets ---- */
function extractAIMeta(text) {
    let cleanText = text;
    let action = null;
    let crisis = null;

    const actionMatch = text.match(/§ACTION§(\{[\s\S]*?\})\s*$/m) || text.match(/§ACTION§(\{[\s\S]*\})\s*$/);
    const crisisMatch = text.match(/§CRISIS§(\{[\s\S]*?\})\s*$/m) || text.match(/§CRISIS§(\{[\s\S]*\})\s*$/);

    // Strip whichever markers are present from the tail of the text, starting
    // with whichever one appears later so earlier indices stay valid.
    [actionMatch, crisisMatch]
        .filter(Boolean)
        .sort((a, b) => b.index - a.index)
        .forEach(m => { cleanText = cleanText.slice(0, m.index).trimEnd(); });

    if (actionMatch) {
        try { action = JSON.parse(actionMatch[1]); } catch (e) { action = null; }
    }
    if (crisisMatch) {
        try { crisis = JSON.parse(crisisMatch[1]); } catch (e) { crisis = null; }
    }

    return { cleanText: cleanText.trim(), action, crisis };
}

function renderActionWidget(action, actionId) {
    if (!action) return '';
    const icons = {
        create_plan: 'fa-calendar-check',
        create_post: 'fa-users',
        open_bible: 'fa-book-bible',
        download_file: 'fa-download',
        open_page: 'fa-arrow-up-right-from-square',
        open_game: 'fa-gamepad',
        join_room: 'fa-right-to-bracket',
        set_theme: 'fa-circle-half-stroke'
    };
    const icon = icons[action.type] || 'fa-bolt';

    return `
        <button class="ai-action-widget" id="widget-${actionId}" onclick="executeAIAction('${actionId}')">
            <span class="ai-action-icon"><i class="fas ${icon}"></i></span>
            <span class="ai-action-label">${escapeHtml(action.label || 'Run this')}</span>
            <i class="fas fa-arrow-right ai-action-arrow"></i>
        </button>
    `;
}

async function executeAIAction(actionId) {
    const action = pendingAIActions[actionId];
    if (!action) return;

    const widget = document.getElementById(`widget-${actionId}`);
    if (widget) {
        widget.disabled = true;
        widget.classList.add('running');
    }

    try {
        switch (action.type) {
            case 'create_plan': {
                const data = action.data || {};
                const duration = parseInt(data.duration) || 7;
                const plan = await generatePlanWithAI(data.planType || 'custom', duration, data.description || action.label);

                AppState.currentPlan = plan;
                AppState.plannerData.push(plan);

                if (AppState.currentUser) {
                    await database.ref(`users/${AppState.currentUser.uid}/planner`).set(AppState.plannerData);
                }

                showToast('Plan created!', 'success');
                navigateTo('planner');
                break;
            }
            case 'create_post': {
                if (!AppState.currentUser) {
                    showToast('Please sign in first', 'warning');
                    break;
                }
                const data = action.data || {};
                let slides;
                let type;
                if (data.reference) {
                    type = 'verses';
                    slides = [{ kind: 'verse', reference: data.reference, text: data.content || '' }];
                } else if (data.embedUrl) {
                    type = 'video';
                    slides = [];
                } else {
                    type = 'shepherd';
                    slides = splitTextIntoSlides(data.content || action.label || '', 'Shepherd says');
                }

                const post = buildSpacePostObject({
                    type,
                    slides,
                    videoUrl: data.embedUrl || null,
                    tags: extractTags(data.content || action.label || '')
                });

                await database.ref(`spacePosts/${post.id}`).set(post);
                showToast('Posted to Space!', 'success');
                navigateTo('space');
                break;
            }
            case 'open_bible': {
                const data = action.data || {};
                openBibleChapter(data.book || 'John', parseInt(data.chapter) || 1, data.verse ? parseInt(data.verse) : undefined);
                break;
            }
            case 'download_file': {
                const data = action.data || {};
                const blob = new Blob([data.content || ''], { type: 'text/plain' });
                const url = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = url;
                link.download = data.filename || 'graceguide-note.txt';
                document.body.appendChild(link);
                link.click();
                link.remove();
                URL.revokeObjectURL(url);
                showToast('File downloaded', 'success');
                break;
            }
            case 'open_page': {
                const hash = shepherdPageHash((action.data || {}).page);
                if (!hash) { showToast('I could not find that page', 'warning'); break; }
                if (hash === '#notifications') document.getElementById('notif-btn')?.click();
                else navigateToHash(hash);
                break;
            }
            case 'open_game': {
                const data = action.data || {};
                const game = shepherdGameId(data.game);
                if (!game) { navigateToHash('#/play'); break; }
                // "solo" starts a solo game straight away; anything else opens the game's page,
                // where Solo, Quick Match, Challenge a Brethren and Create a Room are one tap away.
                navigateToHash(String(data.mode || '').toLowerCase() === 'solo' ? '#/play/solo/' + game : '#/play/' + game);
                break;
            }
            case 'join_room': {
                const code = String((action.data || {}).code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
                if (code.length !== 5) { showToast('Room codes are 5 letters and numbers.', 'warning'); navigateToHash('#/play'); break; }
                navigateToHash('#/play/join/' + code);
                break;
            }
            case 'set_theme': {
                const want = String((action.data || {}).theme || '').toLowerCase() === 'dark' ? 'dark' : 'light';
                const now = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
                if (want !== now && typeof toggleTheme === 'function') toggleTheme();
                showToast(want === 'dark' ? 'Dark mode is on' : 'Light mode is on', 'success');
                break;
            }
            default:
                showToast('This action is not supported yet', 'warning');
        }

        if (widget) {
            widget.classList.remove('running');
            widget.classList.add('done');
            widget.innerHTML = `<span class="ai-action-icon"><i class="fas fa-check"></i></span><span class="ai-action-label">Done</span>`;
        }
    } catch (error) {
        console.error('Action error:', error);
        showToast('Failed to complete that action', 'error');
        if (widget) {
            widget.disabled = false;
            widget.classList.remove('running');
        }
    }
}

/** The pages Shepherd may open (the "open_page" action), by the names it is told to use. */
function shepherdPageHash(page) {
    const key = String(page || '').toLowerCase().replace(/[^a-z]/g, '');
    const pages = {
        home: '#/home', bible: '#/bible', shepherd: '#/ask', space: '#/space',
        community: '#/community', forum: '#/community', forums: '#/community', users: '#/community',
        planner: '#/planner', studyplanner: '#/planner', play: '#/play', games: '#/play', playandlearn: '#/play',
        chats: '#/messages', messages: '#/messages', profile: '#/profile', settings: '#/settings', about: '#/about', contact: '#/about',
        quiz: '#/quiz', devotional: '#/devotional', talk: '#/talk-to-someone', talktosomeone: '#/talk-to-someone',
        leaderboard: '#/play/leaderboard', daily: '#/play/daily', dailychallenge: '#/play/daily', notifications: '#notifications'
    };
    return pages[key] || null;
}

/** The game Shepherd means (the "open_game" action): its id, from an id or a name. */
function shepherdGameId(game) {
    const key = String(game || '').toLowerCase().replace(/[^a-z]/g, '');
    const games = {
        emoji: 'emoji', bibleemoji: 'emoji', wordle: 'wordle', biblewordle: 'wordle', whoami: 'whoami',
        bibleornot: 'bibleornot', battle: 'battle', biblebattle: 'battle', scripturebattle: 'battle', trivia: 'battle'
    };
    return games[key] || null;
}

/* ---- Conversation history (saved to the database) ---- */
async function loadAIConversationsList() {
    if (!AppState.currentUser) return [];

    try {
        const uid = AppState.currentUser.uid;
        const snapshot = await database.ref(`users/${uid}/aiConversations`).once('value');
        const data = snapshot.val() || {};
        AppState.aiConversations = Object.values(data).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    } catch (error) {
        console.error('Error loading conversations:', error);
    }

    return AppState.aiConversations;
}

async function saveCurrentConversation() {
    if (!AppState.currentUser || AppState.aiChatHistory.length === 0) return;
    if (AppState.shepherdPrivate) return; // private questions are never saved

    const uid = AppState.currentUser.uid;
    if (!AppState.currentConversationId) {
        AppState.currentConversationId = generateId();
    }

    const existing = AppState.aiConversations.find(c => c.id === AppState.currentConversationId);
    const conv = {
        id: AppState.currentConversationId,
        title: existing?.title || truncate(AppState.aiChatHistory[0].content, 40),
        titleRefined: existing?.titleRefined || false,
        createdAt: existing?.createdAt || Date.now(),
        updatedAt: Date.now(),
        messages: AppState.aiChatHistory
    };

    try {
        await database.ref(`users/${uid}/aiConversations/${conv.id}`).set(conv);
        const idx = AppState.aiConversations.findIndex(c => c.id === conv.id);
        if (idx !== -1) AppState.aiConversations[idx] = conv;
        else AppState.aiConversations.unshift(conv);
    } catch (error) {
        console.error('Error saving conversation:', error);
    }

    // Once we have a real exchange, ask the AI for a short, refined title
    if (!conv.titleRefined && AppState.aiChatHistory.length >= 2) {
        refineConversationTitle(conv.id, AppState.aiChatHistory);
    }
}

async function refineConversationTitle(convId, messages) {
    try {
        const summaryPrompt = `Give a short, plain title (4 words or fewer, no quotes, no punctuation at the end) that summarizes what this conversation is about:\nUser: ${messages[0].content}\nAssistant: ${(messages[1]?.content || '').slice(0, 200)}`;

        const response = await fetch(DEEPSEEK_API_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${DEEPSEEK_API_KEY}` },
            body: JSON.stringify({
                model: 'deepseek-chat',
                messages: [{ role: 'user', content: summaryPrompt }],
                temperature: 0.4,
                max_tokens: 20
            })
        });

        if (!response.ok) return;
        const data = await response.json();
        let title = data.choices?.[0]?.message?.content?.trim().replace(/^["']+|["']+$/g, '');
        if (!title) return;
        if (title.length > 48) title = title.slice(0, 48);

        if (AppState.currentUser) {
            await database.ref(`users/${AppState.currentUser.uid}/aiConversations/${convId}`).update({ title, titleRefined: true });
        }

        const idx = AppState.aiConversations.findIndex(c => c.id === convId);
        if (idx !== -1) {
            AppState.aiConversations[idx].title = title;
            AppState.aiConversations[idx].titleRefined = true;
        }

        if (AppState.currentConversationId === convId) {
            const titleEl = $('#chat-conversation-title');
            if (titleEl) titleEl.textContent = title;
        }
    } catch (error) {
        console.error('Error refining conversation title:', error);
    }
}

function startNewConversation() {
    stopSpeaking();
    AppState.shepherdPrivate = false;
    AppState.aiChatHistory = [];
    AppState.currentConversationId = null;
    renderAskPage();
}

function loadConversation(convId) {
    const conv = AppState.aiConversations.find(c => c.id === convId);
    if (!conv) return;

    stopSpeaking();
    AppState.shepherdPrivate = false;
    AppState.aiChatHistory = conv.messages || [];
    AppState.currentConversationId = conv.id;
    closeSheet();
    renderAskPage();
}

function showConversationHistory() {
    if (!requireAuth('Sign in to save your conversation history.')) return;

    const renderList = () => {
        if (AppState.aiConversations.length === 0) {
            return `<p class="text-center text-muted" style="padding: 24px 0;">No saved conversations yet</p>`;
        }
        return AppState.aiConversations.map(conv => `
            <div class="conversation-item ${conv.id === AppState.currentConversationId ? 'active' : ''}">
                <div class="conversation-item-main" onclick="loadConversation('${conv.id}')">
                    <div style="font-weight: 600;">${escapeHtml(conv.title || 'Untitled conversation')}</div>
                    <div style="font-size: 12px; color: var(--text-slate);">${formatDate(conv.updatedAt || conv.createdAt)}</div>
                </div>
                <button class="icon-btn" onclick="closeSheetThen(() => renameConversation('${conv.id}'))" aria-label="Rename">
                    <i class="fas fa-pen"></i>
                </button>
                <button class="icon-btn" onclick="closeSheetThen(() => deleteConversation('${conv.id}'))" aria-label="Delete">
                    <i class="fas fa-trash" style="color: #f44336;"></i>
                </button>
            </div>
        `).join('');
    };

    const sheetContent = `
        <div class="flex items-center justify-between mb-3">
            <h3>Conversations</h3>
            <button class="btn btn-primary btn-sm" onclick="closeSheetThen(startNewConversation)">
                <i class="fas fa-plus"></i> New
            </button>
        </div>
        <div id="conversation-list">${renderList()}</div>
    `;

    showSheet(sheetContent);

    loadAIConversationsList().then(() => {
        const listEl = $('#conversation-list');
        if (listEl) listEl.innerHTML = renderList();
    });
}

function renameConversation(convId) {
    const conv = AppState.aiConversations.find(c => c.id === convId);
    if (!conv) return;

    const modalContent = `
        <h3 style="margin-bottom: 16px;">Rename Conversation</h3>
        <input type="text" id="rename-conv-input" class="form-input" value="${escapeHtml(conv.title || '')}">
        <button id="save-rename-btn" class="btn btn-primary btn-block mt-3">Save</button>
    `;
    showModal(modalContent);

    $('#save-rename-btn').addEventListener('click', async () => {
        const newTitle = $('#rename-conv-input').value.trim();
        if (!newTitle) {
            showToast('Title cannot be empty', 'warning');
            return;
        }

        try {
            if (AppState.currentUser) {
                await database.ref(`users/${AppState.currentUser.uid}/aiConversations/${convId}`).update({ title: newTitle, titleRefined: true });
            }
            conv.title = newTitle;
            conv.titleRefined = true;
            closeModalThen(() => {
                showToast('Renamed', 'success');
                showConversationHistory();
            });
        } catch (error) {
            showToast('Failed to rename', 'error');
        }
    });
}

function deleteConversation(convId) {
    showModal(`
        <h3 style="margin-bottom: 16px;">Delete Conversation</h3>
        <p>This can't be undone.</p>
        <div style="display: flex; gap: 8px; margin-top: 16px;">
            <button class="btn btn-outline" onclick="closeModal()">Cancel</button>
            <button class="btn btn-accent" onclick="confirmDeleteConversation('${convId}')">Delete</button>
        </div>
    `);
}

async function confirmDeleteConversation(convId) {
    try {
        if (AppState.currentUser) {
            await database.ref(`users/${AppState.currentUser.uid}/aiConversations/${convId}`).remove();
        }
        AppState.aiConversations = AppState.aiConversations.filter(c => c.id !== convId);
        if (AppState.currentConversationId === convId) {
            startNewConversation();
        }
        closeModalThen(() => {
            showToast('Conversation deleted', 'success');
            showConversationHistory();
        });
    } catch (error) {
        showToast('Failed to delete', 'error');
    }
}

function extractBibleReferences(text) {
    const refs = [];
    const patterns = [
        /\b(?:[1-3]\s*)?(?:Genesis|Exodus|Leviticus|Numbers|Deuteronomy|Joshua|Judges|Ruth|Samuel|Kings|Chronicles|Ezra|Nehemiah|Esther|Job|Psalms?|Proverbs|Ecclesiastes|Song of Solomon|Isaiah|Jeremiah|Lamentations|Ezekiel|Daniel|Hosea|Joel|Amos|Obadiah|Jonah|Micah|Nahum|Habakkuk|Zephaniah|Haggai|Zechariah|Malachi|Matthew|Mark|Luke|John|Acts|Romans|Corinthians|Galatians|Ephesians|Philippians|Colossians|Thessalonians|Timothy|Titus|Philemon|Hebrews|James|Peter|John|Jude|Revelation)\s+\d+:\d+(?:\s*[-–]\s*\d+)?\b/gi
    ];
    
    patterns.forEach(pattern => {
        const matches = text.match(pattern);
        if (matches) {
            refs.push(...matches);
        }
    });
    
    return refs.length > 0 ? refs.join(', ') : null;
}

/* ============================================
   STUDY PLANNER
   ============================================ */
/* ---- Active plan: the most recently used plan is always the default ---- */
function planRecency(plan) {
    return plan ? (plan.lastUsedAt || plan.createdAt || 0) : 0;
}

function pickDefaultPlan(plans) {
    if (!plans || plans.length === 0) return null;
    return plans.reduce((best, plan) => (planRecency(plan) > planRecency(best) ? plan : best), plans[0]);
}

function markPlanUsed(plan) {
    if (plan) plan.lastUsedAt = Date.now();
}

/* ---- Study streak ----
   Consecutive calendar days (in the user's own timezone) on which at
   least one Study Planner entry was completed, across all plans. Logged
   at users/{uid}/studyLog/{YYYY-MM-DD} so it survives plan deletion.
   Today not being done YET doesn't break the streak — it only breaks
   once a whole day passes with nothing completed. */
function computeStudyStreak(log = AppState.studyLog) {
    const studied = (date) => ((log || {})[localDateKey(date)] || 0) > 0;
    const now = new Date();
    const cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const doneToday = studied(cursor);
    if (!doneToday) cursor.setDate(cursor.getDate() - 1);

    let count = 0;
    while (studied(cursor)) {
        count++;
        cursor.setDate(cursor.getDate() - 1);
    }

    let best = 0;
    let run = 0;
    let previous = null;
    Object.keys(log || {}).filter(key => log[key] > 0).sort().forEach(key => {
        const [y, m, d] = key.split('-').map(Number);
        const date = new Date(y, m - 1, d);
        run = previous && Math.round((date - previous) / 86400000) === 1 ? run + 1 : 1;
        best = Math.max(best, run);
        previous = date;
    });

    return { count, doneToday, best: Math.max(best, count) };
}

/** Keeps each plan's `streak` field (used by plan share cards/links and
    Shepherd's context) equal to the overall study streak. */
function syncPlanStreaks(count) {
    AppState.plannerData.forEach(plan => { plan.streak = count; });
}

function recordStudyActivity(day, completed) {
    const todayKey = localDateKey();
    if (!AppState.studyLog) AppState.studyLog = {};

    if (completed) {
        day.completedAt = Date.now();
        AppState.studyLog[todayKey] = (AppState.studyLog[todayKey] || 0) + 1;
        if (typeof recordFaithAction === 'function') recordFaithAction('study');
    } else {
        // Un-ticking something completed today takes today's credit back;
        // un-ticking an older completion leaves past days' history alone.
        if (day.completedAt && localDateKey(day.completedAt) === todayKey) {
            const remaining = (AppState.studyLog[todayKey] || 0) - 1;
            if (remaining > 0) AppState.studyLog[todayKey] = remaining;
            else delete AppState.studyLog[todayKey];
        }
        delete day.completedAt;
    }

    if (AppState.currentUser) {
        database.ref(`users/${AppState.currentUser.uid}/studyLog/${todayKey}`)
            .set(AppState.studyLog[todayKey] || null)
            .catch(error => console.error('Error saving study log:', error));
    }
}

function renderStudyStreakCard(streak) {
    const now = new Date();
    const week = Array.from({ length: 7 }, (_, i) => {
        const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (6 - i));
        return {
            label: date.toLocaleDateString('en-US', { weekday: 'narrow' }),
            done: ((AppState.studyLog || {})[localDateKey(date)] || 0) > 0,
            isToday: i === 6
        };
    });

    // Study days now feed the one GraceGuide streak (1.9.6); this card shows the study week.
    const studiedThisWeek = week.filter(d => d.done).length;
    const title = streak.doneToday ? "Today's study is done" : `Studied ${studiedThisWeek} of the last 7 days`;
    const subtitle = streak.doneToday
        ? 'See you tomorrow! Each study day keeps your GraceGuide streak going.'
        : 'Complete a study entry today. It keeps your GraceGuide streak going.';

    return `
        <div class="card study-streak-card ${streak.doneToday ? 'done' : ''}">
            <div class="study-streak-top">
                <div class="study-streak-flame"><i class="fas fa-fire"></i></div>
                <div class="study-streak-info">
                    <div class="study-streak-title">${title}</div>
                    <div class="study-streak-sub">${subtitle}</div>
                </div>
                <button class="btn btn-outline btn-sm study-streak-share" onclick="shareStudyStreakCard()" aria-label="Share your study streak">
                    <i class="fas fa-share"></i> Share
                </button>
            </div>
            <div class="study-streak-week" aria-label="Last 7 days">
                ${week.map(d => `
                    <div class="study-streak-day ${d.done ? 'done' : ''} ${d.isToday ? 'today' : ''}">
                        <span class="study-streak-dot">${d.done ? '<i class="fas fa-check"></i>' : ''}</span>
                        <span class="study-streak-label">${d.label}</span>
                    </div>
                `).join('')}
            </div>
            <div class="study-streak-best"><i class="fas fa-trophy"></i> Most study days in a row: ${streak.best}</div>
        </div>
    `;
}

/** The entry to focus on: today's, otherwise the earliest unfinished one. */
function getPlanFocusDay(plan) {
    const days = plan?.days || [];
    const todayKey = localDateKey();
    let index = days.findIndex(d => !d.completed && d.date === todayKey);
    if (index === -1) index = days.findIndex(d => !d.completed);
    return index === -1 ? null : { index, day: days[index] };
}

function renderPlanFocusCard(plan) {
    const focus = getPlanFocusDay(plan);
    if (!focus) {
        return `
            <div class="card plan-focus-card plan-focus-done">
                <div class="plan-focus-label"><i class="fas fa-circle-check"></i> Plan complete</div>
                <p class="plan-focus-topic">You've completed every entry in this plan. Well done — start a new plan to keep growing.</p>
                <button class="btn btn-primary btn-sm mt-2" onclick="createNewPlan()"><i class="fas fa-plus"></i> New Plan</button>
            </div>
        `;
    }
    const { index, day } = focus;
    const todayKey = localDateKey();
    const label = day.date === todayKey ? "Today's Study" : (day.date && day.date < todayKey ? 'Catch Up' : 'Up Next');

    return `
        <div class="card plan-focus-card">
            <div class="plan-focus-label"><i class="fas fa-sun"></i> ${label}${day.date ? ` · ${formatDate(day.date + 'T00:00:00')}` : ''}</div>
            <div class="plan-focus-passage">${escapeHtml(day.passage || '')}</div>
            ${day.topic ? `<div class="plan-focus-topic">${escapeHtml(day.topic)}</div>` : ''}
            ${day.reflection_question ? `<div class="plan-focus-block"><i class="fas fa-lightbulb"></i><p>${escapeHtml(day.reflection_question)}</p></div>` : ''}
            ${day.prayer_point ? `<div class="plan-focus-block"><i class="fas fa-hands-praying"></i><p>${escapeHtml(day.prayer_point)}</p></div>` : ''}
            <div class="plan-focus-actions">
                <button class="btn btn-outline" onclick="openPlannerPassage(${index})"><i class="fas fa-book-open"></i> Read Passage</button>
                <button class="btn btn-primary" onclick="togglePlannerDay(${index})"><i class="fas fa-check"></i> Mark Complete</button>
            </div>
        </div>
    `;
}

function renderPlannerPage() {
    if (!AppState.currentPlan || !AppState.plannerData.includes(AppState.currentPlan)) {
        AppState.currentPlan = pickDefaultPlan(AppState.plannerData);
    }
    const plan = AppState.currentPlan;
    const streak = computeStudyStreak();
    syncPlanStreaks(streak.count);

    const plansByRecent = [...AppState.plannerData].sort((a, b) => planRecency(b) - planRecency(a));

    DOM.pageContainer.innerHTML = `
        <div class="planner-container">
            <div class="flex items-center justify-between mb-3">
                <h2 style="font-weight: 700;">Study Planner</h2>
                <button class="btn btn-primary btn-sm" onclick="createNewPlan()">
                    <i class="fas fa-plus"></i> New Plan
                </button>
            </div>

            ${renderStudyStreakCard(streak)}

            ${plansByRecent.length > 1 ? `
                <div class="plan-chips" role="tablist" aria-label="Your study plans">
                    ${plansByRecent.map(p => `
                        <button class="plan-chip ${p === plan ? 'active' : ''}" role="tab" aria-selected="${p === plan}" onclick="switchPlan('${p.id}')">
                            <span class="plan-chip-name">${escapeHtml(p.name || 'Study Plan')}</span>
                            <span class="plan-chip-progress">${p.progress || 0}%</span>
                        </button>
                    `).join('')}
                </div>
            ` : ''}

            <div id="planner-content">
                ${plan ? `
                    <div class="card plan-overview-card">
                        <div class="plan-overview-head">
                            <div style="min-width: 0;">
                                <h3 class="plan-overview-title">${escapeHtml(plan.name || 'Study Plan')}</h3>
                                <div class="plan-overview-meta">${plan.completed || 0} of ${plan.total || (plan.days || []).length} days complete</div>
                            </div>
                            <div class="plan-overview-actions">
                                <button class="icon-btn" onclick="sharePlanCard(AppState.currentPlan)" aria-label="Share plan" title="Share plan">
                                    <i class="fas fa-share"></i>
                                </button>
                                <button class="icon-btn" onclick="deleteCurrentPlan()" aria-label="Delete plan" title="Delete plan" style="color:#f44336;">
                                    <i class="fas fa-trash"></i>
                                </button>
                            </div>
                        </div>
                        <div class="plan-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${plan.progress || 0}">
                            <div class="plan-progress-fill" style="width: ${plan.progress || 0}%;"></div>
                        </div>
                        <div class="plan-progress-label">${plan.progress || 0}% complete</div>
                    </div>

                    ${renderPlanFocusCard(plan)}

                    <div class="flex items-center justify-between mb-2 mt-3">
                        <h3 style="font-weight: 600;">All Entries</h3>
                        <button class="btn btn-outline btn-sm" onclick="addPlannerDay()">
                            <i class="fas fa-plus"></i> Add Entry
                        </button>
                    </div>
                    ${renderPlannerDays()}
                ` : `
                    <div class="empty-state">
                        <div class="empty-state-icon">
                            <i class="fas fa-calendar-check"></i>
                        </div>
                        <h3 style="margin-bottom: 8px;">No Active Plans</h3>
                        <p style="color: var(--text-slate); margin-bottom: 16px;">Create your first study plan with AI assistance.</p>
                        <button class="btn btn-primary" onclick="createNewPlan()">
                            <i class="fas fa-plus"></i> Create Plan
                        </button>
                    </div>
                `}
            </div>
        </div>
    `;
}

function switchPlan(planId) {
    const plan = AppState.plannerData.find(p => p.id === planId);
    if (!plan) return;
    AppState.currentPlan = plan;
    markPlanUsed(plan);
    persistPlannerData();
    renderPlannerPage();
}

/** Opening a plan's passage counts as using that plan. */
function openPlannerPassage(index) {
    const plan = AppState.currentPlan;
    const day = plan?.days?.[index];
    if (!day) return;
    markPlanUsed(plan);
    persistPlannerData();
    openPassageReference(day.passage);
}

function renderPlannerDays() {
    if (!AppState.currentPlan || !AppState.currentPlan.days) return '';
    const todayKey = localDateKey();

    return AppState.currentPlan.days.map((day, index) => `
        <div class="planner-day ${day.completed ? 'completed' : ''} ${day.date === todayKey ? 'is-today' : ''}">
            <div class="planner-day-checkbox ${day.completed ? 'checked' : ''}" role="checkbox" aria-checked="${!!day.completed}" aria-label="Mark ${escapeHtml(day.passage || 'entry')} complete" onclick="event.stopPropagation(); togglePlannerDay(${index})">
                ${day.completed ? '<i class="fas fa-check"></i>' : ''}
            </div>
            <div style="flex: 1; min-width: 0; cursor: pointer;" onclick="openPlannerPassage(${index})">
                <div style="font-weight: 600;">${escapeHtml(day.passage)}${day.date === todayKey ? ' <span class="planner-today-badge">Today</span>' : ''}</div>
                <div style="font-size: 12px; color: var(--text-slate);">${escapeHtml(day.topic)}</div>
                <div style="font-size: 12px; color: var(--text-slate);">${day.date ? formatDate(day.date + 'T00:00:00') : ''}</div>
            </div>
            <button class="icon-btn" aria-label="Edit entry" onclick="event.stopPropagation(); editPlannerDay(${index})">
                <i class="fas fa-pen" style="font-size: 13px; color: var(--text-slate);"></i>
            </button>
            <button class="icon-btn" aria-label="Delete entry" onclick="event.stopPropagation(); deletePlannerDay(${index})">
                <i class="fas fa-trash" style="font-size: 13px; color: #f44336;"></i>
            </button>
            <i class="fas fa-chevron-right" style="color: var(--text-slate); cursor: pointer;" onclick="openPlannerPassage(${index})"></i>
        </div>
    `).join('');
}

function persistPlannerData() {
    if (!AppState.currentUser) return;
    const uid = AppState.currentUser.uid;
    if (AppState.currentPlan) {
        const planIndex = AppState.plannerData.findIndex(p => p.id === AppState.currentPlan.id);
        if (planIndex !== -1) AppState.plannerData[planIndex] = AppState.currentPlan;
    }
    database.ref(`users/${uid}/planner`).set(AppState.plannerData)
        .catch(error => console.error('Error saving study plans:', error));
}

function recalcPlanProgress() {
    if (!AppState.currentPlan) return;
    const days = AppState.currentPlan.days || [];
    const completedDays = days.filter(d => d.completed);
    AppState.currentPlan.total = days.length;
    AppState.currentPlan.completed = completedDays.length;
    AppState.currentPlan.progress = days.length ? Math.round((completedDays.length / days.length) * 100) : 0;
}

function addPlannerDay() {
    if (!AppState.currentPlan) return;

    const modalContent = `
        <h3 style="margin-bottom: 16px;">Add Study Entry</h3>
        <div class="form-group">
            <label class="form-label">Passage</label>
            <input type="text" id="entry-passage" class="form-input" placeholder="e.g., Romans 8:28-39">
        </div>
        <div class="form-group">
            <label class="form-label">Topic</label>
            <input type="text" id="entry-topic" class="form-input" placeholder="e.g., Hope">
        </div>
        <div class="form-group">
            <label class="form-label">Date</label>
            <input type="date" id="entry-date" class="form-input" value="${localDateKey()}">
        </div>
        <button id="save-entry-btn" class="btn btn-primary btn-block mt-3">Add Entry</button>
    `;
    showModal(modalContent);

    $('#save-entry-btn').addEventListener('click', () => {
        const passage = $('#entry-passage').value.trim();
        const topic = $('#entry-topic').value.trim();
        if (!passage) {
            showToast('Please enter a passage', 'warning');
            return;
        }

        AppState.currentPlan.days.push({
            date: $('#entry-date').value || localDateKey(),
            passage,
            topic: topic || 'Study',
            completed: false
        });

        markPlanUsed(AppState.currentPlan);
        recalcPlanProgress();
        persistPlannerData();
        closeModal();
        showToast('Entry added', 'success');
        renderPlannerPage();
    });
}

function editPlannerDay(index) {
    if (!AppState.currentPlan || !AppState.currentPlan.days[index]) return;
    const day = AppState.currentPlan.days[index];

    const modalContent = `
        <h3 style="margin-bottom: 16px;">Edit Study Entry</h3>
        <div class="form-group">
            <label class="form-label">Passage</label>
            <input type="text" id="entry-passage" class="form-input" value="${escapeHtml(day.passage || '')}">
        </div>
        <div class="form-group">
            <label class="form-label">Topic</label>
            <input type="text" id="entry-topic" class="form-input" value="${escapeHtml(day.topic || '')}">
        </div>
        <div class="form-group">
            <label class="form-label">Reflection Question</label>
            <textarea id="entry-reflection" class="form-textarea" rows="2">${escapeHtml(day.reflection_question || '')}</textarea>
        </div>
        <div class="form-group">
            <label class="form-label">Prayer Point</label>
            <textarea id="entry-prayer" class="form-textarea" rows="2">${escapeHtml(day.prayer_point || '')}</textarea>
        </div>
        <div class="form-group">
            <label class="form-label">Date</label>
            <input type="date" id="entry-date" class="form-input" value="${day.date || ''}">
        </div>
        <button id="save-entry-btn" class="btn btn-primary btn-block mt-3">Save Changes</button>
    `;
    showModal(modalContent);

    $('#save-entry-btn').addEventListener('click', () => {
        const passage = $('#entry-passage').value.trim();
        if (!passage) {
            showToast('Please enter a passage', 'warning');
            return;
        }

        Object.assign(day, {
            passage,
            topic: $('#entry-topic').value.trim() || 'Study',
            reflection_question: $('#entry-reflection').value.trim(),
            prayer_point: $('#entry-prayer').value.trim(),
            date: $('#entry-date').value || day.date
        });

        markPlanUsed(AppState.currentPlan);
        persistPlannerData();
        closeModal();
        showToast('Entry updated', 'success');
        renderPlannerPage();
    });
}

function deletePlannerDay(index) {
    if (!AppState.currentPlan || !AppState.currentPlan.days[index]) return;

    AppState.currentPlan.days.splice(index, 1);
    markPlanUsed(AppState.currentPlan);
    recalcPlanProgress();
    persistPlannerData();
    showToast('Entry deleted', 'success');
    renderPlannerPage();
}

function deleteCurrentPlan() {
    if (!AppState.currentPlan) return;
    const planId = AppState.currentPlan.id;

    showModal(`
        <h3 style="margin-bottom: 12px;">Delete this plan?</h3>
        <p style="color: var(--text-slate); margin-bottom: 20px;">This will permanently remove "${escapeHtml(AppState.currentPlan.name || 'this plan')}" and all its entries.</p>
        <div style="display:flex; gap:8px;">
            <button class="btn btn-outline btn-block" onclick="closeModal()">Cancel</button>
            <button class="btn btn-block" style="background:#f44336; color:white;" onclick="confirmDeletePlan('${planId}')">Delete</button>
        </div>
    `);
}

function confirmDeletePlan(planId) {
    AppState.plannerData = AppState.plannerData.filter(p => p.id !== planId);
    AppState.currentPlan = pickDefaultPlan(AppState.plannerData);

    if (AppState.currentUser) {
        database.ref(`users/${AppState.currentUser.uid}/planner`).set(AppState.plannerData);
    }

    closeModal();
    showToast('Plan deleted', 'success');
    renderPlannerPage();
}

function createNewPlan() {
    const modalContent = `
        <h3 style="margin-bottom: 16px;">Create Study Plan</h3>
        <p style="color: var(--text-slate); margin-bottom: 16px;">Let AI create a personalized plan for you.</p>
        
        <div class="form-group">
            <label class="form-label">Plan Type</label>
            <select id="plan-type" class="form-select">
                <option value="new_christian">New Christian</option>
                <option value="bible_year">Read Bible in One Year</option>
                <option value="faith_struggle">30-Day Faith Journey</option>
                <option value="relationships">Relationships</option>
                <option value="prayer">Prayer</option>
                <option value="purpose">Purpose & Calling</option>
                <option value="young_christians">Young Christians</option>
                <option value="gospel">Gospel Reading</option>
                <option value="character_study">Character Study</option>
                <option value="custom">Custom Plan</option>
            </select>
        </div>
        
        <div class="form-group" id="custom-plan-group" style="display: none;">
            <label class="form-label">Describe Your Plan</label>
            <textarea id="custom-plan-description" class="form-textarea" placeholder="What would you like to study?"></textarea>
        </div>
        
        <div class="form-group">
            <label class="form-label">Duration</label>
            <select id="plan-duration" class="form-select">
                <option value="7">7 days</option>
                <option value="14">14 days</option>
                <option value="30">30 days</option>
                <option value="60">60 days</option>
                <option value="90">90 days</option>
                <option value="365">1 year</option>
            </select>
        </div>
        
        <button id="generate-plan-btn" class="btn btn-primary btn-block mt-3">
            <i class="fas fa-dove"></i> Generate Plan
        </button>
    `;
    
    showModal(modalContent);
    
    $('#plan-type').addEventListener('change', (e) => {
        $('#custom-plan-group').style.display = e.target.value === 'custom' ? 'block' : 'none';
    });
    
    $('#generate-plan-btn').addEventListener('click', async () => {
        const planType = $('#plan-type').value;
        const duration = parseInt($('#plan-duration').value);
        const customDescription = $('#custom-plan-description')?.value;

        const btn = $('#generate-plan-btn');
        btn.disabled = true;
        btn.classList.add('btn-loading');
        btn.innerHTML = `<span class="btn-spinner"></span> Generating…`;

        try {
            const plan = await generatePlanWithAI(planType, duration, customDescription, (done, total) => {
                if (btn) btn.innerHTML = `<span class="btn-spinner"></span> Generating ${done}/${total} days…`;
            });
            
            AppState.currentPlan = plan;
            AppState.plannerData.push(plan);
            
            if (AppState.currentUser) {
                const uid = AppState.currentUser.uid;
                await database.ref(`users/${uid}/planner`).set(AppState.plannerData);
            }
            
            closeModal();
            showToast('Plan created successfully!', 'success');
            renderPlannerPage();
        } catch (error) {
            showToast('Failed to generate plan', 'error');
            console.error(error);
            btn.disabled = false;
            btn.classList.remove('btn-loading');
            btn.innerHTML = `<i class="fas fa-dove"></i> Generate Plan`;
        }
    });
}

async function generatePlanWithAI(planType, duration, customDescription, onProgress) {
    const planLabel = planType.replace(/_/g, ' ');
    const days = [];
    const startDate = new Date();
    const batchSize = 30;

    const fallbackTopics = ['Faith', 'Hope', 'Love', 'Prayer', 'Forgiveness', 'Purpose', 'Wisdom', 'Peace', 'Joy', 'Patience'];
    const fallbackPassages = ['Matthew 5', 'Psalm 23', 'Romans 8', 'Proverbs 3', 'John 3', 'Philippians 4', 'Isaiah 40', 'Jeremiah 29', 'James 1', '1 Corinthians 13'];

    while (days.length < duration) {
        const remaining = duration - days.length;
        const count = Math.min(batchSize, remaining);
        const usedTopics = days.slice(-10).map(d => d.topic).filter(Boolean);

        const prompt = `Create ${count} consecutive days of a Bible reading plan for someone focused on: ${planLabel}.${customDescription ? ` Specific focus: ${customDescription}.` : ''}
This is day ${days.length + 1} through ${days.length + count} of a ${duration}-day plan.
${usedTopics.length ? `Avoid repeating these recent topics: ${usedTopics.join(', ')}.` : ''}
Respond with ONLY a JSON array (no markdown, no code fences, no commentary) of exactly ${count} objects, each with these exact fields:
- "passage": a specific Bible reference (e.g. "Romans 8:28-39")
- "topic": a short 1-3 word theme
- "reflection_question": one thoughtful open-ended question about the passage
- "prayer_point": one short prayer focus related to the passage`;

        try {
            const response = await fetch(DEEPSEEK_API_URL, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${DEEPSEEK_API_KEY}`
                },
                body: JSON.stringify({
                    model: 'deepseek-chat',
                    messages: [
                        { role: 'system', content: 'You generate structured Bible reading plans. You always respond with strictly valid JSON only — no markdown formatting, no code fences, no extra text before or after the JSON array.' },
                        { role: 'user', content: prompt }
                    ],
                    temperature: 0.8,
                    max_tokens: Math.min(4000, count * 150)
                })
            });

            if (!response.ok) throw new Error('AI plan request failed');

            const data = await response.json();
            let raw = data.choices[0].message.content.trim();
            raw = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();

            const arrayMatch = raw.match(/\[[\s\S]*\]/);
            const parsed = JSON.parse(arrayMatch ? arrayMatch[0] : raw);

            parsed.slice(0, count).forEach(entry => {
                const date = new Date(startDate);
                date.setDate(date.getDate() + days.length);
                const topic = entry.topic || planLabel;
                days.push({
                    date: localDateKey(date),
                    passage: entry.passage || 'Psalm 23',
                    topic,
                    reflection_question: entry.reflection_question || `What does this passage teach you about ${topic}?`,
                    prayer_point: entry.prayer_point || `Pray for deeper understanding of ${topic}`,
                    completed: false
                });
            });
        } catch (error) {
            console.error('AI plan generation error — filling this batch with a fallback so the plan still completes:', error);
            for (let i = 0; i < count; i++) {
                const date = new Date(startDate);
                date.setDate(date.getDate() + days.length);
                const topic = fallbackTopics[days.length % fallbackTopics.length];
                days.push({
                    date: localDateKey(date),
                    passage: fallbackPassages[days.length % fallbackPassages.length],
                    topic,
                    reflection_question: `What does this passage teach you about ${topic}?`,
                    prayer_point: `Pray for deeper understanding of ${topic}`,
                    completed: false
                });
            }
        }

        if (onProgress) onProgress(days.length, duration);
    }

    return {
        id: generateId(),
        name: `${planLabel.replace(/\b\w/g, l => l.toUpperCase())} Plan`,
        type: planType,
        duration,
        createdAt: Date.now(),
        lastUsedAt: Date.now(),
        days,
        progress: 0,
        streak: 0,
        completed: 0,
        total: duration
    };
}

function togglePlannerDay(index) {
    const plan = AppState.currentPlan;
    if (!plan) return;
    // Entries are addressed by position — two entries can share a date.
    const day = typeof index === 'number' ? plan.days[index] : plan.days.find(d => d.date === index);
    if (!day) return;

    const before = computeStudyStreak().count;
    day.completed = !day.completed;
    recordStudyActivity(day, day.completed);
    markPlanUsed(plan);
    recalcPlanProgress();
    const after = computeStudyStreak();
    syncPlanStreaks(after.count);
    persistPlannerData();
    // The study streak feeds Spirit Life: work it out again (a new level is celebrated wherever I am).
    if (typeof publishFaith === 'function') setTimeout(publishFaith, 600);

    renderPlannerPage();
    if (day.completed && after.count > before && after.count > 1 && typeof STREAK_MILESTONES !== 'undefined' && STREAK_MILESTONES.includes(after.count)) {
        showToast(`🔥 ${after.count}-day study streak! Keep going.`, 'success');
    } else {
        showToast(day.completed ? 'Day completed!' : 'Marked as not done', 'success');
    }
}


/* ============================================
   SPACE — post & discover verses, study plans, notes,
   and Shepherd reflections. Replaces the old TikTok-style
   "Reels" feed from before with a calmer, carousel-friendly feed built
   for daily habit-forming engagement (streaks, saves, Amens).
   ============================================ */

/* ---- Content helpers ---- */

// Breaks a long piece of text (e.g. a Shepherd reply) into carousel
// slides of readable length, breaking on sentence boundaries so no
// sentence is ever cut mid-word.
function splitTextIntoSlides(text, label) {
    const clean = (text || '').trim();
    if (!clean) return [{ kind: 'text', label, text: '' }];

    const MAX_CHARS = 260;
    if (clean.length <= MAX_CHARS) return [{ kind: 'text', label, text: clean }];

    const sentences = clean.match(/[^.!?]+[.!?]+(\s+|$)|[^.!?]+$/g) || [clean];
    const slides = [];
    let current = '';

    sentences.forEach(sentence => {
        if ((current + sentence).length > MAX_CHARS && current) {
            slides.push(current.trim());
            current = sentence;
        } else {
            current += sentence;
        }
    });
    if (current.trim()) slides.push(current.trim());

    return slides.map((s, i) => ({ kind: 'text', label: slides.length > 1 ? `${label} (${i + 1}/${slides.length})` : label, text: s }));
}

function buildSpacePostObject(fields) {
    return {
        id: generateId(),
        authorId: AppState.currentUser.uid,
        authorName: AppState.userProfile?.username || 'Anonymous',
        timestamp: Date.now(),
        type: fields.type,
        slides: fields.slides || [],
        sourceBook: fields.sourceBook || null,
        sourceChapter: fields.sourceChapter || null,
        videoUrl: fields.videoUrl || null,
        planName: fields.planName || null,
        // The plan's readings travel with the post — without them nobody else can open or adopt it.
        planData: fields.planData || null,
        planShareId: fields.planShareId || null,
        tags: fields.tags || [],
        amens: {},
        saves: {},
        comments: {}
    };
}

/* ---- Daily posting streak (Snapchat-style, but with yourself/community) ----
   Posting to Space on consecutive calendar days builds a personal streak —
   a light, fun nudge to keep coming back, shown right at the top of the
   feed with a flame counter. */
async function loadSpaceStreak() {
    if (!AppState.currentUser) { AppState.spaceStreak = { count: 0, lastPostDate: null }; return; }
    try {
        const snapshot = await database.ref(`users/${AppState.currentUser.uid}/spaceStreak`).once('value');
        AppState.spaceStreak = snapshot.val() || { count: 0, lastPostDate: null };
    } catch (error) {
        AppState.spaceStreak = { count: 0, lastPostDate: null };
    }
}

async function bumpSpaceStreak() {
    if (!AppState.currentUser) return;
    const today = getTodayDateString();
    const yesterday = getYesterdayDateString();
    const streak = AppState.spaceStreak || { count: 0, lastPostDate: null };

    if (streak.lastPostDate === today) return; // already posted today

    streak.count = streak.lastPostDate === yesterday ? (streak.count || 0) + 1 : 1;
    streak.lastPostDate = today;
    AppState.spaceStreak = streak;

    try {
        await database.ref(`users/${AppState.currentUser.uid}/spaceStreak`).set(streak); // kept for older app versions
    } catch (error) { /* non-critical */ }

    // Posting now counts toward the one GraceGuide streak (1.9.6); it shows its own milestones.
    if (typeof recordFaithAction === 'function') recordFaithAction('post');
}

/* The separate Space posting banner went away in 1.9.6: posting keeps the one GraceGuide streak going. */
function renderSpaceStreakBanner() {
    return '';
}
function oldSpaceStreakBanner() {
    if (!AppState.currentUser) return '';
    const streak = AppState.spaceStreak || { count: 0, lastPostDate: null };
    const postedToday = streak.lastPostDate === getTodayDateString();

    return `
        <div class="space-streak-banner ${postedToday ? 'done' : ''}">
            <div class="space-streak-flame"><i class="fas fa-fire"></i></div>
            <div style="flex:1;">
                <div style="font-weight:700;">${streak.count > 0 ? `${streak.count}-day streak` : 'Start your streak'}</div>
                <div style="font-size:12px; color: var(--text-slate);">${postedToday ? "Nice — you've posted today!" : 'Post a verse, note, or reflection to keep it going.'}</div>
            </div>
            ${!postedToday ? `<button class="btn btn-primary btn-sm" onclick="showCreateSpacePostModal()">Post</button>` : ''}
        </div>
    `;
}

/* ---- Page render ---- */
async function renderSpacePage() {
    // Fresh visit starts unfiltered — filters/search are a within-session
    // convenience, not something that should surprise the user by
    // silently persisting from a previous visit.
    AppState.spaceFilterType = 'all';
    AppState.spaceSearchQuery = '';

    DOM.pageContainer.innerHTML = `
        <div class="space-container" style="max-width: 640px; margin: 0 auto; padding: 12px;">
            <div id="space-streak-slot">${renderSpaceStreakBanner()}</div>

            <div class="space-mode-toggle" id="space-mode-toggle" role="tablist" aria-label="How Space is arranged">
                <button class="space-mode-btn${getSpaceMode() === 'latest' ? ' active' : ''}" data-mode="latest" role="tab"><i class="fas fa-clock"></i> Latest</button>
                <button class="space-mode-btn${getSpaceMode() === 'foryou' ? ' active' : ''}" data-mode="foryou" role="tab"><i class="fas fa-wand-magic-sparkles"></i> For you</button>
            </div>

            <div class="space-search-bar">
                <i class="fas fa-magnifying-glass"></i>
                <input type="text" id="space-search-input" placeholder="Search Space...">
            </div>
            <div class="space-filter-pills" id="space-filter-pills">
                <button class="space-filter-pill active" data-type="all">All</button>
                <button class="space-filter-pill" data-type="text">Reflections</button>
                <button class="space-filter-pill" data-type="note">Notes</button>
                <button class="space-filter-pill" data-type="plan">Study Plans</button>
                <button class="space-filter-pill" data-type="video">Videos</button>
            </div>

            <div id="space-feed" class="space-feed">
                <div class="skeleton" style="height: 220px; border-radius: 16px; margin-bottom: 14px;"></div>
                <div class="skeleton" style="height: 220px; border-radius: 16px;"></div>
            </div>
        </div>
    `;

    $('#space-search-input').addEventListener('input', (e) => {
        AppState.spaceSearchQuery = e.target.value;
        applySpaceFilters();
    });

    $$('#space-mode-toggle .space-mode-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            if (btn.classList.contains('active')) return;
            setSpaceMode(btn.dataset.mode);
            $$('#space-mode-toggle .space-mode-btn').forEach(b => b.classList.toggle('active', b === btn));
            // Re-arranged from the posts already loaded — no new download.
            if (AppState.spacePostsLoaded) {
                AppState.spacePosts = arrangeSpacePosts(AppState.spacePostsLoaded);
                applySpaceFilters();
                initSpaceCarouselObservers();
                const feed = $('#space-feed');
                if (feed) feed.scrollIntoView({ block: 'nearest' });
            }
        });
    });

    $$('#space-filter-pills .space-filter-pill').forEach((pill) => {
        pill.addEventListener('click', () => {
            $$('#space-filter-pills .space-filter-pill').forEach(p => p.classList.remove('active'));
            pill.classList.add('active');
            AppState.spaceFilterType = pill.dataset.type;
            applySpaceFilters();
        });
    });

    // loadSpaceStreak() and loadSpacePosts() hit independent DB paths —
    // running them in parallel instead of one-after-another was adding a
    // full extra network round trip to every Space page load.
    const streakPromise = loadSpaceStreak().catch((error) => {
        console.error('Error loading space streak:', error);
    });
    const postsPromise = loadSpacePosts();

    await streakPromise;
    if (AppState.currentRoute !== 'space') return;
    const streakSlot = $('#space-streak-slot');
    if (streakSlot) streakSlot.innerHTML = renderSpaceStreakBanner();

    await postsPromise;
}

/* ---- How Space is arranged: "Latest" (newest first, the default) or "For you" ---- */
const SPACE_MODE_KEY = 'graceguide_space_mode';
/** The arrangement last chosen on this device ('latest' until someone picks "For you"). */
function getSpaceMode() {
    try { return localStorage.getItem(SPACE_MODE_KEY) === 'foryou' ? 'foryou' : 'latest'; } catch (e) { return 'latest'; }
}
function setSpaceMode(mode) {
    try { localStorage.setItem(SPACE_MODE_KEY, mode === 'foryou' ? 'foryou' : 'latest'); } catch (e) { /* private mode */ }
}
/**
 * Posts in the order the current mode asks for.
 *   Latest:  newest first.
 *   For you: scored against the reader's interests (topics, books, how much a post is being
 *            talked about), while the three newest still appear near the top so it never
 *            feels stale.
 */
function arrangeSpacePosts(posts) {
    const newestFirst = [...posts].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    if (getSpaceMode() !== 'foryou') return newestFirst;
    const ranked = posts.map(post => ({
        post,
        score: scoreForInterest(post.tags, post.sourceBook, post.timestamp, Object.keys(post.amens || {}).length + Object.keys(post.comments || {}).length)
    })).sort((a, b) => b.score - a.score).map(s => s.post);
    newestFirst.slice(0, 3).map(p => p.id).forEach(id => {
        const idx = ranked.findIndex(p => p.id === id);
        if (idx > 5) {
            const [item] = ranked.splice(idx, 1);
            ranked.splice(Math.min(2, ranked.length), 0, item);
        }
    });
    return ranked;
}

/** Text used to match a post against the Space search bar. */
function getSpacePostSearchableText(post) {
    return [
        post.content, post.text, post.caption, post.title, post.reference,
        post.sourceBook, (post.slides || []).map(s => s.text || s.content).join(' '),
        (post.tags || []).join(' ')
    ].filter(Boolean).join(' ').toLowerCase();
}

/** Re-renders #space-feed from the already-fetched AppState.spacePosts,
    applying the current type filter + search query — no network round
    trip, so filtering/searching feels instant. */
function applySpaceFilters() {
    const container = $('#space-feed');
    if (!container) return;

    const type = AppState.spaceFilterType || 'all';
    const query = (AppState.spaceSearchQuery || '').trim().toLowerCase();

    let list = AppState.spacePosts || [];
    if (type !== 'all') list = list.filter(p => (p.type || 'text') === type);
    if (query) list = list.filter(p => getSpacePostSearchableText(p).includes(query));

    if (list.length === 0) {
        container.innerHTML = `
            <div class="text-center" style="padding: 60px 20px;">
                <i class="fas fa-magnifying-glass" style="font-size: 36px; opacity: 0.3; margin-bottom: 12px;"></i>
                <p class="text-muted">No posts match${query ? ` "${escapeHtml(AppState.spaceSearchQuery.trim())}"` : ''}${type !== 'all' ? ' in this category' : ''}.</p>
            </div>
        `;
        return;
    }

    container.innerHTML = list.map(post => {
        try {
            return renderSpaceCard(post);
        } catch (cardError) {
            console.error('Skipping a Space post that failed to render:', post?.id, cardError);
            return '';
        }
    }).join('');
    hydrateUserNames(container);
}

async function loadSpacePosts() {
    const container = $('#space-feed');
    if (!container) return;

    let posts;
    try {
        // Primary path: ordered + limited query (needs a `timestamp` index —
        // see database.rules.json; without it this silently falls back to
        // the much slower full-table read below on every single load).
        const snapshot = await database.ref('spacePosts').orderByChild('timestamp').limitToLast(60).once('value');
        posts = Object.values(snapshot.val() || {});
    } catch (error) {
        console.error('Ordered Space query failed, falling back to a plain read:', error);
        try {
            // Fallback: some Firebase projects reject an unindexed orderByChild
            // query for authenticated reads even though the same query is
            // permitted for anonymous ones. A plain read has no such
            // constraint — just sort/trim on the client instead.
            const snapshot = await database.ref('spacePosts').once('value');
            const all = Object.values(snapshot.val() || {});
            posts = all.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)).slice(0, 60);
        } catch (fallbackError) {
            console.error('Error loading Space posts:', fallbackError);
            container.innerHTML = `
                <div class="text-center" style="padding: 40px 20px;">
                    <p class="text-muted" style="margin-bottom:12px;">Couldn't load Space right now.</p>
                    <button class="btn btn-outline btn-sm" onclick="loadSpacePosts()"><i class="fas fa-rotate-right"></i> Retry</button>
                </div>
            `;
            return;
        }
    }

    try {
        if (AppState.currentRoute !== 'space') return; // navigated away while this was loading

        if (posts.length === 0) {
            container.innerHTML = `
                <div class="text-center" style="padding: 60px 20px;">
                    <i class="fas fa-compass" style="font-size: 44px; opacity: 0.3; margin-bottom: 16px;"></i>
                    <h3 style="margin-bottom: 8px;">Space is quiet right now</h3>
                    <p class="text-muted" style="margin-bottom:16px;">Be the first to share a verse, note, or reflection.</p>
                    <button class="btn btn-primary" onclick="showCreateSpacePostModal()"><i class="fas fa-plus"></i> Create a Post</button>
                </div>
            `;
            return;
        }

        // Arranged the way the reader last chose: newest first ("Latest", the default) or by
        // their interests ("For you") — see arrangeSpacePosts().
        AppState.spacePostsLoaded = posts;
        AppState.spacePosts = arrangeSpacePosts(posts);
        applySpaceFilters();
        initSpaceCarouselObservers();
    } catch (error) {
        console.error('Error rendering Space posts:', error);
        container.innerHTML = `
            <div class="text-center" style="padding: 40px 20px;">
                <p class="text-muted" style="margin-bottom:12px;">Couldn't load Space right now.</p>
                <button class="btn btn-outline btn-sm" onclick="loadSpacePosts()"><i class="fas fa-rotate-right"></i> Retry</button>
            </div>
        `;
    }
}

function renderSpaceSlides(post) {
    const slides = post.slides && post.slides.length > 0 ? post.slides : [{ kind: 'text', text: '' }];

    return `
        <div class="space-carousel" id="carousel-${post.id}">
            <div class="space-carousel-track">
                ${slides.map(slide => `
                    <div class="space-slide">
                        ${slide.kind === 'verse' ? `
                            <i class="fas fa-book-bible space-slide-icon"></i>
                            <p class="space-slide-text">"${escapeHtml(slide.text || '')}"</p>
                            <p class="space-slide-ref">${escapeHtml(slide.book || '')} ${slide.chapter || ''}:${slide.verse || ''} • ${escapeHtml(slide.version || AppState.bibleVersion || 'KJV')}</p>
                        ` : `
                            ${slide.label ? `<div class="space-slide-label">${escapeHtml(slide.label)}</div>` : ''}
                            <p class="space-slide-text">${escapeHtml(slide.text || '')}</p>
                        `}
                    </div>
                `).join('')}
            </div>
        </div>
        ${slides.length > 1 ? `
            <div class="space-carousel-dots" id="dots-${post.id}">
                ${slides.map((_, i) => `<span class="space-dot ${i === 0 ? 'active' : ''}" onclick="scrollSpaceCarousel('${post.id}', ${i})"></span>`).join('')}
            </div>
        ` : ''}
    `;
}

function renderSpaceCard(post) {
    const uid = AppState.currentUser?.uid;
    // The stored authorName is only a fallback — the name shown always
    // comes from the author's current profile (see hydrateUserNames()).
    const authorId = escapeHtml(post.authorId || '');

    const typeIcon = {
        verses: 'fa-book-bible',
        note: 'fa-sticky-note',
        plan: 'fa-calendar-check',
        shepherd: 'fa-dove',
        video: 'fa-video',
        text: 'fa-quote-left'
    }[post.type] || 'fa-quote-left';

    let mediaHTML;
    if (post.type === 'video' && post.videoUrl) {
        mediaHTML = `<div class="space-video-wrap">${renderEmbed(post.videoUrl)}</div>`;
    } else {
        mediaHTML = renderSpaceSlides(post);
    }

    const readChapterBtn = post.sourceBook ? `
        <button class="space-chapter-btn" onclick="openBibleChapter('${post.sourceBook.replace(/'/g, "\\'")}', ${post.sourceChapter})">
            <i class="fas fa-book-bible"></i> Read Full Chapter
        </button>
    ` : (post.type === 'plan' ? (
        post.authorId === uid ? `
        <button class="space-chapter-btn" onclick="navigateTo('planner')">
            <i class="fas fa-calendar-check"></i> View Study Plan
        </button>
    ` : `
        <button class="space-chapter-btn" onclick="previewSpacePlan('${post.id}')">
            <i class="fas fa-calendar-check"></i> View &amp; Adopt Plan
        </button>
    `
    ) : '');
    // Wherever this card is drawn (feed, a shared-post page, someone's posts) the plan it
    // carries must be reachable from the button above — not only when the post is in the feed list.
    if (post.type === 'plan') SpacePlanPosts.set(post.id, post);

    return `
        <div class="space-card" id="space-${post.id}">
            <div class="space-card-header" onclick="viewUserProfile('${authorId}')">
                <div class="post-avatar space-author-avatar">${userInitialHTML(post.authorId, post.authorName)}</div>
                <div style="flex:1;">
                    <div class="space-author-name">${userNameHTML(post.authorId, post.authorName)}</div>
                    <div class="space-author-time">${formatDate(post.timestamp)}</div>
                </div>
                <i class="fas ${typeIcon}" style="color: var(--text-slate); opacity:0.6;"></i>
            </div>

            ${mediaHTML}
            ${readChapterBtn}

            <div class="space-actions">${spaceActionsHTML(post)}</div>
        </div>
    `;
}

/** The Amen / Comment / Save / Share row of a Space card (redrawn on its own when one is tapped). */
function spaceActionsHTML(post) {
    const uid = AppState.currentUser?.uid;
    const isAmen = uid && post.amens && post.amens[uid];
    const isSaved = uid && post.saves && post.saves[uid];
    const amenCount = post.amens ? Object.keys(post.amens).length : 0;
    const commentCount = post.comments ? Object.keys(post.comments).length : 0;
    return `
                <button class="space-action-btn ${isAmen ? 'active' : ''}" onclick="toggleSpaceAmen('${post.id}')" aria-label="Amen">
                    <i class="fas fa-hands-praying"></i> <span>Amen${amenCount > 0 ? ` · ${amenCount}` : ''}</span>
                </button>
                <button class="space-action-btn" onclick="showSpacePostComments('${post.id}')" aria-label="Comments">
                    <i class="fas fa-comment"></i> <span>${commentCount > 0 ? commentCount : 'Comment'}</span>
                </button>
                <button class="space-action-btn ${isSaved ? 'active' : ''}" onclick="toggleSpaceSave('${post.id}')" aria-label="Save">
                    <i class="fas fa-bookmark"></i> <span>${isSaved ? 'Saved' : 'Save'}</span>
                </button>
                <button class="space-action-btn" onclick="shareSpacePost('${post.id}')" aria-label="Share">
                    <i class="fas fa-share"></i>
                </button>
                ${post.authorId === uid ? `
                    <button class="space-action-btn" onclick="deleteSpacePost('${post.id}')" aria-label="Delete">
                        <i class="fas fa-trash"></i>
                    </button>
                ` : ''}
    `;
}

function scrollSpaceCarousel(postId, index) {
    const track = document.querySelector(`#carousel-${postId} .space-carousel-track`);
    const dotsWrap = document.getElementById(`dots-${postId}`);
    if (!track) return;

    const slideWidth = track.querySelector('.space-slide')?.offsetWidth || track.offsetWidth;
    track.scrollTo({ left: slideWidth * index, behavior: 'smooth' });

    if (dotsWrap) {
        $$('.space-dot', dotsWrap).forEach((dot, i) => dot.classList.toggle('active', i === index));
    }
}

/** #/space/post/POST_ID — a dedicated page for viewing a single shared
    Space post (explicitly sanctioned by the Phase 3 spec, since there's
    no existing single-post view to reuse — Space is normally browsed as
    a feed). spacePosts is already publicly readable (database.rules.json
    — same as the main Space feed), so this works for guests too.

    Reuses renderSpaceCard() as-is rather than building a second card
    template: the post is merged into AppState.spacePosts (if not
    already loaded there) so the card's existing Amen/Comment/Save/
    Share/Delete buttons keep working exactly as they do in the feed —
    they all look the post up via AppState.spacePosts.find(), same as
    always. */
async function renderSharedSpacePostPage() {
    const postId = AppState.sharedSpacePostId;
    if (!postId) { navigateTo('space', { replace: true }); return; }

    DOM.pageContainer.innerHTML = `
        <div class="shared-post-container">
            <div class="skeleton" style="height: 320px; border-radius: 16px;"></div>
        </div>
    `;

    let post = (AppState.spacePosts || []).find(p => p.id === postId) || null;
    if (!post) {
        try {
            const snap = await database.ref(`spacePosts/${postId}`).once('value');
            if (snap.exists()) {
                post = { id: postId, ...snap.val() };
                if (!AppState.spacePosts) AppState.spacePosts = [];
                AppState.spacePosts.push(post);
            }
        } catch (error) {
            console.error('Error loading shared post:', error);
        }
    }

    if (AppState.currentRoute !== 'shared-space-post' || AppState.sharedSpacePostId !== postId) return;

    if (!post) {
        DOM.pageContainer.innerHTML = renderDeepLinkNotFound({
            icon: 'fa-layer-group',
            title: "This post isn't available",
            message: 'It may have been removed, or the link might be incorrect.',
            ctaRoute: 'space',
            ctaLabel: 'Browse Space'
        });
        return;
    }

    DOM.pageContainer.innerHTML = `
        <div class="shared-post-container">
            ${renderSpaceCard(post)}
            <div class="shared-content-cta">
                <p>Join GraceGuide to read the Word, share your own reflections, and connect with Brethren.</p>
                <button class="btn btn-primary btn-block" onclick="navigateTo('space', { replace: true })">
                    <i class="fas fa-layer-group"></i> Explore Space
                </button>
            </div>
        </div>
    `;
    initSpaceCarouselObservers();
    hydrateUserNames(DOM.pageContainer);
}

function initSpaceCarouselObservers() {
    $$('.space-carousel-track').forEach(track => {
        track.addEventListener('scroll', () => {
            clearTimeout(track._scrollTimer);
            track._scrollTimer = setTimeout(() => {
                const slideWidth = track.querySelector('.space-slide')?.offsetWidth || 1;
                const index = Math.round(track.scrollLeft / slideWidth);
                const carousel = track.closest('.space-carousel');
                const dotsWrap = document.getElementById(`dots-${carousel.id.replace('carousel-', '')}`);
                if (dotsWrap) {
                    $$('.space-dot', dotsWrap).forEach((dot, i) => dot.classList.toggle('active', i === index));
                }
            }, 100);
        }, { passive: true });
    });
}

/**
 * A post was reacted to, saved or commented on: only its row of buttons is redrawn. The rest of
 * the card — above all a video that is playing — is left exactly as it is. (Redrawing the whole
 * card used to reload the video and send it back to the start.)
 */
function updateSpaceCardDOM(postId) {
    const post = AppState.spacePosts.find(p => p.id === postId);
    const el = document.getElementById(`space-${postId}`);
    if (!post || !el) return;
    const actions = el.querySelector('.space-actions');
    if (actions) { actions.innerHTML = spaceActionsHTML(post); return; }
    el.outerHTML = renderSpaceCard(post);
    initSpaceCarouselObservers();
    hydrateUserNames(document.getElementById(`space-${postId}`));
}

/* ---- Creating a post ---- */
function showCreateSpacePostModal(prefill) {
    prefill = prefill || {};

    if (prefill.verses) {
        submitCreateSpacePost({
            type: 'verses',
            slides: prefill.verses.map(v => ({ kind: 'verse', book: v.book, chapter: v.chapter, verse: v.verse, text: v.text, version: v.version })),
            sourceBook: prefill.sourceBook,
            sourceChapter: prefill.sourceChapter,
            tags: extractTags(prefill.verses.map(v => v.text).join(' '))
        });
        return;
    }

    const modalContent = `
        <h3 style="margin-bottom: 4px;">Post to Space</h3>
        <p class="text-muted" style="font-size:12px; margin-bottom:14px;">Share something devotional with the community — and keep your streak going.</p>
        <div style="display:grid; gap:8px; margin-bottom: 14px;" id="space-post-type-picker">
            <button class="btn btn-outline btn-block" onclick="showSpacePostComposer('text')"><i class="fas fa-quote-left"></i> Testimony / Thought</button>
            <button class="btn btn-outline btn-block" onclick="showSpacePostComposer('note')"><i class="fas fa-sticky-note"></i> Share a Note</button>
            <button class="btn btn-outline btn-block" onclick="showSpacePostComposer('plan')"><i class="fas fa-calendar-check"></i> Share a Study Plan</button>
            <button class="btn btn-outline btn-block" onclick="showSpacePostComposer('video')"><i class="fas fa-video"></i> Video Link</button>
        </div>
        <div id="space-post-composer"></div>
    `;
    showModal(modalContent);
}

const SPACE_POST_TYPE_LABELS = {
    text: 'Testimony / Thought',
    note: 'Share a Note',
    plan: 'Share a Study Plan',
    video: 'Video Link'
};

/**
 * Shows the composer for a chosen post type as its own standalone view —
 * the type picker is hidden while composing so the textbox/list has the
 * full modal to itself, with a Back link to return to the picker.
 */
function showSpacePostComposer(kind) {
    const picker = $('#space-post-type-picker');
    const slot = $('#space-post-composer');
    if (!slot) return;

    if (picker) picker.style.display = 'none';

    const backBtn = `
        <button class="btn btn-sm" style="background:none; border:none; padding:0; margin-bottom:14px; color:var(--text-slate); display:inline-flex; align-items:center; gap:6px; cursor:pointer;" onclick="backToSpacePostTypePicker()">
            <i class="fas fa-arrow-left"></i> Back
        </button>
    `;
    const heading = `<h4 style="margin-bottom:12px;">${SPACE_POST_TYPE_LABELS[kind] || ''}</h4>`;

    if (kind === 'text') {
        slot.innerHTML = `
            ${backBtn}
            ${heading}
            <div class="form-group">
                <textarea id="space-text-input" class="form-textarea" rows="7" placeholder="Share a testimony, thought, or encouragement..."></textarea>
            </div>
            <button class="btn btn-primary btn-block" onclick="submitTextSpacePost()">Post</button>
        `;
        setTimeout(() => $('#space-text-input')?.focus(), 50);
    } else if (kind === 'video') {
        slot.innerHTML = `
            ${backBtn}
            ${heading}
            <div class="form-group">
                <input type="url" id="space-video-input" class="form-input" placeholder="https://youtube.com/... or https://x.com/...">
            </div>
            <button class="btn btn-primary btn-block" onclick="submitVideoSpacePost()">Post</button>
        `;
        setTimeout(() => $('#space-video-input')?.focus(), 50);
    } else if (kind === 'note') {
        if (AppState.notes.length === 0) {
            slot.innerHTML = `${backBtn}${heading}<p class="text-muted text-center">You have no notes yet — add one from the Bible reader.</p>`;
            return;
        }
        slot.innerHTML = `
            ${backBtn}
            ${heading}
            <div style="display:grid; gap:8px; max-height:50vh; overflow-y:auto;">
                ${AppState.notes.map((note, i) => `
                    <button class="btn btn-outline btn-block" style="text-align:left;" onclick="submitNoteSpacePost(${i})">
                        <div style="font-weight:600;">${escapeHtml(note.reference || 'Note')}</div>
                        <div style="font-size:12px; color:var(--text-slate); white-space:normal;">${escapeHtml((note.text || '').slice(0, 70))}${(note.text || '').length > 70 ? '…' : ''}</div>
                    </button>
                `).join('')}
            </div>
        `;
    } else if (kind === 'plan') {
        if (AppState.plannerData.length === 0) {
            slot.innerHTML = `${backBtn}${heading}<p class="text-muted text-center">You have no study plans yet.</p>`;
            return;
        }
        slot.innerHTML = `
            ${backBtn}
            ${heading}
            <div style="display:grid; gap:8px; max-height:50vh; overflow-y:auto;">
                ${AppState.plannerData.map((plan, i) => `
                    <button class="btn btn-outline btn-block" onclick="submitPlanSpacePost(${i})">${escapeHtml(plan.name || plan.title || plan.planType || 'Study Plan')}</button>
                `).join('')}
            </div>
        `;
    }
}

function backToSpacePostTypePicker() {
    const picker = $('#space-post-type-picker');
    const slot = $('#space-post-composer');
    if (picker) picker.style.display = '';
    if (slot) slot.innerHTML = '';
}

async function submitCreateSpacePost(fields) {
    if (!requireAuth('Sign in to post.')) return;

    const post = buildSpacePostObject(fields);

    try {
        await database.ref(`spacePosts/${post.id}`).set(post);

        // Personalization + streak — creating content is a strong signal.
        (post.tags || []).forEach(tag => recordInterestSignal('tag', tag, 2.5));
        if (post.sourceBook) recordInterestSignal('book', post.sourceBook, 2);
        await bumpSpaceStreak();

        closeModal();
        showToast('Posted to Space!', 'success');
        navigateTo('space');
    } catch (error) {
        showToast('Failed to post', 'error');
        console.error(error);
    }
}

async function submitTextSpacePost() {
    const text = $('#space-text-input')?.value.trim();
    if (!text) { showToast('Please write something first', 'warning'); return; }

    const moderationResult = await moderateContent(text);
    if (moderationResult.flagged && moderationResult.action === 'hide') {
        showToast('Your post was flagged by moderation', 'error');
        return;
    }

    submitCreateSpacePost({ type: 'text', slides: splitTextIntoSlides(text, ''), tags: extractTags(text) });
}

function submitVideoSpacePost() {
    const url = $('#space-video-input')?.value.trim();
    if (!url) { showToast('Please paste a video link', 'warning'); return; }
    // Only videos that can play inside GraceGuide may be posted.
    if (!videoEmbedInfo(url)) { showToast(videoLinkProblem(url), 'warning'); return; }
    submitCreateSpacePost({ type: 'video', videoUrl: url, slides: [] });
}

function submitNoteSpacePost(index) {
    const note = AppState.notes[index];
    if (!note) return;
    submitCreateSpacePost({
        type: 'note',
        slides: [{ kind: 'text', label: note.reference || 'Note', text: note.text || '' }],
        sourceBook: note.book,
        sourceChapter: note.chapter,
        tags: extractTags(note.text)
    });
}

function submitPlanSpacePost(index) {
    const plan = AppState.plannerData[index];
    if (!plan) return;
    const name = plan.name || plan.title || plan.planType || 'Study Plan';
    submitCreateSpacePost({
        type: 'plan',
        slides: [{ kind: 'text', label: 'Study Plan', text: name }],
        planName: name,
        // Full day-by-day content so other users can add this plan to
        // their own Study Planner straight from Space, not just view the name.
        planData: {
            name,
            days: planDaysForSharing(plan)
        },
        // Also kept as a public share, so the plan can still be opened if the post's own copy is ever missing.
        planShareId: typeof savePlanShareSnapshot === 'function' ? savePlanShareSnapshot(plan) : null,
        tags: extractTags(name)
    });
}

/**
 * Lets any signed-in user copy a study plan they see on Space into their
 * own Study Planner. Resets completion/progress so it starts fresh for them.
 */
async function addSpacePlanToMyPlanner(postId) {
    const plan = await loadSpacePlan(postId);
    if (!plan) { showToast("This study plan doesn't have day-by-day content to copy.", 'warning'); return; }
    return adoptSharedPlan(plan.name, plan.days, `space_${postId}`);
}

/** Plan posts seen on screen, by post id (the feed list is not the only place a post is shown). */
const SpacePlanPosts = new Map();

/**
 * The plan behind a Space post: { name, days, authorId, authorName }, or null if none can be
 * found. Posts carry the plan's days; older posts that do not are matched to the author's
 * public plan share of the same name, so they can still be opened.
 */
async function loadSpacePlan(postId) {
    const post = SpacePlanPosts.get(postId) || AppState.spacePosts.find(p => p.id === postId);
    if (!post) return null;
    const name = post.planData?.name || post.planName || 'Study Plan';
    let days = normalizeSharedPlanDays(post.planData?.days);
    if (days.length === 0) {
        try {
            const direct = post.planShareId ? (await database.ref(`plannerShares/${post.planShareId}`).once('value')).val() : null;
            let share = direct;
            if (!share || normalizeSharedPlanDays(share.days).length === 0) {
                const all = (await database.ref('plannerShares').once('value')).val() || {};
                share = Object.values(all).find(s => s && s.ownerId === post.authorId && s.name === name && normalizeSharedPlanDays(s.days).length > 0) || null;
            }
            if (share) days = normalizeSharedPlanDays(share.days);
        } catch (error) {
            console.error('Error loading shared plan for post:', error);
        }
    }
    return days.length > 0 ? { name, days, authorId: post.authorId, authorName: post.authorName } : null;
}

/* ---- Shared study plans: look through it, then "Adopt Plan" ----
   A plan shared in a chat, the Forum, Space or by link can be opened by
   anyone it was shared with: they see every day of it and can copy it into
   their own Study Planner. Only the reading content travels (passage, topic,
   reflection, prayer) — never the owner's dates ticked off or progress. */

/** The day-by-day content of a plan in its shareable form. `offset` is the
    number of days after the plan's first day, so the pacing survives. */
function planDaysForSharing(plan) {
    return normalizeSharedPlanDays(plan?.days).map(d => {
        const out = { passage: d.passage, topic: d.topic, offset: d.offset };
        if (d.reflection_question) out.reflection_question = d.reflection_question;
        if (d.prayer_point) out.prayer_point = d.prayer_point;
        return out;
    });
}

/** Accepts days as stored in a plan, a Space post or a share snapshot. */
function normalizeSharedPlanDays(days) {
    const list = toCleanArray(days).filter(d => d && d.passage).slice(0, 400);
    const dayNumber = (key) => {
        const t = typeof key === 'string' ? Date.parse(key + 'T00:00:00Z') : NaN;
        return isNaN(t) ? null : Math.round(t / 86400000);
    };
    const first = list.map(d => dayNumber(d.date)).find(n => n !== null);
    let last = -1;
    return list.map((d, i) => {
        let offset = Number.isInteger(d.offset) ? d.offset : null;
        if (offset === null && first != null && dayNumber(d.date) !== null) offset = dayNumber(d.date) - first;
        if (offset === null || offset < 0 || offset > 3650) offset = Math.max(i, last + 1);
        last = Math.max(last, offset);
        return {
            passage: String(d.passage).slice(0, 200),
            topic: String(d.topic || 'Study').slice(0, 300),
            offset,
            reflection_question: d.reflection_question ? String(d.reflection_question).slice(0, 600) : '',
            prayer_point: d.prayer_point ? String(d.prayer_point).slice(0, 600) : ''
        };
    });
}

/** The read-only list of a shared plan's days (tap a passage to read it). */
function sharedPlanDaysHTML(days) {
    return normalizeSharedPlanDays(days).map((d, i) => `
        <div class="planner-day" style="cursor: pointer;" onclick="openPassageReference('${escapeHtml(d.passage).replace(/'/g, "\\'")}')">
            <div class="planner-day-checkbox" style="font-size: 12px; font-weight: 700; color: var(--text-slate);">${i + 1}</div>
            <div style="flex: 1; min-width: 0;">
                <div style="font-weight: 600;">${escapeHtml(d.passage)}</div>
                <div style="font-size: 12px; color: var(--text-slate);">${escapeHtml(d.topic)}</div>
                ${d.reflection_question ? `<div style="font-size: 12px; color: var(--text-slate); margin-top: 4px;"><i class="fas fa-lightbulb"></i> ${escapeHtml(d.reflection_question)}</div>` : ''}
            </div>
            <i class="fas fa-book-bible" style="color: var(--text-slate); font-size: 13px;"></i>
        </div>
    `).join('');
}

/** Copies a shared plan into the signed-in user's Study Planner, starting
    today and unticked. `sourceId` identifies where it came from so the same
    plan isn't added twice. */
async function adoptSharedPlan(name, days, sourceId) {
    if (!requireAuth('Sign in to adopt this study plan.', () => adoptSharedPlan(name, days, sourceId))) return;

    const content = normalizeSharedPlanDays(days);
    if (content.length === 0) {
        showToast("This study plan doesn't have day-by-day content to copy.", 'warning');
        return;
    }

    const existing = sourceId ? AppState.plannerData.find(p => p.adoptedFrom === sourceId) : null;
    if (existing) {
        AppState.currentPlan = existing;
        showToast('This plan is already in your Study Planner.', 'info');
        navigateTo('planner');
        return;
    }

    const dateFor = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); return localDateKey(d); };
    const newPlan = {
        id: generateId(),
        name: String(name || 'Study Plan').slice(0, 120),
        days: content.map(d => {
            const day = { date: dateFor(d.offset), passage: d.passage, topic: d.topic, completed: false };
            if (d.reflection_question) day.reflection_question = d.reflection_question;
            if (d.prayer_point) day.prayer_point = d.prayer_point;
            return day;
        }),
        progress: 0,
        streak: 0,
        completed: 0,
        total: content.length,
        createdAt: Date.now(),
        lastUsedAt: Date.now()
    };
    if (sourceId) newPlan.adoptedFrom = sourceId;

    AppState.plannerData.push(newPlan);
    const previousPlan = AppState.currentPlan;
    AppState.currentPlan = newPlan;

    try {
        const uid = AppState.currentUser.uid;
        await database.ref(`users/${uid}/planner`).set(AppState.plannerData);
        if (AppState.sheetOpen) closeSheet();
        showToast('Plan adopted — it’s in your Study Planner!', 'success');
        navigateTo('planner');
    } catch (error) {
        // Not saved: don't leave a plan on screen that will vanish on reload.
        AppState.plannerData = AppState.plannerData.filter(p => p !== newPlan);
        AppState.currentPlan = previousPlan;
        showToast('Failed to add study plan', 'error');
        console.error(error);
    }
}

/** Space: look through a posted plan before adopting it. */
async function previewSpacePlan(postId) {
    showSheet(`<div class="skeleton" style="height: 28px; border-radius: 8px; margin-bottom: 12px;"></div><div class="skeleton" style="height: 160px; border-radius: 12px;"></div>`);
    const plan = await loadSpacePlan(postId);
    if (!AppState.sheetOpen) return; // closed while it was loading
    if (!plan) {
        showSheet(`
            <h3 style="margin-bottom: 8px;">This plan can’t be opened</h3>
            <p class="text-muted">It was shared before study plans could be viewed from Space. Ask the person who posted it to share it again.</p>
        `);
        return;
    }
    const mine = AppState.currentUser && plan.authorId === AppState.currentUser.uid;
    showSheet(`
        <h3 style="margin-bottom: 4px;">${escapeHtml(plan.name)}</h3>
        <p class="text-muted" style="font-size: 13px; margin-bottom: 12px;">Shared by ${escapeHtml(getDisplayName(plan.authorId, plan.authorName || 'a GraceGuide user'))} · ${plan.days.length} day${plan.days.length === 1 ? '' : 's'}</p>
        ${mine ? `
            <button class="btn btn-primary btn-block" style="margin-bottom: 12px;" onclick="closeSheetThen(() => navigateTo('planner'))">
                <i class="fas fa-calendar-check"></i> Open My Study Planner
            </button>` : `
            <button class="btn btn-primary btn-block" style="margin-bottom: 12px;" onclick="addSpacePlanToMyPlanner('${postId}')">
                <i class="fas fa-plus"></i> Adopt Plan
            </button>`}
        <div class="planner-days">${sharedPlanDaysHTML(plan.days)}</div>
    `);
}
/** Chat / Forum: open a plan someone shared in a message. */
function openSharedPlanMessage(shareId, isMine) {
    if (shareId && /^[\w-]+$/.test(shareId)) {
        navigateToHash(`#/planner/${shareId}`);
    } else if (isMine) {
        navigateTo('planner');
    } else {
        // Shared before plans could be opened from a message.
        showToast('Ask them to share this plan again so you can open and adopt it.', 'info');
    }
}

/* ---- Reactions, comments, delete, share ---- */
async function toggleSpaceAmen(postId) {
    if (!requireAuth('Sign in to react.')) return;

    const uid = AppState.currentUser.uid;
    const ref = database.ref(`spacePosts/${postId}/amens/${uid}`);
    const post = AppState.spacePosts.find(p => p.id === postId);

    try {
        const snapshot = await ref.once('value');
        if (snapshot.exists()) {
            await ref.remove();
            if (post?.amens) delete post.amens[uid];
        } else {
            await ref.set(true);
            if (post) { post.amens = post.amens || {}; post.amens[uid] = true; }
            (post?.tags || []).forEach(tag => recordInterestSignal('tag', tag, 1));
            if (post?.sourceBook) recordInterestSignal('book', post.sourceBook, 1);

            // Let the post's author know — but not when they Amen their own post.
            if (post && post.authorId && post.authorId !== uid && typeof addNotification === 'function') {
                const myName = AppState.userProfile?.username || 'Anonymous';
                addNotification(post.authorId, {
                    type: 'space_amen',
                    fromUid: uid,
                    fromName: myName,
                    postId,
                    message: `${myName} said Amen to your Space post`
                });
            }
        }
        updateSpaceCardDOM(postId);
    } catch (error) {
        showToast('Failed to update', 'error');
    }
}

async function toggleSpaceSave(postId) {
    if (!requireAuth('Sign in to save posts.')) return;

    const uid = AppState.currentUser.uid;
    const ref = database.ref(`spacePosts/${postId}/saves/${uid}`);
    const post = AppState.spacePosts.find(p => p.id === postId);

    try {
        const snapshot = await ref.once('value');
        if (snapshot.exists()) {
            await ref.remove();
            if (post?.saves) delete post.saves[uid];
        } else {
            await ref.set(true);
            if (post) { post.saves = post.saves || {}; post.saves[uid] = true; }
            (post?.tags || []).forEach(tag => recordInterestSignal('tag', tag, 2));
            showToast('Saved to your Space bookmarks', 'success');
        }
        updateSpaceCardDOM(postId);
    } catch (error) {
        showToast('Failed to save', 'error');
    }
}

function showSpacePostComments(postId) {
    const post = AppState.spacePosts.find(p => p.id === postId);
    if (!post) return;

    const renderList = (comments) => {
        const list = Object.entries(comments || {}).map(([id, c]) => ({ id, ...c })).sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
        if (list.length === 0) return `<p class="text-center text-muted" style="padding: 20px 0;">No comments yet. Be the first to respond.</p>`;
        return list.map(c => `
            <div class="comment-item">
                <div class="post-avatar comment-avatar" style="cursor:pointer;" onclick="viewUserProfile('${escapeHtml(c.authorId || '')}')">${userInitialHTML(c.authorId, c.authorName)}</div>
                <div class="comment-body">
                    <div class="comment-meta">
                        <span class="comment-author" style="cursor:pointer;" onclick="viewUserProfile('${escapeHtml(c.authorId || '')}')">${userNameHTML(c.authorId, c.authorName)}</span>
                        <span class="comment-time">${formatDate(c.timestamp)}</span>
                    </div>
                    <p>${renderRichMessageText(c.content || '')}</p>
                </div>
            </div>
        `).join('');
    };

    showSheet(`
        <h3 style="margin-bottom: 12px;">Comments</h3>
        <div id="comments-list" style="max-height: 40vh; overflow-y: auto; margin-bottom: 12px;">${renderList(post.comments)}</div>
        <div class="comment-input-row">
            <textarea id="new-comment-input" class="form-input comment-textarea" rows="1" enterkeyhint="enter" placeholder="Write a comment..." onkeydown="handleMessageInputKeydown(event, () => submitSpacePostComment('${postId}'))" oninput="autoGrowTextarea(this)"></textarea>
            <button class="btn btn-primary btn-sm" onclick="submitSpacePostComment('${postId}')" aria-label="Post comment"><i class="fas fa-paper-plane"></i></button>
        </div>
    `);
    hydrateUserNames($('#comments-list'));
    setTimeout(() => $('#new-comment-input')?.focus(), 200);
}

async function submitSpacePostComment(postId) {
    if (!requireAuth('Sign in to comment.')) return;

    const input = $('#new-comment-input');
    const content = input?.value.trim();
    if (!content) return;
    input.value = '';

    const comment = { authorId: AppState.currentUser.uid, authorName: AppState.userProfile?.username || 'Anonymous', content, timestamp: Date.now() };

    try {
        const commentId = generateId();
        await database.ref(`spacePosts/${postId}/comments/${commentId}`).set(comment);

        const post = AppState.spacePosts.find(p => p.id === postId);
        if (post) { post.comments = post.comments || {}; post.comments[commentId] = comment; }

        extractTags(content).forEach(tag => recordInterestSignal('tag', tag, 1.5));

        // Let the post's author know — but not when they comment on their own post.
        if (post && post.authorId && post.authorId !== AppState.currentUser.uid && typeof addNotification === 'function') {
            addNotification(post.authorId, {
                type: 'space_comment',
                fromUid: AppState.currentUser.uid,
                fromName: comment.authorName,
                postId,
                message: `${comment.authorName} commented on your Space post`
            });
        }

        showSpacePostComments(postId);
        updateSpaceCardDOM(postId);
    } catch (error) {
        showToast('Failed to post comment', 'error');
    }
}

function deleteSpacePost(postId) {
    showModal(`
        <h3 style="margin-bottom: 16px;">Delete Post</h3>
        <p>Are you sure you want to delete this Space post?</p>
        <div style="display:flex; gap:8px; margin-top:16px;">
            <button class="btn btn-outline" onclick="closeModal()">Cancel</button>
            <button class="btn btn-accent" onclick="confirmDeleteSpacePost('${postId}')">Delete</button>
        </div>
    `);
}

async function confirmDeleteSpacePost(postId) {
    try {
        await database.ref(`spacePosts/${postId}`).remove();
        closeModal();
        showToast('Post deleted', 'success');
        AppState.spacePosts = AppState.spacePosts.filter(p => p.id !== postId);
        document.getElementById(`space-${postId}`)?.remove();
    } catch (error) {
        showToast('Failed to delete', 'error');
    }
}

async function shareSpacePost(postId) {
    const post = AppState.spacePosts.find(p => p.id === postId);
    if (!post) return;

    // shareSpacePostCard() (js/sharecards.js) is the Phase 2 share-card
    // engine. Falls back to the original plain-text share if that file
    // somehow isn't loaded. Either way, once the person picks a share
    // action (or the plain fallback fires), we still offer the existing
    // "also share to a group?" flow below, completely unchanged.
    if (typeof shareSpacePostCard === 'function') {
        await shareSpacePostCard(post);
    } else {
        let shareText = `${getDisplayName(post.authorId, post.authorName)}: `;
        if (post.type === 'video') {
            shareText += post.videoUrl;
        } else {
            shareText += (post.slides || []).map(s => s.text).join(' ');
        }
        if (navigator.share) {
            navigator.share({ title: 'GraceGuide Space', text: shareText }).catch(() => {});
        } else {
            navigator.clipboard.writeText(shareText).then(() => showToast('Copied to clipboard!', 'success'));
        }
    }

    if (AppState.currentUser) {
        try {
            const snapshot = await database.ref(`users/${AppState.currentUser.uid}/groups`).once('value');
            const groupIds = Object.keys(snapshot.val() || {});
            if (groupIds.length > 0) showShareReelToGroupSheet(postId, groupIds);
        } catch (error) { /* sharing to a group is a bonus, not required */ }
    }
}

function showShareReelToGroupSheet(postId, groupIds) {
    const groupsSnippet = groupIds.map(id => `
        <button class="btn btn-outline btn-block" data-group-id="${id}" onclick="submitShareReelToGroup('${postId}', '${id}')">
            <i class="fas fa-users"></i> Share to group
        </button>
    `).join('');

    showSheet(`
        <h3 style="margin-bottom: 12px;">Also share to a group?</h3>
        <div style="display: grid; gap: 8px;">${groupsSnippet}</div>
    `);

    groupIds.forEach(async (id) => {
        try {
            const snap = await database.ref(`communityGroups/${id}/name`).once('value');
            const name = snap.val();
            const btn = document.querySelector(`[data-group-id="${id}"]`);
            if (btn && name) btn.innerHTML = `<i class="fas fa-users"></i> ${escapeHtml(name)}`;
        } catch (e) { /* ignore */ }
    });
}

async function submitShareReelToGroup(postId, groupId) {
    if (!AppState.currentUser) return;

    const msg = { senderId: AppState.currentUser.uid, senderName: AppState.userProfile?.username || 'Anonymous', type: 'reel', content: postId, timestamp: Date.now() };
    try {
        await database.ref(`communityGroups/${groupId}/messages/${generateId()}`).set(msg);
        closeSheet();
        showToast('Shared to group!', 'success');
    } catch (error) {
        showToast('Failed to share', 'error');
    }
}

/* ---- Videos that play inside GraceGuide ----
   A shared video link is turned into the site's own embeddable player, so it
   plays on the page instead of sending people away. Only links that CAN be
   embedded are accepted when posting (see submitVideoSpacePost): YouTube,
   Facebook, TikTok, X (Twitter), Instagram and Vimeo. Short "share" links that
   hide the video's id (vm.tiktok.com) and sites that refuse to be embedded
   (Snapchat and others) are turned away with an explanation. */
const VIDEO_SITES = 'YouTube, Facebook, TikTok, X (Twitter), Instagram or Vimeo';

/** { site, label, icon, embed, tall, thumb? } for a link that can play in-app, else null. */
function videoEmbedInfo(rawUrl) {
    let url;
    try { url = new URL(String(rawUrl || '').trim()); } catch (e) { return null; }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    const host = url.hostname.replace(/^(www|m|mobile|web)\./, '').toLowerCase();
    const path = url.pathname;
    let m;

    if (host === 'youtube.com' || host === 'youtu.be' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
        const id = host === 'youtu.be' ? path.slice(1).split('/')[0]
            : url.searchParams.get('v') || (path.match(/^\/(?:shorts|embed|live|v)\/([^/?]+)/) || [])[1];
        return id && /^[\w-]{11}$/.test(id) ? { site: 'youtube', label: 'YouTube', icon: 'fab fa-youtube', embed: `https://www.youtube.com/embed/${id}?autoplay=1`, thumb: `https://img.youtube.com/vi/${id}/hqdefault.jpg`, tall: /^\/shorts\//.test(path) } : null;
    }
    if (host === 'vimeo.com' || host === 'player.vimeo.com') {
        m = path.match(/\/(?:video\/)?(\d{6,})/);
        return m ? { site: 'vimeo', label: 'Vimeo', icon: 'fab fa-vimeo-v', embed: `https://player.vimeo.com/video/${m[1]}?autoplay=1`, tall: false } : null;
    }
    if (host === 'facebook.com' || host === 'fb.watch') {
        const isVideo = host === 'fb.watch' || /\/videos\/|\/watch\/?|\/reel\/|\/share\/[vr]\/|video\.php/.test(path);
        if (!isVideo) return null;
        const clean = `https://www.facebook.com${host === 'fb.watch' ? '' : path}${url.searchParams.get('v') ? `?v=${url.searchParams.get('v')}` : ''}`;
        return { site: 'facebook', label: 'Facebook', icon: 'fab fa-facebook', embed: `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(host === 'fb.watch' ? url.href : clean)}&show_text=false&autoplay=true`, tall: /\/reel\//.test(path) };
    }
    if (host === 'tiktok.com') {
        m = path.match(/\/video\/(\d+)/);
        return m ? { site: 'tiktok', label: 'TikTok', icon: 'fab fa-tiktok', embed: `https://www.tiktok.com/embed/v2/${m[1]}`, tall: true } : null;
    }
    if (host === 'twitter.com' || host === 'x.com') {
        m = path.match(/\/status(?:es)?\/(\d+)/);
        return m ? { site: 'x', label: 'X', icon: 'fab fa-x-twitter', embed: `https://platform.twitter.com/embed/Tweet.html?id=${m[1]}&dnt=true`, tall: true } : null;
    }
    if (host === 'instagram.com') {
        m = path.match(/\/(?:p|reel|reels|tv)\/([\w-]+)/);
        return m ? { site: 'instagram', label: 'Instagram', icon: 'fab fa-instagram', embed: `https://www.instagram.com/p/${m[1]}/embed`, tall: true } : null;
    }
    return null;
}

/** Why a link was refused, in words for the person posting it. */
function videoLinkProblem(rawUrl) {
    const text = String(rawUrl || '').trim();
    if (!/^https?:\/\//i.test(text)) return 'Paste the full link, starting with https://';
    if (/vm\.tiktok\.com|vt\.tiktok\.com/i.test(text)) return 'That is a TikTok share link. Open the video in TikTok or a browser and copy the full link (it contains “/video/”).';
    if (/snapchat\.com/i.test(text)) return 'Snapchat doesn’t allow its videos to play inside other apps, so they can’t be posted here.';
    if (/facebook\.com|tiktok\.com|twitter\.com|x\.com|instagram\.com|youtube\.com|youtu\.be|vimeo\.com/i.test(text)) return 'That link doesn’t point to a single video. Open the video itself and copy its link.';
    return `That site can’t play inside GraceGuide. Use a ${VIDEO_SITES} link.`;
}

function playEmbeddedVideo(el) {
    const wrap = el.closest('.space-embed');
    if (!wrap) return;
    if (wrap.dataset.tall === '1') wrap.closest('.space-video-wrap')?.classList.add('space-video-tall');
    wrap.innerHTML = `<iframe src="${wrap.dataset.embed}" class="space-yt-iframe" allow="autoplay; encrypted-media; picture-in-picture; fullscreen; clipboard-write" allowfullscreen scrolling="no" referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
}

function renderEmbed(url) {
    const info = videoEmbedInfo(url);
    if (!info) {
        // A link posted before unsupported sites were turned away: it can only be opened outside.
        return `<div class="space-embed-none"><i class="fas fa-video-slash"></i><div><strong>This video can’t play here</strong><a href="${escapeHtml(url || '')}" target="_blank" rel="noopener">Open the link</a></div></div>`;
    }
    return `
        <div class="space-embed space-embed-${info.site}" data-embed="${escapeHtml(info.embed)}" data-tall="${info.tall ? 1 : 0}" onclick="playEmbeddedVideo(this)">
            ${info.thumb ? `<img class="space-yt-thumb" src="${info.thumb}" alt="" loading="lazy">` : `<div class="space-embed-poster"><i class="${info.icon}"></i><span>${info.label} video</span></div>`}
            <div class="space-yt-play"><i class="fas fa-play"></i></div>
        </div>
    `;
}
async function moderateContent(content) {
    const bannedWords = ['spam', 'scam', 'hack', 'illegal', 'explicit'];
    const flagged = bannedWords.some(word => content.toLowerCase().includes(word));
    return flagged ? { flagged: true, action: 'hide' } : { flagged: false, action: 'approve' };
}

/* ============================================
   SHEPHERD GREETING (new chat welcome)
   30 templates — 10 each for morning (5:00–11:59), afternoon (12:00–16:59)
   and evening/night (17:00–4:59). Some only apply in a context (Sunday,
   Saturday, very early, late night) and are favoured when they do. A
   greeting stays for a random 1–2 hours and changes straight away when the
   time of day moves into the next frame. Kept identical to
   ShepherdGreetings.kt in the Android app.
   ============================================ */
const SHEPHERD_GREETINGS = [
    // Morning
    { frame: 'morning', title: 'Good morning, {name} ☀️', line: 'His mercies are new this morning. What would you like to bring before God today?' },
    { frame: 'morning', title: 'Morning, {name}', line: 'Before the day gets busy, shall we sit with the Word for a moment?' },
    { frame: 'morning', title: 'Rise and shine, {name}', line: 'This is the day the Lord has made. How can I walk with you today?' },
    { frame: 'morning', title: 'Good morning, {name}', line: "What's one thing you'd like God's wisdom for today?" },
    { frame: 'morning', title: 'Peace to you this morning, {name}', line: "I'm here to pray, study, or simply listen. Where shall we begin?" },
    { frame: 'morning', title: 'A new day, {name}', line: "Great is His faithfulness, morning by morning. What's on your heart?" },
    { frame: 'morning', title: 'Good morning, {name} 🕊️', line: "Let's start the day anchored in Him. Is there a question or a burden you'd like to share?" },
    { frame: 'morning', title: 'Blessed morning, {name}', line: "Would you like a verse to carry with you today, or something on your heart to talk through?" },
    { frame: 'morning', title: "Happy Lord's Day, {name}", line: 'A beautiful morning to rest in Him and worship. What would you like to reflect on?', context: 'sunday' },
    { frame: 'morning', title: "You're up early, {name}", line: "Jesus often rose before dawn to pray. Let's begin this quiet hour together.", context: 'early' },
    // Afternoon
    { frame: 'afternoon', title: 'Good afternoon, {name}', line: "How is your day unfolding? I'm here whenever you'd like to pause with God." },
    { frame: 'afternoon', title: 'Hello, {name} 👋', line: "Taking a midday breather? Let's refresh your soul in the Word." },
    { frame: 'afternoon', title: 'Good afternoon, {name}', line: "Whatever today has held so far, He is still with you. What's on your heart?" },
    { frame: 'afternoon', title: 'Grace and peace, {name}', line: "Is there a question, a passage, or a prayer you'd like to explore together?" },
    { frame: 'afternoon', title: 'Welcome back, {name}', line: '"Come to me, all who are weary." Jesus\' invitation still stands. How can I help?' },
    { frame: 'afternoon', title: 'Good afternoon, {name} 🌿', line: 'A lovely moment to reflect. What has God been teaching you lately?' },
    { frame: 'afternoon', title: 'Hi {name}', line: "Halfway through the day. Let's make a little room for stillness." },
    { frame: 'afternoon', title: 'Peace be with you, {name}', line: "Bring me anything: a verse, a struggle, or a question you've been carrying." },
    { frame: 'afternoon', title: 'Blessed Sunday afternoon, {name}', line: "Was there a word in today's service you'd like to go deeper into?", context: 'sunday' },
    { frame: 'afternoon', title: 'Happy weekend, {name}', line: 'Some rest and some reflection. What would you like to talk about today?', context: 'saturday' },
    // Evening & night
    { frame: 'evening', title: 'Good evening, {name} 🌙', line: "As the day winds down, let's lay it before the Lord. How did today go?" },
    { frame: 'evening', title: 'Good evening, {name}', line: 'Would you like to reflect on today, or rest in a promise from Scripture?' },
    { frame: 'evening', title: 'Welcome, {name}', line: '"In peace I will lie down and sleep." What\'s on your heart this evening?' },
    { frame: 'evening', title: 'Evening, {name}', line: "Whatever today carried, you don't have to carry it alone. Let's talk." },
    { frame: 'evening', title: 'Good evening, {name} ✨', line: 'A quiet evening is a good time to listen. What would you like to explore?' },
    { frame: 'evening', title: 'Peace to you tonight, {name}', line: "Shall we pray, read, or simply reflect on God's faithfulness today?" },
    { frame: 'evening', title: 'Hello again, {name}', line: 'The day is done, but His love is steady. How can I walk with you this evening?' },
    { frame: 'evening', title: 'Good evening, {name}', line: "Is there anything you'd like to give thanks for, or hand over to God tonight?" },
    { frame: 'evening', title: 'Still awake, {name}?', line: "He who watches over you will not slumber. I'm here if something is on your mind.", context: 'late' },
    { frame: 'evening', title: 'Blessed Sunday evening, {name}', line: "A new week is near. Let's commit it to the Lord together.", context: 'sunday' }
];

function greetingFrame(hour) {
    if (hour >= 5 && hour <= 11) return 'morning';
    if (hour >= 12 && hour <= 16) return 'afternoon';
    return 'evening';
}

function greetingContextApplies(context, now) {
    const h = now.getHours();
    switch (context) {
        case 'sunday': return now.getDay() === 0;
        case 'saturday': return now.getDay() === 6;
        case 'early': return h >= 4 && h <= 6;
        case 'late': return h >= 22 || h < 5;
        default: return true;
    }
}

/** The greeting to show now (sticky for 1–2 hours within the same frame). */
function currentShepherdGreeting(now = new Date()) {
    const frame = greetingFrame(now.getHours());
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem('graceguide_shepherd_greeting') || 'null'); } catch (e) { saved = null; }
    if (saved && saved.frame === frame && Date.now() < saved.expiresAt) {
        const g = SHEPHERD_GREETINGS[saved.index];
        if (g && g.frame === frame && greetingContextApplies(g.context, now)) return g;
    }
    const eligible = SHEPHERD_GREETINGS.map((g, index) => ({ g, index }))
        .filter(({ g }) => g.frame === frame && greetingContextApplies(g.context, now));
    const fresh = eligible.filter(({ index }) => !saved || index !== saved.index);
    const contextual = fresh.filter(({ g }) => g.context);
    const pool = fresh.length ? fresh : eligible;
    // A greeting made for this moment (Sunday, late night…) is chosen half the time.
    const pick = (contextual.length && Math.random() < 0.5)
        ? contextual[Math.floor(Math.random() * contextual.length)]
        : pool[Math.floor(Math.random() * pool.length)];
    const expiresAt = Date.now() + (60 + Math.floor(Math.random() * 61)) * 60 * 1000;
    try { localStorage.setItem('graceguide_shepherd_greeting', JSON.stringify({ frame, index: pick.index, expiresAt })); } catch (e) { /* private mode */ }
    return pick.g;
}

function renderShepherdGreeting() {
    const username = AppState.currentUser && AppState.userProfile && AppState.userProfile.username;
    const name = (username || '').trim().split(/\s+/)[0] || 'friend';
    const g = currentShepherdGreeting();
    return `
        <div class="shepherd-greeting">
            <div class="shepherd-greeting-icon"><i class="fas fa-dove"></i></div>
            <h2 class="shepherd-greeting-title">${escapeHtml(g.title.replace('{name}', name))}</h2>
            <p class="shepherd-greeting-line">${escapeHtml(g.line)}</p>
        </div>
        ${shepherdPrivateHTML()}
    `;
}

/* ---- Private questions (Phase 2) ----
   For the hard things people won't ask out loud: doubt, anxiety, relationships,
   purpose, temptation. A private conversation is never saved to history or used to
   personalise anything, every answer points to Scripture, and "Talk to someone" is
   always one tap away. */
const SHEPHERD_PRIVATE_TOPICS = [
    ['fa-cloud', 'Doubt', "I'm struggling with doubt about my faith."],
    ['fa-wind', 'Anxiety', "I've been feeling anxious and overwhelmed lately."],
    ['fa-heart', 'Relationships', "I need wisdom about a relationship."],
    ['fa-compass', 'Purpose', "I don't know what God wants for my life."],
    ['fa-shield-halved', 'Temptation', "I keep struggling with the same temptation."]
];
function shepherdPrivateHTML() {
    if (AppState.shepherdPrivate) {
        return `<div class="shepherd-private on">
            <div class="shepherd-private-title"><i class="fas fa-lock"></i> Private question</div>
            <p>This conversation isn't saved, and nothing from it is used anywhere else. Ask what's really on your heart.</p>
            <div class="shepherd-private-topics">${SHEPHERD_PRIVATE_TOPICS.map(([icon, label, text]) => `<button class="shepherd-topic" onclick="askPrivateTopic('${text.replace(/'/g, "\\'")}')"><i class="fas ${icon}"></i> ${label}</button>`).join('')}</div>
            <button class="btn btn-sm btn-outline" onclick="navigateTo('talk-to-someone')"><i class="fas fa-hand-holding-heart"></i> Talk to someone</button>
        </div>`;
    }
    return `<button class="shepherd-private-start" onclick="startPrivateConversation()"><i class="fas fa-lock"></i> Ask a private question <span>Not saved</span></button>`;
}
window.startPrivateConversation = function () {
    stopSpeaking();
    AppState.shepherdPrivate = true;
    AppState.aiChatHistory = [];
    AppState.currentConversationId = null;
    renderAskPage();
};
window.askPrivateTopic = function (text) {
    const input = document.getElementById('chat-input');
    if (input) { input.value = text; autoGrowTextarea(input); input.focus(); }
};
const SHEPHERD_PRIVATE_PROMPT = `This is a PRIVATE conversation: the person chose to ask something hard (doubt, anxiety, relationships, purpose, temptation, shame, grief). Be gentle, honest and unhurried. Never shame or lecture. Take the question seriously before answering it. Ground what you say in Scripture: quote or name at least one relevant passage in every answer. Do not pretend to be a counsellor, pastor or doctor; where it would help, encourage them to talk to a trusted believer, a pastor, or the GraceGuide "Talk to Someone" page. If there is any sign of danger to themselves or others, urge them to contact local emergency help right away.`;
window.SHEPHERD_PRIVATE_PROMPT = SHEPHERD_PRIVATE_PROMPT;
window.renderShepherdGreeting = renderShepherdGreeting;