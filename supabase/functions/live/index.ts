// Supabase Edge Function "live": starts, opens, moderates and ends live videos.
// The video itself goes through LiveKit Cloud (https://livekit.io), whose free plan stops at its limit
// and does not charge. Setup steps are in LIVE.md. This file must stay self-contained so that it can be
// pasted into the Supabase dashboard editor.
//
// Secrets: LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET, FIREBASE_SERVICE_ACCOUNT (the whole JSON file, shared with email-otp).
// "Verify JWT" must be off, because callers send a Firebase ID token.
// @ts-nocheck: plain JavaScript, checked by live.test.cjs.

// Public web key from public/js/app.js. It only identifies the Firebase project.
const FIREBASE_API_KEY = "AIzaSyBCYIKsbAKAI43rCkw-wS_zTJJ_KtOVq4o";
const ORIGINS = ["https://0xr4jan.github.io", "https://appassets.androidplatform.net"];

// LiveKit's free plan: 5,000 minutes a month, where every person watching counts, and 100 people at once.
const MINUTES = 20;
const MAX_VIEWERS = 30;
const LIVES_AT_ONCE = 3;
const MEMBER_PER_DAY = 2;
// So many members must report a live before it stops by itself. One is enough for harm to a child.
const REPORTS_TO_STOP = 3;
const HOUR = 3_600_000;
const PAUSE_REPORTED = HOUR;
const PAUSE_MODERATOR = 7 * 24 * HOUR;
// A phone that lost its connection gets this long to come back.
const HOST_MAY_BE_AWAY = 30_000;

class Refusal extends Error {
  constructor(status, reason) {
    super(reason);
    this.status = status;
    this.body = { error: reason };
  }
}

const encoder = new TextEncoder();
const base64url = (bytes) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

function serviceAccount() {
  return JSON.parse(Deno.env.get("FIREBASE_SERVICE_ACCOUNT"));
}

