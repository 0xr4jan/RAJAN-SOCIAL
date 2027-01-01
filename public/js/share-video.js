// The service worker redirects the gallery POST to #shared-video=<id>.
// A pre-v45 worker may still send #shared-video without an id during an update.
const RAJAN_SHARED_CACHE = 'social-shared-video', RAJAN_SHARED_FILE = './share-video';
const RAJAN_SHARED_MS = 3600000;

// Keep a pending handoff in this history entry across login retries. Normal launches never claim a file.
const rajanSharedState = /^#shared-video(?:=(big|type|failed|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}))?$/
    .exec(window.location.hash || window.history.state?.galleryShare || '');
const rajanShareProblem = {
    big: 'Video 50 MiB se badi hai. Gallery mein use chhota (trim) karke dobara share karein.',
    type: 'Social par sirf MP4 ya WebM video post hoti hai.',
    failed: 'Video nahi khuli. Phone mein jagah check karke dobara share karein.'
}[rajanSharedState?.[1]];
let rajanPendingShare = rajanSharedState && !rajanShareProblem ? rajanSharedState[0] : null;

if (rajanSharedState) {
    window.history.replaceState(rajanPendingShare ? {galleryShare: rajanPendingShare} : null, '', window.location.pathname);
    if (rajanShareProblem) {
        window.addEventListener('load', () => setTimeout(alert, 500, rajanShareProblem));
    } else {
        const note = element('p', 'Aapki video taiyar hai. Login karte hi Short post karne ki screen khulegi.', 'shared-note');
        note.setAttribute('role', 'status');
        document.querySelector('.login-form')?.prepend(note);
    }
}

async function forgetRajanSharedVideo() {
    rajanPendingShare = null;
    try { await window.caches?.delete(RAJAN_SHARED_CACHE); } catch { /* Nothing to remove. */ }
}

async function takeRajanSharedVideo(id) {
    const cache = await window.caches?.open(RAJAN_SHARED_CACHE);
    const key = RAJAN_SHARED_FILE + (id ? '?share=' + id : '');
    const saved = await cache?.match(key);
    // Only the page that successfully removes this particular entry may display it.
    if (!saved || !await cache.delete(key)) return null;
    const age = Date.now() - Number(saved.headers.get('X-Time'));
    const type = saved.headers.get('Content-Type');
    if (!(age >= 0 && age < RAJAN_SHARED_MS) || !['video/mp4', 'video/webm'].includes(type)) return null;
    const blob = await saved.blob();
    if (!blob.size || blob.size > 50 * 1024 * 1024) return null;
    const file = new File([blob], decodeURIComponent(saved.headers.get('X-Name')), {type});
    return {file, more: saved.headers.get('X-More') === '1'};
}

// Called with the first screen after login. Returns true when it opened the new Short screen.
async function openRajanSharedVideo() {
    const user = auth.currentUser?.uid;
    if (!user || !rajanPendingShare) return false;
    rajanPendingShare = null;
    if (window.history.state?.galleryShare) window.history.replaceState(null, '', window.location.pathname);
    const screen = document.body.firstElementChild;
    let shared;
    try { shared = await takeRajanSharedVideo(rajanSharedState[1]); }
    catch (error) { console.warn('Shared video:', error); }
    if (auth.currentUser?.uid !== user || screen !== document.body.firstElementChild) return false;
    if (!shared) {
        alert('Video nahi mili. Gallery se dobara share karein.');
        return false;
    }
    showReels(undefined, true);
    rajanCreate();
    const input = document.getElementById('rajanReelFile');
    try {
        const files = new DataTransfer();
        files.items.add(shared.file);
        input.files = files.files;
        if (!input.files?.length) throw new Error('No file selected');
        // Run the existing preview and AI caption listeners just like the picker.
        input.dispatchEvent(new window.Event('change', {bubbles: true}));
    } catch (error) {
        console.warn('Gallery preview:', error);
        input.value = '';
        alert('Video apne aap nahi khuli. Choose file se Gallery ki video chunein.');
        return true;
    }
    if (shared.more) alert('Ek baar mein ek hi video post hoti hai. Pehli video khuli hai.');
    return true;
}
