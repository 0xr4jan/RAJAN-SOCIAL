// A video sent to Social from another app's Share list, such as the phone's gallery. Only the app that
// Chrome installs on Android is in that list. sw.js receives the video and opens the page with one of
// these addresses: #shared-video, or #shared-video=big, =type or =failed when it could not be kept.

const RAJAN_SHARED_CACHE = 'social-shared-video', RAJAN_SHARED_FILE = './share-video';
// Someone who has to log in first gets this long. An older video is not opened by surprise.
const RAJAN_SHARED_MS = 3600000;

// Drawing any screen changes the address, so it is read now.
const rajanSharedState = /^#shared-video(?:=(big|type|failed))?$/.exec(window.location.hash);
if (rajanSharedState) window.history.replaceState(null, '', window.location.pathname);

async function forgetRajanSharedVideo() {
    try { await window.caches?.delete(RAJAN_SHARED_CACHE); } catch { /* There was nothing to remove. */ }
}

async function takeRajanSharedVideo() {
    try {
        const saved = await (await window.caches?.open(RAJAN_SHARED_CACHE))?.match(RAJAN_SHARED_FILE);
        if (!saved) return null;
        const age = Date.now() - Number(saved.headers.get('X-Time'));
        const type = saved.headers.get('Content-Type');
        const file = new File([await saved.blob()], decodeURIComponent(saved.headers.get('X-Name')), {type});
        await forgetRajanSharedVideo();
        return age >= 0 && age < RAJAN_SHARED_MS ? {file, more: saved.headers.get('X-More') === '1'} : null;
    } catch (error) {
        console.warn('Shared video:', error);
        return null;
    }
}

// Called with the first screen after login. Returns true when it opened the new Short screen.
async function openRajanSharedVideo() {
    const user = auth.currentUser?.uid, shared = await takeRajanSharedVideo();
    if (!shared) {
        if (rajanSharedState && !rajanSharedState[1]) alert('Video nahi mili. Gallery se dobara share karein.');
        return false;
    }
    if (!user || auth.currentUser?.uid !== user) return false;
    showReels();
    rajanCreate();
    const input = document.getElementById('rajanReelFile'), files = new DataTransfer();
    files.items.add(shared.file);
    input.files = files.files;
    // A link left in the draft would stop the video from being posted.
    document.getElementById('rajanReelUrl').value = '';
    // As if it had been picked here: the preview and the AI caption buttons listen for this.
    input.dispatchEvent(new Event('change', {bubbles: true}));
    if (shared.more) alert('Ek baar mein ek hi video post hoti hai. Pehli video khuli hai.');
    return true;
}

if (rajanSharedState?.[1]) {
    const problem = {
        big: 'Video 50 MiB se badi hai. Gallery mein use chhota (trim) karke dobara share karein.',
        type: 'Social par sirf MP4 ya WebM video post hoti hai.',
        failed: 'Video nahi khuli. Phone mein jagah check karke dobara share karein.'
    }[rajanSharedState[1]];
    window.addEventListener('load', () => setTimeout(alert, 500, problem));
} else if (rajanSharedState) {
    // Seen only by someone who has to log in; for others the logo or the first screen is in its place.
    const note = element('p', 'Aapki video taiyar hai. Login karte hi Short post karne ki screen khulegi.', 'shared-note');
    note.setAttribute('role', 'status');
    document.querySelector('.login-form')?.prepend(note);
}
