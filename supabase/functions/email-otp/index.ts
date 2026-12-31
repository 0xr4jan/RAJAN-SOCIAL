// Supabase Edge Function "email-otp": verifies a member's email with a 6 digit code.
// Setup steps are in EMAIL_OTP.md. This file must stay self-contained so that it can be
// pasted into the Supabase dashboard editor.
//
// Secrets: GMAIL_USER, GMAIL_APP_PASSWORD, FIREBASE_SERVICE_ACCOUNT (the whole JSON file).
// "Verify JWT" must be off, because callers send a Firebase ID token.
// @ts-nocheck: plain JavaScript, checked by email-otp.test.cjs.
import nodemailer from "npm:nodemailer@10.6.1";

// Public web key from public/js/app.js. It only identifies the Firebase project.
const FIREBASE_API_KEY = "AIzaSyBCYIKsbAKAI43rCkw-wS_zTJJ_KtOVq4o";
const ORIGINS = ["https://0xr4jan.github.io", "https://appassets.androidplatform.net"];

const MINUTE = 60_000;
const CODE_LIFE = 10 * MINUTE;
const RESEND_WAIT = MINUTE;
const MAX_ATTEMPTS = 5;
const DAY = 24 * 60 * MINUTE;
const MAX_SENDS_PER_DAY = 5;

class Refusal extends Error {
  constructor(status, reason, extra = {}) {
    super(reason);
    this.status = status;
    this.body = { error: reason, ...extra };
  }
}

const encoder = new TextEncoder();
const hex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
const base64url = (bytes) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

function serviceAccount() {
  return JSON.parse(Deno.env.get("FIREBASE_SERVICE_ACCOUNT"));
}

let cachedToken = { value: "", expires: 0 };
async function adminToken() {
  if (cachedToken.expires > Date.now() + MINUTE) return cachedToken.value;
  const account = serviceAccount();
  const now = Math.floor(Date.now() / 1000);
  const part = (value) => base64url(encoder.encode(JSON.stringify(value)));
  const unsigned = part({ alg: "RS256", typ: "JWT" }) + "." + part({
    iss: account.client_email,
    scope: "https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/identitytoolkit",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  });
  const pem = account.private_key.replace(/-----[^-]+-----|\s/g, "");
  const key = await crypto.subtle.importKey(
    "pkcs8",
    Uint8Array.from(atob(pem), (c) => c.charCodeAt(0)),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, encoder.encode(unsigned));
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: unsigned + "." + base64url(new Uint8Array(signature)),
    }),
  });
  if (!response.ok) throw new Error("Google sign-in failed: " + response.status);
  const data = await response.json();
  cachedToken = { value: data.access_token, expires: Date.now() + data.expires_in * 1000 };
  return cachedToken.value;
}

