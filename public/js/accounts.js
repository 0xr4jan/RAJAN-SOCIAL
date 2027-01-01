// Several accounts on one phone. Firebase keeps one login per app name, so each account gets a name of
// its own ("slot") and stays logged in there. The first account uses Firebase's default name, ''.
// A page belongs to one account from start to end: changing the account loads the page again, so nothing
// one account has in memory can reach another. Copies kept on the phone carry the account's id.
// Loaded before app.js, which picks the login by rajanSlot.

const RAJAN_MOST_ACCOUNTS = 10;
const rajanSlotName = value => /^account-\d+$/.test(value || '') ? value : '';

// Set while someone adds an account. Only this tab knows it, so closing the app leads back to the account in use.
let rajanAdding = rajanSlotName(sessionStorage.getItem('rajan_adding'));
const rajanSlot = rajanAdding || rajanSlotName(localStorage.getItem('rajan_slot'));

// [{slot, uid, name, user, photo, photoKey}]. No email, password or login token is in this list.
function rajanAccounts() {
    try {
        const list = JSON.parse(localStorage.getItem('rajan_accounts'));
        return Array.isArray(list) ? list.filter(item => item?.uid && item.slot === rajanSlotName(item.slot)) : [];
    } catch { return []; }
}
function saveRajanAccounts(list) {
    try { localStorage.setItem('rajan_accounts', JSON.stringify(list)); }
    catch (error) {
        // Storage is full. The names matter more than the pictures.
        console.warn('Accounts:', error);
        localStorage.setItem('rajan_accounts', JSON.stringify(list.map(({photo, photoKey, ...item}) => item)));
    }
}

// The account that the next page opens. Without one, the login page follows.
function useRajanAccount(account) {
    sessionStorage.removeItem('rajan_adding');
    rajanAdding = '';
    const set = (key, value) => value ? localStorage.setItem(key, value) : localStorage.removeItem(key);
    set('rajan_user', account?.user);
    set('rajan_username', account?.name);
    set('rajan_slot', account?.slot);
}

// Called when an account has opened with a login that the server knows.
function keepRajanAccount(uid, data) {
    const list = rajanAccounts(), at = list.findIndex(item => item.uid === uid);
    const old = list[at];
    const account = {...old, slot: rajanSlot, uid, name: data.username || '', user: data.displayName || data.username || 'User'};
    if (at < 0) list.push(account); else list[at] = account;
    saveRajanAccounts(list.filter(item => item === account || item.slot !== rajanSlot));
    if (rajanAdding || localStorage.getItem('rajan_slot') !== (rajanSlot || null)) useRajanAccount(account);
    // The same account was added a second time. The new login stays.
    if (old && old.slot !== rajanSlot) closeRajanSlot(old.slot).catch(error => console.warn('Old login:', error));
    void keepRajanAccountPhoto(uid, data.photoData || '');
}
async function keepRajanAccountPhoto(uid, photoData) {
    const photoKey = photoData.length + photoData.slice(-24);
    const find = list => list.find(item => item.uid === uid);
    if (find(rajanAccounts())?.photoKey === photoKey) return;
    try {
        const photo = RAJAN_PHOTO.test(photoData) ? await rajanSmallPhoto(photoData) : '';
        const list = rajanAccounts(), account = find(list);
        // It may have been logged out in the meantime.
        if (!account) return;
        Object.assign(account, {photo, photoKey});
        saveRajanAccounts(list);
    } catch (error) { console.warn('Account photo:', error); }
}
async function closeRajanSlot(slot) {
    const app = slot ? firebase.initializeApp(firebaseConfig, slot) : firebase.app();
    const old = app.auth();
    await new Promise(resolve => { const stop = old.onAuthStateChanged(() => { resolve(); setTimeout(() => stop()); }); });
    await old.signOut();
}

// The login of this page has ended. Logging out goes on with another account of this phone, if there is one.
function leaveRajanAccount(next = true) {
    // An account that was only being added leaves the one in use alone.
    if (rajanAdding) {
        if (next) { sessionStorage.removeItem('rajan_adding'); rajanAdding = ''; }
        return;
    }
    const list = rajanAccounts().filter(item => item.slot !== rajanSlot);
    saveRajanAccounts(list);
    if (next) return useRajanAccount(list[0]);
    localStorage.removeItem('rajan_user');
    localStorage.removeItem('rajan_username');
}

