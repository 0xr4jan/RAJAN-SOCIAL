# RAJAN SOCIAL

RAJAN SOCIAL is a mobile-first social networking web application built with HTML, CSS and JavaScript. It uses Firebase for authentication and real-time application data, Supabase for private reel video storage, and GitHub Pages for hosting.

**[Open RAJAN SOCIAL](https://0xr4jan.github.io/RAJAN-SOCIAL/)** · **Current frontend release: V86**

[![Test and deploy to Pages](https://github.com/0xr4jan/RAJAN-SOCIAL/actions/workflows/static.yml/badge.svg?branch=main)](https://github.com/0xr4jan/RAJAN-SOCIAL/actions/workflows/static.yml)

## Features

| Area | Functionality |
| --- | --- |
| Accounts | Sign up, log in, password reset, email verification, unique usernames and user search |
| Profiles | Profile photos, bio, links, interests, a card that shows what the profile still needs, followers and following, saved content and settings |
| Photo posts | Photo upload, captions, real-time feed, likes, comments, reposts, views and owner deletion |
| Shorts (stored as reels) | Gallery MP4/WebM upload (maximum 50 MiB), videos sent from the Share list of an Android phone to the installed app, direct HTTPS video links, signed playback, captions, hashtags, location, polls, AI-generated label, sharing, Friends feed, and Shorts between the photos on Home |
| Messaging | Private two-member chats, message requests, live read receipts and older-message pagination |
| Groups | Public groups by topic, language or city: create, find, join and leave, posts with photos, answers, likes, a live chat for the people in the group, invite links; the owner edits the group, deletes posts and removes people |
| Stories | 24-hour stories, editor, caption, stickers, drawing, audio, Close Friends, multiple stories, video stories and highlights |
| Safety | Report posts, Shorts, stories, comments, chat messages and accounts; block members; moderators' report list; [privacy policy](public/privacy.html) |
| Mobile experience | Responsive web interface, installable progressive web app (PWA) and service-worker caching |

The source implements the newer Stories and Highlights features, but their full production availability depends on publishing the corresponding Firestore rules and testing them. See **Release status** below.

## Creator Studio and feature coverage

Open **Home → Studio** or **Settings → Creator Studio**. **Smart feed** is optional. Use **+** to start a post. The last entry below is the Golden Premium Badge requested with the earlier list. The numbers match the feature request. These notes describe what is available in the code and which features need another service.

| # | Where to look | Scope |
| --- | --- | --- |
| 1–3, 43, 46, 48 | Home → Smart feed, For you, Search | By default the feed stays chronological. Smart feed ranks recent pages using interests, feedback, follows, likes, watch time and freshness. Signals stay on the device and can be cleared from Your feed. Choose More or Less in For you. Change or reset learning in Privacy dashboard. |
| 4–7 | + → Carousel, Text, Short, Poll | A carousel holds 2–5 photos in a single compressed strip with swipe and arrow controls. Text and polls render as cards with searchable captions. Video posts use Shorts. A post poll counts each person's latest visible A/B vote among the most recent 30 comments. Voting publishes a comment. |
| 8–10 | Post menu, Studio → Scheduled posts | Save and repost use existing actions. Studio schedules up to three text, photo, carousel or poll drafts per account on this device with Web Locks support. Keep this account signed in with the app visible and online. More than one hour late or interrupted posts wait for review. Signing out removes drafts. There is no server scheduler. |
| 11–13 | Smart feed, Rising Shorts, Short → Collab | The smart ranking can surface new creators and reduce repeat views. Repeated authors are downweighted. Reach is never guaranteed. A collab needs acceptance by the second creator. |
| 14–18, 41 | + → Short → choose an MP4 or WebM → Templates, remix, effects & subtitles | Cut up to 15 seconds, try four layouts, combine two permitted local clips with sound from the first, apply effects, title and timed captions. Preview before replacing the draft. Save a JPG cover separately. Local AI can pick a starting frame and transcribe speech on browsers with the required models and codecs. Automatic captions accept files up to 25 MB. Manual controls also work without AI. |
| 19–20, 28–29, 35 | Studio → Trending audio, Audience & Shorts, Story insights | Titles from up to 40 recent Shorts ranked by distinct creators. Analytics cover up to 12 posts and 12 Shorts, followers and interactions, plus up to six active Stories with the latest 100 viewers each. No demographic profiling. |
| 21–27 | Story editor, profile Highlights | 24-hour stories with audio, stickers, drawing and highlights. Polls, questions and HTTPS links use the caption. Votes and answers prepare a private chat reply. Review and press Send yourself. Story links show the destination and ask before opening. |
| 30–36 | Studio, profiles, Brand briefs and Creator challenges | Earnings progress tracks eligibility only. Subscribe free on a profile and open Subscriptions for recent items. The list lives in your private profile. Tag public posts **#Portfolio**, **#BrandBrief** or **#CreatorChallenge**. The portfolio scans up to 100 posts. Briefs and challenges use ordinary posts and comments. Verification requires moderator approval. No payment collection, payouts or paid subscriptions in this release. |
| 37–42 | Photo and Short composer, Photo studio, Translate | Open **Caption ideas & #tags** in a photo, text, carousel or Short draft. English and Hindi templates, basic cleanup and TextRank keyword suggestions work without a server. Supported browsers can draft with on-device AI from text or an optional first photo or Short frame. The separate cloud assistant requires a configured ai-caption function. On supported devices Photo studio can suggest a filter and Short studio can choose a thumbnail. Browser translation and the confirmed external translation option are described below. |
| 44–45, 47, 49–50 | Invite & Earn, Challenges, Language, Groups → Nearby | Referral rewards are Premium days with moderator approval. Daily streaks and completed goals are private account settings. Unfinished steps stay on this device. Seven languages cover navigation and selected shortcuts. Nearby uses city groups and does not track location. |
| 51–57 | Shops, Settings → Business tools | Business profiles, showcase, promotion requests, review queue, activity counts, member ratings and verification. No automated ad billing or purchase verification. |
| 58–64 | Privacy dashboard, account and content menus | TOTP needs Firebase provider enablement. Fake-account flags come from moderation. Spam controls include posting limits and repetitive content filtering. Block, report, moderation and account recovery use existing checks. |
| 65–70 | Groups, Events & live, Challenges, profile | Communities, calendar events and external live broadcasts through YouTube or Twitch. Native camera broadcasts are gated on [LiveKit setup](LIVE.md) and Firestore permissions. Creator awards are local achievements. Custom profile themes require Plus. The golden label follows the existing Premium entitlement. |

**Privacy and rollout.** The Pages workflow only publishes web files. Review and publish the matching Firestore rules for message and comment preferences, message removal and live video. The app checks access before offering new controls. Deploy the live function with server-side keys separately. No change to private media storage or billing is required for the web release. On-device model downloads require consent. Before promising device support, try the editor with a short owned clip, review its audio and captions on the target phone, and verify a second account can play the published result. Verify TOTP and any paid workflow in a separately configured test environment.

## Discovery and business tools

- On Home, **For you** ranks content in the member's search index. Interests, recency and explicit More/Less feedback train a small local model. The filter skips blocked or moderator-marked fake accounts, hidden terms and repeated promotional text. **Settings → Discover → Privacy dashboard** has controls to switch off learning or reset local activity.
- **Daily challenges** keeps completed activities and streaks in private settings. Creator awards use local activity and reset when it is cleared. These awards carry no cash value. The existing referral program, creator and Premium tools keep their eligibility and moderation checks.
- **Language** changes navigation and discovery shortcuts in seven languages. On supported devices, translation for captions, comments and chats downloads language files with permission and runs locally. Per-chat choices stay with the account on that device. The caption tool also supports the browser Translator. Opening Google Translate requires confirmation. Other screens retain their original language.
- **Events & live** prepares a photo post with local event time converted to UTC. Members can download a calendar entry, open a public YouTube or Twitch link, or opt in to loading a YouTube player. In-app live video requires a configured LiveKit project, Supabase function and compatible rules. See [Live video setup and limits](LIVE.md).
- **Shops** and **Business tools** use public profile bios and photo captions. Check the preview, add a photo and share. The business label is separate from moderator verification. Ratings are ordinary public comments. Each visible member other than the seller gets one latest rating among the last 30 comments. Purchases are unverified. Business statistics cover up to ten products and are independent of ad billing.
- **Two-factor authentication** uses a time-based code from an authenticator app. Enable [Firebase Authentication with Identity Platform and TOTP](https://firebase.google.com/docs/auth/web/totp-mfa) and verify enrollment, sign-in, recovery and removal with a test account before offering it to members. The web deployment does not change the provider configuration. Keep setup keys private.

## Architecture

```text
Web / Android WebView
        |
        v
GitHub Pages (public/)
        |
        +--> Firebase Authentication
        |      Email/password, verification, ID tokens
        |
        +--> Cloud Firestore
        |      Profiles, posts, reels, messages, stories and interactions
        |
        +--> Supabase Edge Functions
               reel-upload: validates Firebase ID token
                     |
                     +--> Private rajan-reels bucket
                          Signed upload and temporary playback URLs
               email-otp: email verification code delivery (optional setup)
               ai-caption: caption ideas and help with posts from Cloudflare Workers AI (optional setup)
```

## Project structure

```text
RAJAN-SOCIAL/
├── public/
│   ├── index.html
│   ├── privacy.html
│   ├── css/style.css
│   ├── js/
│   │   ├── essentials.js
│   │   ├── ai-caption.js
│   │   ├── app.js
│   │   ├── qr.js
│   │   ├── premium.js
│   │   ├── premium-more.js
│   │   ├── short-editor.js
│   │   ├── smart-profile.js
│   │   ├── settings.js
│   │   ├── accounts.js
│   │   ├── safety.js
│   │   ├── groups.js
│   │   ├── account-delete.js
│   │   ├── stories.js
│   │   ├── story-editor.js
│   │   ├── story-audio.js
│   │   ├── install.js
│   │   ├── collab.js
│   │   └── ads.js
│   ├── sw.js
│   └── manifest.webmanifest
├── firestore.rules
├── firebase.json
├── supabase/functions/email-otp/
├── supabase/functions/ai-caption/
├── scripts/setup-email-otp.mjs
├── scripts/setup-ai-caption.mjs
├── scripts/add-moderator.mjs
├── scripts/set-upi.mjs
├── android-build/
├── bug-fix.test.cjs
├── rajan-upload.test.cjs
├── firestore-rules.test.cjs
├── email-otp.test.cjs
├── ai-caption.test.cjs
├── community.test.cjs
└── .github/workflows/static.yml
```

The live `reel-upload` Edge Function is managed in Supabase. See [REEL_UPLOAD.md](REEL_UPLOAD.md) for its integration and release checks. The Android directory contains the Android wrapper app; the primary deployed application is the web/PWA.

### Android app

With JDK 17 or later and the Android SDK:

```sh
cd android-build
./gradlew assembleDebug
```

This makes `android-build/build/outputs/apk/debug/`, a test app that installs next to the real one. The app takes its pages straight from `public/`; the older copy in `android-build/assets/` is no longer used. Raise `versionCode` in `build.gradle.kts` for each version you hand out. `assembleRelease` makes an unsigned APK, which has to be signed with the release key outside the repository.

Sponsored and Promoted posts (`public/js/promote.js`) are photos or Shorts shown higher on Home for 1, 3, 7 or 14 days. The owner of the post asks with **Promote** in its menu, and a moderator approves, refuses or stops it under Settings > Promotion requests. A company's ad always carries "Sponsored" and the company's name, a member's own post "Promoted". The app takes no payment for it. Everything stays hidden until the Firestore rules with `promotions` are published.

A collab (`public/js/collab.js`) is a Short with two authors. The member who posted it invites one other member, in the form for a new Short or later with **Collab** in its menu. The invited member accepts or declines under Notifications. Once accepted, both names stand on the Short and it shows on both profiles; comments, views and Creator Earnings stay with the member who posted it. Either one can end it. Everything stays hidden until the Firestore rules with `collabs` are published.

Ads (Google AdMob) appear only in the Android app: a native ad in the home feed and a banner in search. `public/js/ads.js` keeps the space free and `AdSpaces.java` draws the ad there. The test app always shows Google's test ads. A release shows none until the three `admob.*` ids are in `android-build/gradle.properties`.

For Google Play, `./gradlew bundleRelease` makes an unsigned `build/outputs/bundle/release/social-release.aab`. `node scripts/sign-android-release.mjs` signs it on your own phone (Termux) or computer, with an upload key that it makes the first time and that stays there. Raise `versionCode` for each upload.

The app updates its pages by itself: `SitePages.java` downloads a newer version from the website (the number and the files named in `public/sw.js`), keeps it on the phone and opens it the next time the page loads, also without a connection. Only changes to the Android code need a new APK.

Pull requests that change the Android directory build the app and open it once on an emulator, with the test ads. The test APK and a screenshot are attached to the run.

## Getting started

### Prerequisites

- Git
- Node.js 24.12 or later and npm
- Java 21 for Firebase emulators
- Python 3 (optional, to preview static files)

```sh
git clone https://github.com/0xr4jan/RAJAN-SOCIAL.git
cd RAJAN-SOCIAL
npm ci
npm test
```

To preview the web UI locally:

```sh
python3 -m http.server 8081 --directory public
```

Open http://localhost:8081. The web app contains its Firebase project configuration; a local static preview can still connect to live services. Use disposable test accounts only when authorized, and use the emulator test suite for isolated data tests.

### Cloud setup

| Service | Configuration |
| --- | --- |
| Firebase | Project ID `rajan-social-73292`; enable Authentication, configure authorized domains, and provision Firestore |
| Firestore | Review and test `firestore.rules` against the active rules before publishing |
| Supabase | Private `rajan-reels` bucket, MP4/WebM, 50 MiB upload limit, and an authenticated `reel-upload` Edge Function |
| Email OTP | Follow [EMAIL_OTP.md](EMAIL_OTP.md); Firebase verification links are the fallback |
| AI captions | Follow [AI_CAPTION.md](AI_CAPTION.md); the buttons stay hidden until it is set up |
| Hosting | GitHub Pages using the included GitHub Actions workflow |

## Tests and deployment

Run all automated tests from the repository root with `npm test`.

| Command | Coverage |
| --- | --- |
| `npm run test:upload` | Mock storage upload, URL validation, signed playback and deletion |
| `npm run test:bugfix` | Chat concurrency, logout privacy, reel cleanup, feed pagination, read receipts, saves and views |
| `npm run test:search` | Search before login, account changes, suggestions and ranking |
| `npm run test:live` | Broadcast permissions and limits with emulators and a simulated LiveKit service |
| `npm run test:rules` | Firestore access-control tests using the emulator |
| `npm run test:otp` | Email verification tests using Auth and Firestore emulators |
| `npm run test:ai` | AI caption tests: login, limits and requests, with a simulated AI service |
| `npm run test:community` | Application regression tests using local emulators |

Every pull request and push to `main` runs the tests. GitHub Pages deploys the `public/` directory only after the main-branch tests pass. Check [Actions](https://github.com/0xr4jan/RAJAN-SOCIAL/actions) for results.

Preferred release process: create a branch, test locally, open a pull request, wait for CI, merge, verify deployment, and confirm the version on the live website. Firebase rules and Supabase Edge Functions require separate, explicitly validated deployments. Updating GitHub Pages does not publish those services.

## Security and privacy

- Firebase Authentication supplies the member identity. Verified email and Firestore security rules restrict protected operations.
- User profiles are private; the username directory and public avatar records support discovery.
- Private chats are limited to their two members. Send operations save the message and conversation preview atomically.
- Gallery reels use private object storage with an owner-specific path and temporary signed viewing URLs. A reel shared with the Everyone audience can be viewed by other signed-in members; private storage does not make it owner-only.
- A content security policy in `public/index.html` limits where the page loads code from and sends data to. A new outside service must be added there.
- Members can see and log out their devices. This is a request that the other device follows when it next opens Social; changing the password is what revokes every login.
- `firestore.rules` limits each member to 30 photos, 30 shorts and 300 comments per 24 hours. The same numbers are in `RAJAN_LIMITS` in `public/js/essentials.js`. Deploy the site before publishing these rules: V32 works with older rules, but older app versions cannot post under the new ones.
- A block is enforced by `firestore.rules`: it stops follows, chats, comments, likes, votes, reposts and story access. Posts are readable by every signed-in member, so the app itself hides the posts of two members from each other.
- Reports are readable only by moderators, who are listed in the `moderators` collection. Only the project owner can add one: `node scripts/add-moderator.mjs USERNAME` (add `--remove` to undo). Moderators can delete reported content but cannot read chats; a report carries the exact messages that the reporter chose. Accounts are closed in the Firebase console. When a moderator deletes a gallery Short, its video file stays in the private bucket.
- Members delete their own account under Settings > Account (`public/js/account-delete.js`). The app does this itself, so a new kind of member data must be added there and to its test. It sets `leavingAt` on the profile first; `firestore.rules` allows the wider deletes only after that, and it cannot be undone. The option explains itself but stays off until the V35 rules are published.
- A username can change (`public/js/username.js`), but documents keep the one from when they were made. Show a name with `rajanName(uid, saved)`, never the saved copy alone. The option stays off until the V57 rules are published. Deploy the site before publishing these rules, because older app versions show the earlier name.
- Groups (`public/js/groups.js`) are open: every member can read them, only people who joined can write, and only they read the live chat. The city for Nearby is written by the member and never comes from the phone's location. Groups stay hidden until the Firestore rules with `groups` are published.
- Update `public/privacy.html` whenever the app stores something new or uses a new service.
- Never commit Firebase Admin service-account keys, Supabase service-role keys, email app passwords, access tokens or signed playback URLs. Keep secrets on the server.
- Report security issues privately to the repository owner; do not post credentials or private user data in a public issue.

## Release status

| Release | Improvements |
| --- | --- |
| V25 ([PR #21](https://github.com/0xr4jan/RAJAN-SOCIAL/pull/21)) | Cross-tab logout privacy, duplicate message prevention, atomic chat writes, safer reel cleanup and Friends feed pagination |
| V26 ([PR #22](https://github.com/0xr4jan/RAJAN-SOCIAL/pull/22)) | Multiple stories, video stories and highlights |
| V27 ([PR #27](https://github.com/0xr4jan/RAJAN-SOCIAL/pull/27)) | Live Seen status, older messages, transactional saved items, independent view/repost counts and navigation guards |
| V39 | Chats no longer open empty; the last message decides the chat order, also while it is saving; no jump while reading old messages; no duplicate from a restored draft; Hindi keyboard Enter; empty chats are listed only for the member who opened them; a weak connection keeps the member logged in and is no longer shown as "nothing here"; photos, Shorts and reposts of a member newest first across all pages, with all photos on every profile; every chat is listed, not only 50; the Friends tab knows more than 101 followed accounts; uploads and codes work on iOS 15; profile photo background; video retry; Shorts draft removed on log out; the saved copy for offline use matches the new version; Back button in the Android app; Follow and Like do what the button shows; open comments on a Short survive new Shorts; Home fills itself after a start without a connection; deleted reposted photos leave no gap; long captions are cut; a photo being prepared survives the upload before it |
| V46 | A moment without a connection no longer empties the profile and settings, and a chat, profile or story that loads late no longer opens over another screen; the block list is loaded again after a start without a connection; a refused message leaves the chat and one written without a connection survives a restart; Seen only while the app is in front; notifications know every follower; a request to log out another device is not undone; two quick changes in settings both count; saving the profile writes only what was changed; deleted photos and Shorts stay gone; more than ten new photos leave no gap; stories: removal, highlight covers, archive with older and Close Friends stories, music, replies and phones with a slow clock; layout on small phones, with larger text and sideways; privacy page without a connection; Android: links, file picker and dark mode; rules: a profile is deleted only together with its username |
| V51 | Without a connection the app no longer reads the profile and saves the first screen again and again, which used the battery |
| V52 | Photos, Shorts, chats and profiles already seen on the phone open at once, also without a connection; the login no longer waits for the server |
| V53 | Shorts stand between the photos on Home, the first after two photos and then one after every three; one plays at a time, without sound, and is downloaded only once a member stops at it; a tap opens it in the Shorts player and Back returns to the same place; a video link is used again until it expires |
| V55 | Several accounts on one phone: add, switch and log out one at a time, from the username on the profile |
| V57 | Members can change their username under Edit profile or Settings > Account; names on photos, Shorts, comments, stories and chats follow the account |
| V62 | Places for Google's ads in the Android app (home feed and Search), a choice about ads where the law asks for it, and ads in the privacy policy; no ads on the website; the app brings new versions of its pages to the phone by itself |
| V64 | Watched Shorts stay on the phone (up to 150 MB, the ones not played for longest are removed) and play without downloading them again; profiles, stories, notes, comments and the home feed also open from the phone and without a connection; Shorts open and swipe faster; panels slide in; Settings > Data usage shows and clears the saved copies |
| V65 | Premium and Premium Plus, paid by UPI and switched on by a moderator: crown or diamond next to the name, app colours, a longer bio, no ads in the Android app; with Plus also a coloured profile and three pinned photos. Needs the newest Firestore rules; until then it stays hidden. The UPI number and the prices are set in the app, not in the code |
| V68 | More for Premium: chat themes, creator analytics, support questions and more story designs; for Premium Plus also frames and backgrounds on the profile, profile visits (totals, and names only of visitors who allow it) and a Shorts editor with clips, transitions, filters, text and speed. Support, visits, frames and backgrounds need the newest Firestore rules |
| V69 | While no UPI number is saved, the Premium screen tells moderators so and opens the place to enter it |
| V71 | The Premium payment step opens PhonePe, Paytm, Google Pay or Navi with the UPI ID copied, and hands a QR code with the amount to any UPI app (drawn on the phone by qr.js) |
| V78 | Groups: public groups by topic and language, groups of one city under Nearby, posts with photos, answers and likes, and a live chat for the people in a group. Needs the newest Firestore rules; until then it stays hidden |
| V79 | Collab: a Short with two authors, shown on both profiles once the invited member accepts. Needs the newest Firestore rules; until then it stays hidden |
| V81 | Smart profile: a card with the profile's progress and next step, up to 5 interests (shared ones are pointed out) and 3 more links. Others see them after the Firestore rules are published |
| V82 | Smart Search, trends and discovery of people and media |
| V83 | Discover, languages, translation, events, product posts, reviews, privacy controls and optional authenticator support. Android shares keep ordinary Shorts drafts separate and prevent replaying a previous handoff. |
| V84 | Creator Studio, opt-in smart ranking, carousel, poll and text posts, device scheduling, Short editing, interactive stories, analytics, portfolios and free creator subscriptions |
| V85 | Bilingual draft and hashtag help, with optional on-device AI independent of the cloud caption service. |
| V86 | Premium profile styles, private messaging and comment controls, local translation, daily challenges, personalized ranking and optional camera broadcasts. Fixes opening Search while signed out on Android. |

V27 was merged after passing CI, deployed to GitHub Pages and verified on the live site on 31 December 2026. The last local run passed 24 targeted upload and regression tests; the emulator and community workflow also passed.

### Remaining validation

- Review and publish the latest Stories, Video Stories and Highlights Firestore rules. The live rules were observed to be older than the repository rules at the last release check.
- Run live account-to-account tests for chat, stories, highlights and reels.
- Verify failed-upload cleanup on live Supabase and reconcile any existing orphan files safely.
- Continue performance, accessibility and mobile-device testing.

## Contributing

Open a GitHub issue describing the problem, expected behavior and steps to reproduce. For fixes, keep changes focused, preserve privacy and existing rules, and include regression tests where practical.

Maintained by [0xr4jan](https://github.com/0xr4jan).
