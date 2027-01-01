// Smart profile: interests, more links, and a card that tells members what their profile still needs.

// The ids are saved in profiles and must stay. New ones can be added without new Firestore rules (2 to 15 small letters).
const RAJAN_INTERESTS = {
    music: '🎵 Music', dance: '💃 Dance', comedy: '😂 Comedy', movies: '🎬 Movies', cricket: '🏏 Cricket', sports: '⚽ Sports',
    fitness: '💪 Fitness', gaming: '🎮 Gaming', tech: '💻 Tech', education: '📚 Education', business: '💼 Business', news: '📰 News',
    food: '🍛 Food', travel: '✈️ Travel', fashion: '👗 Fashion', beauty: '💄 Beauty', art: '🎨 Art', photography: '📷 Photography',
    nature: '🌿 Nature', pets: '🐶 Pets', cars: '🚗 Cars and bikes', spiritual: '🙏 Spiritual', motivation: '🔥 Motivation', family: '👪 Family'
};
const RAJAN_MOST_INTERESTS = 5;
const RAJAN_MOST_LINKS = 3;

// Saved lists, without anything this version does not know or that is not safe to open.
function rajanInterests(list) {
    return Array.isArray(list) ? [...new Set(list)].filter(id => Object.hasOwn(RAJAN_INTERESTS, id)).slice(0, RAJAN_MOST_INTERESTS) : [];
}
function rajanLinks(list) {
    return (Array.isArray(list) ? list : []).slice(0, RAJAN_MOST_LINKS)
        .map(link => ({title: String(link?.title || '').slice(0, 30), url: rajanWebsite(link?.url)})).filter(link => link.url);
}

