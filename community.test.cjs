// Offline app regression tests. Needs Java for the Firebase emulators.
// Run every test from the repository root with: npm ci && npm test
// The Firebase emulators handle auth, queries and writes. Network media, dialog,
// fullscreen, viewport and playback behavior are simulated, not browser tested.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const { JSDOM } = require('jsdom');
// Use Firestore's browser build, the one the site loads. The Node build streams over
// gRPC, and under load the emulator's stream breaks with "RESOURCE_EXHAUSTED: Received
// message larger than max". Node always picks the Node build, so swap the file here.
globalThis.XMLHttpRequest = new JSDOM('', { url: 'http://127.0.0.1/' }).window.XMLHttpRequest;
const Module = require('node:module');
const resolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  const file = resolve.call(this, request, ...rest);
  return request === '@firebase/firestore' ? file.replace('index.node.cjs.js', 'index.cjs.js') : file;
};
const f = require('firebase/compat/app');
require('firebase/compat/auth');
require('firebase/compat/firestore');
const emailOtpService = require('./email-otp-service.cjs');
// The emulators close a connection that was idle, sometimes just as the next request goes out on it.
// Such a request never arrived, so it is sent once more on a new connection.
const fetch = (...args) => globalThis.fetch(...args).catch(() => globalThis.fetch(...args));
const read = (rel) => fs.readFileSync((process.env.RAJAN_SOURCE || '.') + '/public/' + rel, 'utf8');
const html = read('index.html'),
  js = read('js/essentials.js') + read('js/kept.js') + read('js/accounts.js') + read('js/ads.js') + read('js/ai-caption.js') + read('js/app.js') + read('js/search.js') + read('js/username.js') + read('js/qr.js') + read('js/premium.js') + read('js/verify.js') + read('js/invite.js') + read('js/premium-more.js') + read('js/short-editor.js') + read('js/smart-profile.js') + read('js/member.js') + read('js/settings.js') + read('js/safety.js') + read('js/promote.js') + read('js/collab.js') + read('js/groups.js') + read('js/account-delete.js') + read('js/stories.js') + read('js/story-audio.js') + read('js/story-editor.js') + read('js/install.js') + read('js/share-video.js') + read('js/update.js') + read('js/translate-models.js') + read('js/translate.js') + read('js/daily.js') + read('js/privacy.js') + read('js/for-you.js') + read('js/live.js');
const projectId = 'demo-rajan-social';
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST,
  dbHost = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(require.resolve('@firebase/firestore'), /index\.cjs\.js$/);
assert(!Object.keys(require.cache).some((k) => k.includes('@grpc')), 'gRPC must not be loaded');
for (const host of [authHost, dbHost]) assert.match(host || '', /^127\.0\.0\.1:\d+$/);
const check = (ok, label) => {
  console.log(ok ? 'PASS' : 'FAIL', label);
  if (!ok) process.exitCode = 1;
};
const wait = async (pred, timeout = 5000) => {
  const start = Date.now();
  while (!(await pred())) {
    if (Date.now() - start > timeout) throw Error('test timeout: ' + pred);
    await new Promise((r) => setTimeout(r, 35));
  }
};
const removedVideos = [],
  clients = [],
  totals = { served: 0 };
