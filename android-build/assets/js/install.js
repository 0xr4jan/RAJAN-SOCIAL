// The "Install app" option. An installed app opens from its own icon, without the browser's address bar.
// Chrome on Android builds and signs that app itself. Other browsers only allow it from their own menu.

RAJAN_ICONS.install = '<path d="M12 3v12M7 10.500l5 5 5-5M4 20.500h16"/>';

let rajanInstallPrompt = null;

// False inside an installed app and inside the Android APK.
function canInstallRajan() {
    return !window.SocialAndroid && !navigator.standalone && !matchMedia('(display-mode: standalone)').matches;
}

async function installRajanApp() {
    const prompt = rajanInstallPrompt;
    if (!prompt) return installStepsPanel();
    // The browser accepts each prompt only once.
    rajanInstallPrompt = null;
    await prompt.prompt();
}

function installStepsPanel() {
    const apple = /iPhone|iPad|iPod/.test(navigator.userAgent);
    const steps = apple
        ? ['Open this page in Safari.', 'Tap the Share button.', 'Tap "Add to Home Screen", then "Add".']
        : ['Open this page in Chrome.', 'Tap the three-dot menu at the top right.', 'Tap "Add to Home screen" or "Install app", then "Install".'];
    const list = element('ol', null, 'install-steps');
    list.append(...steps.map(step => element('li', step)));
    panel('Install app').append(list,
        element('p', 'Social then opens from its own icon, like your other apps. You still need internet to see posts and messages.', 'muted'));
}

function showRajanInstallBar() {
    if (!canInstallRajan() || localStorage.getItem('rajan_install_closed')) return;
    const bar = element('aside', null, 'install-bar');
    const text = element('span');
    text.append(element('strong', 'Get the Social app'), element('small', 'Open it from your home screen'));
    const install = rajanSocialButton('Install', installRajanApp);
    install.className = 'primary';
    const close = rajanSocialButton('×', () => {
        localStorage.setItem('rajan_install_closed', '1');
        bar.remove();
    });
    close.setAttribute('aria-label', 'Close install message');
    bar.append(text, install, close);
    document.querySelector('.top-bar').after(bar);
}

window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    rajanInstallPrompt = event;
});
window.addEventListener('appinstalled', () => {
    rajanInstallPrompt = null;
    document.querySelectorAll('.install-bar, #installButton').forEach(node => node.remove());
});

document.getElementById('installButton')?.toggleAttribute('hidden', !canInstallRajan());
