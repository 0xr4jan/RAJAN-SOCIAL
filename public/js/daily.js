// Daily challenges, and the streak of days with at least one of them done.
// Everything is in the member's private settings (settings.daily), so nobody else sees it and no rule is needed.
// On purpose: no reminders, no ranking, nothing to buy or win, no challenge to message or follow someone, and a
// missed day each week does no harm. Members can be 13, and a streak must not be a reason to open the app.

Object.assign(RAJAN_ICONS, {
    flame: '<path d="M12 21.500c-4 0-6.800-2.700-6.800-6.500 0-3 1.800-4.800 3.300-6.700C9.800 6.600 10.500 5 10.300 2.500c3.500 1.300 5.500 4 5.500 7.200 0 .9-.2 1.700-.5 2.400 1-.3 1.700-1 2-2 1 1.300 1.500 3 1.500 4.900 0 3.800-2.800 6.500-6.800 6.500Z"/>'
});

// The first challenge of a day is a photo or Short about one of these. None asks for a face, a place or a risk.
const RAJAN_THEMES = ['something blue', 'the sky today', 'your favourite snack', 'a shadow', 'something round', 'a plant or a tree',
    'something old', 'your desk', 'a pattern', 'something tiny', 'a drawing you made', 'the colour yellow', 'a good book', 'something handmade',
    'light through a window', 'a cup of something', 'an animal', 'something that makes you smile', 'a reflection', 'the colour green',
    'something you cooked', 'clouds', 'your shoes', 'something soft', 'a thing in black and white', 'a song you like', 'something red', 'a game you play'];
// One easy challenge and one that takes a few words follow. [id, title, how many, what to do, icon, where it is done]
const RAJAN_EASY = [
    ['like', 'Like 3 posts you enjoy', 3, 'Posts of other members', 'like', () => showHome()],
    ['save', 'Save a post to see again', 1, 'Tap the bookmark below it', 'bookmark', () => showHome()],
    ['repost', 'Repost something you like', 1, 'Tap the two arrows below it', 'repost', () => showHome()]
];
const RAJAN_WORDS = [
    ['comment', 'Write a kind comment', 1, 'On a post of another member', 'comment', () => showHome()],
    ['story', 'Share a story', 1, 'It is gone after 24 hours', 'camera', () => pickRajanStory()],
    ['note', 'Write a note', 1, 'Tap the bubble above your photo', 'compose', () => showProfile()]
];

// Days as numbers, by the member's own calendar.
const rajanDayNumber = (day = rajanDay()) => Date.parse(day + 'T00:00:00Z') / 86400000;

function rajanChallenges(day) {
    return [
        ['create', 'Show ' + RAJAN_THEMES[day % RAJAN_THEMES.length], 1, 'Share a photo or a Short', 'plus', () => rajanCreate()],
        RAJAN_EASY[day % RAJAN_EASY.length],
        // Shifted each round, or the same two would always come together.
        RAJAN_WORDS[(day + Math.floor(day / 3)) % RAJAN_WORDS.length]
    ];
}

// What is saved, as it stands on this day.
function rajanDaily(saved = rajanSettings().daily || {}, day = rajanDayNumber()) {
    const {last = 0, rest = 0, streak = 0, best = 0, days = [], off = false} = saved;
    const canRest = day - 1 - rest >= 7;
    // Yesterday was missed, and the free day of this week covers it.
    const resting = last === day - 2 && canRest;
    return {
        off, best, last, rest, days, canRest, resting,
        done: saved.day === day ? saved.done || [] : [],
        // A last day after today comes from another time zone.
        streak: last >= day - 1 || resting ? streak : 0
    };
}
function finishRajanChallenge(saved, id, day) {
    const now = rajanDaily(saved, day);
    if (now.off || now.done.includes(id)) return saved;
    const next = {...saved, day, done: [...now.done, id]};
    if (now.last >= day) return next;
    const streak = now.streak + 1;
    return {...next, last: day, streak, best: Math.max(now.best, streak), days: [...now.days, day].slice(-7),
        ...(now.resting && {rest: day - 1})};
}

// How far a challenge with several steps is. Kept on this phone; what was finished is in the settings.
const rajanDailyKey = () => 'rajan_daily:' + auth.currentUser?.uid;
function rajanDailySteps(id, day) {
    try {
        const kept = JSON.parse(localStorage.getItem(rajanDailyKey()));
        return kept?.day === day && kept.steps[id] || [];
    } catch { return []; }
}