async function adminFetch(url, body, method = "POST") {
  return await fetch(url, {
    method,
    headers: { Authorization: "Bearer " + await adminToken(), "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
}

// Google checks the token's signature, project and expiry here.
async function signedInUser(request) {
  const idToken = (request.headers.get("Authorization") || "").replace(/^Bearer /, "");
  if (!idToken) throw new Refusal(401, "login");
  const response = await fetch(
    "https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + FIREBASE_API_KEY,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken }) },
  );
  if (response.status >= 500) throw new Error("Account lookup failed: " + response.status);
  const user = response.ok && (await response.json()).users?.[0];
  if (!user?.email) throw new Refusal(401, "login");
  return { uid: user.localId, email: user.email.toLowerCase(), verified: user.emailVerified === true };
}

// One record per email address, so that a deleted and recreated account keeps the same limits.
// firestore.rules gives apps no access to emailOtps.
const documents = () => "projects/" + serviceAccount().project_id + "/databases/(default)/documents";
const FIRESTORE = "https://firestore.googleapis.com/v1/";

async function recordName(email) {
  return documents() + "/emailOtps/" + hex(await crypto.subtle.digest("SHA-256", encoder.encode(email)));
}

async function readRecord(name) {
  const response = await adminFetch(FIRESTORE + name, undefined, "GET");
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Record read failed: " + response.status);
  const { fields, updateTime } = await response.json();
  const number = (key) => Number(fields[key]?.integerValue || 0);
  return {
    updateTime,
    uid: fields.uid?.stringValue || "",
    hash: fields.hash?.stringValue || "",
    expires: number("expires"),
    attempts: number("attempts"),
    sent: number("sent"),
    dayStart: number("dayStart"),
    daySends: number("daySends"),
  };
}

// Writes only if nobody else changed the record since it was read. Parallel guesses cannot
// share one attempt, and parallel requests cannot send two emails.
async function writeRecord(name, before, values) {
  const fields = {};
  for (const [key, value] of Object.entries(values)) {
    fields[key] = typeof value === "number" ? { integerValue: String(value) } : { stringValue: value };
  }
  const response = await adminFetch(FIRESTORE + documents() + ":commit", {
    writes: [{
      update: { name, fields },
      currentDocument: before ? { updateTime: before.updateTime } : { exists: false },
    }],
  });
  if (response.ok) return;
  const status = (await response.json().catch(() => null))?.error?.status;
  if (["FAILED_PRECONDITION", "ALREADY_EXISTS", "NOT_FOUND", "ABORTED"].includes(status)) {
    throw new Refusal(409, "busy");
  }
  throw new Error("Record write failed: " + response.status + " " + status);
}

// A stored hash alone must not reveal the code, so it needs the private key too.
async function codeHash(user, code) {
  const key = await crypto.subtle.importKey(
    "raw", encoder.encode(serviceAccount().private_key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", key, encoder.encode([user.uid, user.email, code].join("\n"))));
}

function newCode() {
  // Skip the top of the range so that every code is equally likely.
  const limit = 4_294_000_000;
  let value;
  do value = crypto.getRandomValues(new Uint32Array(1))[0]; while (value >= limit);
  return String(value % 1_000_000).padStart(6, "0");
}

async function sendMail(to, code) {
  const user = Deno.env.get("GMAIL_USER");
  // Supabase blocks ports 25 and 587.
  const transport = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    connectionTimeout: 10_000,
    socketTimeout: 15_000,
    auth: { user, pass: Deno.env.get("GMAIL_APP_PASSWORD").replace(/\s/g, "") },
  });
  await transport.sendMail({
    from: { name: "Social", address: user },
    to: { name: "", address: to },
    subject: code + " is your Social code",
    text: "Your Social verification code is " + code + ".\n\n" +
      "Yeh code 10 minute tak chalega. Ise kisi ko na batayein.\n" +
      "Agar aapne Social par account nahi banaya, to is email ko ignore karein.",
  });
}

async function send(user, again) {
  const name = await recordName(user.email);
  const now = Date.now();
  const before = await readRecord(name);
  // Reopening the app must not cancel a code that is already in the inbox.
  if (!again && before?.expires > now && before.attempts < MAX_ATTEMPTS && before.uid === user.uid) {
    return { sent: false, wait: Math.max(0, Math.ceil((before.sent + RESEND_WAIT - now) / 1000)) };
  }
  const wait = before ? Math.ceil((before.sent + RESEND_WAIT - now) / 1000) : 0;
  if (wait > 0) throw new Refusal(429, "wait", { wait });
  const sameDay = before && before.dayStart + DAY > now;
  if (sameDay && before.daySends >= MAX_SENDS_PER_DAY) throw new Refusal(429, "limit");

  const code = newCode();
  const values = {
    uid: user.uid,
    hash: await codeHash(user, code),
    expires: now + CODE_LIFE,
    attempts: 0,
    sent: now,
    dayStart: sameDay ? before.dayStart : now,
    daySends: sameDay ? before.daySends + 1 : 1,
  };
  await writeRecord(name, before, values);
  try {
    await sendMail(user.email, code);
  } catch (error) {
    console.error("Email failed:", error.message);
    // Without this the next start would claim that a code is already in the inbox.
    await writeRecord(name, await readRecord(name), { ...values, hash: "", expires: 0, sent: 0 });
    throw new Refusal(502, "mail");
  }
  return { sent: true, wait: RESEND_WAIT / 1000 };
}

async function verify(user, code) {
  if (typeof code !== "string" || !/^[0-9]{6}$/.test(code)) throw new Refusal(400, "wrong");
  const name = await recordName(user.email);
  const record = await readRecord(name);
  if (!record?.hash || record.expires <= Date.now()) throw new Refusal(410, "expired");
  if (record.attempts >= MAX_ATTEMPTS) throw new Refusal(429, "locked");
  const { updateTime: _, ...values } = record;
  const correct = await codeHash(user, code) === record.hash;
  // A used code is cleared. The send limits stay.
  await writeRecord(name, record, correct ? { ...values, hash: "", expires: 0 } : { ...values, attempts: record.attempts + 1 });
  if (!correct) {
    const left = MAX_ATTEMPTS - record.attempts - 1;
    throw new Refusal(left ? 400 : 429, left ? "wrong" : "locked", { left });
  }
  // Sending the email too means that only the checked address can become verified.
  const response = await adminFetch(
    "https://identitytoolkit.googleapis.com/v1/projects/" + serviceAccount().project_id + "/accounts:update",
    { localId: user.uid, email: user.email, emailVerified: true },
  );
  if (!response.ok) throw new Error("Account update failed: " + response.status);
  return { verified: true };
}

async function handle(request) {
  if (request.method !== "POST") throw new Refusal(405, "method");
  const body = await request.json().catch(() => null);
  const user = await signedInUser(request);
  if (user.verified) return { verified: true };
  if (body?.action === "start") return await send(user, false);
  if (body?.action === "resend") return await send(user, true);
  if (body?.action === "verify") return await verify(user, body.code);
  throw new Refusal(400, "action");
}

Deno.serve(async (request) => {
  const origin = request.headers.get("Origin");
  const headers = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "Vary": "Origin",
    ...(ORIGINS.includes(origin) && {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "authorization, content-type",
      "Access-Control-Allow-Methods": "POST",
    }),
  };
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  try {
    return new Response(JSON.stringify(await handle(request)), { headers });
  } catch (error) {
    if (error instanceof Refusal) return new Response(JSON.stringify(error.body), { status: error.status, headers });
    console.error(error);
    return new Response(JSON.stringify({ error: "server" }), { status: 500, headers });
  }
});