// The links and interests under a bio. mine: the reader's own interests, to point out the shared ones.
function rajanSmartBio({interests, links}, mine = []) {
    const nodes = rajanLinks(links).map(({title, url}) => {
        const link = element('a');
        link.href = url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.innerHTML = rajanIcon('link');
        link.append(title || url.replace(/^https:\/\//, ''));
        return link;
    });
    const chosen = rajanInterests(interests);
    if (!chosen.length) return nodes;
    const row = element('div', null, 'interest-row');
    row.setAttribute('aria-label', 'Interests');
    row.setAttribute('role', 'group');
    const shared = chosen.filter(id => mine.includes(id));
    row.append(...chosen.map(id => element('span', RAJAN_INTERESTS[id], shared.includes(id) ? 'interest shared' : 'interest')));
    nodes.push(row);
    if (shared.length) nodes.push(element('p', 'You both like ' + shared.map(id => RAJAN_INTERESTS[id].replace(/^\S+ /, '')).join(', ').replace(/, ([^,]*)$/, ' and $1'), 'muted shared-interests'));
    return nodes;
}

// ---------- Edit profile ----------
// Each list is kept as text in an unseen input, so cancel, save and the check for unsaved text work as for the other fields.
function paintRajanSmartEditor() {
    const interests = document.getElementById('rajanEditInterests');
    const links = document.getElementById('rajanEditLinks');
    if (!interests || !links) return;
    const chosen = JSON.parse(interests.value);
    const count = element('p', chosen.length + ' of ' + RAJAN_MOST_INTERESTS + ' chosen', 'muted note-hint');
    count.setAttribute('aria-live', 'polite');
    const paint = () => {
        count.textContent = chosen.length + ' of ' + RAJAN_MOST_INTERESTS + ' chosen';
        for (const button of choices.children) {
            const on = chosen.includes(button.dataset.interest);
            button.setAttribute('aria-pressed', String(on));
            button.disabled = !on && chosen.length >= RAJAN_MOST_INTERESTS;
        }
    };
    const choices = element('div', null, 'interest-row');
    for (const [id, label] of Object.entries(RAJAN_INTERESTS)) {
        const button = element('button', label, 'interest');
        button.type = 'button';
        button.dataset.interest = id;
        button.onclick = () => {
            if (chosen.includes(id)) chosen.splice(chosen.indexOf(id), 1);
            else if (chosen.length < RAJAN_MOST_INTERESTS) chosen.push(id);
            interests.value = JSON.stringify(chosen);
            paint();
        };
        choices.append(button);
    }
    paint();
    document.getElementById('rajanInterestChoices').replaceChildren(choices, count);

    const rows = JSON.parse(links.value);
    const box = document.getElementById('rajanLinkRows');
    const keep = () => { links.value = JSON.stringify(rows); };
    const drawLinks = () => {
        box.replaceChildren(...rows.map((row, i) => {
            const line = element('div', null, 'link-row');
            const field = (key, label, most, type) => {
                const input = element('input');
                input.type = type;
                input.maxLength = most;
                input.placeholder = label;
                input.setAttribute('aria-label', label + ' ' + (i + 1));
                input.value = input.defaultValue = row[key];
                input.oninput = () => { row[key] = input.value; keep(); };
                return input;
            };
            const remove = element('button');
            remove.type = 'button';
            remove.innerHTML = rajanIcon('close');
            remove.setAttribute('aria-label', 'Remove link ' + (i + 1));
            remove.onclick = () => { rows.splice(i, 1); keep(); drawLinks(); };
            line.append(field('title', 'Title, e.g. YouTube', 30, 'text'), field('url', 'https://example.com', 200, 'url'), remove);
            return line;
        }));
        if (rows.length >= RAJAN_MOST_LINKS) return;
        const add = element('button', 'Add another link');
        add.type = 'button';
        add.onclick = () => { rows.push({title: '', url: ''}); drawLinks(); box.querySelector('.link-row:last-of-type input').focus(); };
        box.append(add);
    };
    drawLinks();
}

// What the editor holds now. Throws when a link is not a safe address. Empty rows are left out.
function readRajanSmartEditor() {
    const links = JSON.parse(document.getElementById('rajanEditLinks').value).filter(link => link.url.trim()).map(link => {
        const text = link.url.trim();
        const url = rajanWebsite(/^[a-z]+:/i.test(text) ? text : 'https://' + text);
        if (!url || url.length > 200) throw new Error('"' + text.slice(0, 60) + '" is not a valid https:// link.');
        return {title: link.title.trim(), url};
    });
    return {interests: rajanInterests(JSON.parse(document.getElementById('rajanEditInterests').value)), links};
}

// ---------- The card on the member's own profile ----------
function rajanProfileSteps(data, following) {
    const edit = field => () => openRajanProfileEditor(field);
    return [
        ['Add profile photo', 'Choose a photo to represent yourself.', 'camera', !!data.photoData, 'Change photo', () => document.getElementById('profilePhotoInput').click()],
        ['Add your name', "Add your full name so your friends know it's you.", 'person', !!data.displayName, 'Edit name', edit('rajanEditDisplayName')],
        ['Add bio', 'Tell your followers a little bit about yourself.', 'comment', !!data.bio, 'Edit bio', edit('rajanEditBio')],
        ['Add interests', 'Show what you like, so people with the same taste find something in common.', 'highlight', !!rajanInterests(data.interests).length, 'Edit interests', edit('rajanInterestChoices')],
        ['Add a link', 'Lead people to your channel, shop or website.', 'link', !!rajanWebsite(data.website) || !!rajanLinks(data.links).length, 'Edit links', edit('rajanEditWebsite')],
        ['Find people', 'Follow people you know to see their posts.', 'addPerson', following > 0, 'Find more', () => { showSearch(); document.getElementById('searchInput').focus(); }]
    ].sort((a, b) => a[3] - b[3]);
}

function renderRajanSmartCard(steps) {
    const card = document.getElementById('smartCard');
    if (!card) return;
    const [title, text, , complete, , action] = steps[0];
    card.hidden = complete;
    if (complete) return;
    const percent = Math.round(steps.filter(step => step[3]).length / steps.length * 100);
    const head = element('header');
    head.append(element('h2', 'Smart profile'), element('strong', percent + '%'));
    const bar = element('progress');
    bar.max = 100;
    bar.value = percent;
    bar.setAttribute('aria-label', 'Profile complete');
    const next = element('div', null, 'smart-next');
    const button = rajanSocialButton(title, action);
    button.className = 'primary';
    next.append(element('p', text, 'muted'), button);
    card.replaceChildren(head, bar, next);
}

// ---------- The public copy ----------
// Until the newest Firestore rules are published, interests and links stay private. They are shared on a later visit.
const rajanShareLater = uid => 'rajan_share_profile:' + uid;
async function shareRajanSmartLater(uid, data) {
    if (localStorage.getItem(rajanShareLater(uid)) && data.username)
        await shareRajanProfileText(uid, data).catch(error => console.warn('Public profile:', error));
}
