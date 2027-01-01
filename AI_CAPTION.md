# AI captions and AI Assistant

When a member picks a photo or a gallery video, the post form offers caption ideas in Hindi or English. Nothing is sent until the member taps a language and has agreed once.

The **AI Assistant** button in the post form suggests post ideas, writes captions, improves a draft and finds hashtags. It sends only the text the member typed there, after asking once.

For captions, the app sends a small JPEG (three frames for a Short) and the typed words to the `ai-caption` Edge Function. The function checks the Firebase login, counts the use and asks the open Gemma 4 model on [Cloudflare Workers AI](https://developers.cloudflare.com/workers-ai/). The function does not store or log pictures. Cloudflare says that it [does not keep or train on them](https://developers.cloudflare.com/workers-ai/platform/data-usage/).

## Limits and cost

- It is free. Cloudflare gives [10,000 neurons a day](https://developers.cloudflare.com/workers-ai/platform/pricing/); one suggestion takes about 20 to 30 by estimate. On the Workers Free plan it refuses more than that and charges nothing. Do not upgrade the account to Workers Paid, or use beyond the free amount costs money.
- 15 answers per member and 300 for everyone per day, counted in Firestore under `aiCaptions`, which the rules hide from apps. Change both at the top of `supabase/functions/ai-caption/index.ts` and deploy again.

## Setup

1. Make a free Cloudflare account and open [Workers AI](https://dash.cloudflare.com/?to=/:account/ai/workers-ai). Choose Use REST API, then Create a Workers AI API Token, and copy the token and the Account ID.
2. In Supabase create an access token.
3. In a copy of this repository run `node scripts/setup-ai-caption.mjs`. It asks for all three, tries the AI with one picture, saves the two Cloudflare values in Supabase and deploys the function.
4. Delete the Supabase access token.

The email code setup ([EMAIL_OTP.md](EMAIL_OTP.md)) must have run before, because both functions use the same Firebase key. Never put a token in this repository or in the app.

Run the script again after the function changes. It then asks only for a Supabase access token. `--cloudflare` also asks for the Cloudflare values again.

To turn the feature off, delete the `CLOUDFLARE_AI_TOKEN` secret in Supabase. The buttons then disappear.