let cachedToken = { value: "", expires: 0 };
async function adminToken() {
  if (cachedToken.expires > Date.now() + 60_000) return cachedToken.value;
  const account = serviceAccount();
  const now = Math.floor(Date.now() / 1000);
  const part = (value) => base64url(encoder.encode(JSON.stringify(value)));
  const unsigned = part({ alg: "RS256", typ: "JWT" }) + "." + part({
    iss: account.client_email,
    scope: "https://www.googleapis.com/auth/datastore",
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
async function signedInMember(request) {
  const idToken = (request.headers.get("Authorization") || "").replace(/^Bearer /, "");
  if (!idToken) throw new Refusal(401, "login");
  const response = await fetch(
    "https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + FIREBASE_API_KEY,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken }) },
  );
  if (response.status >= 500) throw new Error("Account lookup failed: " + response.status);
  const user = response.ok && (await response.json()).users?.[0];
  if (!user) throw new Refusal(401, "login");
  if (user.emailVerified !== true) throw new Refusal(403, "verify");
  return user.localId;
}

// ---------- Firestore ----------
// lives/{id}: what members see of a live video. firestore.rules lets nobody write it.
// liveMembers/{uid}: how often a member was live today, a pause, and whom they removed. No app can read it.

const FIRESTORE = "https://firestore.googleapis.com/v1/";
const documents = () => "projects/" + serviceAccount().project_id + "/databases/(default)/documents";
const today = () => new Date(Date.now()).toISOString().slice(0, 10);
const text = (stringValue) => ({ stringValue });
const time = (at) => ({ timestampValue: new Date(at).toISOString() });
const number = (value) => ({ integerValue: String(value) });
const timeOf = (field) => Date.parse(field?.timestampValue || "") || 0;

async function read(path) {
  const response = await adminFetch(FIRESTORE + documents() + "/" + path, undefined, "GET");
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Read failed: " + response.status);
  const { fields = {}, updateTime } = await response.json();
  return { fields, updateTime };
}

// Returns false when somebody else changed one of the documents in the meantime.
async function commit(writes) {
  const response = await adminFetch(FIRESTORE + documents() + ":commit", { writes });
  if (response.ok) return true;
  const status = (await response.json().catch(() => null))?.error?.status;
  if (["FAILED_PRECONDITION", "ALREADY_EXISTS", "NOT_FOUND", "ABORTED"].includes(status)) return false;
  throw new Error("Write failed: " + response.status + " " + status);
}
const write = (path, fields, names) => ({
  update: { name: documents() + "/" + path, fields },
  ...(names && { updateMask: { fieldPaths: names } }),
});
const remove = (path) => ({ delete: documents() + "/" + path });

async function find(collectionId, where, limit) {
  const response = await adminFetch(FIRESTORE + documents() + ":runQuery", {
    structuredQuery: { from: [{ collectionId }], ...(where && { where: { fieldFilter: where } }), limit },
  });
  if (!response.ok) throw new Error("Query failed: " + response.status);
  return (await response.json()).filter((row) => row.document)
    .map(({ document }) => ({ id: document.name.split("/").pop(), fields: document.fields || {} }));
}

// ---------- LiveKit ----------

const secret = (name) => (Deno.env.get(name) || "").trim();
const ready = () => Boolean(secret("LIVEKIT_URL") && secret("LIVEKIT_API_KEY") && secret("LIVEKIT_API_SECRET"));

// The permission slip that LiveKit checks. Only this function can sign one.
async function liveToken(claims, seconds) {
  const now = Math.floor(Date.now() / 1000);
  const part = (value) => base64url(encoder.encode(JSON.stringify(value)));
  const unsigned = part({ alg: "HS256", typ: "JWT" }) + "." +
    part({ iss: secret("LIVEKIT_API_KEY"), nbf: now - 10, exp: now + seconds, ...claims });
  const key = await crypto.subtle.importKey(
    "raw", encoder.encode(secret("LIVEKIT_API_SECRET")), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return unsigned + "." + base64url(new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(unsigned))));
}

// Returns null when the room or the person is not there.
async function liveKit(method, body) {
  const video = { roomCreate: true, roomList: true, roomAdmin: true, room: body.room || body.name };
  const response = await fetch(secret("LIVEKIT_URL").replace(/^ws/, "http").replace(/\/$/, "") + "/twirp/livekit.RoomService/" + method, {
    method: "POST",
    signal: AbortSignal.timeout(15_000),
    headers: { Authorization: "Bearer " + await liveToken({ video }, 60), "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (response.ok) return await response.json();
  const problem = await response.json().catch(() => null);
  if (problem?.code === "not_found") return null;
  if (response.status === 429 || problem?.code === "resource_exhausted") throw new Refusal(429, "full");
  throw new Error("LiveKit " + method + " " + response.status + " " + problem?.code);
}

// What a member may do in the room. The name is set here, so nobody can take another one.
// The token opens the door only. It does not limit how long someone stays.
async function pass(room, uid, name, host) {
  const video = {
    room, roomJoin: true, canSubscribe: true, canPublish: host, canPublishData: true, canUpdateOwnMetadata: false,
    ...(host && { canPublishSources: ["camera", "microphone"] }),
  };
  return { url: secret("LIVEKIT_URL"), token: await liveToken({ sub: uid, name, video }, 120) };
}

// ---------- Live videos ----------

async function endLive(id) {
  await liveKit("DeleteRoom", { room: id });
  await commit([remove("lives/" + id)]);
}

// Phones can lose their connection without saying goodbye, so old ones are cleared up here.
async function runningLives() {
  const lives = await find("lives", null, 20);
  const over = lives.filter(({ fields }) => timeOf(fields.endsAt) <= Date.now());
  await Promise.all(over.map(({ id }) => endLive(id)));
  return lives.filter((live) => !over.includes(live));
}

async function usernameOf(uid) {
  const name = (await read("users/" + uid))?.fields.username?.stringValue;
  if (!name) throw new Refusal(403, "username");
  return name;
}
const moderator = async (uid) => Boolean(await read("moderators/" + uid));
const pause = (uid, length) => write("liveMembers/" + uid, { pausedUntil: time(Date.now() + length) }, ["pausedUntil"]);

async function start(uid, { title = "" }) {
  if (typeof title !== "string" || title.length > 80) throw new Refusal(400, "input");
  const [name, mine] = await Promise.all([usernameOf(uid), read("liveMembers/" + uid)]);
  if (timeOf(mine?.fields.pausedUntil) > Date.now()) throw new Refusal(403, "paused");
  const used = mine?.fields.day?.stringValue === today() ? Number(mine.fields.count?.integerValue || 0) : 0;
  if (used >= MEMBER_PER_DAY) throw new Refusal(429, "limit");
  const running = await runningLives();
  const earlier = running.filter(({ fields }) => fields.userId.stringValue === uid);
  if (running.length - earlier.length >= LIVES_AT_ONCE) throw new Refusal(429, "busy");
  // One live for each member. A new one ends the one on another phone.
  await Promise.all(earlier.map(({ id }) => endLive(id)));

  const id = crypto.randomUUID().replaceAll("-", "");
  await liveKit("CreateRoom", { name: id, empty_timeout: 60, departure_timeout: 20, max_participants: MAX_VIEWERS + 1 });
  const startedAt = Date.now(), endsAt = startedAt + MINUTES * 60_000;
  const saved = await commit([
    {
      ...write("liveMembers/" + uid, { day: text(today()), count: number(used + 1), removed: { arrayValue: {} } }, ["day", "count", "removed"]),
      currentDocument: mine ? { updateTime: mine.updateTime } : { exists: false },
    },
    write("lives/" + id, { userId: text(uid), username: text(name), title: text(title.trim()), startedAt: time(startedAt), endsAt: time(endsAt) }),
  ]);
  if (!saved) {
    await liveKit("DeleteRoom", { room: id });
    throw new Refusal(409, "again");
  }
  return { live: id, endsAt, ...await pass(id, uid, name, true) };
}

async function openLive(id) {
  const live = await read("lives/" + id);
  if (!live) throw new Refusal(404, "ended");
  const { fields } = live;
  const found = { id, host: fields.userId.stringValue, title: fields.title?.stringValue || "", startedAt: timeOf(fields.startedAt), endsAt: timeOf(fields.endsAt) };
  const there = found.endsAt > Date.now() && await liveKit("GetParticipant", { room: id, identity: found.host });
  if (there) return found;
  // The host may still be connecting.
  if (found.endsAt <= Date.now() || Date.now() - found.startedAt > HOST_MAY_BE_AWAY) await endLive(id);
  throw new Refusal(404, "ended");
}

async function join(uid, { live: id }) {
  const live = await openLive(id);
  if (live.host === uid) throw new Refusal(400, "own");
  const [name, looksAfter, blocked, blocks, host] = await Promise.all([
    usernameOf(uid), moderator(uid), read("blocks/" + live.host + "_" + uid), read("blocks/" + uid + "_" + live.host),
    read("liveMembers/" + live.host),
  ]);
  const removed = (host?.fields.removed?.arrayValue?.values || []).some(({ stringValue }) => stringValue === uid);
  // A moderator must be able to look at every live.
  if (!looksAfter && (blocked || blocks || removed)) throw new Refusal(403, "closed");
  return { live: id, host: live.host, title: live.title, endsAt: live.endsAt, ...await pass(id, uid, name, false) };
}

// The host is gone for the one who asks. Clears the live up if that is true.
async function look(_uid, { live: id }) {
  await openLive(id);
  return { on: true };
}

// The host ends their own live. A moderator can end anyone's, which also pauses that member.
async function stop(uid, { live: id, host }) {
  const live = await read("lives/" + id);
  if (live?.fields.userId.stringValue === uid) {
    await endLive(id);
    return { ended: true };
  }
  if (!await moderator(uid)) throw new Refusal(403, "moderator");
  // Reports are often read after the live has ended, and then they name the host.
  const owner = live?.fields.userId.stringValue || host;
  if (!UID.test(owner || "") || (!live && !await read("users/" + owner))) throw new Refusal(400, "input");
  await commit([pause(owner, PAUSE_MODERATOR)]);
  if (live) await endLive(id);
  // They may have started another one since the report.
  else await Promise.all((await runningLives()).filter(({ fields }) => fields.userId.stringValue === owner).map((other) => endLive(other.id)));
  return { ended: true };
}

async function removeViewer(uid, { live: id, member }) {
  const live = await read("lives/" + id);
  if (live?.fields.userId.stringValue !== uid || !UID.test(member || "") || member === uid) throw new Refusal(403, "input");
  await commit([{
    transform: {
      document: documents() + "/liveMembers/" + uid,
      fieldTransforms: [{ fieldPath: "removed", appendMissingElements: { values: [text(member)] } }],
    },
  }]);
  await liveKit("RemoveParticipant", { room: id, identity: member });
  return { removed: true };
}

// Called after a report was saved, because no moderator may be awake. Counts only reports that the rules accepted.
async function reported(uid, { live: id }) {
  const live = await read("lives/" + id);
  if (!live) return { ended: true };
  const reports = await find("reports", { field: { fieldPath: "path" }, op: "EQUAL", value: text("lives/" + id) }, 50);
  if (!reports.some(({ fields }) => fields.reporterId?.stringValue === uid)) throw new Refusal(403, "input");
  const stops = reports.length >= REPORTS_TO_STOP || reports.some(({ fields }) => fields.reason?.stringValue === "child");
  if (!stops) return { ended: false };
  await commit([pause(live.fields.userId.stringValue, PAUSE_REPORTED)]);
  await endLive(id);
  return { ended: true };
}

const UID = /^[A-Za-z0-9-]{1,128}$/;
const ACTIONS = new Map(Object.entries({ start, join, look, stop, remove: removeViewer, reported }));

async function handle(request) {
  // The app asks this before it offers a live.
  if (request.method === "GET") return { ready: ready() };
  if (request.method !== "POST") throw new Refusal(405, "method");
  if (!ready()) throw new Refusal(503, "setup");
  const uid = await signedInMember(request);
  const sent = await request.text();
  if (sent.length > 2000) throw new Refusal(413, "input");
  let body;
  try { body = JSON.parse(sent); } catch { throw new Refusal(400, "input"); }
  const action = ACTIONS.get(body?.action);
  if (!action || (action !== start && !/^[0-9a-f]{32}$/.test(body.live))) throw new Refusal(400, "input");
  return await action(uid, body);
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
      "Access-Control-Allow-Methods": "GET, POST",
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