// Called after something was saved. It never stops or delays what the member was doing.
// item tells two steps apart, so that one post liked twice counts once.
function didRajanDaily(id, item = '') {
    countRajanDaily(id, item).catch(error => console.warn('Daily:', error));
}
async function countRajanDaily(id, item) {
    const day = rajanDayNumber(), uid = auth.currentUser?.uid;
    const challenge = rajanChallenges(day).find(([name]) => name === id);
    if (!uid || !challenge || rajanDaily().off || rajanDaily().done.includes(id)) return;
    const steps = [...new Set([...rajanDailySteps(id, day), item])];
    if (steps.length < challenge[2]) {
        let kept = {};
        try { kept = JSON.parse(localStorage.getItem(rajanDailyKey())) || {}; } catch {}
        try { localStorage.setItem(rajanDailyKey(), JSON.stringify({day, steps: {...(kept.day === day && kept.steps), [id]: steps}})); } catch {}
        paintRajanDaily();
        return;
    }
    await loadRajanMe(true);
    // Without the saved streak this would start a new one in its place.
    if (rajanMe?.uid !== uid || rajanMe.failed) return;
    let finished = false;
    await saveRajanSettings(({daily = {}}) => {
        const next = finishRajanChallenge(daily, id, day);
        finished = next !== daily;
        return {daily: next};
    });
    if (finished && auth.currentUser?.uid === uid) showRajanDailyDone();
}

function rajanStreakText(streak) { return streak + (streak === 1 ? ' day' : ' days'); }

function showRajanDailyDone() {
    const {done, streak} = rajanDaily();
    document.querySelector('.daily-done')?.remove();
    const note = element('p', null, 'daily-done');
    note.setAttribute('role', 'status');
    note.innerHTML = rajanIcon('flame');
    note.append(element('span', (done.length === 3 ? 'All challenges done for today!' : 'Challenge done!') + ' Streak: ' + rajanStreakText(streak)));
    // An open panel covers the page.
    ([...document.querySelectorAll('dialog[open]')].at(-1) || document.body).append(note);
    setTimeout(() => note.remove(), 3500);
}

// The row on Home, and an open panel.
function paintRajanDaily() {
    const row = document.getElementById('dailyRow');
    if (row) {
        const {off, done, streak} = rajanDaily();
        row.hidden = off || !rajanMe || rajanMe.uid !== auth.currentUser?.uid;
        const next = rajanChallenges(rajanDayNumber()).find(([id]) => !done.includes(id));
        const text = element('span');
        text.append(element('strong', 'Daily challenges'), element('small', next ? next[1] : 'All done for today'));
        row.innerHTML = rajanIcon('flame');
        row.append(text, element('span', done.length + ' of 3' + (streak ? ' · ' + rajanStreakText(streak) : ''), 'daily-count'));
    }
    document.querySelectorAll('dialog[open] .daily-box').forEach(drawRajanDaily);
}

function drawRajanDaily(box) {
    const day = rajanDayNumber();
    const {off, done, streak, best, days, rest, resting, canRest} = rajanDaily();
    const parts = [];
    if (!off) {
        const top = element('div', null, 'daily-streak');
        top.innerHTML = rajanIcon('flame');
        const text = element('div');
        text.append(element('strong', rajanStreakText(streak)), element('small', best > streak ? 'Streak · your best: ' + rajanStreakText(best) : 'Streak'));
        top.append(text);
        const week = element('ol', null, 'daily-week');
        for (let i = 6; i >= 0; i--) {
            const date = new Date((day - i) * 86400000);
            const on = days.includes(day - i), free = !on && (rest === day - i || (resting && i === 1));
            const item = element('li', null, on ? 'on' : free ? 'free' : '');
            item.setAttribute('aria-label', date.toLocaleDateString('en', {weekday: 'long', timeZone: 'UTC'}) + ': ' + (on ? 'done' : free ? 'free day' : 'not done'));
            item.innerHTML = '<i>' + (on ? rajanIcon('check') : '') + '</i>';
            item.append(element('span', date.toLocaleDateString('en', {weekday: 'narrow', timeZone: 'UTC'})));
            week.append(item);
        }
        const list = element('ul', null, 'daily-list');
        for (const [id, title, count, hint, icon, go] of rajanChallenges(day)) {
            const ready = done.includes(id);
            const item = element('li', null, ready ? 'done' : '');
            item.innerHTML = rajanIcon(ready ? 'check' : icon);
            const words = element('div');
            const steps = count > 1 && !ready ? rajanDailySteps(id, day).length + ' of ' + count + ' · ' : '';
            words.append(element('strong', title), element('small', ready ? 'Done' : steps + hint));
            item.append(words);
            if (!ready) {
                const button = rajanSocialButton('Go', () => { box.closest('dialog').close(); return go(); });
                button.setAttribute('aria-label', 'Go: ' + title);
                item.append(button);
            }
            list.append(item);
        }
        parts.push(top, week, element('h3', 'Today'), list, element('p', (done.length === 3 ? 'That is all for today. New ones come tomorrow. ' : 'One challenge a day is enough for the streak. ')
            + (canRest && !resting ? 'You can miss one day a week and keep it.' : 'Your free day of this week is used.'), 'muted note-hint'));
    }
    box.replaceChildren(...parts);
}

function dailyPanel() {
    const view = panel('Daily challenges');
    const box = element('div', null, 'daily-box');
    view.append(box, rajanSwitch('Daily challenges', 'Only you see your challenges and your streak. Off hides them and stops counting.', !rajanDaily().off, async on => {
        await loadRajanMe(true);
        if (!rajanMe || rajanMe.failed) throw new Error('Check your connection and try again.');
        await saveRajanSettings(({daily = {}}) => ({daily: {...daily, off: !on}}));
    }));
    drawRajanDaily(box);
}
