# Email code (OTP)

New members confirm their email with a 6 digit code. The Supabase Edge Function `email-otp` sends the code through Gmail and marks the address as verified in Firebase. Until the function is set up, the app uses Firebase's verification link as before.

A code works for 10 minutes and 5 guesses. A new one can be sent after 60 seconds, at most 5 times a day per address. The records live in the Firestore collection `emailOtps`, which `firestore.rules` closes to every app.

## Setup

Never put these values in this repository, a chat or a screenshot.

1. **Gmail app password.** Turn on 2-Step Verification for the sending Google account, then create a password at https://myaccount.google.com/apppasswords. Members see this Gmail address as the sender. Changing the Google password cancels the app password.
2. **Firebase key.** In the Firebase console open Project settings, Service accounts, and choose Generate new private key. The file gives full access to the project, so delete it from the device after step 3.
3. **Supabase secrets.** In the Supabase project used for Reels open Edge Functions, Secrets, and add:
   - `GMAIL_USER`: the sending Gmail address
   - `GMAIL_APP_PASSWORD`: the password from step 1
   - `FIREBASE_SERVICE_ACCOUNT`: the whole contents of the file from step 2
4. **Function.** In Edge Functions choose Deploy a new function, Via Editor. Name it `email-otp`, replace the code with `supabase/functions/email-otp/index.ts` and deploy. In its settings turn off JWT verification, because callers send a Firebase token that the function checks itself. With the Supabase CLI, `supabase functions deploy email-otp` reads that setting from `supabase/config.toml`.

Then create a test account in the app. If it still mentions a verification link, open the function's logs in Supabase.

## Tests

`npm run test:otp` runs the function against the local Firebase emulators with email captured. It does not prove a real Gmail delivery.
