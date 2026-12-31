# Private storage for Reels

The app uses the Supabase Edge Function `reel-upload` and the private bucket `rajan-reels`. The browser passes a Firebase ID token to request an upload, a temporary viewing link, or deletion. Gallery videos are stored as an owner UID and a UUID filename in `storagePath`, with an empty `videoUrl`. Direct HTTPS video links still work.

The feed audience is `everyone` for signed-in users. Private storage does not make these owner-only posts. A signed playback URL can be used by anyone holding it until it expires. Never put it in a document or log.

## Database permissions

- Register the username and private profile together. The username index contains just the UID and handle. A signed-in user can check an individual handle during signup. Search requires a verified email and a limit of at most 20.
- Verified users can open two-person chats with matching profile names. Membership is fixed. Only members can read a chat and its messages. Each sender can write only their own messages and read receipts.
- The chat ID joins two sorted Firebase UIDs with an underscore. New chat IDs assume generated UIDs without underscores. Review legacy profiles and custom UIDs before a migration. Deleting a profile does not free its handle.
- The previous rules supplied for review had no chat or username grants. Compare the currently published rules with this branch before release and reconcile any additional live restrictions.

## Local regression tests

Use Node.js 24.12 or newer and Java 21 in a clean checkout. From the repository root run:

```sh
npm ci
npm test
```

`npm test` runs `rajan-upload.test.cjs`, then `firestore-rules.test.cjs` and `community.test.cjs`, each in its own fresh local Firebase emulator so data from one cannot affect the other. The same command runs on every pull request, and a failure on `main` stops the GitHub Pages deploy.

The Firestore tests use a disposable demo database. The upload tests mock HTTP and Firestore. Neither set proves a live cloud upload.

## Release checks

1. Save a copy of the active Firestore rules and check project `rajan-social-73292`. Verify the bucket is private and the upload limit is 50 MiB. Restrict files to MP4 and WebM. Verify Firebase validation on the Edge Function and check that playback matches the published document's owner and path.
2. Test the rules before publishing. Use a test account and a non-sensitive short video. Verify upload, a second signed-in viewer, owner deletion, unauthorized requests and direct link compatibility. Check that failed uploads do not publish a broken post. Check the chat list, member-only messages, username signup, search and profile edits.
3. Verify the GitHub Pages workflow after merge. For rollback, revert the frontend release and retain rules compatible with existing documents. Avoid reverting unrelated access controls.

Storage and Firestore writes are separate. Check for orphaned videos or unavailable feed entries if one operation fails. Use Refresh Video on the reel card to renew an expired viewing URL.
