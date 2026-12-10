// Keeps a long <audio> (a 30-minute Listening test) going when its stream
// breaks mid-play — reported 2026-12-10: "audio đang nghe thì bị đứng im"
// at 24:13 of a Vol test.
//
// Listening audio comes through /api/media/listening?token=… whose token
// lasts 1h. A paused Practice run or a "Tiếp tục" resume (the saved test
// keeps its old URL for 2h) outlives it: the browser's next Range request
// gets 403 and playback just stops, the button still showing ⏸. A dropped
// connection (Render restart, flaky Wi-Fi) stalls the same way.
//
// This watches for that — an `error` event, or "playing" with no progress
// for STALL_MS while the browser waits for data — and reloads the audio
// from a fresh link (refreshUrl → POST /api/media/refresh) at the same
// position, playing on if it was playing.

const STALL_MS = 8000;
const MAX_TRIES = 3;           // per TRY_WINDOW_MS — then leave it to the page's own error UI
const TRY_WINDOW_MS = 120000;

const isProxied = (u) => /\/api\/media\/listening\?token=/.test(u || '');

// POST /api/media/refresh → the same link with a fresh token (or null).
export async function refreshMediaUrl(url) {
    const AS = window.AuthService;
    const api = (AS && AS.API) || 'https://englishwithdan.onrender.com/api';
    const res = await fetch(`${api}/media/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(AS ? AS.authHeader() : {}) },
        body: JSON.stringify({ url }),
    });
    if (!res.ok) return null;
    const d = await res.json().catch(() => null);
    return (d && d.url) || null;
}

/**
 * @param {HTMLAudioElement} el
 * @param {{ refreshUrl?: (url: string) => Promise<string|null>,  // default refreshMediaUrl
 *           isActive?: () => boolean,
 *           onNewUrl?: (oldUrl: string, newUrl: string) => void,
 *           onGiveUp?: () => void }} opts
 * @returns {{ detach: () => void, busy: () => boolean, canTry: () => boolean }}
 */
export function attachAudioRecovery(el, opts = {}) {
    const refreshUrl = opts.refreshUrl || refreshMediaUrl;
    const isActive = opts.isActive || (() => true);
    let busy = false;
    let tries = [];
    let lastT = -1;
    let stuckSince = 0;

    const canTry = () => {
        const now = Date.now();
        tries = tries.filter(t => now - t < TRY_WINDOW_MS);
        return tries.length < MAX_TRIES;
    };

    // Where it was and whether it was playing — read from timeupdate, as a
    // failed load can leave currentTime at 0 / the element paused.
    let lastPos = 0, lastPlayingAt = 0;
    const onTime = () => {
        if (busy) return;
        if (el.currentTime > 0) lastPos = el.currentTime;
        if (!el.paused && !el.ended) lastPlayingAt = Date.now();
    };
    el.addEventListener('timeupdate', onTime);
    // A new test / section loaded by the page starts from scratch.
    const onEmptied = () => { if (!busy) { lastPos = 0; lastPlayingAt = 0; } };
    el.addEventListener('emptied', onEmptied);

    async function recover(why, carry) {
        const src = el.getAttribute('src') || '';
        if (busy || !src || src.startsWith('blob:') || !isActive() || !canTry()) return;
        busy = true;
        tries.push(Date.now());
        const at = carry ? carry.at : (el.currentTime || lastPos);
        const wasPlaying = carry ? carry.wasPlaying
            : ((!el.paused && !el.ended) || Date.now() - lastPlayingAt < 3000);
        let next = src;
        try {
            if (isProxied(src)) next = (await refreshUrl(src)) || src;
        } catch { /* network blip — retry the same link */ }
        // The page moved on (another test, submitted) while we waited.
        if ((el.getAttribute('src') || '') !== src || !isActive()) { busy = false; return; }
        console.warn('[audio] recovering from', why, 'at', Math.round(at), 's');
        if (next !== src && opts.onNewUrl) opts.onNewUrl(src, next);
        const done = () => {
            el.removeEventListener('loadedmetadata', seek);
            el.removeEventListener('error', failed);
            busy = false; stuckSince = 0; lastT = -1;
        };
        function seek() {
            el.removeEventListener('loadedmetadata', seek);
            el.removeEventListener('error', failed);
            try { el.currentTime = at; } catch { /* not seekable yet */ }
            if (wasPlaying) el.play().catch(() => {}).finally(done);
            else done();
        }
        function failed() {
            done();
            // Still broken: try again while tries remain, else let the page say so.
            setTimeout(() => {
                if (canTry()) recover('retry', { at, wasPlaying });
                else if (opts.onGiveUp) opts.onGiveUp();
            }, 1500);
        }
        el.addEventListener('loadedmetadata', seek);
        el.addEventListener('error', failed);
        el.src = next;
        el.load();
    }

    const onError = () => { if (el.getAttribute('src')) recover('error'); };
    el.addEventListener('error', onError);

    const timer = setInterval(() => {
        if (busy || el.paused || el.ended || !el.getAttribute('src')) { stuckSince = 0; lastT = -1; return; }
        const t = el.currentTime;
        // HAVE_FUTURE_DATA = 3: below it the browser is waiting for bytes.
        // t > 0: a slow first load at 0:00 isn't a broken stream.
        if (t > 0 && t === lastT && el.readyState < 3) {
            if (!stuckSince) stuckSince = Date.now();
            else if (Date.now() - stuckSince >= STALL_MS) { stuckSince = 0; recover('stall'); }
        } else {
            stuckSince = 0;
        }
        lastT = t;
    }, 1000);

    return {
        detach() {
            clearInterval(timer);
            el.removeEventListener('error', onError);
            el.removeEventListener('timeupdate', onTime);
            el.removeEventListener('emptied', onEmptied);
        },
        busy: () => busy,
        canTry,
    };
}
