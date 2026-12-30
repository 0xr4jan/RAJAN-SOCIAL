# Private Reel upload

Uses the existing Supabase Edge Function `reel-upload` and private `rajan-reels` bucket (50 MB). A Firebase ID token authenticates the create-upload, get-view-url and delete requests. Only a storage path is saved for gallery videos. Direct HTTPS links remain supported.

## Release checklist

- Compare the repository Firestore rules with the currently deployed rules. Only apply the storagePath changes to the live reel rules. Retain existing username, chat and other access controls. The repository's older rules do not contain username/chat access.
- Validate the combined rules with the Firebase Emulator/rules simulator before publishing.
- Verify the existing bucket remains private, with a 50 MB limit and MP4/WebM MIME restrictions. Verify the Edge Function verifies Firebase tokens and checks each requested view path against the Firestore document owner's UID. The current function checks the audience but does not explicitly verify the document owner's path prefix.
- Run `node --test rajan-upload.test.cjs` on Node 22 or later. These tests mock requests and Firestore, and do not prove live upload.
- After live rules are ready, merge the branch and check GitHub Pages deployment. Test gallery MP4 upload, viewing from another signed-in device, deletion, bad credentials, interrupted upload and old direct URLs. If necessary, revert the frontend release and retain compatible database rules.

The current branch is intentionally unmerged. Firebase project permissions must be resolved before live rules can be checked and deployment completed. Private viewing URLs expire after one hour; refresh from the Reel card. Upload and database operations are separate, so failed writes may leave orphan objects and failed document deletes may leave unavailable feed entries. Check them before production rollout.
