# Live videos

A member taps + and Live on Home. Others see them with a LIVE mark beside the stories, watch, comment and send hearts. The video goes through [LiveKit Cloud](https://livekit.io), so members never see each other's IP address. Nothing is recorded and comments are not saved.

Until the setup below is done, the Live button stays hidden.

## Limits and cost

LiveKit's free Build plan [stops at its limits and does not charge](https://docs.livekit.io/deploy/admin/quotas-and-limits/) (read on 2027-01-01): 5,000 minutes and 50 GB a month, and 100 people at once. Every person in a live counts, so 10 viewers and the host for 10 minutes use 110 minutes. Do not upgrade the plan, or use beyond the included amount can cost money.

To share that among everyone: 20 minutes and 30 viewers for each live, 3 lives at once, 2 a day for each member. The numbers are at the top of `supabase/functions/live/index.ts`.

## Safety

- Going live asks the member to confirm that they are 16 or older. The app does not know anyone's age.
- One report for harm to a child, or three for other reasons, stops a live at once and pauses the host for an hour.
- A moderator can watch and stop any live, which pauses the host for 7 days. Reports are under Settings, Reports.
- The host can remove a viewer. Blocked members cannot watch.

## Setup

1. Publish `firestore.rules` from main. Before that the app cannot list or report lives.
2. Make a free account at https://cloud.livekit.io and a project. Under Settings, API keys, create a key and copy the URL, the key and the secret.
3. Create a Supabase access token at https://supabase.com/dashboard/account/tokens.
4. In a copy of this repository run `node scripts/setup-live.mjs`. It tries the LiveKit values, saves them in Supabase and deploys the function.
5. Delete the Supabase access token.

The email code setup ([EMAIL_OTP.md](EMAIL_OTP.md)) must have run before, because both functions use the same Firebase key. Never put a secret in this repository or in the app.

To turn live videos off, delete the `LIVEKIT_API_SECRET` secret in Supabase.

## The player

`public/js/livekit-2.26.3.js` is the unchanged browser build of `livekit-client` 2.26.3 (Apache 2.0) without its source map line. It is loaded only with the first live, so it is not in the list in `sw.js`. When it is replaced, change the file name and checksum in `public/js/live.js`, and the file name in the CSP of `public/index.html`.

## Tests

`npm run test:live` runs the function against the local Firebase emulators with a simulated LiveKit.