// Loading the page would stop an upload and lose a message that is on its way. False: the member wants to stay.
async function finishRajanAccount(button) {
    if (!auth.currentUser || rajanAdding) return true;
    if (rajanSaving.size) {
        const text = button?.querySelector('small');
        if (text) text.textContent = 'Uploading...';
        await Promise.all(rajanSaving);
    }
    if (rajanUnsaved() && !confirm('Account badalne par abhi likha hua ya chuni hui file hat jayegi. Aage badhein?')) return false;
    await Promise.race([db.waitForPendingWrites().catch(() => {}), new Promise(resolve => setTimeout(resolve, 2000))]);
    return true;
}
function loadRajanPage(address = '') {
    window.history.replaceState(null, '', window.location.pathname + address);
    window.location.reload();
}
async function switchRajanAccount(account, button) {
    if (!await finishRajanAccount(button)) return;
    const back = auth.currentUser || rajanAdding;
    if (auth.currentUser && !rajanAdding) await clearRajanPrivate(auth.currentUser.uid);
    useRajanAccount(account);
    loadRajanPage(back ? '#you' : '');
}
async function addRajanAccount(button) {
    const used = [...new Set([rajanSlot, ...rajanAccounts().map(item => item.slot)])];
    if (used.length >= RAJAN_MOST_ACCOUNTS) return alert('Ek phone par ' + RAJAN_MOST_ACCOUNTS + ' account tak jod sakte hain. Pehle kisi ek se Log out karein.');
    if (!await finishRajanAccount(button)) return;
    // Always the first free one: a signup that was left at the email code goes on there.
    let number = 1;
    while (used.includes('account-' + number)) number++;
    sessionStorage.setItem('rajan_adding', 'account-' + number);
    loadRajanPage();
}

function rajanAccountRow(account, action, hint) {
    const row = rajanSocialButton('', action);
    row.className = 'account-row';
    const face = element('span', null, 'avatar');
    const name = account.name || account.user;
    if (RAJAN_PHOTO.test(account.photo || '')) {
        const photo = element('img');
        photo.alt = '';
        photo.src = account.photo;
        face.append(photo);
    } else face.textContent = [...name][0].toUpperCase();
    const text = element('span', null, 'account-name');
    text.append(element('strong', name), element('small', hint ?? (account.user === name ? '' : account.user)));
    row.append(face, text);
    return row;
}
// All accounts of this phone and "Add account", for the menu on the profile.
function rajanAccountList() {
    const user = rajanSocialUser();
    const box = element('div', null, 'account-list');
    if (rajanMe?.uid === user.uid && (rajanMe.data.username || rajanMe.data.displayName)) keepRajanAccount(user.uid, rajanMe.data);
    for (const account of rajanAccounts()) {
        const here = account.uid === user.uid;
        const row = rajanAccountRow(account, here ? () => box.closest('dialog')?.close() : button => switchRajanAccount(account, button));
        if (here) {
            row.setAttribute('aria-current', 'true');
            row.insertAdjacentHTML('beforeend', rajanIcon('check'));
        }
        box.append(row);
    }
    const add = rajanAccountRow({name: 'Add account'}, addRajanAccount, '');
    add.querySelector('.avatar').innerHTML = rajanIcon('plus');
    add.classList.add('add');
    box.append(add);
    return box;
}

// The login page: a way back while an account is being added, otherwise the accounts that are still logged in.
function showRajanLoginAccounts() {
    const form = document.querySelector('.login-form'), list = rajanAccounts();
    if (!form || !list.length || document.querySelector('.login-accounts')) return;
    if (rajanAdding) {
        const current = list.find(item => item.slot === rajanSlotName(localStorage.getItem('rajan_slot'))) || list[0];
        const back = () => switchRajanAccount(current);
        const cancel = rajanSocialButton('Back to ' + (current.name || current.user), back);
        cancel.className = 'quiet login-accounts';
        form.append(cancel);
        document.querySelector('.login > header p').textContent = 'Add account';
        rajanAt('', back);
        return;
    }
    const box = element('div', null, 'account-list login-accounts');
    box.append(...list.map(account => rajanAccountRow(account, () => switchRajanAccount(account))));
    form.after(box);
}

// Another tab changed the account. This one follows, or it would write under the wrong name.
window.addEventListener('storage', async ({key, newValue}) => {
    if (key !== 'rajan_slot' || rajanAdding || rajanSlotName(newValue) === rajanSlot) return;
    await Promise.all(rajanSaving);
    window.location.reload();
});
