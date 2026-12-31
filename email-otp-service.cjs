// Runs the real Edge Function code against the local Firebase emulators, for tests only.
// Email is captured instead of sent, and Google's token endpoint is simulated.
const { readFileSync } = require('node:fs');
const { generateKeyPairSync } = require('node:crypto');

module.exports = function emailOtpService({ projectId, authHost, dbHost }) {
  const mails = [];
  const state = { mailFails: false, skew: 0 };
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const secrets = {
    GMAIL_USER: 'sender@example.test',
    GMAIL_APP_PASSWORD: 'abcd efgh ijkl mnop',
    FIREBASE_SERVICE_ACCOUNT: JSON.stringify({
      project_id: projectId,
      client_email: 'admin@example.test',
      private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    }),
  };
  const source = readFileSync('supabase/functions/email-otp/index.ts', 'utf8');
  const code = source.replace(/^import nodemailer from .*$/m, '');
  if (code === source) throw Error('nodemailer import not found');
  let handler;
  const env = {
    nodemailer: {
      createTransport: () => ({
        sendMail: async (mail) => {
          if (state.mailFails) throw Error('SMTP refused');
          mails.push({ to: mail.to.address, code: mail.text.match(/\b\d{6}\b/)[0], mail });
        },
      }),
    },
    Deno: { env: { get: (name) => secrets[name] }, serve: (fn) => { handler = fn; } },
    Date: class extends Date { static now() { return Date.now() + state.skew; } },
    console: { error() {} },
    fetch: async (url, options = {}) => {
      if (url === 'https://oauth2.googleapis.com/token') return Response.json({ access_token: 'owner', expires_in: 3600 });
      const local = String(url)
        .replace('https://identitytoolkit.googleapis.com/', 'http://' + authHost + '/identitytoolkit.googleapis.com/')
        .replace('https://firestore.googleapis.com/', 'http://' + dbHost + '/');
      if (!local.startsWith('http://127.0.0.1:')) throw Error('unexpected request to ' + url);
      return fetch(local, options);
    },
  };
  Function(...Object.keys(env), code)(...Object.values(env));
  const call = (token, body, origin = 'https://0xr4jan.github.io') =>
    handler(new Request('https://mock.test/functions/v1/email-otp', {
      method: 'POST',
      headers: { Origin: origin, ...(token && { Authorization: 'Bearer ' + token }) },
      body: JSON.stringify(body),
    }));
  return { call, mails, state, handle: (request) => handler(request) };
};