const photo = 'data:image/jpeg;base64,/9j/2Q==';
const otpService = emailOtpService({ projectId, authHost, dbHost });
// Without the code service, signup falls back to Firebase's verification link.
const setup = async (handle, withCode, invitedBy) => {
  const app = f.initializeApp(
    { apiKey: 'demo-key', authDomain: projectId + '.firebaseapp.com', projectId },
    handle,
  );
  const auth = app.auth(),
    db = app.firestore();
  auth.useEmulator('http://' + authHost, { disableWarnings: true });
  db.useEmulator('127.0.0.1', Number(dbHost.split(':')[1]));
  const firebase = {
    apps: [app],
    auth: Object.assign(() => auth, { EmailAuthProvider: f.auth.EmailAuthProvider, Auth: { Persistence: { LOCAL: f.auth.Auth.Persistence.NONE } } }),
    firestore: Object.assign(() => db, {
      FieldPath: f.firestore.FieldPath,
      FieldValue: f.firestore.FieldValue,
      Timestamp: f.firestore.Timestamp,
    }),
  };
  const dom = new JSDOM(html, { url: 'https://example.test/RAJAN-SOCIAL/' + (invitedBy ? '#invite=' + invitedBy : ''), pretendToBeVisual: true });
  const w = dom.window,
    d = w.document;
  const el = (s) => d.querySelector(s),
    find = (label, root = d) =>
      Array.from(root.querySelectorAll('button')).find((b) => (b.getAttribute('aria-label') || b.textContent.trim()) === label);
  const alerts = [],
    media = [],
    watchers = [],
    painted = [],
    errors = [];
  let links = 0;
  const fakeFetch = async (url, opts) => {
    if (!opts.body) throw Error('no single reads in test');
    const body = JSON.parse(opts.body);
    if (url.startsWith('https://firestore.googleapis.com/') && /:(run(Aggregation)?Query|batchGet)$/.test(url)) {
      // Asked twice at most, as a browser does when the emulator has closed the connection it kept open.
      const send = (...args) => fetch(...args).catch(() => fetch(...args));
      const answer = await send(url.replace('https://firestore.googleapis.com', 'http://' + dbHost).replace('rajan-social-73292', projectId), {
        method: 'POST', headers: opts.headers, body: opts.body.replaceAll('rajan-social-73292', projectId),
      });
      if (answer.ok) totals.served++;
      return answer;
    }
    if (url.endsWith('/functions/v1/email-otp')) {
      if (!withCode) throw Error('service not set up');
      return otpService.call(opts.headers.Authorization.replace('Bearer ', ''), body);
    }
    if (body.action === 'delete') {
      removedVideos.push(body.path);
      return { ok: true, json: async () => ({}) };
    }
    if (body.action === 'get-view-url') {
      const r = (await db.collection('reels').doc(body.reelId).get()).data();
      return {
        ok: true,
        json: async () => ({
          signedUrl:
            new URL(url).origin + '/storage/v1/object/sign/rajan-reels/' + r.storagePath + '?token=mock' + ++links,
        }),
      };
    }
    throw Error('no external network in test');
  };
  class IO {
    constructor(fn, options) {
      this.fn = fn;
      this.options = options;
      watchers.push(this);
    }
    observe(target) {
      this.target = target;
    }
    unobserve() {}
    disconnect() {
      this.target = null;
    }
  }
  w.scrollTo = () => {};
  w.HTMLElement.prototype.scrollIntoView = () => {};
  w.IntersectionObserver = IO;
  w.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  w.HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new w.Event('close'));
  };
  w.HTMLMediaElement.prototype.play = async function () {
    media.push(['play', this]);
  };
  w.HTMLMediaElement.prototype.pause = function () {
    media.push(['pause', this]);
  };
  w.HTMLMediaElement.prototype.load = () => {};
  // jsdom decodes no images, so the photo picker and canvas are simulated.
  class FakeImage {
    width = 640;
    height = 480;
    set src(_) {
      setTimeout(() => this.onload(), 0);
    }
  }
  w.HTMLCanvasElement.prototype.getContext = () => ({ fillRect() { painted.push(this.fillStyle); }, drawImage() { painted.push('photo'); } });
  w.HTMLCanvasElement.prototype.toDataURL = () => photo;
  const ctx = {
    Image: FakeImage,
    FileReader: w.FileReader,
    URL: Object.assign(class extends URL {}, { createObjectURL: () => 'blob:test', revokeObjectURL() {} }),
    document: d,
    window: w,
    localStorage: w.localStorage,
    sessionStorage: w.sessionStorage,
    firebase,
    alert: (s) => alerts.push(s),
    confirm: () => true,
    console: { error: (s, e) => errors.push([s, e?.code]), warn: (s, e) => s === 'Direct read:' && console.log(s, e.message, e.cause?.code || ''), log: () => {} },
    navigator: w.navigator,
    location: w.location,
    fetch: fakeFetch,
    setTimeout: w.setTimeout.bind(w),
    clearTimeout: w.clearTimeout.bind(w),
    IntersectionObserver: IO,
    Event: w.Event,
    matchMedia: () => ({ matches: !!w.standalone }),
  };
  const api = Function(
    ...Object.keys(ctx),
    js +
      '\nreturn {privacyPanel,yourDataPanel,collectRajanCopy,saveRajanPrivacy,rajanMayWrite,deleteRajanMessage,dailyPanel,didRajanDaily,rajanChallenges,rajanDayNumber,showGroups,showGroup,showGroupLive,rajanGroupForm,sendRajanGroupPost,rajanGroupMembersPanel,rajanGroupBansPanel,blockRajanGroup,blockedPanel,reportsPanel,uploadPost,signup,login,showHome,showReels,switchRajanReels,showProfile,showSearch,searchUsers,saveStory,renderRajanStories,viewRajanStory,peopleList,publicCard,activityInbox,uploadRajanReel,openChatWithUser,showMessages,showChat,sendChatMessage,stopRajanChatListeners,stopRajanReelsListener,stopRajanPostsListener,switchRajanProfileTab,saveRajanReelDraft,saveRajanProfile,forgotPassword,savedPanel,changeRajanProfilePhoto,renderRajanNotes,showSettings,countRajanTime,installRajanApp,closeFriendsPanel,openRajanArchive,encodeRajanClip,decodeRajanClip,rajanLibraryTrack,addRajanCounted,openRajanStart,checkRajanDevice,devicesPanel,startRajanTour,shareRajanProfile,filterRajanSearch,loadRajanSafety,openRajanLink,deleteAccountPanel,openRajanAccount,deliverRajanMessage,rajanBack,changeUsernamePanel,changeRajanUsername,handleFor,removeRajanStory,loadRajanStories,saveRajanSettings,loadRajanPremium,saveRajanLook,toggleRajanPin,visitsPanel,analyticsPanel,supportPanel,ticketsPanel,inviteEarnPanel,inviteRewardsPanel,countRajanInviteDay,loadRajanMarks,verificationPanel,verifyRequestsPanel,openRajanReport,signupProfile:ensureRajanSignupProfile,promos:()=>rajanPromos,savedRajanWords,words:()=>rajanWords,trend:()=>rajanTrend,loadRajanCollabs,learnRajanCollab,collabs:()=>rajanCollabs};',
  )(...Object.values(ctx));
  const c = { api, w, d, db, auth, app, el, find, alerts, media, watchers, painted, errors, handle, pw: '' };
  clients.push(c);
  const email = handle + '@example.test',
    pw = randomUUID();
  el('#displayName').value = handle + ' test';
  el('#newUsername').value = handle.toUpperCase();
  el('#username').value = email;
  el('#password').value = c.pw = pw;
  await api.signup();
  if (withCode) {
    const { code } = otpService.mails.at(-1);
    const type = (value) => {
      el('#otpCode').value = value;
      return el('#otpCode').oninput();
    };
    check(el('.otp').textContent.includes(email) && !!auth.currentUser, 'signup opens the email code screen');
    await type(code === '111111' ? '222222' : '111111');
    check(el('.otp-status').textContent.includes('4 mauke') && !el('#feed'), 'a wrong code keeps the member out');
    await type([...code].map((digit) => String.fromCharCode(0x966 + Number(digit))).join(''));
  } else {
    if (!alerts.at(-1)?.includes('Account ban gaya'))
      throw Error('signup failed ' + JSON.stringify(errors) + ' ' + alerts.at(-1));
    const codes = await (
      await fetch('http://' + authHost + '/emulator/v1/projects/' + projectId + '/oobCodes')
    ).json();
    const item = codes.oobCodes.find((o) => o.email === email && o.requestType === 'VERIFY_EMAIL');
    if (!item) throw Error('emulated verification not found');
    await auth.applyActionCode(item.oobCode);
    await api.login();
  }
  await wait(() => find('I agree'));
  check(!el('#feed'), 'nobody gets in before accepting the terms');
  await find('I agree').onclick();
  await wait(() => el('#feed'));
  c.uid = auth.currentUser.uid;
  check(
    auth.currentUser.emailVerified &&
      w.localStorage.getItem('rajan_user') === handle + ' test' &&
      w.localStorage.getItem('rajan_username') === handle,
    handle + ' signup, verify, email login, stored name and normalized handle',
  );
  return c;
};
async function run() {
  const a = await setup('alpha'),
    b = await setup('bravo');
  const stamp = () => f.firestore.FieldValue.serverTimestamp();
  Object.defineProperty(a.el('#media'), 'files', {
    configurable: true,
    value: [new a.w.File(['photo'], 'photo.png', { type: 'image/png' })],
  });
  a.el('#caption').value = 'Demo photo';
  await a.api.uploadPost();
  check(a.el('#postUploadStatus').textContent === 'Post successfully saved!', 'app upload form saves a photo post');
  const post = (await a.db.collection('posts').where('userId', '==', a.uid).get()).docs[0].ref;
  const dailyOf = async (c) => (await c.db.collection('users').doc(c.uid).get()).data().settings?.daily;
  await wait(async () => (await dailyOf(a))?.done.includes('create'));
  await wait(() => a.el('#dailyRow .daily-count')?.textContent === '1 of 3 · 1 day');
  check(!a.el('#dailyRow').hidden && (await dailyOf(a)).streak === 1, 'a shared photo finishes a daily challenge and starts a streak');
  a.api.dailyPanel();
  check(a.d.querySelectorAll('.daily-list li.done').length === 1 && a.d.querySelectorAll('.daily-week .on').length === 1, 'the panel shows what is done today');
  const dailySwitch = a.el('dialog[open] [role=switch]');
  dailySwitch.checked = false;
  await dailySwitch.onchange();
  check(a.el('#dailyRow').hidden && !a.el('.daily-list') && (await dailyOf(a)).streak === 1, 'daily challenges can be switched off and the streak stays saved');
  a.el('dialog[open]').close();
  await wait(() => a.el('#feed article') && b.el('#feed article'));
  await a.find('More options').onclick();
  await b.find('More options').onclick();
  const ownerMenu = !!a.find('Delete post'),
    memberMenu = !!b.find('Delete post');
  a.el('dialog[open]').close();
  b.el('dialog[open]').close();
  check(
    ownerMenu && !memberMenu && b.el('.post-caption').textContent === 'alpha Demo photo',
    'photo feed visible and deletion control owner-only',
  );
  await b.find('Like').onclick();
  check(b.find('Unlike')?.textContent === '1', 'transactional photo like and total');
  await b.find('Comments').onclick();
  b.el('.social-actions textarea').value = 'Test comment';
  await b.find('Post').onclick();
  check(b.el('.social-actions').textContent.includes('@bravo: Test comment'), 'comment publication and view');
  await b.find('Save').onclick();
  check((await b.db.collection('users').doc(b.uid).get()).data().saved[0] === 'posts/' + post.id, 'photo saved to the private profile');
  b.api.showSearch();
  await wait(() => b.el('#exploreGrid img'));
  check(true, 'explore grid shows the newest photos');
  await b.api.savedPanel();
  await wait(() => b.el('dialog[open] .profile-grid-item img'));
  b.el('dialog[open]').close();
  check(true, 'saved photo opens from the saved list');
  b.el('#searchInput').value = ' ALPhA ';
  await b.api.searchUsers();
  await wait(() => b.find('Follow'));
  check(b.el('#searchResults').textContent.includes('@alpha'), 'username lookup with mixed case');
  await b.find('Follow').onclick();
  check(!!b.find('Following'), 'follow from search');
  const carolId = 'mutualMember';
  const ownerWrites = (writes) => fetch('http://' + dbHost + '/v1/projects/' + projectId + '/databases/(default)/documents:commit', {
    method: 'POST', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ writes }),
  });
  const docName = (path) => 'projects/' + projectId + '/databases/(default)/documents/' + path;
  const seed = (path, data) => ownerWrites([{ update: { name: docName(path), fields: Object.fromEntries(Object.entries(data).map(([key, stringValue]) => [key, { stringValue }])) } }]);
  const unseed = (path) => ownerWrites([{ delete: docName(path) }]);
  await seed('follows/' + b.uid + '_' + carolId, { followerId: b.uid, followingId: carolId });
  await seed('follows/' + carolId + '_' + a.uid, { followerId: carolId, followingId: a.uid });
  await b.api.publicCard(a.uid);
  check(
    b.el('dialog[open] h2').textContent === '@alpha' &&
      !!b.el('dialog[open] .profile-grid img') &&
      !b.el('dialog[open]').textContent.includes('@example.test'),
    'member profile shows author photo without private email',
  );
  await wait(() => b.el('.member-page .profile-stats button strong').textContent === '2');
  check(!b.el('.member-page .profile-bio').textContent, 'bio and link stay private until their owner saves them');
  await a.api.showProfile();
  a.el('#rajanEditBio').value = 'Safar aur chai';
  a.el('#rajanEditWebsite').value = 'example.com';
  check(a.el('#smartCard').textContent.includes('%'), 'the smart card shows how complete the profile is');
  for (const id of ['music', 'food', 'art', 'pets', 'cars']) a.el('[data-interest=' + id + ']').onclick();
  check(a.el('[data-interest=dance]').disabled, 'five interests are the most');
  a.find('Add another link').onclick();
  const [linkTitle, linkUrl] = a.d.querySelectorAll('.link-row input');
  linkTitle.value = 'My <b>shop</b>'; linkTitle.oninput();
  linkUrl.value = 'javascript:alert(1)'; linkUrl.oninput();
  await a.api.saveRajanProfile();
  check(!a.el('#rajanProfileEditor .primary').disabled && a.el('#rajanEditLinks').value.includes('javascript'), 'an unsafe link is not saved');
  linkUrl.value = 'shop.example.com'; linkUrl.oninput();
  await a.api.saveRajanProfile();
  b.el('dialog[open]').close();
  await b.api.publicCard(a.uid);
  await wait(() => b.el('.member-page .profile-bio').textContent.includes('example.com'));
  check(b.el('.member-page .profile-bio').textContent.includes('Safar aur chai'), 'saved bio and link show on the profile');
  check(b.d.querySelectorAll('.member-page .interest').length === 5, 'interests show on the profile');
  check([...b.d.querySelectorAll('.member-page .profile-bio a')].some((link) => link.href === 'https://shop.example.com/' && link.textContent === 'My <b>shop</b>'), 'more links show as plain text');
  check(b.el('.member-page .profile-summary > strong').textContent === 'alpha test', 'the profile shows the full name');
  await wait(() => !b.el('.followed-by').hidden);
  check(b.el('.followed-by').textContent.includes('Followed by unknown'), 'accounts I follow that also follow the member are named');
  await unseed('follows/' + b.uid + '_' + carolId);
  await unseed('follows/' + carolId + '_' + a.uid);
  await b.find('Following', b.el('.member-page')).onclick();
  check(!!b.find('Unfollow') && !!b.find('Mute', b.d.querySelectorAll('dialog[open]')[1]), 'Following opens a menu first');
  await b.find('Unfollow').onclick();
  await wait(() => b.find('Follow', b.el('.member-page')));
  await b.find('Follow', b.el('.member-page')).onclick();
  await b.find('New posts: off').onclick();
  await b.find('Turn on').onclick();
  check(!!b.find('New posts: on'), 'the bell remembers this member');
  await b.api.saveRajanSettings({ bells: { [a.uid]: 1 } });
  await b.api.activityInbox();
  check([...b.d.querySelectorAll('.rs-event')].some((row) => row.textContent.includes('alpha') && row.textContent.includes('shared a new photo')), 'their new photos show in Notifications');
  [...b.d.querySelectorAll('dialog')].at(-1).close();
  await b.find('New posts: on').onclick();
  await b.find('Turn off').onclick();
  check(!!b.find('New posts: off'), 'and forgets them again');
  await b.find('Tagged shorts', b.el('.member-page')).onclick();
  check(b.el('.profile-none').textContent === 'No tagged shorts yet', 'an empty tab says so');
  b.el('dialog[open]').close();
  await a.api.activityInbox();
  const alerts = a.el('dialog[open]').textContent;
  check(
    ['followed you', 'liked your photo', 'commented on your photo'].every((label) => alerts.includes(label)),
    'in-app follow, like, comment notifications',
  );
  a.el('dialog[open]').close();
  await a.api.peopleList(a.uid, 'followingId');
  check(a.el('dialog[open] .person strong').textContent === '@bravo', 'followers list');
  a.el('dialog[open]').close();
  await b.api.peopleList(b.uid, 'followerId');
  check(b.el('dialog[open] .person strong').textContent === '@alpha', 'following list');
  b.el('dialog[open]').close();
  await a.api.saveStory(photo, null);
  b.api.showHome();
  await wait(() => b.el('#storiesList small'));
  check(b.el('#storiesList').textContent.includes('@alpha'), '24h story appears for a second verified user');
  await b.el('#storiesList .story:nth-child(2)').onclick();
  check(
    !!b.el('.story-view[open] .story-photo') && !b.find('More') && !!b.find('Send a like'),
    'photo story opens full screen without owner controls',
  );
  b.el('.story-bar input').value = 'Nice view';
  await b.find('Send').onclick();
  await b.find('Send a like').onclick();
  await b.find('Send a like').onclick();
  const replies = await b.db.collection('chats').doc([a.uid, b.uid].sort().join('_')).collection('messages').orderBy('createdAt').get();
  check(
    replies.docs.map((m) => m.data().text).join('|') === 'Replied to your story: Nice view|Reacted to your story: ❤️',
    'story reply and a single heart arrive as messages',
  );
  b.el('dialog[open]').close();
  await a.api.showProfile();
  await wait(() => a.el('#profileFollowersCount').textContent !== '—');
  check(
    a.el('#profileFollowersCount').textContent === '1' && a.el('#profileFollowingCount').textContent === '0',
    'profile counts followers correctly',
  );

  check(
    a.el('#profilePostCount').textContent === '1' && !!a.el('#profileGrid img'),
    'own photo count and grid after opening profile',
  );
  await a.el('#profileGrid button').onclick();
  check(
    !!a.el('dialog[open] img') && a.el('dialog[open]').textContent.includes('Demo photo') && !!a.find('Comments'),
    'own photo opens with correct caption and social actions',
  );
  a.el('dialog[open]').close();
  await b.api.showProfile();
  check(
    b.el('#profilePostCount').textContent === '0' && !b.el('#profileGrid img'),
    'own gallery excludes the other member’s photos',
  );
  a.api.showReels();
  a.el('#rajanReelCaption').value = 'Reel demo';
  a.api.saveRajanReelDraft();
  a.api.showHome();
  a.api.showReels();
  check(a.el('#rajanReelCaption').value === 'Reel demo', 'reel draft preserved across navigation');
  a.el('#rajanReelUrl').value = 'https://example.test/film.mp4';
  a.el('#rajanReelStory').checked = true;
  a.el('#rajanReelPollQuestion').value = 'Options?';
  a.el('#rajanReelPollA').value = 'A';
  a.el('#rajanReelPollB').value = 'B';
  a.el('#rajanReelTags').value = '#demo';
  a.el('#rajanReelPeople').value = '@Bravo, @bravo2';
  a.el('#rajanReelAI').checked = true;
  await a.api.uploadRajanReel();
  await wait(() => a.el('#reelsList .reel-card'));
  check(
    a.alerts.at(-1).includes('Shared to your story') &&
      a.d.querySelectorAll('.reel-poll-option').length === 2 &&
      a.el('.reel-details').textContent.includes('AI-generated'),
    'publish direct reel with poll, AI label, tags and story',
  );
  b.api.showHome();
  await wait(() => b.el('#storiesList .story:nth-child(2) strong'));
  await b.el('#storiesList .story:nth-child(2)').onclick();
  await wait(() => b.el('dialog[open] video')?.src);
  check(
    b.el('dialog[open] video')?.src === 'https://example.test/film.mp4',
    'replacement reel story loads for viewer',
  );
  b.el('dialog[open]').close();
  const reelDoc = (await a.db.collection('reels').get()).docs[0];
  const privateReel = {
    ...reelDoc.data(),
    storagePath: a.uid + '/12345678-1234-1234-1234-123456789abc.mp4',
    videoUrl: '',
    createdAt: stamp(),
  };
  await a.api.addRajanCounted('reels', a.db.collection('reels').doc(), privateReel);
  b.api.showReels();
  await wait(() => b.el('.reel-card video:not([src])'));
  const v = b.el('.reel-card video:not([src])'),
    obs = b.watchers.at(-1);
  obs.fn([{ target: v, intersectionRatio: 0.95 }]);
  await wait(() => v.parentNode.querySelector('.load-reel').textContent === 'REFRESH VIDEO');
  check(
    v.muted && b.media.some(([s, t]) => s === 'play' && t === v),
    'private reel autoplay request uses mock signed playback URL',
  );
  const hide = (hidden) => {
    Object.defineProperty(b.d, 'hidden', { value: hidden, configurable: true });
    b.d.dispatchEvent(new b.w.Event('visibilitychange'));
  };
  const plays = () => b.media.filter(([s, t]) => s === 'play' && t === v).length;
  let playsBefore = plays();
  hide(true);
  hide(false);
  check(plays() === playsBefore + 1, 'a short goes on when the app is in front again');
  // The phone's own data saver does not stop autoplay; the switch in Social's settings does.
  Object.defineProperty(b.w.navigator, 'connection', { value: { saveData: true }, configurable: true });
  playsBefore = plays();
  obs.fn([{ target: v, intersectionRatio: 0.95 }]);
  check(plays() === playsBefore + 1, 'a short plays by itself with the data saver of the phone on');
  delete b.w.navigator.connection;
  obs.fn([{ target: v, intersectionRatio: 0.1 }]);
  check(b.media.at(-1)[0] === 'pause', 'autoplay pauses on scroll');
  // The link of a video that was prepared ahead can expire before the member gets to it.
  b.api.showReels();
  await wait(() => b.el('.reel-card video:not([src])'));
  const early = b.el('.reel-card video:not([src])');
  await early.closest('.reel-card').prepareVideo();
  const expired = early.src;
  Object.defineProperty(early, 'error', { value: { code: 4 } });
  early.dispatchEvent(new b.w.Event('error'));
  early.parentNode.querySelector('.load-reel').click();
  await wait(() => early.parentNode.querySelector('.load-reel').textContent === 'REFRESH VIDEO');
  check(early.src.includes('token=') && early.src !== expired, 'a retry asks for a new video link');
  const poll = () => b.el('.reel-poll'),
    [voteA, voteB] = b.d.querySelectorAll('.reel-poll-option');
  check(!poll().textContent.includes('%'), 'poll results stay hidden before voting');
  await voteA.onclick();
  check(
    voteA.textContent === 'A1 · 100%' && voteA.getAttribute('aria-pressed') === 'true',
    'member votes in a reel poll',
  );
  await voteB.onclick();
  check(
    voteA.textContent === 'A0 · 0%' &&
      voteB.textContent === 'B1 · 100%' &&
      voteA.getAttribute('aria-pressed') === 'false',
    'changed vote replaces the first one',
  );
  a.api.showReels();
  await wait(() => a.el('.reel-poll')?.textContent.includes('B1 · 100%'));
  check(true, 'reel owner sees results without voting');
  await b.api.switchRajanReels('friends');
  await wait(() => b.el('#reelsList .reel-card'));
  check(b.d.querySelectorAll('#reelsList .reel-card').length === 2, 'friends tab shows reels of followed members');
  await a.api.switchRajanReels('friends');
  await wait(() => a.el('#reelsList .empty')?.textContent.includes('follow'));
  check(!a.el('#reelsList .reel-card'), 'friends tab is empty for a member who follows nobody');
  await b.api.switchRajanReels('all');
  await wait(() => b.el('#reelsList .reel-card'));
  await b.find('Share').onclick();
  check(b.alerts.at(-1).includes('#reel=' + b.el('.reel-card').dataset.id), 'share gives a link to the reel');
  // A single tap pauses a Short only when no second tap follows. A double tap likes it and never unlikes it.
  const reelTap = b.el('.reel-tap'), reelVideo = b.el('.reel-card video');
  const press = (...times) => times.forEach((timeStamp) => reelTap.onclick({ detail: 1, timeStamp, clientX: 50, clientY: 90 }));
  const videoCalls = () => b.media.filter(([, video]) => video === reelVideo).length;
  const callsBefore = videoCalls();
  press(1000, 1150);
  check(b.find('Unlike') && b.el('.reel-card .like-burst')?.style.left === '50px', 'a double tap shows a heart at the finger and fills the like at once');
  await wait(() => b.find('Unlike')?.textContent === '1');
  press(3000, 3150);
  await new Promise((r) => setTimeout(r, 400));
  check(b.find('Unlike')?.textContent === '1' && videoCalls() === callsBefore, 'another double tap keeps the like, and the video goes on');
  await b.find('Unlike').onclick();
  check(b.find('Like')?.textContent === '0', 'the button still takes the like away');
  await b.find('Like').onclick();
  await b.find('Comments').onclick();
  b.el('.social-actions textarea').value = 'Nice demo';
  await b.find('Post').onclick();
  check(
    b.find('Unlike')?.textContent === '1' && b.el('.social-actions').textContent.includes('@bravo: Nice demo'),
    'like and comment on reel',
  );
  await b.api.showProfile();
  await b.api.switchRajanProfileTab('tagged', b.el('.profile-tabs button:nth-child(4)'));
  check(b.d.querySelectorAll('#profileGrid .profile-grid-item').length === 2, 'tagged tab lists reels that tag the member');
  await b.el('#profileGrid .profile-grid-item').onclick();
  check(!!b.el('dialog[open] video'), 'tagged reel from another member opens');
  const openShort = b.el('dialog[open]:has(.video-tap)');
  for (const timeStamp of [1000, 1150]) openShort.querySelector('.video-tap').onclick({ detail: 1, timeStamp, clientX: 50, clientY: 90 });
  check(openShort.querySelector('.like-burst') && b.find('Unlike', openShort), 'a double tap also likes a Short opened from a profile');
  await wait(() => b.find('Unlike', openShort)?.textContent === '1');
  b.el('dialog[open]').close();
  b.api.showReels();
  await wait(() => b.el('.load-reel'));
  await a.api.showProfile();
  await a.api.switchRajanProfileTab('tagged', a.el('.profile-tabs button:nth-child(4)'));
  check(a.el('#profileGrid').textContent === 'No tagged shorts yet.', 'tagged tab is empty for an untagged member');
  await a.api.switchRajanProfileTab('reels', a.el('.profile-tabs button:nth-child(2)'));
  check(
    !a.el('#profileGrid').textContent.includes('Your shorts will appear here.') &&
      a.el('#profileGrid').children.length === 2,
    'own reels tab displays both reels',
  );
  const tiles = [...a.d.querySelectorAll('#profileGrid .profile-grid-item')];
  const formats = new Set();
  for (const tile of tiles) {
    await tile.onclick();
    const video = a.el('dialog[open] video');
    if (video) formats.add(new URL(video.src).hostname === 'example.test' ? 'direct' : 'private');
    a.el('dialog[open]').close();
  }
  check(
    formats.has('direct') && formats.has('private'),
    'preview both a direct and a mock-signed private reel in the profile',
  );
  await Promise.all(
    ['reels', 'posts', 'reels', 'posts'].map((k) =>
      a.api.switchRajanProfileTab(k, a.el('.profile-tabs button:nth-child(' + (k === 'posts' ? 1 : 2) + ')')),
    ),
  );
  check(
    a.d.querySelectorAll('#profileGrid img').length === 1 &&
      a.d.querySelectorAll('#profileGrid button').length === 1,
    'rapid switches keep only the selected tab',
  );
  const chatId = [a.uid, b.uid].sort().join('_');
  // The story reply above reached alpha as a message request, so accept it first.
  await a.db.collection('chats').doc(chatId).update({ ['lastReadAt.' + a.uid]: stamp() });
  await a.api.openChatWithUser(b.uid, 'bravo');
  await wait(() => a.el('#chatText'));
  a.el('#chatText').value = 'Hello test';
  await a.api.sendChatMessage(chatId);
  b.api.showMessages();
  await wait(() => b.el('#chatList').textContent.includes('Hello test'));
  check(b.el('.unread-dot').getAttribute('aria-label') === 'New message', 'private message delivered and unread');
  await b.api.showChat(chatId, 'alpha');
  await wait(() => b.el('#chatMessages').textContent.includes('Hello test'));
  b.el('#chatText').value = 'Reply';
  await b.api.sendChatMessage(chatId);
  await wait(() => a.el('#chatMessages').textContent.includes('Reply'));
  await wait(() => a.el('#chatMessages').textContent.includes('Seen'));
  check(true, 'two-way live chat and read receipts');
  const enter = (keyCode) => b.el('#chatText').dispatchEvent(new b.w.KeyboardEvent('keydown', { key: 'Enter', keyCode, isComposing: true }));
  b.el('#chatText').value = 'Namaste ji';
  enter(229);
  check(b.el('#chatText').value === 'Namaste ji', 'Enter that confirms a typed word does not send the message');
  enter(13);
  check(b.el('#chatText').value === '', 'Enter on an Android keyboard sends it');
  await wait(() => a.el('#chatMessages').textContent.includes('Namaste ji') && !b.el('#sendChatBtn').disabled);
  // Seen only once the member is looking at the app again.
  // Asked past Firebase's library: for a chat that is open on a screen, the library answers with what that screen has,
  // which can be older than the server's.
  const chatTimes = async () => {
    const url = 'http://' + dbHost + '/v1/projects/' + projectId + '/databases/(default)/documents/chats/' + chatId;
    const ask = () => fetch(url, { headers: { Authorization: 'Bearer owner' } });
    const { fields } = await (await ask().catch(ask)).json();
    return { read: fields.lastReadAt.mapValue.fields[a.uid].timestampValue, message: fields.lastMessageAt.timestampValue };
  };
  const readByA = async () => Date.parse((await chatTimes()).read);
  await wait(async () => { const { read, message } = await chatTimes(); return Date.parse(read) >= Date.parse(message); });
  // Alpha sends one receipt per message. The first can satisfy the line above while the second is still on its way.
  await a.db.waitForPendingWrites();
  const readBefore = await readByA();
  Object.defineProperty(a.d, 'hidden', { value: true, configurable: true });
  b.el('#chatText').value = 'Kahan ho?';
  await b.api.sendChatMessage(chatId);
  await wait(() => a.el('#chatMessages').textContent.includes('Kahan ho?'));
  const unseen = (await readByA()) === readBefore;
  delete a.d.hidden;
  a.d.dispatchEvent(new a.w.Event('visibilitychange'));
  await wait(async () => (await readByA()) > readBefore);
  check(unseen, 'a message that arrives in the background is marked as seen only when the member is back');
  b.find('Chat options').onclick();
  check(b.api.rajanBack() && !b.el('dialog[open]') && !!b.el('#chatText'), 'Back in the Android app closes the open panel first');
  check(b.api.rajanBack() && !!b.el('#chatList') && b.api.rajanBack() && !!b.el('#feed') && !b.api.rajanBack(), 'then it goes back screen by screen, and leaves the app on Home');
  a.api.showHome();
  b.api.showHome();
  await wait(() => a.el('#storiesList small'));
  check(a.el('.my-story small').textContent === 'Your story' && !a.el('#storiesList').textContent.includes('@alpha') && !!a.find('Add story'), '"Your story" on Home opens the own story and keeps a button to add one');
  await a.el('.my-story .story').onclick();
  await a.find('Mention').onclick();
  await wait(() => a.el('.rs-panel .empty')?.textContent.includes('Follow someone'));
  a.el('.rs-panel').close();
  await a.find('More').onclick();
  await a.find('Remove story').onclick();
  check(a.el('.story-view[open]') && a.d.querySelectorAll('.story-progress span').length === 1, 'the photo and the reel story were both kept');
  await a.find('More').onclick();
  await a.find('Remove story').onclick();
  await wait(() => !a.el('#storiesList small'));
  await b.api.renderRajanStories();
  check(!b.el('#storiesList small'), 'owner removes story for both users');

  const wave = Float32Array.from({ length: 32000 }, (_, i) => 0.4 * Math.sin(i / 12));
  const clip = a.api.encodeRajanClip(wave);
  const heard = a.api.decodeRajanClip(clip);
  const noise = wave.reduce((sum, v, i) => sum + (v - heard[i]) ** 2, 0) / wave.reduce((sum, v) => sum + v * v, 0);
  check(clip.length < 22000 && heard.length === 32000 && noise < 0.001, 'a sound clip survives packing');

  const track = (license, extra) => a.api.rajanLibraryTrack({ title: 'File:Raga Yaman.ogg', videoinfo: [{
    url: 'https://upload.wikimedia.org/a/Raga.ogg', mime: 'application/ogg', duration: 90,
    derivatives: [{ src: 'https://upload.wikimedia.org/t/Raga.ogg.mp3', type: 'audio/mpeg' }],
    extmetadata: { LicenseShortName: { value: license }, Artist: { value: '<a href="//x">A. Artist</a>' }, ...extra } }] });
  const good = track('CC BY 4.0');
  check(
    good.name === 'Raga Yaman' && good.src.endsWith('.mp3') && good.credit.artist === 'A. Artist' &&
      good.credit.page === 'https://commons.wikimedia.org/wiki/File:Raga_Yaman.ogg' && !!track('CC0') && !!track('Public domain') &&
      !track('CC BY-SA 4.0') && !track('GFDL') && !track('CC BY-NC 2.0') && !track('CC BY 4.0', { Artist: { value: '' } }),
    'the music library offers only reusable licences, with the artist named',
  );

  // bravo shares with Close Friends: alpha sees it only while on the list.
  const closeStory = { caption: 'Sirf doston ke liye', music: { name: 'My tune', tune: 'own' }, audio: clip, close: true };
  await b.api.saveStory(photo, null, closeStory);
  await a.api.renderRajanStories();
  check(!a.el('#storiesList small'), 'a member outside the list does not see the Close Friends story');
  b.api.closeFriendsPanel();
  await wait(() => b.find('Add @alpha'));
  await b.find('Add @alpha').onclick();
  await a.api.renderRajanStories();
  await wait(() => a.el('#storiesList .close-friends'));
  await a.el('#storiesList .close-friends').onclick();
  check(
    a.el('.story-view').textContent.includes('Sirf doston ke liye') && a.el('.story-view').textContent.includes('My tune') &&
      !!a.el('.close-badge') && !a.find('Share story'),
    'a listed member opens the story with its caption and music, without a share link',
  );
  a.el('.story-view').close();
  await b.find('Remove @alpha').onclick();
  b.el('.rs-panel[open]').close();
  await a.api.renderRajanStories();
  check(!a.el('#storiesList .story:nth-child(2)'), 'removing a member from the list hides the story from them');
  await b.api.saveStory(photo, null, { caption: 'Sabke liye', music: { name: 'Chill evening', tune: 'chill' } });
  await b.api.saveStory(photo, null, { caption: 'Doosri' });
  await a.api.renderRajanStories();
  await a.el('#storiesList .story:nth-child(2)').onclick();
  check(
    a.el('.story-caption').textContent === 'Sabke liye' && !a.el('.close-badge') &&
      a.d.querySelectorAll('.story-progress span').length === 2,
    'two public stories play in order, without the Close Friends one',
  );
  await a.find('Send a like').onclick();
  await a.find('Next story').onclick();
  check(a.el('.story-caption').textContent === 'Doosri' && !a.el('.story-bar .liked'), 'tapping moves to the next story of the same member');
  a.el('.story-view').close();
  await a.api.renderRajanStories();
  check(!!a.el('#storiesList .story.seen'), 'a watched story gets a grey ring');

  await b.api.renderRajanStories();
  await b.el('#storiesList .my-story .story').onclick();
  check(b.d.querySelectorAll('.story-progress span').length === 3, 'the author sees public and Close Friends stories together');
  await b.find('Next story').onclick();
  await wait(() => b.find('Activity, views: 1'));
  check(b.el('.story-views').textContent === '1', "the author sees the number of viewers on the story itself");
  await b.find('Activity, views: 1').onclick();
  const page = b.el('.activity-page');
  await wait(() => page.querySelector('.person'));
  check(
    page.querySelector('.activity-facts').textContent.includes('1 view') && page.textContent.includes('@alpha') && !!page.querySelector('.viewer-heart'),
    'the author sees who viewed the story and who sent a like',
  );
  const stripTiles = page.querySelectorAll('.activity-strip button');
  check(stripTiles.length === 4 && stripTiles[1].getAttribute('aria-pressed') === 'true' && !!b.find('Add story', page), 'the activity page shows every story of the author and a tile to add one');
  await stripTiles[0].onclick();
  await wait(() => page.textContent.includes('No one has seen this story yet.'));
  await page.querySelectorAll('.activity-strip button')[1].onclick();
  await wait(() => page.querySelector('.person'));
  b.el('.rs-panel[open]').close();
  await b.find('Highlight').onclick();
  b.el('.highlight-form input').value = 'Safar';
  await b.find('Create', b.el('.highlight-form')).onclick();
  await b.find('More').onclick();
  await b.find('Remove story').onclick();
  check(b.d.querySelectorAll('.story-progress span').length === 2, 'removing one story keeps the others');
  b.el('.story-view').close();
  check((await b.db.collection('highlights').doc(b.uid).collection('sets').limit(30).get()).size === 0, 'a highlight goes away with its last story');
  await b.api.openRajanArchive();
  await b.el('.archive-grid button').onclick();
  b.el('.highlight-form input').value = 'Yaadein';
  await b.find('Create', b.el('.highlight-form')).onclick();
  await a.api.publicCard(b.uid);
  await wait(() => a.el('.highlights .story'));
  await a.el('.highlights .story').onclick();
  check(
    a.el('.story-view').textContent.includes('Yaadein') && a.el('.story-caption').textContent === 'Doosri' && !a.find('Share story'),
    'another member opens the highlight from the profile',
  );
  a.d.querySelectorAll('dialog').forEach((dialog) => dialog.close());
  await b.api.openRajanArchive();
  await b.el('.archive-grid button').onclick();
  await b.find('Delete selected').onclick();
  await a.api.renderRajanStories();
  check(!a.el('#storiesList .story:nth-child(2)'), 'deleting the last public story clears the circle for others');
  // A story saved by a version from before view counts has no entry of its own to count on.
  b.d.querySelectorAll('dialog').forEach((dialog) => dialog.close());
  const oldStory = b.db.collection('stories').doc(b.uid);
  await oldStory.set({ username: 'bravo', photo, reelId: null, createdAt: stamp() });
  await b.api.showProfile();
  await wait(() => b.el('.profile-avatar-wrap .story-ring:not(.none)'));
  await b.el('.profile-avatar-wrap .story-ring').onclick();
  check(!!b.el('.story-view') && b.el('.story-views').textContent === '–', 'the profile photo opens the own story, and an old story shows the eye too');
  await b.el('.story-bar button').onclick();
  check(b.el('.activity-rows').textContent.includes('before Social counted views'), 'an old story explains why it has no count');
  b.d.querySelectorAll('dialog').forEach((dialog) => dialog.close());
  await oldStory.delete();
  await b.api.showHome();
  await wait(() => b.find('Comments'));
  await b.find('Comments').onclick();
  await b.find('Delete').onclick();
  // This card has not heard yet that the member likes the photo.
  await b.find('Like').onclick();
  check(b.find('Unlike')?.textContent === '1', 'a tap on a heart that still looks empty keeps the like');
  await b.find('Unlike').onclick();
  check(
    b.el('.social-actions').textContent.includes('No comments') && b.find('Like')?.textContent === '0',
    'comment deletion and unlike',
  );
  b.api.showSearch();
  b.el('#searchInput').value = 'alpha';
  await b.api.searchUsers();
  await wait(() => b.find('Following'));
  await b.find('Following').onclick();
  check(!!b.find('Follow'), 'unfollow');
  await post.delete();
  a.api.showHome();
  await wait(() => !a.el('#feed article:not(.feed-short)'));
  check(true, 'owner photo removal updates feed');
  // Lets the test share more than a member may in one day.
  const resetLimit = (uid) => fetch('http://' + dbHost + '/v1/projects/' + projectId + '/databases/(default)/documents/limits/' + uid, {
    method: 'DELETE', headers: { Authorization: 'Bearer owner' },
  });
  for (let i = 1; i <= 14; i++)
    await a.api.addRajanCounted('posts', a.db.collection('posts').doc('photo' + i), {
      userId: a.uid,
      displayName: 'alpha test',
      username: 'alpha',
      caption: 'Photo ' + i,
      mediaData: photo,
      mediaType: 'image/jpeg',
      createdAt: stamp(),
    });
  await a.api.showProfile();
  check(
    a.el('#profilePostCount').textContent === '14' &&
      a.d.querySelectorAll('#profileGrid img').length === 12 &&
      !!a.find('Show more'),
    'the first page already shows the exact total',
  );
  const numbers = (c, grid) => [...c.d.querySelectorAll(grid + ' img')].map((img) => /^Photo (\d+)$/.exec(img.alt)?.[1]).join();
  const newest = (last) => Array.from({ length: 15 - last }, (_, i) => 14 - i).join();
  check(numbers(a, '#profileGrid') === newest(3), 'the first page holds the newest photos ' + numbers(a, '#profileGrid'));
  await a.find('Show more').onclick();
  check(numbers(a, '#profileGrid') === newest(1) && !a.find('Show more'), 'the last page goes on in order');
  b.d.querySelectorAll('dialog').forEach((dialog) => dialog.close());
  await b.api.publicCard(a.uid);
  check(numbers(b, 'dialog[open] .profile-grid') === newest(3), 'others see the newest photos first');
  await b.find('Show more', b.el('dialog[open]')).onclick();
  check(numbers(b, 'dialog[open] .profile-grid') === newest(1) && b.find('Show more', b.el('dialog[open]')).hidden, 'and can go on to the oldest');
  b.d.querySelectorAll('dialog').forEach((dialog) => dialog.close());
  await a.api.switchRajanProfileTab('reels', a.el('.profile-tabs button:nth-child(2)'));
  check(a.el('#profilePostCount').textContent === '14', 'reels never overwrite photo count');
  // Views, reposts, shared profile photos, notes and message requests.
  const seen = (c, selector) => {
    const target = c.el(selector);
    // The reel autoplay observer is the one with options.
    c.watchers.filter((w) => !w.options).forEach((w) => w.fn([{ target, isIntersecting: true }]));
  };
  // The feed can redraw once more when the server answers, so look again until it settles.
  const look = (c, root, ready) =>
    wait(() => {
      if (ready()) return true;
      seen(c, root + ' .social-actions');
      return false;
    });
  // Photos load in pages as the end of the feed comes near, so keep reaching for the end.
  const allPhotos = (c) =>
    wait(() => {
      const end = c.el('#feed .feed-more');
      if (c.el('#feed article') && !end) return true;
      if (end) c.watchers.filter((w) => w.target === end).forEach((w) => w.fn([{ target: end, isIntersecting: true }]));
      return false;
    });
  const views = (c, root) => c.el(root + ' .views:not([hidden])')?.textContent;
  a.api.showHome();
  await wait(() => a.el('#feed article'));
  await look(a, '#feed', () => views(a, '#feed'));
  check(views(a, '#feed') === '0', 'the owner does not add a view');
  b.api.showHome();
  await wait(() => b.el('#feed article'));
  await look(b, '#feed', () => views(b, '#feed') === '1');
  b.api.showHome();
  await wait(() => b.el('#feed article'));
  await look(b, '#feed', () => views(b, '#feed') && !b.find('Repost').hidden);
  check(views(b, '#feed') === '1', 'a second look by the same member adds no view');
  b.api.showReels();
  await wait(() => b.el('#reelsList .reel-card'));
  await look(b, '#reelsList', () => views(b, '#reelsList'));
  const beforePlay = views(b, '#reelsList');
  b.el('#reelsList video').dispatchEvent(new b.w.Event('playing'));
  await wait(() => views(b, '#reelsList') === '1');
  check(beforePlay === '0', 'a reel counts a view only when it plays');
  const ownerId = (await b.db.collection('reels').doc(b.el('#reelsList .reel-card').dataset.id).get()).data().userId;
  const author = clients.find((c) => c.auth.currentUser?.uid === ownerId);
  author.api.showProfile();
  await wait(() => author.el('#creatorEarnings .earning-total'));
  author.el('#creatorEarnings header button').onclick();
  await wait(() => author.el('#creatorEarnings .earning-total')?.textContent.startsWith('1 /'));
  check(author.el('.earning-status').textContent === '999 more views to become eligible', 'Creator Earnings adds up the views of the own Shorts');

  // Shorts stand between the photos on Home. A video is asked for only while it is on screen.
  b.api.showHome();
  await allPhotos(b);
  await wait(() => b.el('#feed .feed-short'));
  const feedShort = b.el('#feed .feed-short'), feedVideo = feedShort.querySelector('video');
  const onScreen = (ratio) => b.watchers.filter((w) => w.target && w.options?.threshold?.length)
    .forEach((w) => w.fn([{ target: feedVideo, isIntersecting: ratio > 0, intersectionRatio: ratio }]));
  check(!b.el('#feed video[src]') && feedVideo.muted && feedVideo.preload === 'none', 'Shorts on Home load nothing until they are on screen');
  onScreen(1);
  onScreen(0);
  await new Promise((r) => setTimeout(r, 400));
  check(!feedVideo.getAttribute('src'), 'a Short that is scrolled past is not downloaded');
  onScreen(1);
  await wait(() => feedVideo.getAttribute('src'));
  check(b.media.some(([what, video]) => what === 'play' && video === feedVideo), 'a Short on Home plays when it is on screen');
  feedShort.querySelector('.short-open').onclick();
  await wait(() => b.d.querySelectorAll('#reelsList .reel-card').length > 1);
  const order = [...b.d.querySelectorAll('#reelsList .reel-card')].map((node) => node.dataset.id);
  check(order[0] === feedShort.dataset.id && new Set(order).size === order.length, 'a tap on it opens the Shorts player with that Short first');
  b.api.rajanBack();
  await wait(() => b.el('#feed .feed-short'));
  check([...b.d.querySelectorAll('#feed .feed-short')].some((node) => node.dataset.id === order[0]), 'Back returns to the same place on Home');

  // Two uploads newer than the feed's 30 posts push the reposted photo out of the plain feed.
  b.api.showHome();
  await wait(() => b.el('#feed article'));
  await look(b, '#feed', () => !b.find('Repost').hidden);
  const repostedId = b.el('#feed article').dataset.id;
  await b.find('Repost').onclick();
  check(b.find('Remove repost')?.textContent === '1', 'member reposts a photo');
  const labels = (c) => [...c.d.querySelectorAll('.repost-label')].map((node) => node.textContent);
  a.api.showHome();
  await allPhotos(a);
  await wait(() => labels(a).length);
  check(
    labels(a).join() === 'bravo reposted' &&
      a.el('.repost-label').closest('article').dataset.id === repostedId &&
      a.d.querySelectorAll('#feed article:not(.feed-short)').length === 14,
    'a repost labels the existing card without a duplicate',
  );
  await resetLimit(a.uid);
  for (let i = 1; i <= 30; i++)
    await a.api.addRajanCounted('posts', a.db.collection('posts').doc('newer' + i), {
      userId: a.uid, displayName: 'alpha test', username: 'alpha', caption: 'Newer ' + i,
      mediaData: photo, mediaType: 'image/jpeg', createdAt: stamp(),
    });
  await a.api.addRajanCounted('posts', a.db.collection('posts').doc('newer31'), {
    userId: a.uid, displayName: 'alpha test', username: 'alpha', caption: 'Too many',
    mediaData: photo, mediaType: 'image/jpeg', createdAt: stamp(),
  }).then(() => check(false, 'daily limit'), (error) => check(error.message.includes('limit (30)'), 'the 31st photo of a day is refused with a reason'));
  a.api.showHome();
  await allPhotos(a);
  // The refused photo leaves the feed when the server's answer arrives.
  await wait(() => labels(a).length && !a.el('[data-id=newer31]'));
  check(
    a.d.querySelectorAll('#feed article:not(.feed-short)').length === 44 &&
      new Set([...a.d.querySelectorAll('#feed article:not(.feed-short)')].map((card) => card.dataset.id)).size === 44 &&
      a.el('.repost-label').closest('article').dataset.id === repostedId,
    'scrolling reaches every photo once, with the older reposted one labelled',
  );
  await b.api.showProfile();
  await b.api.switchRajanProfileTab('reposts', b.el('[aria-label="My reposts"]'));
  check(b.d.querySelectorAll('#profileGrid .profile-grid-item').length === 1, 'reposts tab lists the reposted photo');
  b.api.showHome();
  await wait(() => b.el('#feed article'));
  await look(b, '#feed', () => !b.find('Repost').hidden);
  await b.find('Repost').onclick();
  await b.find('Remove repost').onclick();
  check((await b.db.collection('reposts').limit(5).get()).size === 1, 'removing a repost deletes only that one');

  await a.api.changeRajanProfilePhoto({
    files: [new a.w.File(['photo'], 'me.png', { type: 'image/png' })],
    value: '',
  });
  check(a.alerts.at(-1).includes('Profile Photo Firebase mein save'), 'profile photo saved');
  // The small copy for other members is made from the photo that was painted here.
  check(a.painted.slice(-3).join() === '#ffffff,photo,photo', 'clear parts of a profile photo become white, not black');
  const c = await setup('carol', true);
  await c.db.disableNetwork();
  c.api.showMessages();
  await wait(() => c.el('#chatList').textContent.includes('load nahi hua'));
  await c.db.enableNetwork();
  await wait(() => c.el('#chatList').textContent.includes('koi chat nahi'));
  check(true, 'a list says that it is empty only after the server has answered');
  c.api.showSearch();
  c.el('#searchInput').value = 'alpha';
  await c.api.searchUsers();
  await wait(() => c.el('#searchResults .avatar img'));
  check(c.el('#searchResults .avatar img').src === photo, 'another member sees the profile photo');

  a.api.showMessages();
  await wait(() => a.el('#notesList .note'));
  await a.el('#notesList .note').onclick();
  a.el('dialog[open] input').value = 'Aaj ka <b>note</b>';
  await a.find('Share', a.el('dialog[open]')).onclick();
  check(a.el('#notesList .note').textContent.includes('Aaj ka <b>note</b>'), 'own note is shared and shown as text');
  c.api.showMessages();
  await wait(() => c.d.querySelectorAll('#notesList .note').length === 2);
  await c.el('#notesList .note:nth-child(2)').onclick();
  check(c.el('dialog[open] .note-text').textContent === 'Aaj ka <b>note</b>', 'another member opens the note');

  await c.find('Message', c.el('dialog[open]')).onclick();
  await wait(() => c.el('#chatText'));
  const requestId = [a.uid, c.uid].sort().join('_');
  const write = async (text) => {
    c.el('#chatText').value = text;
    await c.api.sendChatMessage(requestId);
  };
  await write('Namaste');
  await wait(() => a.el('#requestsButton').textContent === 'Requests (1)');
  check(
    !a.el('#chatList').textContent.includes('carol') && a.el('#chatList').textContent.includes('bravo'),
    'a first message from a stranger waits in requests',
  );
  await a.el('#requestsButton').onclick();
  await a.el('#chatList .chat-row').onclick();
  await wait(() => a.el('#chatMessages').textContent.includes('Namaste'));
  const chat = async () => (await a.db.collection('chats').doc(requestId).get()).data();
  check(!a.el('#chatText') && !(a.uid in ((await chat()).lastReadAt || {})), 'reading a request sends no Seen');
  await a.find('Delete').onclick();
  await wait(() => a.el('#chatList')?.textContent.includes('bravo'));
  check(a.el('#requestsButton').textContent === 'Requests', 'a deleted request disappears');
  await write('Phir se');
  await wait(() => a.el('#requestsButton').textContent === 'Requests (1)');
  await a.el('#requestsButton').onclick();
  await a.el('#chatList .chat-row').onclick();
  await a.find('Accept').onclick();
  await wait(() => a.el('#chatText'));
  a.api.showMessages();
  await wait(() => a.el('#chatList').textContent.includes('carol'));
  check(a.el('#requestsButton').textContent === 'Requests', 'an accepted request moves to messages');
  const chatOrder = () => [...a.d.querySelectorAll('#chatList .chat-row')].map((node) => (node.textContent.includes('bravo') ? 'bravo' : 'carol')).join();
  check(chatOrder() === 'carol,bravo', 'the chat with the newest message is first');
  await a.db.disableNetwork();
  const delivery = a.api.deliverRajanMessage(a.db.collection('chats').doc(chatId), 'Abhi aata hoon');
  await wait(() => a.el('#chatList').textContent.includes('Abhi aata hoon'));
  check(chatOrder() === 'bravo,carol', 'also while that message is still being saved');
  await a.db.enableNetwork();
  await delivery;
  a.el('#chatList .chat-row').dataset.before = 'redraw';
  await c.api.openChatWithUser(a.uid, 'alpha');
  await wait(() => a.el('#chatList .chat-row') && !a.el('#chatList [data-before]'));
  check(chatOrder() === 'bravo,carol', 'a member who only opens a chat does not move it up');
  await b.api.openChatWithUser(c.uid, 'carol');
  b.api.showMessages();
  await wait(() => b.el('#chatList').textContent.includes('carolNo messages yet'));
  c.api.showMessages();
  await wait(() => c.el('#chatList').textContent.includes('alpha'));
  check(!c.el('#chatList').textContent.includes('bravo'), 'and an empty chat is listed only for the member who opened it');
  // Settings and activity.
  await b.api.showProfile();
  check(b.find('Settings').getAttribute('onclick') === 'showSettings()', 'the three-line button opens settings');
  await b.api.showSettings();
  const row = (label) => [...b.d.querySelectorAll('.set-row')].find((node) => node.querySelector('.set-text').firstChild.data === label);
  const saved = async () => (await b.db.collection('users').doc(b.uid).get()).data().settings;
  const flip = async (on) => {
    const input = b.el('dialog[open] [role=switch]');
    input.checked = on;
    await input.onchange();
  };
  const closeAll = () => b.d.querySelectorAll('dialog[open]').forEach((node) => node.close());
  b.el('#settingsSearch').value = 'reminder';
  b.el('#settingsSearch').oninput({ target: b.el('#settingsSearch') });
  check(b.d.querySelectorAll('.set-row:not([hidden])').length === 1 && !row('Time management').hidden, 'settings search finds a row by keyword');
  for (const label of ['Account', 'Saved', 'Your activity', 'Notifications', 'Time management', 'Account privacy', 'Hidden Words',
    'Follow and invite friends', 'Muted', 'Like and share counts', 'Accessibility', 'Data usage and media quality', 'Help', 'About']) {
    await row(label).onclick();
    if (!b.el('dialog[open]')) check(false, label + ' opens a panel');
    closeAll();
  }
  await row('Notifications').onclick();
  await flip(false);
  closeAll();
  await row('Like and share counts').onclick();
  await flip(true);
  closeAll();
  await row('Hidden Words').onclick();
  b.el('dialog[open] textarea').value = 'Newer 30, NEWER 29, newer 30';
  await b.find('Save', b.el('dialog[open]')).onclick();
  check(
    JSON.stringify({ ...(await saved()), bells: undefined, daily: undefined }) === JSON.stringify({ notifyOff: ['liked'], hideCounts: true, hiddenWords: ['newer 30', 'newer 29'] }) &&
      row('Hidden Words').querySelector('.set-value').textContent === '2' &&
      b.d.documentElement.classList.contains('hide-counts'),
    'choices are saved to the private profile and shown in the list',
  );
  // The app's own timer may already have counted some seconds, so compare the difference.
  const timeSpent = () =>
    Object.values(JSON.parse(b.w.localStorage.getItem('rajan_time:' + b.uid) || '{}').days || {}).reduce((sum, n) => sum + n, 0);
  const timeBefore = timeSpent();
  b.api.countRajanTime(125);
  check(timeSpent() - timeBefore === 125, 'time spent is counted on the device');
  await row('Tags and mentions').onclick();
  check(b.d.querySelectorAll('#profileGrid .profile-grid-item').length === 2, 'tags row opens the tagged reels');
  await b.api.showSettings();
  await row('Message requests').onclick();
  check(b.el('#chatListTitle').textContent === 'Requests', 'message requests row opens the requests');
  const visible = () => b.d.querySelectorAll('#feed article:not(.feed-short):not([hidden])').length;
  b.api.showHome();
  await allPhotos(b);
  check(visible() === 42, 'hidden words hide matching photos');
  await b.find('More options').onclick();
  await b.find('Mute').onclick();
  check(visible() === 0 && a.uid in (await saved()).muted, 'muting a member hides their photos at once');
  await b.api.showSettings();
  await row('Muted').onclick();
  await b.find('Unmute').onclick();
  check(!Object.keys((await saved()).muted).length && b.el('dialog[open]').textContent.includes('No muted accounts'), 'unmute from settings');
  closeAll();
  b.api.showHome();
  let prompted = 0;
  await b.api.installRajanApp();
  check(b.el('dialog[open]')?.textContent.includes('Open this page in Chrome'), 'install shows the steps when the browser has no prompt');
  closeAll();
  const offer = Object.assign(new b.w.Event('beforeinstallprompt', { cancelable: true }), { prompt: async () => prompted++ });
  b.w.dispatchEvent(offer);
  await b.find('Install').onclick();
  check(offer.defaultPrevented && prompted === 1 && !b.el('dialog[open]:not(#createSheet)'), 'install opens the browser prompt');
  await b.find('Close install message').onclick();
  b.api.showHome();
  check(!b.el('.install-bar'), 'closed install message stays closed');
  await b.api.showSettings();
  check(!!row('Install app'), 'settings offer the install');
  b.w.standalone = true;
  await b.api.showSettings();
  check(!row('Install app'), 'an installed app does not offer the install');
  // Drafts, addresses, search filters, deleting several items, tour and devices.
  const type = (c, selector, text) => {
    c.el(selector).value = text;
    c.el(selector).dispatchEvent(new c.w.Event('input', { bubbles: true }));
  };
  b.api.showHome();
  type(b, '#caption', 'Adhoora caption');
  await b.api.showChat(chatId, 'alpha');
  type(b, '#chatText', 'Adhoora message');
  b.api.showHome();
  check(b.el('#caption').value === 'Adhoora caption', 'an unshared caption comes back');
  await b.api.showChat(chatId, 'alpha');
  check(b.el('#chatText').value === 'Adhoora message', 'an unsent message comes back');
  await b.el('#sendChatBtn').onclick();
  await b.api.showChat(chatId, 'alpha');
  check(b.el('#chatText').value === '' && b.w.location.hash === '#chats', 'a sent message leaves no draft, and the screen has an address');
  const onItsWay = 'rajan_draft:' + b.uid + ':sending:' + chatId;
  await b.db.disableNetwork();
  type(b, '#chatText', 'Pehla message');
  const delivered = b.el('#sendChatBtn').onclick();
  type(b, '#chatText', 'Doosra message');
  await wait(() => b.el('#chatMessages .sending')?.textContent === 'Pehla message');
  const waiting = b.w.localStorage.getItem(onItsWay);
  await b.db.enableNetwork();
  await delivered;
  await wait(() => !b.el('#chatMessages .sending'));
  check(waiting === 'Pehla message' && b.w.localStorage.getItem(onItsWay) === null && b.el('#chatText').value === 'Doosra message',
    'a message without a connection is marked, and kept until it has been sent');
  // As if the app had been closed while that message was still waiting.
  b.w.localStorage.setItem(onItsWay, waiting);
  await b.api.showChat(chatId, 'alpha');
  check(b.el('#chatText').value === 'Pehla message Doosra message', 'after closing the app in between, both texts are in the box');
  type(b, '#chatText', '');
  b.w.history.replaceState(null, '', '#settings');
  b.api.openRajanStart();
  check(!!b.el('#settingsList'), 'a reload opens the same screen again');
  b.w.history.replaceState(null, '', '#profile=alpha');
  b.api.openRajanStart();
  await wait(() => b.el('dialog[open] h2')?.textContent === '@alpha');
  check(b.w.location.hash === '', 'a profile link opens the member');
  closeAll();
  await b.api.shareRajanProfile();
  check(b.alerts.at(-1).includes('copy') || b.alerts.at(-1).endsWith('#profile=bravo'), 'sharing a profile gives its link');
  b.api.showSearch();
  await wait(() => b.el('#exploreGrid [data-kind]'));
  const shown = () => [...b.d.querySelectorAll('#exploreGrid [data-kind]:not(.filtered)')];
  b.api.filterRajanSearch(b.find('Shorts'));
  const onlyShorts = shown().length === 2 && shown().every((tile) => tile.dataset.kind === 'Shorts');
  b.api.filterRajanSearch(b.find('All'));
  const typed = async (text) => { b.el('#searchInput').value = text; await b.api.searchUsers(); };
  const found = () => [...b.d.querySelectorAll('#foundGrid .profile-grid-item')];
  await typed('#DEMO');
  check(onlyShorts && found().length === 2 && b.el('#exploreGrid').hidden, 'search filters by kind and finds hashtags');
  await wait(() => b.api.trend()?.at);
  check(b.api.trend().list.every((entry) => entry.id && !('mediaData' in entry)), 'trending asks for totals and keeps no pictures');
  check((await b.api.savedRajanWords()).lists.reels.ended && !('mediaData' in (b.api.words().lists.posts.entries[0] || {})), 'the search list is complete and has no pictures');
  await typed('अल्फा');
  check(b.el('#searchResults').textContent.includes('@alpha') && found().length > 0, 'a name in Hindi finds the member and what they posted');
  await typed('');
  check(!b.el('#exploreGrid').hidden && b.el('#foundGrid').hidden && !!b.find('#demo'), 'an empty search shows the newest again, and hashtags');
  await typed('alpha');
  await b.el('#searchInput').onkeydown({ key: 'Enter' });
  await typed('');
  check(!!b.find('Remove alpha'), 'a search is remembered on this phone');
  await b.find('Clear all').onclick();
  check(!b.find('Remove alpha'), 'last searches can be removed');
  await typed('qqqqzz');
  check(b.el('#searchState').textContent.includes('Kuch nahi mila'), 'a search without results says so');
  await a.api.showSettings();
  await [...a.d.querySelectorAll('.set-row')].find((node) => node.textContent.startsWith('Your activity')).onclick();
  await a.find('Photos', a.el('dialog[open]')).onclick();
  const tilesBefore = a.d.querySelectorAll('dialog[open] .profile-grid-item').length;
  await a.find('Select').onclick();
  for (const tile of [...a.d.querySelectorAll('dialog[open] .profile-grid-item')].slice(0, 2)) tile.click();
  await a.find('Delete 2').onclick();
  check(
    a.d.querySelectorAll('dialog[open]').length === 1 && a.d.querySelectorAll('dialog[open] .profile-grid-item').length === tilesBefore - 2 &&
      (await a.db.collection('posts').where('userId', '==', a.uid).get()).size === tilesBefore - 2,
    'two picked photos are deleted together',
  );
  a.el('dialog[open]').close();
  a.w.localStorage.removeItem('rajan_tour:' + a.uid);
  a.w.history.replaceState(null, '', '/RAJAN-SOCIAL/');
  a.api.openRajanStart();
  await wait(() => a.el('.tour'));
  for (let i = 0; i < 4; i++) await a.find('Next', a.el('.tour')).onclick();
  const lastStep = a.el('.tour-spot').getAttribute('aria-label') === 'You';
  await a.find('Done').onclick();
  a.api.openRajanStart();
  // The tour starts after the check for a shared video.
  await new Promise((r) => setTimeout(r, 100));
  check(lastStep && !a.el('.tour') && !a.el('.tour-spot'), 'the tour points at each button and runs once');

  // Reports and blocks: bravo reports and then blocks alpha, and carol looks after reports.
  await Promise.all([a, b, c].map((member) => member.api.loadRajanSafety()));
  const open = (member) => member.el('dialog[open]:last-of-type');
  const sendReport = async (reason, note = '') => {
    [...open(b).querySelectorAll('.set-switch')].find((row) => row.textContent === reason).querySelector('input').onchange();
    open(b).querySelector('textarea').value = note;
    await b.find('Send report', open(b)).onclick();
    const sent = open(b).textContent.includes('Report sent');
    closeAll();
    return sent;
  };
  const target = (await a.db.collection('posts').where('userId', '==', a.uid).limit(1).get()).docs[0];
  await a.api.addRajanCounted('comments', target.ref.collection('comments').doc('rude'), { userId: a.uid, username: 'alpha', text: 'Bura comment', createdAt: stamp() });
  await a.api.showChat(chatId, 'bravo');
  a.el('#chatText').value = 'Bura message';
  await a.api.sendChatMessage(chatId);
  await b.api.openRajanLink('post', target.id);
  await b.find('Report', open(b)).onclick();
  const alertsBefore = b.alerts.length;
  await b.find('Send report', open(b)).onclick();
  check(b.alerts.length === alertsBefore + 1 && b.alerts.at(-1).includes('Choose a reason'), 'a report needs a reason');
  check(await sendReport('Spam or fraud', 'Yeh jhootha hai'), 'a photo can be reported');
  await b.api.openRajanLink('post', target.id);
  await b.find('Comments', open(b)).onclick();
  await b.find('Comment options', open(b)).onclick();
  await b.find('Report', open(b)).onclick();
  check(await sendReport('Bullying, threats or hate'), 'a comment can be reported');
  await b.api.showChat(chatId, 'alpha');
  await b.find('Chat options').onclick();
  await b.find('Report', open(b)).onclick();
  const words = [...open(b).querySelectorAll('[type=checkbox]')];
  words[0].checked = true;
  words[0].onchange();
  check(await sendReport('Bullying, threats or hate') && words[0].parentNode.textContent === 'Bura message', 'a chosen chat message can be reported');

  await a.db.collection('follows').doc(a.uid + '_' + b.uid).set({ followerId: a.uid, followingId: b.uid, createdAt: stamp() });
  await b.api.publicCard(a.uid);
  await b.find('More', open(b)).onclick();
  await b.find('Block', open(b)).onclick();
  a.el('#chatText').value = 'Mana kiya hua message';
  await a.api.sendChatMessage(chatId);
  await wait(() => !a.el('#chatMessages').textContent.includes('Mana kiya hua'));
  check(a.el('#chatText').value === 'Mana kiya hua message', 'a refused message goes back into the box and leaves the chat');
  a.errors.pop();
  await a.api.loadRajanSafety();
  check(
    !b.el('dialog[open]') && !(await a.db.collection('follows').doc(a.uid + '_' + b.uid).get()).exists,
    'blocking from a profile closes it and removes the follower',
  );
  b.api.showHome();
  await wait(() => b.el('#feed article'));
  check([...b.d.querySelectorAll('#feed article')].filter((card) => card.dataset.owner === a.uid).every((card) => card.hidden), 'photos of a blocked member are hidden');
  b.api.showMessages();
  await wait(() => !b.el('#chatList').textContent.includes('load ho rahe'));
  check(!b.el('#chatList').textContent.includes('alpha'), 'the chat with a blocked member leaves the list');
  a.api.showSearch();
  a.el('#searchInput').value = 'bravo';
  await a.api.searchUsers();
  await a.api.publicCard(b.uid).then(() => check(false, 'profile'), (error) => check(error.message.includes('unavailable') && !a.el('#searchResults').textContent.includes('@bravo'), 'the blocked member finds no profile'));
  await a.api.showChat(chatId, 'bravo');
  check(!a.el('#chatText') && a.el('.request-bar').textContent === "You can't message this account.", 'the blocked member cannot write in the chat');

  const role = require('node:child_process').spawnSync(process.execPath, ['scripts/add-moderator.mjs', '@Carol'], { encoding: 'utf8' });
  check(role.status === 0 && role.stdout.includes('@carol'), 'the owner script adds a moderator ' + (role.status ? role.stdout : ''));
  await c.api.loadRajanSafety();
  await a.api.showSettings();
  await c.api.showSettings();
  const settingsRow = (member, label) => [...member.d.querySelectorAll('.set-row')].find((node) => node.textContent.startsWith(label));
  await wait(() => settingsRow(c, 'Reports')?.textContent.endsWith('3'));
  check(!settingsRow(a, 'Reports') && !!settingsRow(a, 'Privacy Policy'), 'only a moderator sees the open reports');
  // Premium: the moderator sets where to pay, a member pays and sends the number, the moderator finds it.
  const submit = (member) => member.el('dialog[open] form').onsubmit({ preventDefault() {} });
  const premiumText = async (member) => { await settingsRow(member, 'Premium').onclick(); return member.el('dialog[open]').textContent; };
  await wait(() => settingsRow(a, 'Premium') && settingsRow(c, 'Premium members'));
  check(!settingsRow(a, 'Premium members'), 'only a moderator can open the Premium list');
  check((await premiumText(a)).includes('cannot be bought yet') && !a.el('dialog[open] form') && !a.find('Add UPI number and prices'), 'nobody can buy Premium before there is a UPI number');
  a.el('dialog[open]').close();
  check((await premiumText(c)).includes('your UPI number is missing'), 'a moderator learns what is missing');
  await c.find('Add UPI number and prices').onclick();
  const [upiField, upiName, , yearPrice, plusPrice] = c.d.querySelectorAll('dialog[open] input');
  [upiField.value, upiName.value] = ['+91 70000 00000', 'Test Name'];
  check(yearPrice.value === '999' && plusPrice.value === '1999', 'the agreed prices are filled in');
  plusPrice.value = '900';
  await submit(c);
  check(c.el('dialog[open]').textContent.includes('7000000000') && !c.find('Add UPI number and prices'), 'the Premium screen shows the saved number at once');
  const upiScript = (...answers) => require('node:child_process').spawnSync(process.execPath, ['scripts/set-upi.mjs'], { encoding: 'utf8', input: answers.join('\n') + '\n' });
  const upiSaved = () => c.db.doc('premiumInfo/upi').get({ source: 'server' }).then((doc) => doc.data());
  check(upiScript('70000 00001', 'Other', 'nahi').status === 1 && (await upiSaved()).upi === '7000000000', 'the script saves nothing without a yes');
  const script = upiScript('123', '+91 70000 00000', '', 'Test Name', 'haan');
  const resaved = await upiSaved();
  check(script.status === 0 && resaved.upi === '7000000000' && resaved.name === 'Test Name' && resaved.plus === 900 && Object.keys(resaved).length === 6, 'the script asks again after a mistake and keeps the prices: ' + script.stdout);
  c.el('dialog[open]').close();
  await settingsRow(c, 'Premium members').onclick();
  check((await premiumText(a)).includes('7000000000') && a.el('dialog[open]').textContent.includes('Test Name'), 'the member sees where to pay');
  a.el('dialog[open] form input').value = '1234';
  await submit(a);
  check(a.el('dialog[open]').textContent.includes('has 12 digits'), 'a wrong payment number is not sent');
  await a.d.querySelectorAll('dialog[open] input[type=radio]')[2].onchange();
  check(a.el('.premium-steps li strong').textContent === '₹900', 'each plan shows its own price');
  a.el('dialog[open] form input').value = '1234 5678 9012';
  await submit(a);
  check(a.el('dialog[open]').textContent.includes('We got your payment number 123456789012'), 'the payment number is sent');
  await settingsRow(c, 'Premium members').onclick();
  check(c.el('.premium-request').textContent.includes('@alpha') && c.el('.premium-request').textContent.includes('₹900 for Premium Plus, 1 year') && c.el('.premium-request').textContent.includes('123456789012'), 'the moderator sees the payment to check');
  await c.find('Payment is there').onclick();
  await wait(() => !c.el('.premium-request'));
  check([...c.d.querySelectorAll('dialog[open] .rs-row')].some((line) => line.textContent.includes('@alpha')), 'the member is on the Premium list');
  a.el('dialog[open]').close();
  await a.api.loadRajanPremium();
  const ends = (await a.db.doc('premium/' + a.uid).get()).data().until.toMillis();
  check(Math.abs(ends - Date.now() - 365 * 86400000) < 600000, 'a yearly payment gives a year');
  check((await premiumText(a)).includes('You are a Premium Plus member') && !!a.find('Close'), 'the member has Premium');
  check(a.el('.gold-card').textContent.includes('@'), 'the membership card is gold and shows the name');
  await a.d.querySelectorAll('dialog[open] input[type=radio]')[1].onchange();
  check(a.d.documentElement.dataset.accent === 'gold', 'a Premium member chooses a colour');
  const mine = (await a.db.collection('posts').where('userId', '==', a.uid).orderBy('__name__').get()).docs.map((doc) => doc.id);
  await a.api.saveRajanLook({ theme: 'violet' });
  await a.api.toggleRajanPin(mine[0]);
  await c.api.loadRajanPremium(true);
  await c.api.publicCard(a.uid);
  await wait(() => c.el('.member-page').dataset.look === 'violet' && c.el('.member-page .profile-grid-item')?.classList.contains('pinned'));
  check(c.d.querySelectorAll('.member-page .pinned').length === 1 && !!c.el('.member-page h2 .plus-name'), 'everyone sees the colour, the pinned photo first and the diamond');
  c.el('.member-page').close();
  await a.api.visitsPanel();
  check([...a.d.querySelectorAll('.set-facts dd')].at(-2).textContent === '1' && !a.d.querySelector('dialog[open]:last-of-type .person'), 'the owner sees one visit and no name');
  [...a.d.querySelectorAll('dialog')].at(-1).close();
  await a.api.saveRajanSettings({ chatTheme: 'ocean' });
  check(a.d.documentElement.dataset.chat === 'ocean', 'a Premium member chooses a chat theme');
  await a.api.analyticsPanel();
  check(/Views.*Reach.*Engagement/.test(a.d.querySelector('.number-cards')?.textContent || ''), 'the numbers of the own posts are added up');
  [...a.d.querySelectorAll('dialog')].at(-1).close();
  await a.api.supportPanel();
  const ask = [...a.d.querySelectorAll('dialog')].at(-1);
  ask.querySelector('textarea').value = 'Madad chahiye';
  await ask.querySelector('form').onsubmit({ preventDefault() {} });
  await c.api.ticketsPanel();
  check(c.el('.ticket').textContent.includes('@alpha') && c.el('.ticket').textContent.includes('Madad chahiye'), 'a moderator reads the question');
  c.el('.ticket textarea').value = 'Ho gaya';
  await c.find('Send answer').onclick();
  ask.close();
  await a.api.supportPanel();
  check([...a.d.querySelectorAll('dialog')].at(-1).textContent.includes('Ho gaya'), 'the member reads the answer');
  [...a.d.querySelectorAll('dialog')].at(-1).close();
  [...c.d.querySelectorAll('dialog')].at(-1).close();
  a.el('dialog[open] form input').value = '123456789012';
  await submit(a);
  await c.find('Close').onclick();
  await settingsRow(c, 'Premium members').onclick();
  const told = c.alerts.length;
  await c.find('Payment is there').onclick();
  check(c.alerts.slice(told).join().includes('already used') && !!c.el('.premium-request'), 'the same payment does not count twice');
  await c.find('Not found').onclick();
  a.el('dialog[open]').close();
  check((await premiumText(a)).includes('could not find the payment'), 'the member learns that a payment was not found');
  a.d.querySelectorAll('dialog').forEach((dialog) => dialog.close());
  c.d.querySelectorAll('dialog').forEach((dialog) => dialog.close());
  // Invite & Earn: echo joins with alpha's link, uses Social on three days, and a moderator gives alpha the days.
  const e = await setup('echo', false, a.uid);
  const invited = () => e.db.doc('invites/' + e.uid).get({ source: 'server' }).then((doc) => doc.data());
  await wait(async () => (await invited())?.days === 1);
  check((await invited()).by === a.uid && !e.w.location.hash, 'a friend who joins with the link is kept with the first day');
  await e.api.countRajanInviteDay();
  check((await invited()).days === 1, 'the same day does not count twice');
  await a.api.showSettings();
  await wait(() => settingsRow(a, 'Invite & Earn'));
  check(!settingsRow(a, 'Invite rewards'), 'only a moderator can open the rewards');
  await settingsRow(a, 'Invite & Earn').onclick();
  check(a.el('dialog[open]').textContent.includes('@echo') && a.el('dialog[open]').textContent.includes('1 of 3 days'), 'the member sees how far the friend is');
  a.el('dialog[open]').close();
  const pastDay = (fields) => fetch('http://' + dbHost + '/v1/projects/' + projectId + '/databases/(default)/documents/invites/' + e.uid + '?updateMask.fieldPaths=days&updateMask.fieldPaths=last',
    { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields }) });
  await pastDay({ days: { integerValue: '2' }, last: { integerValue: '1' } });
  e.w.localStorage.removeItem('rajan_invite_day:' + e.uid);
  await e.api.countRajanInviteDay();
  check((await invited()).days === 3, 'the third day is counted');
  const endsBefore = (await a.db.doc('premium/' + a.uid).get({ source: 'server' })).data();
  await c.api.inviteRewardsPanel();
  check(c.el('.premium-request').textContent.includes('@alpha') && c.el('.premium-request').textContent.includes('@echo'), 'the moderator sees who invited whom');
  await c.find('Give 7 days').onclick();
  check(!c.el('.premium-request') && (await invited()).status === 'paid', 'the friend counts once');
  const endsAfter = (await a.db.doc('premium/' + a.uid).get({ source: 'server' })).data();
  check(endsAfter.until.toMillis() - endsBefore.until.toMillis() === 7 * 86400000 && endsAfter.plusUntil.isEqual(endsBefore.plusUntil), 'seven days are added and Premium Plus stays as it was');
  c.el('dialog[open]').close();
  await settingsRow(c, 'Reports').onclick();
  await wait(() => c.el('dialog[open]').textContent.split('by @alpha').length === 4 && !c.el('dialog[open]').textContent.includes('Loading'));
  const reports = c.el('dialog[open]').textContent;
  check(['Yeh jhootha hai', 'Bura comment', 'Bura message'].every((text) => reports.includes(text)) && !reports.includes('bravo'), 'reports show the words and the note, not who sent them');
  await c.find('Delete photo').onclick();
  check(!(await target.ref.get()).exists && c.d.querySelectorAll('.report').length === 2, 'a moderator deletes a reported photo and its report');
  await c.find('Close report').onclick();
  await c.find('Close report').onclick();
  check(c.el('dialog[open]').textContent.includes('No open reports.'), 'a moderator closes reports');
  closeAll();
  c.d.querySelectorAll('dialog').forEach((dialog) => dialog.close());

  // Collab: alpha invites carol to a Short, carol accepts, and it stands on both profiles with both names.
  const late = a.db.collection('reels').doc();
  const { storagePath: _, ...linked } = reelDoc.data();
  await a.api.addRajanCounted('reels', late, { ...linked, userId: a.uid, username: (await a.api.handleFor(a.uid, true)), videoUrl: 'https://example.test/both.mp4', caption: 'Made together', createdAt: f.firestore.FieldValue.serverTimestamp() });
  await a.api.loadRajanCollabs(true);
  await a.api.openRajanLink('reel', late.id);
  await wait(() => a.find('Collab', open(a)));
  await a.find('Collab', open(a)).onclick();
  await wait(() => a.find('Invite', open(a)));
  const told2 = a.alerts.length;
  open(a).querySelector('input').value = 'nobody_here';
  await a.find('Invite', open(a)).onclick();
  check(a.alerts.slice(told2).join().includes('No account'), 'an unknown username cannot be invited');
  open(a).querySelector('input').value = '@' + (await a.api.handleFor(c.uid, true)).toUpperCase();
  await a.find('Invite', open(a)).onclick();
  check(open(a).textContent.includes('Invited, no answer yet'), 'a member invites a partner to their Short');
  closeAll();
  const sharedTiles = async (client, uid) => {
    await client.api.publicCard(uid);
    const page = client.el('dialog.member-page[open]');
    await client.find('Shorts', page).onclick();
    const count = [...page.querySelectorAll('.profile-grid-item')].filter((tile) => tile.textContent.includes('Made together')).length;
    page.close();
    return count;
  };
  check(await sharedTiles(a, c.uid) === 0, 'an invitation alone puts nothing on the partner\'s profile');
  await c.api.loadRajanCollabs(true);
  await c.api.showHome();
  check(!!c.el('.inbox-button.waiting'), 'a dot on the heart shows that an invitation waits');
  void c.api.activityInbox();
  await wait(() => c.find('Accept'));
  check(c.find('Accept').closest('article').textContent.includes('Made together'), 'the invitation shows which Short it is');
  await c.find('Accept').onclick();
  check((await late.firestore.doc('collabs/' + late.id).get()).data().status === 'accepted' && !c.el('.inbox-button.waiting') && !c.find('Accept'), 'the partner accepts');
  c.d.querySelectorAll('dialog').forEach((dialog) => dialog.close());
  a.api.collabs().known.clear();
  check(await sharedTiles(a, c.uid) === 1 && await sharedTiles(a, a.uid) === 1, 'the Short shows on both profiles');
  a.api.showReels();
  const both = () => [...a.d.querySelectorAll('#reelsList .reel-card')].find((card) => card.dataset.id === late.id)?.querySelector('.both-names');
  await wait(() => both()?.textContent.includes(' and '));
  check(both().querySelectorAll('[data-name-of]').length === 2, 'both names stand on the Short');
  await c.api.showProfile();
  void c.api.switchRajanProfileTab('reels', c.find('My shorts'));
  await wait(() => [...c.d.querySelectorAll('#profileGrid .profile-grid-item')].some((tile) => tile.textContent.includes('Made together')));
  await c.api.openRajanLink('reel', late.id);
  await wait(() => c.find('Remove me from this Short'));
  await c.find('Remove me from this Short').onclick();
  a.api.collabs().known.clear();
  check(await sharedTiles(a, c.uid) === 0 && await sharedTiles(a, a.uid) === 1, 'the partner can leave, and the Short stays with its owner');
  c.d.querySelectorAll('dialog').forEach((dialog) => dialog.close());
  closeAll();

  // Verified badge: alpha asks, carol approves, everyone sees it, and a fake of it gets a warning.
  await Promise.all([a, b, c].map((member) => member.api.loadRajanMarks(true)));
  await a.api.verificationPanel();
  check(open(a).textContent.includes('Write @alpha on a public page') && open(a).textContent.includes('Do not send an ID card'), 'the member learns how to get the badge');
  const [badgeName, badgeLink] = open(a).querySelectorAll('form input');
  [badgeName.value, badgeLink.value] = ['Alpha \u2705 Studio', 'example.com/alpha'];
  await submit(a);
  check(open(a).textContent.includes('as Alpha Studio') && !!a.find('Take the request back'), 'the request is sent without the tick in the name');
  await c.api.verifyRequestsPanel();
  const wish = c.el('.report');
  check(wish.textContent.includes('@alpha') && wish.querySelector('a').href === 'https://example.com/alpha', 'the moderator sees the page to look at');
  await c.find('Approve').onclick();
  check(open(c).textContent.includes('No requests.') && open(c).textContent.includes('Verified creator, Alpha Studio'), 'the moderator gives the badge');
  closeAll();
  c.d.querySelectorAll('dialog').forEach((dialog) => dialog.close());
  await c.api.publicCard(a.uid);
  check(!!c.el('.member-page h2 .creator-name') && c.el('.member-page .trust-line').textContent === 'Verified creator \u00b7 Alpha Studio', 'the profile shows the badge');
  c.el('.member-page').close();
  const close = await b.api.signupProfile({ uid: b.uid }, 'x', 'a1pha_official').then(() => '', (error) => error.message);
  check(close.includes('too close'), 'nobody can take a username that looks the same');
  await c.api.publicCard(b.uid);
  await c.find('More', open(c)).onclick();
  await c.find('Report fake account', open(c)).onclick();
  const asks = c.alerts.length;
  await c.find('Send report', open(c)).onclick();
  check(c.alerts.length === asks + 1 && c.alerts.at(-1).includes('pretend to be'), 'a report of a fake asks who it copies');
  await [...open(c).querySelectorAll('.set-switch')].find((row) => row.textContent === 'Someone else on Social').querySelector('input').onchange();
  open(c).querySelector('[aria-label="Username of the real account"]').value = '@alpha';
  await c.find('Send report', open(c)).onclick();
  check(open(c).textContent.includes('Report sent'), 'a fake account can be reported');
  c.d.querySelectorAll('dialog').forEach((dialog) => dialog.close());
  await c.api.showSettings();
  await settingsRow(c, 'Reports').onclick();
  await wait(() => c.find('Mark as fake'));
  check(c.el('.report').textContent.includes('Said to copy: @alpha'), 'the moderator sees which account is the real one');
  await c.find('Mark as fake').onclick();
  check(open(c).textContent.includes('No open reports.'), 'marking it closes the report');
  c.d.querySelectorAll('dialog').forEach((dialog) => dialog.close());
  await c.api.publicCard(b.uid);
  check(!!c.el('.member-page .trust-warning') && !!c.el('.member-page h2 .fake-name'), 'everyone is warned about a fake account');
  c.el('.member-page').close();
  await c.api.verifyRequestsPanel();
  await wait(() => [...c.d.querySelectorAll('.rs-row')].some((row) => row.textContent.includes('Marked as fake')));
  await c.find('Remove', [...c.d.querySelectorAll('.rs-row')].find((row) => row.textContent.includes('Marked as fake'))).onclick();
  check(!(await c.db.doc('accountMarks/' + b.uid).get()).exists, 'a moderator can take the mark back');
  c.d.querySelectorAll('dialog').forEach((dialog) => dialog.close());

  // Promotions: alpha asks for a company's ad, carol (a moderator) starts it, and it stands on carol's Home with its label.
  const shared = (await a.db.collection('posts').where('userId', '==', a.uid).limit(1).get()).docs[0];
  await wait(() => a.api.promos().on && c.api.promos().on);
  await a.api.openRajanLink('post', shared.id);
  await a.find('Promote', open(a)).onclick();
  await wait(() => a.find('Send request', open(a)));
  const requests = a.alerts.length;
  const pick = (label) => [...open(a).querySelectorAll('.set-switch')].find((row) => row.textContent.startsWith(label)).querySelector('input');
  await pick('An ad for a company').onchange();
  await a.find('Send request', open(a)).onclick();
  open(a).querySelector('input[maxlength="40"]').value = 'Acme Chai';
  await a.find('Send request', open(a)).onclick();
  check(a.alerts.length === requests + 2 && !(await shared.ref.firestore.doc('promotions/posts_' + shared.id).get()).exists, 'an ad needs the name of the company and a confirmation');
  pick('What I wrote').checked = true;
  await a.find('Send request', open(a)).onclick();
  check(open(a).textContent.includes('Waiting for a moderator') && open(a).textContent.includes('Sponsored · Acme Chai'), 'a member asks for a promotion');
  closeAll();
  await a.api.showSettings();
  check(!!settingsRow(a, 'Promotions') && !settingsRow(a, 'Promotion requests'), 'only a moderator sees the promotion requests');
  await c.api.showSettings();
  await wait(() => settingsRow(c, 'Promotion requests')?.textContent.endsWith('1'));
  await settingsRow(c, 'Promotion requests').onclick();
  await c.find('Approve').onclick();
  check(c.el('dialog[open]').textContent.includes('Running') && c.el('dialog[open]').textContent.includes('Running until'), 'a moderator starts a promotion');
  c.d.querySelectorAll('dialog').forEach((dialog) => dialog.close());
  c.api.showHome();
  const label = () => [...c.d.querySelectorAll('#feed article')].filter((card) => card.dataset.id === shared.id && card.querySelector('.promo-label:not([hidden])')?.textContent === 'Sponsored · Acme Chai');
  await wait(() => label().length);
  check(label().length === 1 && [...c.d.querySelectorAll('#feed article')].indexOf(label()[0]) <= 2, 'the ad stands once near the top of Home and says so');
  await c.api.showSettings();
  await settingsRow(c, 'Promotion requests').onclick();
  await c.find('Stop').onclick();
  check(c.el('dialog[open]').textContent.includes('No requests.') && !c.api.promos().running.size, 'a moderator stops a promotion');
  c.d.querySelectorAll('dialog').forEach((dialog) => dialog.close());

  await b.api.showSettings();
  await settingsRow(b, 'Blocked').onclick();
  await b.find('Unblock').onclick();
  await a.api.loadRajanSafety();
  check(b.el('dialog[open]').textContent.includes('No blocked accounts'), 'a block can be undone');
  closeAll();
  await b.api.showChat(chatId, 'alpha');
  check(!!b.el('#chatText'), 'after that the chat opens again');

  // A changed username shows everywhere, also on what was made before.
  const rename = async (member, name) => {
    await member.api.changeUsernamePanel();
    const input = member.el('.username-form input');
    input.value = name;
    input.oninput();
    await wait(() => /available|taken|characters/.test(member.el('.username-form .note-hint').textContent));
    await member.el('.username-form').onsubmit({ preventDefault() {} });
  };
  const named = a.db.collection('posts').doc();
  await resetLimit(a.uid);
  await a.api.addRajanCounted('posts', named, { userId: a.uid, displayName: 'alpha test', username: 'alpha', caption: 'Before the change', mediaData: photo, mediaType: 'image/jpeg', createdAt: stamp() });
  await b.api.addRajanCounted('comments', b.db.collection(named.path + '/comments').doc(), { userId: b.uid, username: 'bravo', text: 'Hi', createdAt: stamp() });
  await a.api.saveStory(photo, null);
  await a.api.showProfile();
  await rename(a, 'bravo');
  check(a.el('.username-form .note-hint').textContent.includes('taken') && a.w.localStorage.getItem('rajan_username') === 'alpha', 'a username of someone else is refused');
  closeAll();
  a.d.querySelectorAll('dialog').forEach((dialog) => dialog.close());
  await rename(a, 'Alpha_New');
  const renamed = (await a.db.collection('users').doc(a.uid).get()).data();
  check(renamed.username === 'alpha_new' && renamed.pastUsernames[0].name === 'alpha' && !(await a.db.doc('usernames/alpha').get()).exists
    && !a.el('.username-form') && a.w.localStorage.getItem('rajan_username') === 'alpha_new', 'the username changes and the old one is free ' + a.alerts.at(-1));
  check(a.el('#profileUsername').textContent === 'alpha_new' && a.el('#rajanEditUsername').textContent.startsWith('@alpha_new'), 'the open profile shows it at once');
  // Bravo still has the old name in memory, and may open the chat and a story with it.
  const errorsBefore = b.errors.length;
  await b.api.openChatWithUser(a.uid, 'alpha');
  check(b.errors.length === errorsBefore && b.el('#chatTitle').textContent.endsWith('alpha_new'), 'a chat opens with the old name and shows the new one ' + b.el('#chatTitle')?.textContent);
  check((await b.db.doc('chats/' + chatId).get()).data().usernames[a.uid] === 'alpha_new', 'the chat keeps the new name');
  b.api.showHome();
  await wait(() => [...b.d.querySelectorAll('#feed article')].some((card) => card.textContent.includes('Before the change')));
  const old = [...b.d.querySelectorAll('#feed article')].find((card) => card.textContent.includes('Before the change'));
  check(old.querySelector('.person strong').textContent === 'alpha_new' && old.querySelector('.post-caption').textContent.startsWith('alpha_new '), 'an older photo shows the new name');
  await a.api.saveStory(photo, null);
  const [, latest] = (await a.api.loadRajanStories(a.uid)).slice(-2);
  await a.api.removeRajanStory(latest);
  check((await a.db.doc('stories/' + a.uid).get()).data().username === 'alpha_new', 'a story from before the change can become the newest again');
  await a.api.changeRajanUsername('alpha');
  check((await b.api.handleFor(a.uid, true)) === 'alpha', 'a free old name can be taken back');
  await named.delete();
  a.d.querySelectorAll('dialog').forEach((dialog) => dialog.close());
  b.d.querySelectorAll('dialog').forEach((dialog) => dialog.close());

  // Groups: alpha starts one, bravo finds it, joins and writes, and a moderator handles a report.
  const sent = (client, label, root) => client.find(label, root).onclick();
  const top = (client) => [...client.d.querySelectorAll('dialog[open]')].at(-1);
  a.api.showMessages();
  await wait(() => !a.el('#groupsButton').hidden);
  await a.api.showGroups();
  check(a.el('#groupList').textContent.includes('No group found'), 'without groups the list says so');
  a.api.rajanGroupForm();
  const make = top(a);
  make.querySelector('input').value = '  Chai   Lovers ';
  make.querySelector('textarea').value = 'Duniya bhar se';
  make.querySelector('input[list]').value = 'Jaipur';
  await make.querySelector('form').onsubmit({ preventDefault() {} });
  await wait(() => a.el('#groupPosts')?.textContent.includes('No posts yet'));
  check(a.el('h1').textContent === 'Chai Lovers' && a.el('#groupAbout').textContent.includes('1 member') && a.el('#groupAbout').textContent.includes('Jaipur'), 'a member starts a group');
  const groupId = (await a.db.collection('groups').limit(5).get()).docs[0].id;
  await b.api.loadRajanSafety();
  await b.api.showGroups();
  b.el('#groupSearch').value = 'chai';
  await b.el('#groupFilters select').onchange();
  check(b.el('#groupList').textContent.includes('Chai Lovers'), 'another member finds it by its name');
  b.el('#groupFilters select').value = 'games';
  await b.el('#groupFilters select').onchange();
  check(!b.el('#groupList').textContent.includes('Chai Lovers'), 'another topic leaves it out');
  await b.el('[data-tab=nearby]').onclick();
  check(!!b.find('Choose your city'), 'Nearby asks for a city first');
  b.el('#groupFilters select').value = b.el('#groupSearch').value = '';
  await sent(b, 'Choose your city');
  top(b).querySelector('input').value = 'jaipur';
  await sent(b, 'Save', top(b));
  check(b.el('#groupListTitle').textContent === 'Groups in jaipur' && b.el('#groupList').textContent.includes('Chai Lovers'), 'Nearby shows the groups of the chosen city');
  await b.api.openRajanLink('group', groupId);
  check(!b.el('.group-writer') && !!b.find('Join'), 'a group can be read before joining, not written in');
  await sent(b, 'Join');
  await wait(() => b.el('.group-writer'));
  check(b.el('.group-members').textContent === '2 members', 'joining counts the member');
  b.el('.group-writer textarea').value = 'Namaste sabko';
  const chosen = b.el('.group-writer input[type=file]');
  Object.defineProperty(chosen, 'files', { configurable: true, value: [new b.w.File(['photo'], 'photo.png', { type: 'image/png' })] });
  Object.defineProperty(chosen, 'value', { configurable: true, value: '', writable: true });
  await chosen.onchange();
  check(!!b.el('.group-preview img'), 'the chosen photo is shown first');
  await sent(b, 'Post', b.el('.group-writer'));
  await wait(() => b.el('.group-post'));
  check(b.el('.group-post').textContent.includes('Namaste sabko') && !b.el('.group-preview img') && !b.el('.group-writer textarea').value, 'a member posts in the group');
  await a.api.showGroup(groupId);
  await wait(() => a.el('.group-post'));
  const scrollTo = (client, target) => client.watchers.filter((w) => !w.options).forEach((w) => w.fn([{ target, isIntersecting: true }]));
  scrollTo(a, a.el('.group-post'));
  await wait(() => a.el('.group-photo img'));
  check(a.el('.group-post').textContent.includes('bravo'), 'the others see the post with its photo');
  await sent(a, 'Like', a.el('.group-post'));
  check(a.find('Unlike', a.el('.group-post')).textContent === '1', 'a member likes the post');
  await sent(a, 'Answers', a.el('.group-post'));
  await wait(() => top(a).textContent.includes('No answers yet'));
  top(a).querySelector('textarea').value = 'Swagat hai';
  await sent(a, 'Post', top(a));
  check(top(a).textContent.includes('Swagat hai') && a.find('Answers', a.el('.group-post')).textContent === '1', 'a member answers the post');
  top(a).close();
  await a.api.showGroupLive(groupId);
  await wait(() => a.el('#liveMessages').textContent.includes('Say hello'));
  await b.api.showGroupLive(groupId);
  await wait(() => b.el('#liveHere').textContent === '2 here');
  b.el('#liveText').value = 'Koi hai?';
  await sent(b, 'Send');
  await wait(() => a.el('.live-message'));
  check(a.el('.live-message').textContent.includes('Koi hai?') && a.el('.live-message').textContent.includes('bravo'), 'people in the group talk live');
  await a.el('.live-author').onclick();
  await sent(a, 'Report', top(a));
  await top(a).querySelectorAll('input[type=radio]')[1].onchange();
  await sent(a, 'Send report', top(a));
  check(top(a).textContent.includes('Report sent'), 'a live message can be reported');
  top(a).close();
  const hereNow = async () => (await c.db.collection('groups/' + groupId + '/here').limit(50).get({ source: 'server' })).size;
  await b.api.showGroup(groupId);
  await wait(async () => (await hereNow()) === 1);
  check(true, 'leaving the live chat takes the member off the list');
  await wait(() => b.el('.group-live').classList.contains('on'));
  check(b.el('.group-live').textContent.includes('1 person is here now'), 'the group shows who is live');
  await a.api.showGroup(groupId);
  await wait(() => a.el('.group-post'));
  await sent(a, 'More options', a.el('.group-post'));
  check(!!a.find('Delete post', top(a)) && !!a.find('Block', top(a)), 'the owner can delete and block');
  await sent(a, 'Report', top(a));
  await top(a).querySelectorAll('input[type=radio]')[0].onchange();
  await sent(a, 'Send report', top(a));
  top(a).close();
  await c.api.reportsPanel();
  await wait(() => top(c).textContent.includes('Namaste sabko') && top(c).textContent.includes('Koi hai?') && top(c).querySelector('.report img'));
  check(true, 'moderators see the reported group post with its photo and the live words');
  await sent(c, 'Delete group post', top(c));
  await sent(c, 'Delete live message', top(c));
  top(c).close();
  await wait(() => !a.el('.group-post') && !b.el('.group-post'));
  const inGroup = async (name) => (await a.db.collection('groups/' + groupId + '/' + name).limit(50).get({ source: 'server' })).size;
  check(!(await inGroup('posts')) && !(await inGroup('replies')) && !(await inGroup('hearts')) && !(await inGroup('live')), 'a deleted post takes its answers and likes along');
  await a.api.rajanGroupMembersPanel(await a.db.doc('groups/' + groupId).get());
  await sent(a, 'Remove', top(a));
  top(a).close();
  await b.api.showGroup(groupId);
  const refusedJoin = b.alerts.length;
  await sent(b, 'Join');
  check(b.alerts.slice(refusedJoin).join().includes("can't join"), 'someone who was removed cannot join again');
  await a.api.rajanGroupBansPanel(groupId);
  await sent(a, 'Allow again', top(a));
  top(a).close();
  await sent(b, 'Join');
  await wait(() => b.el('.group-writer'));
  await c.api.blockRajanGroup(groupId, 'Chai Lovers');
  await wait(() => c.el('#groupList') && !c.el('#groupList').textContent.includes('Loading'));
  check(!c.el('#groupList').textContent.includes('Chai Lovers'), 'a blocked group is hidden');
  await c.api.blockedPanel();
  await sent(c, 'Unblock', top(c));
  top(c).close();
  await c.api.showGroups();
  check(c.el('#groupList').textContent.includes('Chai Lovers'), 'and comes back when it is unblocked');
  // What alpha leaves behind in groups has to go with the account further down. Bravo then owns this one.
  await a.api.sendRajanGroupPost(groupId, 'Alpha was here', photo);
  await b.api.sendRajanGroupPost(groupId, 'Bravo stays', null);
  const stays = (await b.db.collection('groups/' + groupId + '/posts').where('userId', '==', b.uid).limit(1).get()).docs[0];
  await a.db.doc('groups/' + groupId + '/hearts/' + stays.id + '_' + a.uid).set({ postId: stays.id, uid: a.uid, createdAt: stamp() });
  await a.api.showGroupLive(groupId);
  await wait(() => a.el('#liveMessages').textContent.includes('Say hello'));
  a.el('#liveText').value = 'Alpha live';
  await sent(a, 'Send');
  for (const client of [a, b, c]) { client.api.showHome(); client.d.querySelectorAll('dialog[open]').forEach((dialog) => dialog.close()); }

  // Account deletion, watched with the emulator's owner access, which no rule limits.
  const everything = async () => {
    const found = [];
    // The emulator now and then closes an idle connection.
    const ask = async (...args) => (await fetch(...args).catch(() => fetch(...args))).json();
    const owner = { headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' } };
    const root = 'http://' + dbHost + '/v1/projects/' + projectId + '/databases/(default)/documents';
    const walk = async (path) => {
      const ids = await ask(root + path + ':listCollectionIds', { ...owner, method: 'POST', body: '{"pageSize":300}' });
      for (const id of ids.collectionIds || []) {
        const { documents = [] } = await ask(root + path + '/' + id + '?pageSize=300&showMissing=true', owner);
        for (const item of documents) {
          const full = path + '/' + id + '/' + item.name.split('/').pop();
          if (item.fields) found.push({ path: full, text: JSON.stringify(item.fields) });
          await walk(full);
        }
      }
    };
    await walk('');
    return found;
  };
  // A message has its chat's id in its address, whoever wrote it.
  const left = (all, uid) => all.filter(({ path, text }) => text.includes(uid) || (path.includes(uid) && !path.includes('/messages/'))).map(({ path }) => path.replaceAll(uid, 'ME'));
  // Privacy choices, taking back a message, removing a follower and the copy of one's data.
  const closePanels = (c) => c.d.querySelectorAll('dialog[open]').forEach((dialog) => dialog.close());
  await b.api.showChat(chatId, 'alpha');
  b.el('#chatText').value = 'Taken back <b>soon</b>';
  await b.api.sendChatMessage(chatId);
  await a.api.showChat(chatId, 'bravo');
  const bubble = (c) => [...c.d.querySelectorAll('#chatMessages p')].find((p) => p.textContent.includes('Taken back'));
  await wait(() => bubble(a) && bubble(b)?.getAttribute('role') === 'button');
  check(!bubble(a).getAttribute('role'), "only one's own messages have a menu");
  const copy = (await b.api.collectRajanCopy(() => {})).join('');
  check(copy.includes('Taken back &#60;b&#62;soon') && copy.includes('bravo@example.test') && !copy.includes('Could not be read'), 'the copy has the account and the chats, and its texts cannot become code');
  check((await a.api.collectRajanCopy(() => {})).join('').includes('<img alt="" src="' + photo), 'the copy has the photos');
  bubble(b).onclick({ target: bubble(b) });
  await b.find('Delete for everyone').onclick();
  await wait(() => !bubble(a) && !bubble(b));
  check((await a.db.doc('chats/' + chatId).get({ source: 'server' })).data().lastMessage === '', 'a message that is taken back leaves both phones and the chat list');
  await a.api.privacyPanel();
  await wait(() => a.find('Close', a.el('dialog[open]')) && a.el('[aria-label="Who can comment on your photos and shorts"]'));
  const choose = (label, i) => { const input = a.el('[aria-label="' + label + '"]').querySelectorAll('input')[i]; input.checked = true; return input.onchange(); };
  await choose('Who can message you', 2);
  await choose('Who can comment on your photos and shorts', 2);
  const choices = (await a.db.doc('privacy/' + a.uid).get({ source: 'server' })).data();
  check(choices.messages === 'nobody' && choices.comments === 'nobody', 'the choices are saved');
  check(await b.api.rajanMayWrite({ members: [a.uid, b.uid], lastReadAt: { [a.uid]: 1 } }), 'an open chat goes on');
  closePanels(a);
  await b.api.peopleList(b.uid, 'followingId');
  check([...b.d.querySelectorAll('dialog[open] .rs-row')].every((row) => b.find('Remove', row)), 'every follower can be removed');
  closePanels(b);
  const { uid: gone } = a;
  await a.api.saveStory(photo, null, { close: true });
  await a.db.doc('follows/' + a.uid + '_' + b.uid).set({ followerId: a.uid, followingId: b.uid, createdAt: stamp() });
  await b.db.doc('follows/' + b.uid + '_' + a.uid).set({ followerId: b.uid, followingId: a.uid, createdAt: stamp() });
  await b.db.doc('closeFriends/' + b.uid + '_' + a.uid).set({ ownerId: b.uid, friendId: a.uid, createdAt: stamp() });
  const bPost = b.db.collection('posts').doc();
  await b.api.addRajanCounted('posts', bPost, { userId: b.uid, displayName: 'b', username: 'bravo', caption: 'Bravo photo', mediaData: photo, mediaType: 'image/jpeg', createdAt: stamp() });
  const bReel = b.db.collection('reels').doc();
  await b.api.addRajanCounted('reels', bReel, { userId: b.uid, displayName: 'b', username: 'bravo', videoUrl: 'https://example.test/b.mp4', caption: '', hashtags: '', taggedPeople: '', location: '', audioName: '', aiLabel: false, audience: 'everyone', storyRequested: false, poll: { question: 'Q', optionA: 'A', optionB: 'B' }, createdAt: stamp() });
  await a.db.doc(bPost.path + '/likes/' + a.uid).set({ createdAt: stamp() });
  await a.db.doc(bPost.path + '/views/' + a.uid).set({ createdAt: stamp() });
  await a.db.doc(bReel.path + '/votes/' + a.uid).set({ option: 'A', createdAt: stamp() });
  await a.api.addRajanCounted('comments', a.db.collection(bPost.path + '/comments').doc(), { userId: a.uid, username: 'alpha', text: 'Bye', createdAt: stamp() });
  await a.api.showChat(chatId, 'bravo');
  a.el('#chatText').value = 'Last words';
  await a.api.sendChatMessage(chatId);
  const videos = (await a.db.collection('reels').where('userId', '==', gone).get()).docs.map((doc) => doc.data().storagePath).filter(Boolean);
  const before = left(await everything(), gone);
  check(['likes/ME', 'views/ME', 'votes/ME'].every((end) => before.some((path) => path.endsWith(end))) && before.length > 20, 'before leaving, alpha has data in many places (' + before.length + ')');
  a.api.stopRajanChatListeners();
  await a.api.deleteAccountPanel();
  const leaveForm = a.el('.leave-form');
  const typePassword = (value) => { leaveForm.querySelector('input').value = value; return leaveForm.onsubmit({ preventDefault() {} }); };
  await typePassword('not the password');
  check(leaveForm.textContent.includes('not right') && !!a.el('dialog[open]') && left(await everything(), gone).length === before.length, 'a wrong password deletes nothing');
  // The connection breaks halfway; the next login leads back to the deletion.
  const realDelete = a.auth.currentUser.reauthenticateWithCredential;
  let asked = 0;
  a.auth.currentUser.reauthenticateWithCredential = function (...args) { return ++asked === 2 ? Promise.reject(Error('broken')) : realDelete.apply(this, args); };
  await typePassword(a.pw);
  check(leaveForm.textContent.includes('Not finished: broken') && !a.el('dialog[open]') && !!a.auth.currentUser, 'a deletion that breaks off says so: ' + leaveForm.querySelector('.otp-status').textContent);
  await a.api.openRajanAccount(a.auth.currentUser);
  check(a.el('h1').textContent === 'Deleting your account' && !!a.find('Finish deleting') && !a.el('#feed'), 'the next login can only finish it');
  a.el('.leave-form input').value = a.pw;
  const alphaKeys = () => Object.keys(a.w.localStorage).filter((key) => key.includes(gone) || key === 'rajan_user');
  await a.el('.leave-form').onsubmit({ preventDefault() {} });
  check(a.alerts.at(-1) === 'Your account is deleted.' && !a.auth.currentUser && !alphaKeys().length, 'the account is deleted ' + a.d.body.textContent.slice(-200));
  // A comment under a photo that someone deleted earlier cannot be found any more. privacy.html says so.
  const all = await everything();
  const after = all.filter(({ path }) => !/\/comments\//.test(path) || all.some((item) => item.path === path.split('/').slice(0, 3).join('/')));
  const kept = left(after, gone).filter((path) => !/^\/(chats|limits|blocks|reports)\/[^/]+$/.test(path) || path === '/limits/ME')
    // An accepted payment stays, so that its number never counts twice. privacy.html says so.
    // Both are kept on purpose and named in the privacy policy.
    .filter((path) => path !== '/premiumPaid/123456789012' && !/^\/profileVisits\/[^/]+\/seen\//.test(path));
  check(videos.length > 0 && videos.every((path) => removedVideos.includes(path)), 'the video files of its shorts are deleted');
  check(!kept.length, 'only bare ids of alpha are left, in the records of others ' + kept.join(' '));
  check(!after.some(({ path }) => path === '/usernames/alpha') && !after.some(({ text }) => /"alpha"|alpha@example/.test(text)), 'the username and email are gone');
  const handed = after.find(({ path }) => path === '/groups/' + groupId);
  check(handed.text.includes(b.uid) && after.some(({ path }) => path === '/groups/' + groupId + '/posts/' + stays.id), 'a group of a deleted account goes on with its next member');
  check(after.some(({ path }) => path === '/' + bPost.path) && after.some(({ path }) => path.startsWith('/chats/' + chatId + '/messages/')), 'the other member keeps their own photo and messages');
  await a.auth.signInWithEmailAndPassword('alpha@example.test', a.pw).then(() => check(false, 'old login'), () => check(true, 'the old login no longer works'));
  b.api.showMessages();
  await wait(() => b.el('#chatList').textContent.includes('Deleted account'));
  check(!b.el('#chatList').textContent.includes('Last words'), 'the chat list names a deleted account without its words');
  await b.api.showChat(chatId, 'Deleted account');
  check(b.el('.request-bar').textContent === 'This account was deleted.' && b.el('#chatMenu').hidden, 'nobody can write to a deleted account');

  // More than one page of chats and of followed accounts, written past the rules.
  const root = 'projects/' + projectId + '/databases/(default)/documents';
  const value = (v) => v instanceof Date ? { timestampValue: v.toISOString() } : Array.isArray(v) ? { arrayValue: { values: v.map(value) } }
    : typeof v === 'object' ? { mapValue: { fields: values(v) } } : { stringValue: v };
  const values = (data) => Object.fromEntries(Object.entries(data).map(([key, v]) => [key, value(v)]));
  const many = [];
  const put = (path, data) => many.push({ update: { name: root + '/' + path, fields: values(data) } });
  const ago = (minutes) => new Date(Date.now() - 86400000 - minutes * 60000);
  for (let i = 1; i <= 55; i++) {
    const other = 'z' + ((i * 37) % 97) + 'n' + i, members = [b.uid, other].sort();
    put('chats/' + members.join('_'), { members, usernames: { [b.uid]: 'bravo', [other]: 'chat' + i }, lastMessage: 'Number ' + i, lastSenderId: b.uid, lastMessageAt: ago(i), updatedAt: ago(i) });
  }
  for (let i = 100; i <= 205; i++) put('follows/' + b.uid + '_z' + i, { followerId: b.uid, followingId: 'z' + i, createdAt: ago(i) });
  put('reels/lastfriend', { userId: 'z205', displayName: 'z', username: 'z205', videoUrl: 'https://example.test/z.mp4', caption: 'From the last friend', createdAt: ago(0) });
  const written = await fetch('http://' + dbHost + '/v1/' + root + ':commit', { method: 'POST', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ writes: many }) });
  check(written.ok, 'written past the rules');
  b.api.showMessages();
  const listed = () => [...b.d.querySelectorAll('.chat-row')].map((row) => /Number (\d+)/.exec(row.textContent)?.[1]).filter(Boolean);
  await wait(() => listed().length === 55);
  check(listed().join() === Array.from({ length: 55 }, (_, i) => i + 1).join(), 'every chat is listed, the newest first');
  b.api.showReels();
  b.api.switchRajanReels('friends');
  await wait(() => b.el('#reelsList article'));
  check(b.el('#reelsList').textContent.includes('From the last friend'), 'the Friends tab knows everyone the member follows');
  b.api.switchRajanReels('all');

  const devices = async () => (await b.db.collection('users').doc(b.uid).get()).data().devices;
  const here = b.w.localStorage.getItem('rajan_device');
  await b.db.collection('users').doc(b.uid).update({ 'devices.dold': { name: 'Chrome on Android', seen: stamp() } });
  await b.api.devicesPanel();
  check(b.d.querySelectorAll('.device-row').length === 2 && b.el('.device-row').parentNode.textContent.includes('This device'), 'the member sees every logged-in device');
  await b.find('Log out', b.el('dialog[open]')).onclick();
  check(!!(await devices()).dold.out && !(await devices())[here].out && b.el('dialog[open]').textContent.includes('Will be logged out'), 'another device is marked for log out');
  closeAll();
  const past = { [here]: { out: f.firestore.Timestamp.fromMillis(Date.now() - 86400000) } };
  check(!(await b.api.checkRajanDevice(b.auth.currentUser, past)) && !!b.auth.currentUser, 'a login made after that request stays');
  const kicked = await b.api.checkRajanDevice(b.auth.currentUser, { [here]: { out: f.firestore.Timestamp.fromMillis(Date.now() + 60000) } });
  check(kicked && !b.auth.currentUser, 'a device that was logged out elsewhere signs itself out');
  check(totals.served > 10, 'totals come from server counts');
  check(
    clients.every((c) => !c.errors.length),
    'no application errors',
  );
}
run()
  .catch((e) => {
    console.error('Error', e.stack?.slice(0, 950));
    process.exitCode = 1;
  })
  .finally(async () => {
    for (const c of clients) {
      if (c.errors.length) console.log('Error', c.errors);
      c.api.stopRajanPostsListener();
      c.api.stopRajanChatListeners();
      c.api.stopRajanReelsListener();
      c.w.close();
      await c.app.delete();
    }
    process.exit(process.exitCode || 0);
  });
