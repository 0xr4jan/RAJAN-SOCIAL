


function rajanAuthError(error) {
  // One text for all three, so that nobody can find out which emails have an account.
  const wrongLogin = "Email ya Password galat hai. Password yaad na ho to Forgot password dabayein. Naye hain to Create account karein.";
  const messages = {
    "auth/invalid-email": "Email address sahi nahi hai.",
    "auth/user-not-found": wrongLogin,
    "auth/wrong-password": wrongLogin,
    "auth/invalid-credential": wrongLogin,
    "auth/email-already-in-use": "Is Email se account pehle se bana hai.",
    "auth/weak-password": "Password kam se kam 6 characters ka rakhein.",
    "auth/too-many-requests": "Bahut attempts hue. Thodi der baad try karein.",
    "auth/network-request-failed": "Internet connection check karein.",
    "auth/operation-not-allowed": "Firebase Console mein Email/Password Login enable karein.",
    "auth/user-disabled": "Yeh account disable hai.",
    "unavailable": "Internet connection check karein."
  };

  return messages[error.code] || error.message || "Kuch galat hua. Dobara try karein.";
}

// Shows that the login screen is working, so that a slow network does not look like a dead button.
function rajanAuthBusy(text) {
  const form = document.querySelector(".login-form");
  if (!form) return;
  for (const button of form.querySelectorAll("button")) button.disabled = !!text;
  let status = form.querySelector(".otp-status");
  if (!status) {
    status = document.createElement("p");
    status.className = "otp-status";
    status.setAttribute("role", "status");
    form.append(status);
  }
  status.textContent = text;
}

// Auth and Firestore are separate services. A failed signup must be resumable, not
// automatically delete a Firebase account (the database commit may actually have succeeded).
async function ensureRajanSignupProfile(user, displayName, username) {
  if (auth.currentUser?.uid !== user.uid) throw Error("Login changed.");
  if (!displayName || !/^[a-z0-9_]{3,20}$/.test(username)) throw Error("Valid name aur username bhariye.");
  const uid = user.uid;
  const userRef = db.collection("users").doc(uid);
  const usernameRef = db.collection("usernames").doc(username);
  // Rules from before v79 refuse this question, and then no name is protected.
  if (await rajanNameTooClose(username, uid).catch(() => false)) throw Error(RAJAN_TOO_CLOSE);
  const save = invitedBy => db.runTransaction(async tx => {
    const existing = await tx.get(userRef);
    // Never change an existing member's identity or profile during a repeat signup.
    if (existing.exists) return { existing: true, legacy: !existing.data()?.username };
    const claimed = await tx.get(usernameRef);
    if (claimed.exists && claimed.data()?.uid !== uid) throw Error("RAJAN_USERNAME_TAKEN");
    if (!claimed.exists) tx.set(usernameRef, { uid, username });
    tx.set(userRef, { uid, email: user.email, displayName, username,
      createdAt: firebase.firestore.FieldValue.serverTimestamp() });
    if (invitedBy) tx.set(db.collection("invites").doc(uid), { by: invitedBy, status: "new", days: 0, last: 0,
      createdAt: firebase.firestore.FieldValue.serverTimestamp() });
    return { existing: false, legacy: false };
  });
  const invitedBy = rajanInvitedBy();
  try { return await save(invitedBy); }
  catch (error) {
    // An invite that the rules refuse, for example from a deleted account, must not stop the signup.
    if (!invitedBy || error.code !== "permission-denied") throw error;
    return save("");
  }
}

async function signInRajanMember(email, password) {
  try { return await auth.signInWithEmailAndPassword(email, password); }
  catch (error) {
    if (error.code === "auth/multi-factor-auth-required" && globalThis.rajanDiscover)
      return globalThis.rajanDiscover.resolveSignIn(error);
    throw error;
  }
}

async function signup() {
  if (rajanAuthActionInProgress) return;
  const email = document.getElementById("username").value.trim().toLowerCase();
  const password = document.getElementById("password").value;
  const displayName = document.getElementById("displayName").value.trim();
  const username = document.getElementById("newUsername").value.trim().toLowerCase();

  if (!email || !password || !displayName || !username) return alert("Sabhi fields bhariye.");
  if (!/^[a-z0-9_]{3,20}$/.test(username)) return alert("Username 3-20 characters ka hona chahiye. Sirf a-z, 0-9 aur _ use karein.");
  if (password.length < 6) return alert("Password kam se kam 6 characters ka rakhein.");

  let user = null;
  let saved = false;
  rajanAuthActionInProgress = true;
  rajanAuthBusy("Account ban raha hai...");
  try {
    await rajanPersistenceReady;
    try {
      user = (await auth.createUserWithEmailAndPassword(email, password)).user;
    } catch (error) {
      if (error.code !== "auth/email-already-in-use") throw error;
      // Only resume the account if Firebase authenticates the same email and password.
      try { user = (await signInRajanMember(email, password)).user; }
      catch (loginError) {
        if (["auth/wrong-password", "auth/invalid-credential", "auth/user-not-found"].includes(loginError.code)) {
          alert("Is Email par account pehle se hai. Sahi password se Login karein ya Forgot Password use karein.");
          return;
        }
        throw loginError;
      }
    }
    const profile = await ensureRajanSignupProfile(user, displayName, username);
    saved = true;
    if (profile.legacy) alert("Existing account mil gaya. Purana profile surakshit hai; username Settings > Account mein chunein.");
    else if (profile.existing && user.emailVerified) alert("Account pehle se bana hai. Login ho raha hai.");
    await continueRajanAccount(user, profile.existing ? "Account mil gaya! " : "Account ban gaya! ");
  } catch (error) {
    if (error.message === "RAJAN_USERNAME_TAKEN") {
      alert("Yeh Username pehle se liya ja chuka hai. Isi Email aur Password ke saath dusra Username chunein.");
    } else if (user && !saved) {
      alert("Account setup poora nahi hua: " + rajanAuthError(error) + ". Isi Email aur Password se dobara Create account karein.");
    } else if (saved) {
      alert("Account save ho gaya. Email verification ya Login dobara try karein: " + rajanAuthError(error));
    } else {
      alert("Signup Error: " + rajanAuthError(error));
    }
    // Leave the email account intact for a safe retry. Never delete an existing or ambiguous account.
    if (user && auth.currentUser?.uid === user.uid) {
      try { await auth.signOut(); } catch (cleanupError) { console.warn("Signup sign-out:", cleanupError); }
    }
  } finally { rajanAuthActionInProgress = false; rajanAuthBusy(""); }
}

async function login() {
  if (rajanAuthActionInProgress) return;
  const email = document.getElementById("username").value.trim();
  const password = document.getElementById("password").value;
  if (!email || !password) return alert("Email aur Password bhariye.");
  rajanAuthActionInProgress = true;
  rajanAuthBusy("Login ho raha hai...");
  try {
    await rajanPersistenceReady;
    const {user} = await signInRajanMember(email, password);
    await continueRajanAccount(user, "Email abhi verify nahi hua hai. ");
  } catch (error) { alert("Login Error: " + rajanAuthError(error)); }
  finally { rajanAuthActionInProgress = false; rajanAuthBusy(""); }
}

async function continueRajanAccount(user, intro) {
  const snapshot = await db.collection("users").doc(user.uid).get();
  if (auth.currentUser?.uid !== user.uid) return;
  if (!snapshot.exists) return showRajanCompleteSignup(user);
  if (!user.emailVerified) return startRajanOtp(user, intro);
  return openRajanAccount(user, snapshot);
}

function showRajanCompleteSignup(user) {
  if (auth.currentUser?.uid !== user.uid) return;
  // A deletion can stop between the profile and the login. There is nothing to complete then.
  if (localStorage.getItem("rajan_leaving:" + user.uid)) return showRajanLeaving(user);
  document.body.className = "";
  const form = element("form", null, "login");
  const name = element("input");
  name.placeholder = "Full name"; name.autocomplete = "name";
  name.required = true; name.maxLength = 30;
  const handle = element("input");
  handle.placeholder = "Username"; handle.autocapitalize = "none";
  handle.autocomplete = "username"; handle.required = true; handle.maxLength = 20;
  const status = element("p", null, "otp-status");
  status.setAttribute("role", "status");
  const submit = element("button", "Complete registration", "primary");
  submit.type = "submit";
  const leave = element("button", "Doosre account se login karein", "quiet");
  leave.type = "button";
  leave.onclick = async () => { await auth.signOut(); location.reload(); };
  form.onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled || auth.currentUser?.uid !== user.uid) return;
    submit.disabled = true;
    rajanAuthActionInProgress = true;
    try {
      await ensureRajanSignupProfile(user, name.value.trim(), handle.value.trim().toLowerCase());
      await continueRajanAccount(user, "Account ban gaya! ");
    } catch (error) {
      status.textContent = error.message === "RAJAN_USERNAME_TAKEN" ? "Yeh username liya ja chuka hai. Dusra chunein." : rajanAuthError(error);
    } finally { submit.disabled = false; rajanAuthActionInProgress = false; }
  };
  form.append(element("h1", "Complete your account"),
    element("p", "Email: " + user.email + ". Registration poora karne ke liye naam aur username chunein."),
    name, handle, status, submit, leave);
  document.body.replaceChildren(form);
}

// opened: the app is already on screen from the saved copy, and this only checks and refreshes it.
async function openRajanAccount(user, snapshot, opened) {
  const userDoc = snapshot || await db.collection("users").doc(user.uid).get();
  if (auth.currentUser?.uid !== user.uid) return;
  if (!userDoc.exists) return showRajanCompleteSignup(user);
  if (!user.emailVerified) return startRajanOtp(user, "Email verify karein. ");
  const data = userDoc.data() || {};
  if (data.leavingAt) return showRajanLeaving(user);
  if (await checkRajanDevice(user, data.devices)) return;
  localStorage.setItem("rajan_user", data.displayName || data.username || user.email || "User");
  if (data.username) localStorage.setItem("rajan_username", data.username);
  else localStorage.removeItem("rajan_username");
  keepRajanAccount(user.uid, data);
  if (opened) refreshRajanMe(user.uid, data);
  else openRajanStart(data);
}

// ================= EMAIL CODE =================
// The Edge Function in supabase/functions/email-otp emails a 6 digit code and marks the address
// as verified. If it is unavailable, Firebase's own verification link is used instead.

async function rajanOtpRequest(user, payload) {
  let result;
  try {
    const response = await fetch(RAJAN_STORAGE_ORIGIN + "/functions/v1/email-otp", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(30000),
      headers: { Authorization: "Bearer " + await user.getIdToken(), "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    result = await response.json();
  } catch (error) {
    console.warn("Email code service:", error);
  }
  // Anything other than the function's own answer means that it is not set up or not reachable.
  const known = ["wait", "limit", "wrong", "expired", "locked", "busy"];
  if (result?.verified || Number.isFinite(result?.wait) || known.includes(result?.error)) return result;
  return { error: "unavailable" };
}

async function startRajanOtp(user, intro) {
  const result = await rajanOtpRequest(user, { action: "start" });
  if (result.verified) return finishRajanOtp(user);
  // "limit" here means that there is no working code and none can be sent today. The function also
  // counts emails that failed, so a code screen would lock the member out for a day.
  if (["unavailable", "limit"].includes(result.error)) return sendRajanVerificationLink(user, intro);
  showRajanOtp(user, result);
}

async function sendRajanVerificationLink(user, intro) {
  let sent = true, recent = false;
  try {
    await user.sendEmailVerification();
  } catch (error) {
    sent = false;
    // Firebase refuses another link soon after the last one.
    recent = error.code === "auth/too-many-requests";
    console.warn("Verification email:", error);
  }
  await auth.signOut();
  leaveRajanAccount(false);
  alert(intro + (sent
    ? "Email par verification link bheja gaya hai. Inbox aur Spam folder dekhein, link kholein, phir Login karein."
    : recent ? "Verification link pehle hi bheja ja chuka hai. Inbox aur Spam folder dekhein, link kholein, phir Login karein. Na mile to thodi der baad Login karein."
    : "Verification email abhi nahi gaya. Thodi der baad Login karein."));
  if (!document.getElementById("username") || !document.getElementById("password")) location.reload();
}

async function finishRajanOtp(user) {
  await user.reload();
  // Firestore reads the verified email from the login token, so an old token would still be refused.
  await user.getIdToken(true);
  await openRajanAccount(user);
}

function rajanOtpMessage(result) {
  return {
    wait: "Naya code thodi der baad bhej sakte hain.",
    limit: "Aaj ke liye code ki limit poori ho gayi. Neeche se link mangwayein.",
    wrong: "Code galat hai." + (result.left ? " " + result.left + " mauke bache hain." : ""),
    expired: "Code purana ho gaya. Naya code bhejein.",
    locked: "Bahut baar galat code dala gaya. Naya code bhejein.",
    busy: "Ek request chal rahi hai. Dobara try karein.",
    unavailable: "Abhi nahi ho paya. Internet check karein ya neeche se link mangwayein."
  }[result.error];
}

function showRajanOtp(user, first) {
  document.body.className = "";
  const box = element("form", null, "login otp");
  const input = element("input");
  input.id = "otpCode";
  input.inputMode = "numeric";
  input.autocomplete = "one-time-code";
  // Accept formatted paste (e.g. "123 456") before normalizing the digits.
  input.maxLength = 32;
  input.placeholder = "000000";
  input.setAttribute("aria-label", "6 digit code");
  const status = element("p", null, "otp-status");
  status.setAttribute("role", "status");
  const text = element("p");
  text.append("6 digit ka code ", element("strong", user.email), " par bheja gaya hai. Na mile to Spam folder bhi dekhein.");

  const submit = element("button", "Verify", "primary");
  const resend = element("button", "Naya code bhejein");
  resend.type = "button";
  let timer, busy = false, cooling = false;
  function setBusy(value) {
    busy = value;
    input.disabled = submit.disabled = link.disabled = value;
    resend.disabled = value || cooling;
  }
  const active = () => box.isConnected && auth.currentUser?.uid === user.uid;
  const countdown = seconds => {
    clearInterval(timer);
    const until = Date.now() + seconds * 1000;
    const tick = () => {
      const left = Math.ceil((until - Date.now()) / 1000);
      if (left <= 0 || !box.isConnected) clearInterval(timer);
      cooling = left > 0;
      resend.disabled = busy || cooling;
      resend.textContent = "Naya code bhejein" + (left > 0 ? " (" + left + "s)" : "");
    };
    timer = setInterval(tick, 1000);
    tick();
  };

  const check = async () => {
    const code = input.value;
    if (busy || !active()) return;
    if (code.length !== 6) { status.textContent = "Email mein aaya 6 digit ka code likhein."; return; }
    setBusy(true);
    status.textContent = "Code check ho raha hai...";
    try {
      const result = await rajanOtpRequest(user, { action: "verify", code });
      if (!active()) return;
      if (result.verified) {
        await finishRajanOtp(user);
        return;
      }
      status.textContent = rajanOtpMessage(result);
      if (result.error !== "busy" && result.error !== "unavailable") input.value = "";
    } catch (error) {
      status.textContent = rajanAuthError(error);
    } finally {
      setBusy(false);
    }
  };
  box.onsubmit = event => { event.preventDefault(); return check(); };
  input.oninput = () => {
    // Hindi keyboards can type Devanagari digits.
    input.value = input.value.replace(/[\u0966-\u096f]/g, digit => digit.charCodeAt(0) - 0x966).replace(/\D/g, "").slice(0, 6);
    if (input.value.length === 6) return check();
  };
  resend.onclick = async () => {
    if (busy || cooling || !active()) return;
    setBusy(true);
    status.textContent = "Code bheja ja raha hai...";
    try {
      const result = await rajanOtpRequest(user, { action: "resend" });
      if (!active()) return;
      if (result.verified) return await finishRajanOtp(user);
      if (!result.error) input.value = "";
      status.textContent = result.error ? rajanOtpMessage(result) : "Naya code bhej diya gaya hai.";
      countdown(result.wait || 0);
    } catch (error) {
      status.textContent = rajanAuthError(error);
    } finally {
      setBusy(false);
    }
  };
  // A way in when the code never arrives.
  const link = element("button", "Code nahi aaya? Link se verify karein", "quiet");
  link.type = "button";
  link.onclick = async () => {
    if (busy || !active()) return;
    setBusy(true);
    rajanAuthActionInProgress = true;
    try {
      await sendRajanVerificationLink(user, "");
    } catch (error) {
      status.textContent = rajanAuthError(error);
    } finally {
      rajanAuthActionInProgress = false;
      setBusy(false);
    }
  };
  const leave = element("button", "Doosre account se login karein", "quiet");
  leave.type = "button";
  leave.onclick = async () => { await auth.signOut(); location.reload(); };

  box.append(element("h1", "Email verify karein"), text, input, status, submit, resend, link, leave);
  document.body.replaceChildren(box);
  countdown(first.wait || 0);
  if (first.error) status.textContent = rajanOtpMessage(first);
  input.focus();
}

async function forgotPassword() {
  const email = document.getElementById("username").value.trim();

  if (!email) {
    alert("Pehle Email Address bhariye.");
    return;
  }

  try {
    await rajanPersistenceReady;
    try { await auth.sendPasswordResetEmail(email); }
    catch (error) { if (error.code !== "auth/user-not-found") throw error; }
    alert("Agar " + email + " se account bana hai to Password Reset Link bhej diya gaya hai. Inbox aur Spam folder check karein. Na aaye to Email ki spelling dekhein.");
  } catch (error) {
    alert("Reset Error: " + rajanAuthError(error));
  }
}

async function logoutRajan() {
  const name = rajanAccounts().length > 1 && localStorage.getItem("rajan_username");
  if (!confirm(name ? "Kya aap @" + name + " se Logout karna chahte hain? Doosre account login rahenge." : "Kya aap Logout karna chahte hain?")) return;

  try {
    rajanAuthActionInProgress = true;
    if (typeof stopRajanChatListeners === "function") {
      stopRajanChatListeners();
    }

    if (auth.currentUser) await forgetRajanDevice(auth.currentUser.uid);
    await signOutRajanHere();
    location.reload();
  } catch (error) {
    alert("Logout Error: " + rajanAuthError(error));
  } finally {
    rajanAuthActionInProgress = false;
  }
}


let rajanPostsUnsub = null;

function stopRajanPostsListener() {
    if (typeof rajanPostsUnsub === "function") {
        rajanPostsUnsub();
        rajanPostsUnsub = null;
    }
    rajanFeed = null;
}

// backTo is a Short that was opened from Home. The way back leads to the same place.
function showHome(backTo) {
    if (auth.currentUser) void retryRajanReelCleanup(auth.currentUser);
    if (typeof stopRajanReelsListener === 'function') stopRajanReelsListener();
    if (typeof stopRajanChatListeners === "function") stopRajanChatListeners();
    rajanAt("");

    document.body.className = "home-page";
    document.body.innerHTML = `
    <header class="top-bar">
      <button type="button" aria-label="Create" onclick="rajanCreate()">${rajanIcon('plus')}</button>
      <h1 class="wordmark">${RAJAN_MARK}Social</h1>
      <button type="button" class="inbox-button" aria-label="Notifications" onclick="activityInbox()">${rajanIcon('like')}</button>
    </header>

    <div class="stories" id="storiesList">
      <button id="addStoryButton" class="story" type="button" onclick="pickRajanStory()">
        <span class="story-ring none">${rajanMyAvatar()}<i class="plus-badge" aria-hidden="true">+</i></span>
        <span>Your story</span>
      </button>
    </div>

    <button id="dailyRow" class="daily-row" type="button" onclick="dailyPanel()" hidden></button>

    <main id="feed"><p class="empty">Loading posts...</p></main>

    <dialog id="createSheet" class="rs-panel">
      <header><h2>New post</h2>
        <button type="button" onclick="this.closest('dialog').close()">Close</button></header>
      <div class="create-kinds">
        <button type="button" onclick="showReels();rajanCreate()">${rajanIcon('reels')}Short</button>
        <button type="button" onclick="this.closest('dialog').close();pickRajanStory()">${rajanIcon('plus')}Story</button>
        <button type="button" id="goLiveButton" onclick="this.closest('dialog').close();openRajanGoLive().catch(showRajanActionError)" hidden>${rajanIcon('live')}Live</button>
      </div>
      <div class="upload-box">
        <label for="media">Photo</label>
        <input type="file" id="media" accept="image/jpeg,image/png,image/webp,image/gif">
        <textarea id="caption" maxlength="2000" aria-label="Caption" placeholder="Write a caption..."></textarea>
        ${rajanAiCaption('photo')}
        <button id="sharePostButton" class="primary" onclick="uploadPost()">Share</button>
        <p id="postUploadStatus" aria-live="polite"></p>
      </div>
    </dialog>

    ${rajanNav('Home')}
    `;

    globalThis.rajanDiscover?.home();
    restoreRajanDraft("photo", document.getElementById("caption"));
    paintRajanInvites();
    showRajanInstallBar();
    paintRajanDaily();
    loadRajanMe();
    loadRajanPosts(backTo);
    renderRajanStories();
    void renderRajanLives();
}

function rajanCompressImage(file) {
    return new Promise((resolve, reject) => {
        const objectUrl = URL.createObjectURL(file);
        const img = new Image();

        img.onload = () => {
            try {
                let maxSide = 1280;
                let quality = 0.68;
                let result = "";

                for (let attempt = 0; attempt < 7; attempt++) {
                    const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
                    const canvas = document.createElement("canvas");
                    canvas.width = Math.max(1, Math.round(img.width * scale));
                    canvas.height = Math.max(1, Math.round(img.height * scale));

                    const ctx = canvas.getContext("2d");
                    if (!ctx) throw new Error("Image compression is not supported.");

                    ctx.fillStyle = "#ffffff";
                    ctx.fillRect(0, 0, canvas.width, canvas.height);
                    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

                    result = canvas.toDataURL("image/jpeg", quality);

                    if (result.length <= 700 * 1024) {
                        URL.revokeObjectURL(objectUrl);
                        resolve(result);
                        return;
                    }

                    maxSide *= 0.82;
                    quality = Math.max(0.45, quality - 0.04);
                }

                URL.revokeObjectURL(objectUrl);
                reject(new Error("Image is too large after compression. Please choose a smaller photo."));
            } catch (err) {
                URL.revokeObjectURL(objectUrl);
                reject(err);
            }
        };

        img.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            reject(new Error("This image format could not be opened. Try JPG or PNG."));
        };

        img.src = objectUrl;
    });
}

async function uploadPost() {
    const fileInput = document.getElementById("media");
    const captionInput = document.getElementById("caption");
    const button = document.getElementById("sharePostButton");
    const status = document.getElementById("postUploadStatus");

    if (!fileInput || !captionInput || !button) return;

    const file = fileInput.files && fileInput.files[0];
    const caption = captionInput.value.trim();
    const currentUser = auth.currentUser;

    if (!currentUser) {
        alert("Post karne ke liye pehle login karein.");
        return;
    }

    if (!file) {
        alert("Pehle photo select karein.");
        return;
    }

    if (!file.type.startsWith("image/") || file.type === "image/svg+xml") {
        alert("Abhi sirf JPG, PNG, WEBP ya GIF photo upload karein. Video supported nahi hai.");
        return;
    }

    if (file.size > 12 * 1024 * 1024) {
        alert("Original photo 12 MB se chhoti honi chahiye.");
        return;
    }

    if (caption.length > 2000) {
        alert("Caption 2000 characters se chhota rakhein.");
        return;
    }

    button.disabled = true;
    const saved = startRajanSaving();
    if (status) status.textContent = "Photo compress aur save ho rahi hai...";

    try {
        const mediaData = await rajanCompressImage(file);
        const userDoc = await db.collection("users").doc(currentUser.uid).get();
        const profile = userDoc.exists ? userDoc.data() : {};

        await addRajanCounted("posts", db.collection("posts").doc(), {
            userId: currentUser.uid,
            displayName: String(profile.displayName || currentUser.displayName || localStorage.getItem("rajan_user") || "User").slice(0, 80),
            username: String(profile.username || localStorage.getItem("rajan_username") || "").slice(0, 40),
            caption: caption,
            mediaData: mediaData,
            mediaType: "image/jpeg",
            createdAt: firebase.firestore.FieldValue.serverTimestamp()
        });

        // The member may have come back to a new form, or be preparing the next photo already.
        const media = document.getElementById("media"), text = document.getElementById("caption");
        const sameFile = !media?.files[0] || media.files[0] === file, sameText = !text || text.value.trim() === caption;
        if (media && sameFile) media.value = "";
        if (text && sameText) text.value = "";
        if ((localStorage.getItem(rajanDraftKey("photo")) || "").trim() === caption) keepRajanDraft("photo", "");
        if (status) status.textContent = "Post successfully saved!";
        if (sameFile && sameText) document.getElementById("createSheet")?.close();
        alert("Post share ho gayi!");
    } catch (error) {
        console.error("Social post upload:", error);
        const message = error && error.message ? error.message : String(error);
        if (status) status.textContent = "Upload failed: " + message;
        alert("Post save nahi hui: " + message);
    } finally {
        saved();
        button.disabled = false;
    }
}

// Phase 2: activity uses separate documents and leaves existing feeds intact.
function rajanSocialButton(label, action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.onclick = async () => {
        button.disabled = true;
        try { await action(button); }
        catch (error) { showRajanActionError(error); }
        finally { button.disabled = false; }
    };
    return button;
}

function showRajanActionError(error) {
    alert(error.code === 'unavailable' ? RAJAN_NOT_LOADED : 'Action failed: ' + (error.message || error));
}

// Two quick taps on a photo or a Short like it. What a single tap does waits until no second tap can follow.
const RAJAN_DOUBLE_TAP = 280;
function rajanTaps(card, single) {
    let timer = 0, last = -Infinity;
    return event => {
        // A keyboard or a screen reader presses once and has no double tap.
        if (!event?.detail) { single?.(); return; }
        const quick = event.timeStamp - last < RAJAN_DOUBLE_TAP;
        last = event.timeStamp;
        clearTimeout(timer);
        if (!quick) {
            if (single) timer = setTimeout(() => { if (card.isConnected) single(); }, RAJAN_DOUBLE_TAP);
            return;
        }
        const box = card.getBoundingClientRect();
        const burst = element('div', null, 'like-burst');
        burst.innerHTML = rajanIcon('like', true);
        burst.style.left = event.clientX - box.left + 'px';
        burst.style.top = event.clientY - box.top + card.scrollTop + 'px';
        card.append(burst);
        setTimeout(() => burst.remove(), 900);
        card.likeByTap();
    };
}

function rajanSocialUser() {
    const user = auth.currentUser;
    if (!user || !user.emailVerified) throw new Error('Login with a verified email first.');
    return user;
}

// Shown instead of "nothing here" while the server has not answered.
const RAJAN_NOT_LOADED = "Abhi kuch load nahi hua. Internet connection check karein.";
function rajanLoadError(name, error) {
    return error.code === "unavailable" ? RAJAN_NOT_LOADED : name + " load nahi hua: " + (error.message || "Unknown error");
}

// Firestore stays silent when the server's answer equals what is on screen. A list that was drawn empty
// without a connection must hear it, or it would go on saying that nothing was loaded.
// With a name, the list saved under it is drawn first. Until the server answers, what is known locally is added to it.
// early is used when nothing is saved yet.
function watchRajanList(query, draw, failed, name, early = []) {
    let first = true, waiting = false, stopped = false, shown = null, answeredOnce = false;
    const show = (docs, metadata) => {
        const ids = new Set(docs.map(doc => doc.id)), before = new Set(shown?.map(doc => doc.id));
        const changes = [...(shown || []).filter(doc => !ids.has(doc.id)).map(doc => ({type: "removed", doc})),
            ...docs.filter(doc => !before.has(doc.id)).map(doc => ({type: "added", doc}))];
        shown = docs;
        draw({docs, size: docs.length, empty: !docs.length, metadata, docChanges: () => changes});
    };
    // What is already on screen wins over the saved copy of the same document.
    const add = (docs, more, metadata) => {
        const known = new Set(docs.map(doc => doc.id));
        show([...docs, ...more.filter(doc => !known.has(doc.id))].sort((a, b) => rajanPhotoTime(b) - rajanPhotoTime(a) || 0), metadata);
    };
    if (name) savedRajanList(name).then(saved => {
        const docs = saved.length ? saved : early.filter(doc => !rajanBlocked(doc.data().userId));
        if (docs.length && !stopped && !answeredOnce) add(shown || [], docs, {fromCache: true});
    });
    const stop = query.onSnapshot({includeMetadataChanges: true}, snapshot => {
        const {fromCache} = snapshot.metadata;
        const answered = waiting && !fromCache;
        if (name) keepRajanList(name, snapshot);
        if (!first && !answered && !snapshot.docChanges().length && (answeredOnce || fromCache)) return;
        first = false;
        waiting = snapshot.empty && fromCache;
        if (!fromCache) answeredOnce = true;
        if (!name) return draw(snapshot);
        if (answeredOnce || !shown) return show(snapshot.docs, snapshot.metadata);
        add(snapshot.docs, shown, snapshot.metadata);
    }, failed);
    return () => { stopped = true; stop(); };
}

// The server's copy of a document. Without a connection it waits for one, however long that takes.
function rajanServerDoc(ref) {
    return new Promise((resolve, reject) => {
        const stop = ref.onSnapshot({includeMetadataChanges: true}, doc => {
            if (doc.metadata.fromCache) return;
            stop();
            resolve(doc);
        }, reject);
    });
}

function rajanCountLabel(size) {
    return size > 100 ? '100+' : String(size);
}

function addRajanActivity(card, kind, contentId, data) {
    const ref = db.collection(kind).doc(contentId);
    const section = document.createElement('div');
    const bar = element('div', null, 'action-bar');
    // On the full-screen reels the comments open as a sheet over the video.
    const sheet = card.classList.contains('reel-card');
    const comments = element(sheet ? 'dialog' : 'div', null, sheet ? 'comments rs-panel' : 'comments');
    comments.hidden = !sheet;
    const paintComments = size => {
        toggle.innerHTML = rajanIcon('comment');
        if (size) toggle.append(element('span', size < 30 ? String(size) : '30+'));
    };
    const paintLike = (liked, size) => {
        like.innerHTML = rajanIcon('like', liked);
        if (size != null) like.append(element('span', rajanCountLabel(size)));
        like.classList.toggle('liked', liked);
        like.setAttribute('aria-label', liked ? 'Unlike' : 'Like');
        if (size !== undefined) likes = size;
    };
    // An answer that was asked for before the last tap is out of date.
    let taps = 0, likes = null, saving = Promise.resolve();
    const refreshLikes = async () => {
        const user = rajanSocialUser(), asked = taps;
        const [mine, total] = await Promise.all([
            ref.collection('likes').doc(user.uid).get(),
            rajanCount(ref.path, 'likes')
        ]);
        if (!section.isConnected || asked !== taps || auth.currentUser?.uid !== user.uid) return;
        paintLike(mine.exists, total);
    };
    const saveLike = async want => {
        const user = rajanSocialUser();
        const mine = ref.collection('likes').doc(user.uid);
        let changed = false;
        await db.runTransaction(async tx => {
            const before = await tx.get(mine);
            changed = before.exists !== want;
            if (!changed) return;
            if (want) tx.set(mine, {createdAt: firebase.firestore.FieldValue.serverTimestamp()});
            else tx.delete(mine);
        });
        if (changed) learnRajanTaste(data, want ? 3 : -3);
        if (changed && want && data.userId !== user.uid) didRajanDaily('like', ref.path);
        if (changed && want && data.userId !== user.uid) globalThis.rajanDiscover?.record(user.uid, 'likes');
        if (like.classList.contains('liked') !== want) paintLike(want);
        await refreshLikes();
    };
    // One after the other, so the last tap decides.
    const setLike = want => {
        taps++;
        return saving = saving.catch(() => {}).then(() => saveLike(want));
    };
    // What the member saw decides: on a slow connection a heart can still be empty for a photo they like.
    const like = rajanSocialButton('', () => setLike(!like.classList.contains('liked')));
    paintLike(false);
    // A double tap only ever likes. The heart fills at once and empties again if it could not be saved.
    card.likeByTap = async () => {
        if (like.classList.contains('liked') && !like.disabled) return;
        const before = likes;
        paintLike(true, before == null ? undefined : before + 1);
        const asked = taps + 1;
        try { await setLike(true); }
        catch (error) {
            if (asked === taps) paintLike(false, before ?? undefined);
            showRajanActionError(error);
        }
    };
    // The comments of the last look come first, and the current ones replace them. shown is called after the first of both.
    const loadComments = async shown => {
        const user = rajanSocialUser(), name = 'comments-' + kind + '-' + contentId;
        const here = () => section.isConnected && auth.currentUser?.uid === user.uid;
        const saved = await savedRajanList(name);
        if (saved.length && here()) { drawComments(user, saved); shown?.(); }
        const snapshot = await ref.collection('comments').orderBy('createdAt', 'desc').limit(30).get({source: 'server'});
        if (!here()) return;
        keepRajanList(name, snapshot);
        drawComments(user, snapshot.docs);
    };
    let heading = null;
    const drawComments = (user, docs) => {
        // What is being written stays.
        if (!heading) buildComments();
        heading.textContent = docs.length ? 'Latest comments' : 'No comments yet.';
        if (sheet) paintComments(docs.length);
        comments.querySelectorAll(':scope > .comment').forEach(line => line.remove());
        for (const comment of docs) {
            const entry = comment.data();
            const line = element('div', null, 'comment');
            const content = document.createElement('p');
            content.append(rajanName(entry.userId, entry.username, '@'), ': ' + entry.text, rajanTranslation(entry.text, entry.userId) || '');
            line.appendChild(content);
            if (entry.userId === user.uid || data.userId === user.uid) {
                line.appendChild(rajanSocialButton('Delete', async () => {
                    if (!confirm('Delete this comment?')) return;
                    await comment.ref.delete();
                    await loadComments();
                }));
            }
            if (entry.userId !== user.uid && rajanSafety.on) {
                const more = rajanSocialButton('', () => rajanSafetyMenu(comment.ref.path, entry.userId, '@' + rajanShownName(entry.userId, entry.username)));
                more.innerHTML = rajanIcon('more');
                more.setAttribute('aria-label', 'Comment options');
                line.appendChild(more);
            }
            comments.appendChild(markRajanContent(line, entry.userId, entry.text));
        }
    };
    const buildComments = () => {
        heading = element('p', null, 'muted');
        const input = document.createElement('textarea');
        input.maxLength = 500;
        input.rows = 1;
        input.placeholder = 'Add a comment...';
        input.setAttribute('aria-label', 'Write a comment');
        const send = rajanSocialButton('Post', async () => {
            const current = rajanSocialUser();
            const text = input.value.trim();
            if (!text || text.length > 500) throw new Error('Comment must be 1–500 characters.');
            const profile = await db.collection('users').doc(current.uid).get();
            if (!profile.exists || auth.currentUser?.uid !== current.uid) throw new Error('Profile not available.');
            await addRajanCounted('comments', ref.collection('comments').doc(), {userId: current.uid, username: profile.data().username || 'User', text, createdAt: firebase.firestore.FieldValue.serverTimestamp()});
            if (data.userId !== current.uid) didRajanDaily('comment');
            input.value = '';
            learnRajanTaste(data, 2);
            await loadComments();
        });
        const form = element('div', null, 'comment-form');
        form.append(input, send);
        rajanLets(data.userId, 'comments').then(may => {
            if (!may) form.replaceChildren(element('p', 'This account limits who can comment.', 'muted'));
        });
        if (sheet) {
            const top = element('header');
            top.append(element('h2', 'Comments'), rajanSocialButton('Close', () => comments.close()));
            comments.append(top);
        }
        comments.append(heading, form);
    };
    const openComments = () => new Promise((resolve, reject) => loadComments(resolve).then(resolve, reject));
    const toggle = rajanSocialButton('', async button => {
        if (sheet) {
            await openComments();
            if (comments.isConnected && !comments.open) comments.showModal();
            return;
        }
        if (comments.hidden) await openComments();
        comments.hidden = !comments.hidden;
        button.setAttribute('aria-expanded', String(!comments.hidden));
    });
    paintComments(0);
    toggle.setAttribute('aria-label', 'Comments');
    if (!sheet) toggle.setAttribute('aria-expanded', 'false');

    const views = element('span', null, 'views');
    views.hidden = true;
    const repost = rajanRepostButton(kind, contentId, section, data);

    const key = kind + '/' + contentId;
    const paintSave = saved => {
        save.innerHTML = rajanIcon('bookmark', saved);
        save.setAttribute('aria-label', saved ? 'Remove from saved' : 'Save');
    };
    const save = rajanSocialButton('', async () => {
        const user = rajanSocialUser();
        const next = await toggleRajanSaved(user, key);
        paintSave(next.includes(key));
        learnRajanTaste(data, next.includes(key) ? 2 : -2);
        if (next.includes(key)) didRajanDaily('save');
    });
    save.className = 'save';
    paintSave(false);
    loadRajanMe().then(me => paintSave((me.saved || []).includes(key)));

    section.className = "social-actions";
    bar.append(like, toggle, repost.button, views, save);
    const share = rajanSocialButton('', () => kind === 'reels' ? shareRajanReel(contentId, data)
        : shareRajanLink('Photo by ' + rajanShownName(data.userId, data.username || data.displayName), RAJAN_SITE + '#post=' + contentId));
    share.innerHTML = rajanIcon('send');
    share.setAttribute('aria-label', 'Share');
    save.before(share);
    section.append(bar, comments);
    card.appendChild(section);
    // A photo counts as viewed once it is on screen, a reel once it plays.
    const showViews = count => paintRajanViews(views, kind, contentId, count && data.userId);
    onFirstView(section, () => {
        refreshLikes().catch(() => {});
        repost.refresh();
        if (sheet) ref.collection('comments').limit(30).get().then(list => paintComments(list.size)).catch(() => {});
        showViews(kind === 'posts');
        if (kind === 'posts') seenRajanPost(kind, contentId);
    });
    if (kind === 'reels') {
        card.querySelector('video')?.addEventListener('playing', () => showViews(true), {once: true});
    }
}

function addRajanFollow(container, targetUid, onCard) {
    const user = auth.currentUser;
    if (!user || user.uid === targetUid || !/^[A-Za-z0-9-]{1,128}$/.test(targetUid || '')) return;
    const ref = db.collection('follows').doc(user.uid + '_' + targetUid);
    const paint = following => {
        button.textContent = following ? 'Following' : 'Follow';
        button.classList.toggle('following', following);
        if (!following) button.hidden = false;
    };
    let answered = false;
    const button = rajanSocialButton('Follow', async () => {
        const current = rajanSocialUser();
        if (current.uid !== user.uid) return;
        // The label the member pressed decides, not what is stored.
        const want = !button.classList.contains('following');
        answered = true;
        await db.runTransaction(async tx => {
            const before = await tx.get(ref);
            if (before.exists === want) return;
            if (want) tx.set(ref, {followerId: current.uid, followingId: targetUid, createdAt: firebase.firestore.FieldValue.serverTimestamp()});
            else tx.delete(ref);
        });
        rajanFollowing.set(ref.id, Promise.resolve(want));
        rajanMyFollows = null;
        learnRajanFollow(targetUid, want);
        readRajanCopy(user.uid, 'follows').then(ids => {
            if (ids) keepRajanCopy('follows', () => [...ids.filter(id => id !== targetUid), ...(want ? [targetUid] : [])]);
        });
        paint(want);
        // Other cards of the same member show it too.
        for (const other of document.querySelectorAll('button.follow')) if (other.dataset.uid === targetUid) other.paintFollow(want);
    });
    button.paintFollow = paint;
    button.dataset.uid = targetUid;
    button.classList.add('follow');
    container.appendChild(button);
    // Feed cards share one lookup per author and only offer Follow for new accounts.
    button.hidden = !!onCard;
    // What this phone knew last, until the server answers.
    if (!onCard) readRajanCopy(user.uid, 'follows').then(ids => { if (!answered && ids?.includes(targetUid)) paint(true); });
    let state = onCard && rajanFollowing.get(ref.id);
    if (!state) {
        state = ref.get().then(doc => doc.exists);
        rajanFollowing.set(ref.id, state);
    }
    state.then(async following => {
        answered = true;
        const latest = rajanFollowing.get(ref.id);
        // Followed or unfollowed while this was loading.
        if (latest && latest !== state) return paint(await latest);
        if (auth.currentUser?.uid !== user.uid) return;
        paint(following);
        button.hidden = !!onCard && following;
    }).catch(() => { rajanFollowing.delete(ref.id); });
}

async function loadRajanFollowCounts() {
    const user = auth.currentUser;
    if (!user) return;
    const followers = document.getElementById('profileFollowersCount');
    const following = document.getElementById('profileFollowingCount');
    if (!followers || !following) return;
    // The numbers from last time, until the current ones are here.
    readRajanCopy(user.uid, 'counts').then(saved => {
        if (!saved || followers.textContent !== '—' || following.textContent !== '—') return;
        followers.textContent = rajanCountLabel(saved.inbound);
        following.textContent = rajanCountLabel(saved.outbound);
    });
    try {
        const [inbound, outbound] = await Promise.all([
            rajanCount('', 'follows', [['followingId', user.uid]]),
            rajanCount('', 'follows', [['followerId', user.uid]])
        ]);
        if (auth.currentUser?.uid === user.uid && followers.isConnected) {
            followers.textContent = rajanCountLabel(inbound);
            following.textContent = rajanCountLabel(outbound);
            keepRajanCopy('counts', () => ({inbound, outbound}));
        }
        return outbound;
    } catch (error) { console.warn('Follow totals:', error); /* The numbers from last time stay. */ }
}

function rajanPostCard(doc) {
    const data = doc.data() || {};
    if (typeof data.mediaData !== "string" ||
        !data.mediaData.startsWith("data:image/jpeg;base64,") ||
        data.mediaData.length > 710 * 1024) return null;

    const post = document.createElement("article");
    post.className = "post";
    post.dataset.id = doc.id;
    // A post that is still saving has no server time yet and is the newest.
    post.dataset.time = rajanTimeValue(data.createdAt) || Date.now();

    const img = document.createElement("img");
    img.className = "post-photo";
    img.src = data.mediaData;
    img.alt = data.caption || "Shared photo";
    img.loading = "lazy";
    img.decoding = "async";
    const size = rajanPhotoSize(data.mediaData);
    if (size) { img.width = size.width; img.height = size.height; }
    img.onclick = rajanTaps(post);

    const description = document.createElement("p");
    description.className = "post-caption";
    description.append(rajanName(data.userId, data.username || data.displayName), " " + (data.caption || ""));

    // A long caption is cut in the feed. A tap shows all of it.
    description.onclick = () => description.classList.toggle("open");

    const time = rajanTimeValue(data.createdAt);
    post.append(rajanCardHead("posts", doc, time ? rajanAgo(time) : "", deleteRajanPost), img);
    addRajanActivity(post, "posts", doc.id, data);
    if (data.caption) post.append(description, rajanTranslation(data.caption, data.userId) || "");
    globalThis.rajanDiscover?.content(post, "posts", doc);
    globalThis.rajanCreatorPosts?.decorate(post,doc,img);
    return markRajanContent(post, data.userId, data.caption);
}

// The width and height from the first bytes of a JPEG, so its space is kept before it is drawn.
function rajanPhotoSize(mediaData) {
    try {
        const start = mediaData.indexOf(",") + 1;
        const bytes = atob(mediaData.slice(start, start + 4096));
        const word = at => bytes.charCodeAt(at) * 256 + bytes.charCodeAt(at + 1);
        for (let at = 2; at + 8 < bytes.length && bytes.charCodeAt(at) === 0xff; at += 2 + word(at + 2)) {
            const marker = bytes.charCodeAt(at + 1);
            if (marker >= 0xc0 && marker <= 0xc2) return {height: word(at + 5), width: word(at + 7)};
        }
    } catch { /* The photo is still shown, only without its space kept. */ }
    return null;
}

// ================= PHOTOS IN MEMORY =================
// Every photo is part of its document, so the feed is fetched in small pages and kept while the app
// is open. Home and Search share it. Only photos newer than the first page are followed live.

const RAJAN_FIRST_PHOTOS = 3;
let rajanFeed = null;

function openRajanFeed() {
    const uid = auth.currentUser.uid;
    const before = rajanFeed?.uid === uid ? rajanFeed : null;
    // After half an hour the list starts again from the top. Nothing tells the app when an older photo is deleted.
    if (before && !before.error && !before.stale && Date.now() - before.at < 1800000) return before;
    stopRajanPostsListener();
    const saved = rajanStart?.uid === uid ? rajanStart : null;
    const feed = rajanFeed = {uid, docs: new Map(), at: Date.now(), ready: false, ended: false, stale: false, error: null,
        reposted: before?.reposted || new Map(), deleted: before?.deleted || new Set(), repostGroups: null, loading: null, changed: null,
        promos: new Map(),
        // The order of the newest photos (for-you.js). ranked is false until it is known or given up.
        metas: before?.metas || null, order: before?.order || null, ranked: false, heated: 0,
        picked: before?.picked || new Map(), picking: new Map(), gone: new Set(), shorts: before?.shorts || {docs: [], places: new Map(), tail: new Map(), at: 0, ended: false, loading: null}};
    // The photos from the last visit, or from before the connection broke, are shown until the new ones are here.
    for (const doc of saved?.photos || before?.docs.values() || []) feed.docs.set(doc.id, doc);
    if (saved?.photos.length && !rajanFeedIsLatest()) {
        feed.picked = new Map(feed.docs);
        feed.order = rajanRankTimes([...feed.docs.keys()], saved.photos.map(rajanRankItem));
    }
    if (feed.docs.size) feed.repostGroups = saved ? saved.reposts : before.repostGroups;
    rajanStart = null;
    feed.reposts = rajanPhotoReposts(feed);
    feed.reposts.catch(() => {});
    feed.first = rajanDocs("posts", {order: "createdAt", limit: RAJAN_FIRST_PHOTOS}).then(docs => {
        if (rajanFeed !== feed) return;
        feed.docs = new Map(docs.map(doc => [doc.id, doc]));
        feed.ended = docs.length < RAJAN_FIRST_PHOTOS;
        feed.ready = true;
        followRajanPhotos(feed, docs[0]);
        keepRajanStart(feed);
    }).catch(async error => {
        console.error("Social feed:", error);
        feed.stale = true;
        // Without a connection, the photos this phone has are the feed.
        if (error.code === "unavailable") for (const doc of await keptRajanDocs("posts", 30)) if (!feed.docs.has(doc.id)) feed.docs.set(doc.id, doc);
        if (!feed.docs.size) feed.error = error;
        if (error.code === "unavailable") void refillRajanHome(feed);
    }).then(() => feed.changed?.());
    return feed;
}

// Home fills itself once the connection is back.
async function refillRajanHome(feed) {
    try { await rajanServerDoc(db.collection("users").doc(feed.uid)); }
    catch (error) { console.warn("Home:", error); return; }
    if (rajanFeed !== feed || !document.getElementById("feed")) return;
    loadRajanPosts();
    renderRajanStories();
}

// Starts with nothing to download, because it asks only for photos newer than the newest one.
function followRajanPhotos(feed, newest) {
    const most = 10;
    rajanPostsUnsub = db.collection("posts").where("createdAt", ">", newest ? newest.data().createdAt : new Date(0))
        .orderBy("createdAt", "desc").limit(most).onSnapshot(snapshot => {
            if (rajanFeed !== feed) return;
            const full = snapshot.size === most, last = snapshot.docs.at(-1);
            // More arrived at once than fits here, for example overnight. The photos between them and the older ones
            // are missing then, so the list goes on after the new ones. A member who reads further down is not moved.
            if (full && !snapshot.docs.some(doc => feed.docs.has(doc.id))) {
                if (document.getElementById("feed") && window.scrollY > window.innerHeight) feed.stale = true;
                else { feed.docs = new Map(); feed.ended = false; feed.order = feed.metas = null; }
            }
            for (const {type, doc} of snapshot.docChanges()) {
                if (type !== "removed") feed.docs.set(doc.id, doc);
                // A newer photo pushes the last one out of this answer. Anything else was deleted.
                else if (!full || rajanPhotoTime(doc) > rajanPhotoTime(last)) feed.docs.delete(doc.id);
            }
            feed.changed?.();
        }, error => { console.warn("New photos:", error); feed.stale = true; });
}

// A photo that is still saving has no server time yet and is the newest.
function rajanPhotoTime(doc) { return rajanTimeValue(doc.data().createdAt) || Infinity; }

function rajanFeedDocs(feed) {
    // A photo can be deleted while a list that still has it is on its way.
    return [...feed.docs.values()].filter(doc => !feed.deleted.has(doc.id)).sort((a, b) => {
        const first = rajanPhotoTime(a), second = rajanPhotoTime(b);
        return first === second ? 0 : second > first ? 1 : -1;
    });
}

function loadOlderRajanPhotos(feed, count = 3) {
    if (feed.loading) return feed.loading;
    settleRajanPicks(feed);
    const last = rajanFeedDocs(feed).at(-1);
    if (feed.stale && !feed.ready) return Promise.reject(new Error("No connection"));
    if (!feed.ready) return feed.first;
    if (feed.ended) return Promise.resolve();
    const docs = feed.docs;
    const loading = feed.loading = rajanDocs("posts", {order: "createdAt", limit: count, after: last}).then(page => {
            if (feed.docs !== docs) return;
            for (const doc of page) feed.docs.set(doc.id, doc);
            feed.ended = page.length < count;
        }).finally(() => { if (feed.loading === loading) feed.loading = null; });
    return loading;
}

// A repost among the 30 newest photos is only labelled there. An older one is shown again higher up.
// The same list tells which photos were deleted since they were loaded.
async function rajanPhotoReposts(feed) {
    const before = new Set(feed.docs.keys());
    const [groups, newest] = await Promise.all([rajanRepostGroups("posts"),
        rajanFields("posts", 30, ["createdAt", "userId", "caption"]).catch(error => { console.warn("Newest photos:", error); return null; })]);
    const recent = new Set(newest?.map(photo => photo.id));
    if (newest) {
        feed.metas = newest.map(({id, fields}) => ({id, time: Date.parse(fields.createdAt.timestampValue),
            data: {userId: fields.userId?.stringValue, caption: fields.caption?.stringValue || ""}}));
        const oldest = newest.length < 30 ? 0 : Date.parse(newest.at(-1).fields.createdAt.timestampValue);
        for (const [id, doc] of [...feed.docs]) {
            const time = rajanPhotoTime(doc);
            if (before.has(id) && !recent.has(id) && time > oldest && time !== Infinity) {
                feed.docs.delete(id);
                void dropRajanPhoto(id).catch(() => {});
            }
        }
    }
    return groups.map(group => ({...group, recent: recent.has(group.id)}));
}

function forgetRajanPhoto(id) {
    forgetRajanWords('posts', id);
    void dropRajanPhoto(id).catch(() => {});
    dropRajanPromo("posts", id);
    rajanOwnPhotos = null;
    if (!rajanFeed) return;
    rajanFeed.deleted.add(id);
    rajanFeed.reposted.delete(id);
    rajanFeed.docs.delete(id);
    rajanFeed.picked.delete(id);
    rajanFeed.order?.delete(id);
    rajanFeed.changed?.();
    keepRajanStart(rajanFeed, 300);
}

// ================= SHORTS ON HOME =================
// One Short after the second photo and then after every third. Only their texts are fetched with the
// feed. A video is loaded when it is on screen, because the free storage plan has a monthly limit.

const RAJAN_SHORT_FIRST = 2, RAJAN_SHORT_EVERY = 3;

// Asks for the newest Shorts, or for the ones after the last known one.
function loadRajanHomeShorts(feed, older) {
    const shorts = feed.shorts, size = 20;
    if (shorts.loading) return shorts.loading;
    if (older && (shorts.ended || !shorts.docs.length)) return Promise.resolve();
    return shorts.loading = rajanDocs("reels", {order: "createdAt", limit: size, ...(older && {after: shorts.docs.at(-1)})}).then(page => {
        const known = new Set(older && shorts.docs.map(doc => doc.id));
        shorts.docs = [...(older ? shorts.docs : []), ...page.filter(doc => !known.has(doc.id))];
        shorts.ended = page.length < size;
        if (!older) shorts.at = Date.now();
    }).catch(async error => {
        // Home works without them. The next visit asks again.
        console.warn("Shorts on Home:", error);
        if (!older && !shorts.docs.length) shorts.docs = await savedRajanList("shorts");
        shorts.at = 0;
        shorts.ended = true;
    }).finally(() => { shorts.loading = null; });
}

// A new or deleted Short shows on the next visit to Home.
function forgetRajanShort(id) {
    if (id) { void dropRajanVideo(id); forgetRajanWords('reels', id); }
    if (!rajanFeed) return;
    const {shorts} = rajanFeed;
    shorts.at = 0;
    if (!id) return;
    shorts.docs = shorts.docs.filter(doc => doc.id !== id);
    shorts.tail.delete(id);
    for (const [place, doc] of shorts.places) if (doc.id === id) shorts.places.delete(place);
    rajanFeed.changed?.();
}

// Sound is off again on every visit to Home.
let rajanHomeMuted = true;

function rajanHomeShort(doc) {
    const data = doc.data() || {};
    const stored = validRajanStoragePath(data.storagePath, data.userId);
    if (!stored && !(typeof data.videoUrl === "string" && data.videoUrl.startsWith("https://"))) return null;

    const card = element("article", null, "post feed-short");
    card.dataset.id = doc.id;
    const video = element("video");
    video.loop = true;
    video.playsInline = true;
    video.preload = "none";
    video.muted = rajanHomeMuted;
    keepRajanVideo(video, doc.id);
    learnFromRajanVideo(card, video, doc, false);
    const picture = rajanShortPicture(data, 500);
    if (picture) video.poster = picture;

    // startRajanShort calls this when the Short is on screen and has no video yet.
    let loading = false;
    card.loadVideo = async () => {
        if (loading) return;
        loading = true;
        const wanted = () => card.isConnected && cinemaActive === video && !document.hidden;
        try {
            // Someone who scrolls past does not download it.
            await new Promise(resolve => setTimeout(resolve, 300));
            if (!wanted()) return;
            const src = await rajanShortSource(doc.id, data);
            if (!wanted()) return;
            video.src = src;
            playRajanShort(video);
        } catch (error) { console.warn("Short on Home:", error); }
        finally { loading = false; }
    };
    card.releaseVideo = () => {
        if (!video.getAttribute("src")) return;
        video.pause();
        video.removeAttribute("src");
        video.load();
    };
    video.addEventListener("error", () => {
        if (!video.error) return;
        // The link may have expired. The Short asks for a new one when it comes on screen again.
        forgetRajanReelLink(doc.id);
        card.releaseVideo();
    });
    video.addEventListener("playing", () => {
        card.classList.add("playing");
        // A phone can keep only a few videos open at once.
        document.querySelectorAll(".feed-short").forEach(other => { if (other !== card) other.releaseVideo(); });
    });
    video.addEventListener("pause", () => card.classList.remove("playing"));
    video.addEventListener("emptied", () => card.classList.remove("playing"));

    const open = element("button", null, "short-open");
    open.type = "button";
    open.innerHTML = rajanIcon("play", true);
    open.setAttribute("aria-label", "Open Short");
    open.onclick = rajanTaps(card, () => {
        if (!video.muted) rajanReelsMuted = false;
        showReels(doc);
    });
    const sound = element("button", null, "reel-sound");
    sound.type = "button";
    const paintSound = () => {
        sound.innerHTML = rajanIcon(video.muted ? "muted" : "sound");
        sound.setAttribute("aria-label", video.muted ? "Turn sound on" : "Turn sound off");
    };
    sound.onclick = () => {
        rajanHomeMuted = !video.muted;
        document.querySelectorAll(".feed-short video").forEach(other => { other.muted = rajanHomeMuted; });
    };
    video.addEventListener("volumechange", paintSound);
    paintSound();

    const frame = element("div", null, "short-frame");
    frame.append(video, open, sound);
    const time = rajanTimeValue(data.createdAt);
    card.append(rajanCardHead("reels", doc, ["Short", time && rajanAgo(time)].filter(Boolean).join(" · "), deleteRajanReel), frame);
    addRajanActivity(card, "reels", doc.id, data);
    const text = [data.caption, data.hashtags, data.aiLabel ? "AI-generated label" : ""].filter(Boolean).join(" ");
    if (text) {
        const description = element("p", null, "post-caption");
        description.append(rajanName(data.userId, data.username || data.displayName), " " + text);
        description.onclick = () => description.classList.toggle("open");
        card.append(description, rajanTranslation(data.caption, data.userId) || "");
    }
    watchVideo(video);
    return markRajanContent(card, data.userId, [data.caption, data.hashtags].join(" "));
}

function loadRajanPosts(backTo) {
    const list = document.getElementById("feed");
    if (!list) return;
    if (!auth.currentUser) {
        list.textContent = "Please login to view posts.";
        return;
    }

    rajanFollowing.clear();
    const feed = openRajanFeed();
    const cards = new Map(), shortCards = new Map(), shorts = feed.shorts;
    const withAds = rajanFeedAds();
    let reposts = null;
    rajanHomeMuted = true;
    const back = backTo && shorts.places.size + shorts.tail.size > 0;
    if (!back) { shorts.places.clear(); shorts.tail.clear(); feed.promos.clear(); }

    if (feed.ranked && !back) reorderRajanPhotos(feed);

    const more = element("button", "Loading...", "feed-more");
    more.type = "button";
    let failed = false, loading = false;
    // Only a few cards are built at a time, also when many photos are already in memory.
    let shown = back ? shorts.shown : 3, total = 0;
    const loadMore = async () => {
        if (!list.isConnected || loading) return;
        if (shown < total || feed.ended && freeShorts().length) { shown += 3; draw(); return; }
        failed = false;
        loading = true;
        more.textContent = "Loading...";
        // Search may still be loading the next photos. This waits for the same ones.
        try {
            await Promise.all([Promise.all(feed.picking.values()).then(() => loadOlderRajanPhotos(feed)), freeShorts().length < 3 && loadRajanHomeShorts(feed, true)]);
            shown += 3;
        }
        catch (error) {
            console.warn("Older photos:", error);
            failed = true;
            more.textContent = "Load nahi hua. Dobara try karein";
        }
        loading = false;
        if (!failed) draw();
    };
    more.onclick = () => feed.stale && !feed.ready ? showHome() : loadMore();
    // The next page is fetched well before the member reaches it.
    const near = window.IntersectionObserver && new IntersectionObserver(entries => {
        if (entries.at(-1).isIntersecting && !failed) loadMore();
    }, {rootMargin: "1800px 0px"});

    const cardFor = doc => {
        const {caption, createdAt} = doc.data();
        let known = cards.get(doc.id);
        if (!known || known.caption !== caption) {
            known = {caption, card: rajanPostCard(doc)};
            cards.set(doc.id, known);
        }
        const time = rajanTimeValue(createdAt);
        if (known.card && time) {
            known.card.dataset.time = time;
            known.card.querySelector(".card-head small").textContent = rajanAgo(time);
        }
        return known.card;
    };

    // A photo that stands higher than its time is fetched by itself. Its space is kept until it is here.
    const spaces = new Map();
    const pickedCard = id => {
        if (feed.picked.has(id)) return cardFor(feed.picked.get(id));
        if (feed.gone.has(id)) return null;
        if (!spaces.has(id)) spaces.set(id, element("div", null, "post feed-space"));
        pickRajanPhoto(feed, id).then(() => feed.changed?.());
        return spaces.get(id);
    };

    // Muted and blocked members, and videos that cannot be shown, take no place in the feed.
    const shortFor = doc => {
        if (rajanGoneShorts.has(doc.id)) return null;
        if (!shortCards.has(doc.id)) shortCards.set(doc.id, rajanHomeShort(doc));
        return shortCards.get(doc.id);
    };
    const freeShorts = () => {
        const used = new Set([...shorts.places.values(), ...[...feed.promos.values()].map(({doc}) => doc)].map(doc => doc.id).concat([...shorts.tail.keys()]));
        if (shorts.rankedDocs !== shorts.docs || shorts.version !== rajanHeatVersion) {
            shorts.rankedDocs = shorts.docs;
            shorts.version = rajanHeatVersion;
            shorts.ranked = rajanRankedDocs("reels", [...shorts.docs]);
        }
        return shorts.ranked.filter(doc => !used.has(doc.id) && !rajanUnwanted("reels", doc.id) && !rajanGoneShorts.has(doc.id) && (!shortCards.has(doc.id) || shortCards.get(doc.id)?.hidden === false));
    };
    const withPromos = rajanFeedPromos(feed.promos, ({kind, doc}) => kind === "posts" ? cardFor(doc) : shortFor(doc));
    // Adds Shorts between the photos. One that has a place keeps it when newer photos arrive.
    const addShorts = nodes => {
        const free = freeShorts(), result = [];
        const next = () => {
            for (let doc; (doc = free.shift());) if (shortFor(doc) && !shortFor(doc).hidden) return doc;
        };
        let since = RAJAN_SHORT_EVERY - RAJAN_SHORT_FIRST;
        for (const {id, card} of nodes) {
            result.push(card);
            if (card.hidden) continue;
            since++;
            if (!shorts.places.has(id) && since >= RAJAN_SHORT_EVERY) {
                const doc = next();
                if (doc) shorts.places.set(id, doc);
            }
            const doc = shorts.places.get(id), short = doc && shortFor(doc);
            if (short) { result.push(short); since = 0; }
        }
        // After the last photo the remaining Shorts follow, a few at a time.
        if (feed.ended && shown > total) {
            while (shorts.tail.size < shown - total) {
                const doc = next();
                if (!doc) break;
                shorts.tail.set(doc.id, doc);
            }
        }
        for (const doc of shorts.tail.values()) if (shortFor(doc)) result.push(shortFor(doc));
        return {result, left: free.length};
    };

    // Cards that are already on screen stay in place, so nothing is loaded or drawn twice.
    function draw() {
        if (!list.isConnected || document.getElementById("feed") !== list) {
            near?.disconnect();
            if (feed.changed === draw) feed.changed = null;
            return;
        }
        if (feed.error) {
            list.replaceChildren(element("p", rajanLoadError("Feed", feed.error), "empty"));
            return;
        }
        // The short list of reposts and the order come first, so that nothing jumps in above a photo later.
        if (!reposts || feed.ready && !feed.ranked) return;
        const docs = rajanFeedDocs(feed);
        if (!docs.length && !feed.order?.size && !(feed.ended && shorts.docs.length)) {
            // The first photos can still be on their way when the member comes back to Home. When all that were
            // loaded have been deleted, the older ones follow.
            if (feed.ready && !feed.ended && !failed) void loadMore();
            else if (feed.ready) list.replaceChildren(element("p", "Abhi koi post nahi hai. Pehli photo share karein!", "empty"));
            return;
        }
        // A reposted photo from further down is shown at the time of its repost, once the feed gets there.
        const oldest = feed.ended ? 0 : Math.min(...docs.slice(-1).map(rajanPhotoTime), ...feed.order?.values() || []);
        // A promoted photo stands only in its own place.
        const placed = new Set([...feed.promos.values()].map(({doc}) => doc.id)), items = [];
        for (const group of reposts) {
            if (feed.deleted.has(group.id) || placed.has(group.id)) continue;
            if (!group.above && (group.recent || feed.docs.has(group.id) || group.time < oldest)) continue;
            group.above = true;
            const photo = feed.reposted.get(group.id);
            if (!photo && !group.space) {
                group.space = element("div", null, "post feed-space");
                rajanPhotoDoc(group.id).then(doc => {
                    if (doc.exists) feed.reposted.set(group.id, doc);
                    else group.gone = true;
                }).catch(error => { group.gone = true; console.warn("Repost:", error); }).then(() => feed.changed?.());
            }
            if (group.gone) continue;
            placed.add(group.id);
            items.push({id: group.id, time: group.time, card: () => photo ? cardFor(photo) : group.space});
        }
        for (const doc of docs) {
            if (placed.has(doc.id) || rajanUnwanted("posts", doc.id)) continue;
            items.push({id: doc.id, time: feed.order?.get(doc.id) ?? rajanPhotoTime(doc), card: () => cardFor(doc)});
        }
        for (const [id, time] of feed.order || []) {
            if (!placed.has(id) && !feed.docs.has(id) && !feed.deleted.has(id)) items.push({id, time, card: () => pickedCard(id), pick: true});
        }
        items.sort((a, b) => a.time === b.time ? 0 : b.time > a.time ? 1 : -1);
        if (!feed.order && !feed.metas) globalThis.rajanStudio?.sortFeed(items,feed);
        total = items.length;
        shorts.shown = shown;
        const photos = items.slice(0, shown).map(({id, card}) => ({id, card: card()})).filter(item => item.card);
        for (const {id, pick} of items.slice(shown, shown + 3)) if (pick) void pickRajanPhoto(feed, id);
        const {result, left} = addShorts(photos);
        const wanted = withAds(photos.map(item => item.card), withPromos(photos, result));
        const rest = shown < total || !feed.ended || left > 0 || !shorts.ended;
        if (rest) wanted.push(more);
        const keep = new Set(wanted);
        for (const node of [...list.childNodes]) if (!keep.has(node)) node.remove();
        wanted.forEach((node, i) => { if (list.childNodes[i] !== node) list.insertBefore(node, list.childNodes[i] || null); });
        for (const {id, names} of reposts) {
            const card = cards.get(id)?.card;
            if (card) labelRajanRepost(card, names);
        }
        // Observing again asks once more whether the end is near.
        near?.unobserve(more);
        if (rest) near?.observe(more);
    }

    // Going back and forth between screens does not fetch them again each time.
    function askShorts() {
        if (shorts.docs.length && Date.now() - shorts.at < 30000 || !list.isConnected) return;
        const before = shorts.docs;
        shorts.docs = [];
        loadRajanHomeShorts(feed).then(() => {
            if (!shorts.at && !shorts.docs.length) shorts.docs = before;
            draw();
            setTimeout(heatHome, 1500);
        });
    }

    const standing = () => [...list.querySelectorAll(":scope > .post:not(.feed-short)")].map(node => node.dataset.id).filter(Boolean);
    // The first order of this start. The best photos are fetched before they take the place of the saved ones.
    async function rankHome() {
        if (feed.ranked) return;
        orderRajanPhotos(feed, window.scrollY > 0 ? standing() : []);
        const best = [...feed.order?.keys() || []].slice(0, RAJAN_FIRST_PHOTOS);
        await Promise.race([Promise.all(best.map(id => pickRajanPhoto(feed, id))), new Promise(resolve => setTimeout(resolve, 1500))]);
        feed.ranked = true;
    }
    // What is popular is asked for once the screen stands, and changes only what comes further down.
    async function heatHome() {
        if (!list.isConnected || rajanFeed !== feed || Date.now() - feed.heated < RAJAN_HEAT_MINUTES * 60000) return;
        feed.heated = Date.now();
        const [photos] = await Promise.all([loadRajanHeat("posts", feed.metas || []), loadRajanHeat("reels", shorts.docs.map(rajanRankItem))]);
        if (!photos || !list.isConnected || rajanFeed !== feed || !feed.ranked) return;
        orderRajanPhotos(feed, standing());
        draw();
    }

    feed.changed = draw;
    list.replaceChildren(element("p", "Loading posts...", "empty"));
    // A later visit shows the photos at once with the reposts known so far, then looks for new ones.
    if (feed.repostGroups) { reposts = feed.repostGroups; draw(); }
    const asked = feed.reposts || rajanPhotoReposts(feed);
    feed.reposts = null;
    asked.catch(error => { console.warn("Reposts:", error); return feed.repostGroups || []; }).then(groups => {
        const known = new Map(reposts?.map(group => [group.id, group]));
        reposts = feed.repostGroups = groups.map(group => ({...known.get(group.id), ...group}));
        return feed.first;
    }).then(rankHome).then(draw).then(loadRajanPromos).then(draw).then(() => loadRajanCollabs());
    if (back) {
        // Cards above it get their real height once they are drawn, so it is brought into view again then.
        const show = () => shortCards.get(backTo)?.isConnected && shortCards.get(backTo).scrollIntoView({block: "center"});
        show();
        window.requestAnimationFrame(() => { show(); window.requestAnimationFrame(show); });
    }
    else if (feed.ready) askShorts();
    // The photos come first.
    else feed.first.then(askShorts);
}

async function deleteRajanPost(postId, button) {
    if (!auth.currentUser) return;
    if (!confirm("Kya aap apni post delete karna chahte hain?")) return;

    if (button) button.disabled = true;

    try {
        await db.collection("posts").doc(postId).delete();
        forgetRajanPhoto(postId);
    } catch (error) {
        alert("Post delete nahi hui: " + (error.message || error));
        if (button) button.disabled = false;
    }
}


let rajanReelsUnsub = null;
let rajanLocalReelObjectUrl = null;

function clearRajanLocalReelPreview() {
    if (rajanLocalReelObjectUrl) {
        URL.revokeObjectURL(rajanLocalReelObjectUrl);
        rajanLocalReelObjectUrl = null;
    }
    const preview = document.getElementById("rajanLocalReelPreview");
    if (preview) {
        preview.pause();
        preview.removeAttribute("src");
        preview.load();
    }
    const wrap = document.getElementById("rajanLocalReelPreviewWrap");
    if (wrap) wrap.hidden = true;
}

function previewRajanLocalReel(input) {
    clearRajanLocalReelPreview();

    const file = input && input.files && input.files[0];
    if (!file) return;

    if (!["video/mp4", "video/webm"].includes(file.type)) {
        alert("Sirf MP4 ya WebM video select karein.");
        input.value = "";
        return;
    }

    const maxBytes = 50 * 1024 * 1024;
    if (!file.size || file.size > maxBytes) {
        alert("Video 50 MiB se chhota hona chahiye.");
        input.value = "";
        return;
    }

    rajanLocalReelObjectUrl = URL.createObjectURL(file);

    const preview = document.getElementById("rajanLocalReelPreview");
    const wrap = document.getElementById("rajanLocalReelPreviewWrap");
    const name = document.getElementById("rajanLocalReelFileName");

    if (preview && wrap) {
        preview.src = rajanLocalReelObjectUrl;
        wrap.hidden = false;
        if (name) name.textContent = file.name;
        preview.load();
    }
}

function stopRajanReelsListener() {
    stopCinema();
    if (typeof rajanReelsUnsub === "function") {
        rajanReelsUnsub();
        rajanReelsUnsub = null;
    }
    clearRajanLocalReelPreview();
}

function saveRajanReelDraft() {
    const text = rajanReelDraftText();
    if (text === null) return;
    try {
        localStorage.setItem("rajan_reel_draft:" + auth.currentUser.uid, text);
    } catch (error) { console.warn("Short draft:", error); }
}

function restoreRajanReelDraft() {
    let draft;
    try {
        draft = JSON.parse(localStorage.getItem("rajan_reel_draft:" + auth.currentUser.uid) || "null");
    } catch (_) {
        draft = null;
    }
    if (!draft) return;

    Object.keys(draft).forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        if (el.type === "checkbox") el.checked = !!draft[id];
        else if (typeof draft[id] === "string") el.value = draft[id];
    });
    const more = document.getElementById("reelMore");
    if (more) more.open = [...more.querySelectorAll("input")].some(input => input.type === "checkbox" ? input.checked : input.value);
}

const RAJAN_STORAGE_ORIGIN = "https://vuevrexekqglahqxhfky.supabase.co";
const RAJAN_REEL_BUCKET = "rajan-reels";

async function rajanReelRequest(user, payload) {
    if (!user || auth.currentUser?.uid !== user.uid) throw new Error("Pehle Login karein.");
    const token = await user.getIdToken();
    const response = await fetch(RAJAN_STORAGE_ORIGIN + "/functions/v1/reel-upload", {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(30000),
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify(payload)
    });
    if (!response.ok) throw new Error("Short service error (" + response.status + ")");
    return response.json();
}

function validRajanStoragePath(path, uid) {
    if (typeof path !== "string" || typeof uid !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(uid)) return false;
    return path.startsWith(uid + "/") &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(mp4|webm)$/i.test(path.slice(uid.length + 1));
}

async function uploadGalleryVideo(user, file, button) {
    button.textContent = "Preparing upload...";
    const { path, token, bucket } = await rajanReelRequest(user, {
        action: "create-upload", contentType: file.type, size: file.size
    });
    if (bucket !== RAJAN_REEL_BUCKET || !validRajanStoragePath(path, user.uid) ||
        typeof token !== "string" || !token.length) throw new Error("Invalid upload response.");
    const signed = new URL(RAJAN_STORAGE_ORIGIN + "/storage/v1/object/upload/sign/" +
        RAJAN_REEL_BUCKET + "/" + path.split("/").map(encodeURIComponent).join("/"));
    signed.searchParams.set("token", token);
    await new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("PUT", signed.href);
        xhr.timeout = 600000;
        xhr.setRequestHeader("x-upsert", "false");
        xhr.upload.onprogress = e => {
            if (e.lengthComputable) button.textContent = "Uploading " + Math.round(100 * e.loaded / e.total) + "%";
        };
        xhr.onerror = xhr.onabort = xhr.ontimeout = () => reject(new Error("Video upload interrupted."));
        xhr.onload = () => xhr.status >= 200 && xhr.status < 300
            ? resolve() : reject(new Error("Storage upload failed (" + xhr.status + ")"));
        const form = new FormData();
        form.append("cacheControl", "3600");
        form.append("", file);
        xhr.send(form);
    });
    return path;
}

// A link stays usable until the time inside its token. Asking again for the same Short uses the same link,
// so the browser can play what it has already downloaded.
const rajanReelLinks = new Map();
function forgetRajanReelLink(reelId) { rajanReelLinks.delete(reelId); }
function rajanLinkEnd(token) {
    try { return JSON.parse(atob(token.split(".")[1].replaceAll("-", "+").replaceAll("_", "/"))).exp * 1000 || 0; }
    catch { return 0; }
}
async function rajanReelViewUrl(user, reelId, path) {
    const known = rajanReelLinks.get(reelId);
    if (known?.uid === user.uid && known.path === path && known.end - Date.now() > 120000) return known.href;
    const { signedUrl } = await rajanReelRequest(user, { action: "get-view-url", reelId });
    const signed = new URL(signedUrl);
    if (signed.origin !== RAJAN_STORAGE_ORIGIN || signed.username || signed.password ||
        signed.pathname !== "/storage/v1/object/sign/" + RAJAN_REEL_BUCKET + "/" + path ||
        !signed.searchParams.get("token")) throw new Error("Invalid video playback URL.");
    rajanReelLinks.set(reelId, {uid: user.uid, path, href: signed.href, end: rajanLinkEnd(signed.searchParams.get("token"))});
    return signed.href;
}

function rajanReelCleanupKey(uid) {
    return "rajan_reel_cleanup:" + uid;
}

function rajanReelCleanupEntries(uid) {
    try {
        const entries = JSON.parse(localStorage.getItem(rajanReelCleanupKey(uid)) || "[]");
        return Array.isArray(entries) ? entries.filter(e => e && validRajanStoragePath(e.path, uid)
            && typeof e.reelId === "string" && /^[A-Za-z0-9_-]{1,150}$/.test(e.reelId)) : [];
    } catch { return []; }
}

async function cleanupRajanReelFile(user, reelId, path) {
    if (!validRajanStoragePath(path, user.uid)) return;
    // Persist the retry before contacting either service; never delete a published video.
    const key = rajanReelCleanupKey(user.uid);
    const entries = rajanReelCleanupEntries(user.uid);
    if (!entries.some(e => e.reelId === reelId && e.path === path)) {
        try { localStorage.setItem(key, JSON.stringify([...entries, { reelId, path }])); } catch {}
    }
    const snapshot = await db.collection("reels").doc(reelId).get({ source: "server" });
    if (!snapshot.exists) await rajanReelRequest(user, { action: "delete", path });
    // If the write actually succeeded, preserve its file and discard the retry.
    try {
        localStorage.setItem(key, JSON.stringify(rajanReelCleanupEntries(user.uid)
            .filter(e => e.reelId !== reelId || e.path !== path)));
    } catch {}
}

async function retryRajanReelCleanup(user) {
    for (const entry of rajanReelCleanupEntries(user.uid)) {
        if (auth.currentUser?.uid !== user.uid) return;
        try { await cleanupRajanReelFile(user, entry.reelId, entry.path); }
        catch (error) { console.warn("Short cleanup retry:", error); }
    }
}

// Handoffs from the gallery must never overwrite another Short's draft.
function rajanReelDraftText() {
    if (document.getElementById("reelSheet")?.dataset?.sharedVideo) return null;
    const fields = [
        "rajanReelUrl", "rajanReelCaption", "rajanReelTags",
        "rajanReelPeople", "rajanReelLocation", "rajanReelAudio", "rajanReelCollab",
        "rajanReelPollQuestion", "rajanReelPollA", "rajanReelPollB"
    ];
    const draft = {};
    fields.forEach(id => {
        const el = document.getElementById(id);
        draft[id] = el ? el.value : "";
    });
    draft.rajanReelAI = !!document.getElementById("rajanReelAI")?.checked;
    draft.rajanReelStory = !!document.getElementById("rajanReelStory")?.checked;
    return JSON.stringify(draft);
}

async function uploadRajanReel() {
    const user = auth.currentUser;
    if (!user) {
        alert("Pehle Login karein.");
        return;
    }

    const localFile = document.getElementById("rajanReelFile")?.files?.[0];
    let url = document.getElementById("rajanReelUrl").value.trim();
    if (localFile && url) return alert("Gallery video ya URL mein se ek chunein.");
    if (localFile && (!["video/mp4", "video/webm"].includes(localFile.type) ||
        !localFile.size || localFile.size > 50 * 1024 * 1024))
        return alert("Valid MP4/WebM video chunein (max 50 MiB).");
    const caption = document.getElementById("rajanReelCaption").value.trim();
    const tags = document.getElementById("rajanReelTags").value.trim();
    const people = document.getElementById("rajanReelPeople").value.trim();
    const location = document.getElementById("rajanReelLocation").value.trim();
    const audio = document.getElementById("rajanReelAudio").value.trim();
    const pollQuestion = document.getElementById("rajanReelPollQuestion").value.trim();
    const pollA = document.getElementById("rajanReelPollA").value.trim();
    const pollB = document.getElementById("rajanReelPollB").value.trim();
    const aiLabel = document.getElementById("rajanReelAI").checked;
    const story = document.getElementById("rajanReelStory").checked;
    const collab = myRajanCollabs().on ? rajanCollabHandle(document.getElementById("rajanReelCollab").value) : "";
    const button = document.getElementById("rajanReelShareBtn");

    if (button.disabled) return;
    if (!localFile) {
        try {
            const parsed = new URL(url);
            if (parsed.protocol !== "https:" || parsed.username || parsed.password ||
                parsed.href.length > 2000) throw new Error();
            url = parsed.href;
        } catch {
            return alert("Valid direct HTTPS video URL dalein.");
        }
    }
    if (caption.length > 1500 || tags.length > 300 ||
        people.length > 300 || location.length > 120 ||
        audio.length > 80 || pollQuestion.length > 180 ||
        pollA.length > 60 || pollB.length > 60) {
        alert("Kisi field mein text limit se zyada hai.");
        return;
    }
    if ((pollQuestion || pollA || pollB) && !(pollQuestion && pollA && pollB)) {
        alert("Poll ke liye question aur dono options bharna zaroori hai.");
        return;
    }

    button.disabled = true;
    button.textContent = "Sharing...";
    const submittedDraft = rajanReelDraftText();
    const saved = startRajanSaving();

    let storagePath = "";
    let published = false;
    let reelRef;
    try {
        // A wrong name is told before the video is uploaded.
        const partner = collab && await findRajanPartner(collab);
        reelRef = db.collection("reels").doc();
        const profileDoc = await db.collection("users").doc(user.uid).get();
        const profile = profileDoc.exists ? profileDoc.data() || {} : {};

        if (localFile) storagePath = await uploadGalleryVideo(user, localFile, button);
        if (auth.currentUser?.uid !== user.uid) throw new Error("Login changed.");
        button.textContent = "Publishing...";
        await addRajanCounted("reels", reelRef, {
            userId: user.uid,
            displayName: String(profile.displayName || user.displayName || "User").slice(0, 80),
            username: String(profile.username || "").slice(0, 30),
            videoUrl: storagePath ? "" : url,
            ...(storagePath ? { storagePath } : {}),
            caption,
            hashtags: tags,
            taggedPeople: people,
            location,
            audioName: audio || "Original Audio",
            aiLabel,
            audience: "everyone",
            storyRequested: story,
            poll: pollQuestion ? {
                question: pollQuestion,
                optionA: pollA,
                optionB: pollB
            } : null,
            createdAt: firebase.firestore.FieldValue.serverTimestamp()
        });

        published = true;
        let storyMessage = "";
        if (story) {
            try { await saveStory(null, reelRef.id); didRajanDaily("story"); storyMessage = "Shared to your story."; }
            catch (err) { storyMessage = "Story failed: " + err.message; }
        }
        if (partner) {
            try { await inviteRajanPartner(reelRef.id, partner); storyMessage += " @" + collab + " ko collab ka invite gaya."; }
            catch (err) { console.warn("Collab invite:", err); storyMessage += " Collab invite nahi gaya. Short ke menu mein Collab se dobara bhejein."; }
        }
        // Do not discard a draft edited during upload or in another tab.
        const draftKey = "rajan_reel_draft:" + user.uid;
        try {
            if (submittedDraft !== null && localStorage.getItem(draftKey) === submittedDraft) {
                localStorage.removeItem(draftKey);
            }
        } catch { /* Storage may be unavailable. */ }
        // Comments that are open on a short are not closed; the screen is drawn again after them.
        const reading = document.querySelector(".reel-card dialog[open]");
        const redraw = () => { if (button.isConnected) showReels(); };
        if (reading) reading.addEventListener("close", redraw, {once: true}); else redraw();
        alert("Short successfully post ho gayi! " + storyMessage);
    } catch (error) {
        console.error("Short upload error:", error);
        if (!published && storagePath && reelRef) {
            try { await cleanupRajanReelFile(user, reelRef.id, storagePath); }
            catch (cleanupError) { console.warn("Short cleanup pending:", cleanupError); }
        }
        alert(published ? "Short post ho gayi. Feed reload karein." : "Short post status check karein: " + (error.message || error));
    } finally {
        saved();
        button.disabled = false;
        button.textContent = "Share short";
    }
}

// Deleted while the app was open. A repost of one of them must not bring it back.
const rajanGoneShorts = new Set();

// Returns false when the short is gone but its video file still has to be removed later.
async function removeRajanReel(user, reelId) {
    const ref = db.collection("reels").doc(reelId);
    const snapshot = await ref.get();
    if (!snapshot.exists || snapshot.data().userId !== user.uid) throw new Error("Access denied.");
    const path = snapshot.data().storagePath;
    if (path && !validRajanStoragePath(path, user.uid)) throw new Error("Invalid storage path.");
    // Remove the feed entry first; a failed metadata delete must leave its video intact.
    await ref.delete();
    dropRajanPromo("reels", reelId);
    dropRajanCollab(reelId);
    rajanGoneShorts.add(reelId);
    forgetRajanShort(reelId);
    if (!path) return true;
    try { await cleanupRajanReelFile(user, reelId, path); return true; }
    catch (error) { console.warn("Short cleanup pending:", error); return false; }
}

async function deleteRajanReel(reelId, button) {
    if (!auth.currentUser) return;
    if (!confirm("Kya aap apni Short delete karna chahte hain?")) return;
    button.disabled = true;
    try {
        if (!await removeRajanReel(auth.currentUser, reelId)) alert("Short delete ho gayi. Storage cleanup baad mein retry hoga.");
        // A reposted older short is not in the live list, so it would stay on screen.
        for (const card of document.querySelectorAll("#reelsList .reel-card")) if (card.dataset.id === reelId) card.remove();
    } catch (error) {
        alert("Delete nahi hua: " + (error.message || error));
        button.disabled = false;
    }
}

// Sound choice carries over from one reel to the next. Browsers only autoplay muted video at first.
let rajanReelsMuted = true;

function rajanReelCard(doc) {
    const d = doc.data() || {};
    const privateVideo = validRajanStoragePath(d.storagePath, d.userId);
    if (!privateVideo && (typeof d.videoUrl !== "string" ||
        !d.videoUrl.startsWith("https://"))) return null;

    const card = document.createElement("article");
    card.className = "reel-card";
    card.dataset.id = doc.id;
    // A post that is still saving has no server time yet and is the newest.
    card.dataset.time = rajanTimeValue(d.createdAt) || Date.now();

    const video = document.createElement("video");
    keepRajanVideo(video, doc.id);
    learnFromRajanVideo(card, video, doc, true);
    video.loop = true;
    video.playsInline = true;
    video.preload = "none";
    video.muted = rajanReelsMuted;

    const status = element("p", null, "reel-status");
    status.setAttribute("role", "status");
    const message = text => {
        status.textContent = text;
        status.hidden = !text;
    };
    message("");

    // The video is looked up on this phone, or its link is requested, when the reel comes on screen.
    const load = element("button", "LOAD VIDEO", "load-reel");
    load.type = "button";
    load.hidden = true;
    let signed = null;
    const sign = () => signed ??= rajanShortSource(doc.id, d);
    // Called for the next reel, so that a swipe starts it without waiting.
    card.prepareVideo = async () => {
        if (video.getAttribute("src")) return;
        try {
            const src = await sign();
            if (!card.isConnected || video.getAttribute("src")) return;
            video.preload = "auto";
            video.src = src;
        } catch { signed = null; /* It is requested again when the reel comes on screen. */ }
    };
    card.prepareLink = () => {
        if (!privateVideo || video.getAttribute("src") || rajanVideoList()[doc.id]) return;
        rajanReelViewUrl(auth.currentUser, doc.id, d.storagePath).catch(() => { /* It is asked for again when it is needed. */ });
    };
    // Called for reels far off screen. A phone can keep only a few videos open at once.
    card.releaseVideo = () => {
        if (!video.getAttribute("src") || video.preload === "none" && !video.readyState) return;
        signed = null;
        video.pause();
        video.preload = "none";
        video.removeAttribute("src");
        video.load();
        load.textContent = "LOAD VIDEO";
        load.hidden = true;
        message("");
    };
    load.onclick = async (event) => {
        load.disabled = true;
        load.textContent = "Loading...";
        load.hidden = true;
        message("Loading video...");
        try {
            const user = auth.currentUser;
            const src = await sign().finally(() => { signed = null; });
            if (!card.isConnected || auth.currentUser?.uid !== user.uid) return;
            video.src = src;
            load.textContent = "REFRESH VIDEO";
            message("");
            if (!document.hidden && (cinemaActive === video ||
                (event.isTrusted && !cinemaActive))) playRajanShort(video);
        } catch (error) {
            load.textContent = "RETRY VIDEO";
            load.hidden = false;
            message("Video load nahi hua.");
        } finally {
            load.disabled = false;
        }
    };

    const tap = element("button", null, "reel-tap");
    tap.type = "button";
    tap.innerHTML = rajanIcon("play", true);
    tap.setAttribute("aria-label", "Play");
    tap.onclick = rajanTaps(card, () => {
        if (!video.getAttribute("src")) load.click();
        else if (video.paused) video.play().catch(() => {});
        else { card.stoppedByTap = true; video.pause(); }
    });
    const paintPlaying = playing => {
        card.classList.toggle("playing", playing);
        tap.setAttribute("aria-label", playing ? "Pause" : "Play");
    };

    const sound = element("button", null, "reel-sound");
    sound.type = "button";
    const paintSound = () => {
        sound.innerHTML = rajanIcon(video.muted ? "muted" : "sound");
        sound.setAttribute("aria-label", video.muted ? "Turn sound on" : "Turn sound off");
    };
    sound.onclick = () => {
        rajanReelsMuted = !video.muted;
        document.querySelectorAll(".reel-card video").forEach(other => { other.muted = rajanReelsMuted; });
    };
    video.addEventListener("volumechange", paintSound);
    paintSound();

    const seek = element("input", null, "reel-seek");
    seek.type = "range";
    seek.min = 0;
    seek.max = 1000;
    seek.value = 0;
    seek.setAttribute("aria-label", "Seek");
    seek.oninput = () => {
        if (video.duration > 0) video.currentTime = video.duration * seek.value / 1000;
        seek.style.setProperty("--played", seek.value / 10 + "%");
    };
    video.addEventListener("timeupdate", () => {
        if (!(video.duration > 0)) return;
        seek.value = 1000 * video.currentTime / video.duration;
        seek.style.setProperty("--played", 100 * video.currentTime / video.duration + "%");
    });

    video.addEventListener("loadedmetadata", () => {
        // Tall videos fill the screen; wide ones are shown whole.
        card.classList.toggle("wide", video.videoWidth > video.videoHeight * .8);
    });
    video.addEventListener("waiting", () => message("Buffering..."));
    video.addEventListener("play", () => { card.stoppedByTap = false; paintPlaying(true); });
    video.addEventListener("pause", () => paintPlaying(false));
    video.addEventListener("playing", () => { message(""); load.hidden = true; });
    video.addEventListener("error", () => {
        if (!video.error) return;
        // The signed URL may have expired, so a retry asks for a new one.
        signed = null;
        forgetRajanReelLink(doc.id);
        paintPlaying(false);
        message("Video nahi chala.");
        load.textContent = "RETRY VIDEO";
        load.hidden = false;
    });

    card.append(video, tap, sound, status, load);
    addRajanActivity(card, "reels", doc.id, d);

    const info = element("div", null, "reel-info");
    if (d.poll && d.poll.question) addRajanPoll(info, doc.id, d);
    const head = rajanCardHead("reels", doc, "♫ " + (d.audioName || "Original Audio"), deleteRajanReel);
    const text = element("button", null, "reel-text");
    text.type = "button";
    const details = [d.hashtags, d.location, d.aiLabel ? "AI-generated label" : ""].filter(Boolean).join(" · ");
    if (d.caption) text.append(element("span", d.caption, "reel-caption"));
    if (details) text.append(element("span", details, "reel-details"));
    text.hidden = !text.children.length;
    text.setAttribute("aria-expanded", "false");
    text.onclick = () => text.setAttribute("aria-expanded", String(card.classList.toggle("text-open")));
    card.querySelector(".action-bar").append(head.querySelector(".more"));
    info.append(head, text, rajanTranslation(d.caption, d.userId) || "");
    globalThis.rajanDiscover?.content(info,"reels",doc);
    card.append(info, card.querySelector(".views"), seek);
    watchVideo(video);
    return markRajanContent(card, d.userId, [d.caption, d.hashtags].join(" "));
}

let rajanReelsTab = "all";

function rajanFollowed(count) {
    return db.collection("follows").where("followerId", "==", rajanSocialUser().uid).limit(count);
}

// All follows of a member in one direction. The rules allow at most 101 in one answer.
async function rajanAllFollows(field, uid) {
    const size = 101, docs = [];
    for (let query = db.collection("follows").where(field, "==", uid).limit(size); ;) {
        const page = await query.get({source: "server"});
        docs.push(...page.docs);
        if (page.size < size) return docs;
        query = query.startAfter(page.docs.at(-1));
    }
}
async function rajanFollowedIds() {
    const {uid} = rajanSocialUser();
    try {
        const ids = (await rajanAllFollows("followerId", uid)).map(doc => doc.data().followingId);
        keepRajanCopy("follows", () => ids);
        return ids;
    } catch (error) {
        const saved = error.code === "unavailable" && await readRajanCopy(uid, "follows");
        if (saved) return saved;
        throw error;
    }
}

function switchRajanReels(tab) {
    if (tab === rajanReelsTab) return;
    rajanReelsTab = tab;
    document.querySelectorAll(".reel-tabs button").forEach(button =>
        button.setAttribute("aria-pressed", String(button.dataset.tab === tab)));
    loadRajanReels();
}

// Photos of the first few followed members, beside the Friends tab.
async function paintRajanFriends() {
    const box = document.getElementById("reelFriends");
    try {
        const ids = (await rajanFollowed(3).get()).docs.map(doc => doc.data().followingId);
        const names = await Promise.all(ids.map(handleFor));
        if (box.isConnected) box.replaceChildren(...ids.map((id, i) => rajanAvatar(names[i], id)));
    } catch { /* The tab works without the photos. */ }
}

// Keeps the short that is being watched in its place while cards are added around it.
function keepRajanShort(list, change) {
    const card = cinemaActive?.closest("article");
    change();
    if (card?.parentNode === list) list.scrollTop = card.offsetTop - list.offsetTop;
}
async function loadRajanReels(start) {
    stopRajanReelsListener();
    const list = document.getElementById("reelsList");
    if (!list) return;
    list.onscroll = null;
    // What was loaded before is used first.
    rajanOlderShorts.shown = false;
    const tab = rajanReelsTab;
    // Going to the other tab and back starts again. Only the last start may draw.
    const asked = list.asked = {};
    const note = text => list.replaceChildren(element("p", text, "empty"));
    note("Loading Shorts...");

    let friends = null;
    if (tab === "friends") {
        try { friends = new Set(await rajanFollowedIds()); }
        catch (error) {
            const here = () => list.isConnected && list.asked === asked;
            if (!here()) return;
            note(rajanLoadError("Friends", error));
            if (error.code !== "unavailable") return;
            // It fills itself once the connection is back.
            rajanServerDoc(db.collection("users").doc(auth.currentUser.uid)).then(() => { if (here()) loadRajanReels(); }).catch(() => {});
            return;
        }
        if (!list.isConnected || list.asked !== asked) return;
    }

    if (friends) {
        if (!friends.size) {
            note("Jinhe aap follow karte hain unki Shorts yahan dikhengi.");
            return;
        }
        loadRajanFriendsPages(list, friends);
        return;
    }
    const showReposts = loadRajanReposts("reels", list, rajanReelCard);
    stopCinema();
    const here = () => list.isConnected && list.asked === asked;
    const cards = new Map(), pool = new Map();
    // A Short that was tapped on Home comes first, and the others follow.
    const first = start && rajanReelCard(start);
    if (first) {
        first.dataset.time = Infinity;
        cards.set(start.id, first);
        list.replaceChildren(first);
    }
    // The order of all Shorts known so far, and how many of them may have a card.
    let ranked = [], most = 30, newest = null, building = false;
    // Cards up to the one after the Short on screen stay where they are, with their video and open comments.
    const arrange = () => {
        if (!here()) return;
        const nodes = [...list.children].filter(node => node.matches("article"));
        const at = nodes.indexOf(cinemaActive?.closest("article"));
        const fixed = rajanFeedIsLatest() ? nodes.filter(node => node === first) : nodes.slice(0, Math.max(at, 0) + 2);
        ranked = rajanRankedDocs("reels", [...pool.values()], fixed.map(node => node.dataset.id));
        const times = rajanRankTimes(ranked.map(doc => doc.id), ranked.map(rajanRankItem));
        for (const [id, time] of times) {
            const card = cards.get(id);
            if (card && card !== first) card.dataset.time = time;
        }
        const stay = new Set(fixed);
        // What the member has just shared goes above everything.
        const own = first || rajanFeedIsLatest() ? []
            : ranked.slice(0, Math.max(0, ranked.findIndex(doc => stay.has(cards.get(doc.id))))).map(doc => cards.get(doc.id)).filter(Boolean);
        const rest = nodes.filter(node => !stay.has(node) && !own.includes(node));
        rest.push(...ranked.map(doc => cards.get(doc.id)).filter(card => card && !stay.has(card) && !own.includes(card) && !rest.includes(card)));
        rest.sort((a, b) => b.dataset.time - a.dataset.time || 0);
        keepRajanShort(list, () => {
            if (cards.size) list.querySelector(":scope > .empty")?.remove();
            [...own, ...fixed, ...rest].forEach((node, i) => { if (list.children[i] !== node) list.insertBefore(node, list.children[i] || null); });
        });
    };
    // The first Shorts are drawn now and the others a few at a time, so that the screen opens at once.
    const build = () => {
        const missing = ranked.slice(0, most).filter(doc => !cards.has(doc.id)).slice(0, 3);
        for (const doc of missing) {
            const card = rajanReelCard(doc);
            [...list.children].find(node => node.dataset.id === doc.id)?.remove();
            cards.set(doc.id, card);
        }
        arrange();
        if (!missing.length) {
            building = false;
            if (list.querySelector("article")) showReposts(list);
            else note(newest?.metadata.fromCache ? RAJAN_NOT_LOADED : "No Shorts Yet! Apni pehli Short post karein.");
            return;
        }
        building = true;
        setTimeout(() => { if (here()) build(); }, 30);
    };
    const update = () => { arrange(); if (!building) build(); };
    // Older Shorts join in, so that a good one is not lost after the newest 30.
    let asking = false;
    const older = async () => {
        if (asking || !here() || newest.docs.length < 30 || rajanOlderShorts.shown && rajanOlderShorts.ended) return;
        asking = true;
        try {
            await loadOlderRajanShorts(newest.docs);
            if (!here()) return;
            for (const doc of rajanOlderShorts.docs) if (!rajanGoneShorts.has(doc.id) && !rajanBlocked(doc.data().userId)) pool.set(doc.id, doc);
            update();
            heat();
        } catch (error) { console.warn("Older Shorts:", error); }
        finally { asking = false; }
    };
    const heat = () => loadRajanHeat("reels", [...pool.values()].map(rajanRankItem)).then(changed => { if (changed && here()) update(); });
    let settled = false;
    list.onscroll = () => {
        if (!here() || asking || building || list.scrollTop + 8 * list.clientHeight < list.scrollHeight) return;
        if (most < pool.size) { most += 30; update(); }
        else if (settled) { most += 30; void older(); }
    };
    rajanReelsUnsub = watchRajanList(db.collection("reels")
        .orderBy("createdAt", "desc")
        .limit(30), snapshot => {
            if (!here()) return;
            newest = snapshot;
            const docs = snapshot.docs, full = docs.length === 30;
            for (const {type, doc} of snapshot.docChanges()) {
                if (type !== "removed" || !pool.has(doc.id)) continue;
                // A newer short pushes the last one off the list; anything else was deleted.
                if (full && rajanPhotoTime(doc) <= rajanPhotoTime(docs.at(-1))) continue;
                rajanGoneShorts.add(doc.id);
                void dropRajanVideo(doc.id);
                pool.delete(doc.id);
                cards.get(doc.id)?.remove();
                cards.delete(doc.id);
            }
            for (const doc of docs) pool.set(doc.id, doc);
            update();
            if (settled || snapshot.metadata.fromCache) return;
            settled = true;
            // The first video comes before these.
            setTimeout(() => {
                if (!here()) return;
                if (full && !rajanFeedIsLatest()) void older();
                else heat();
            }, 1500);
        }, error => {
            if (list.isConnected && tab === rajanReelsTab) note("Feed error: " + error.message);
        }, "shorts", rajanFeed?.uid === auth.currentUser?.uid ? rajanFeed?.shorts.docs : []);
}

// The Shorts after the newest 30, one page at a time. They are kept for ten minutes while the app is open.
let rajanOlderShorts = {docs: []};
async function loadOlderRajanShorts(newest) {
    const uid = auth.currentUser.uid, size = 30;
    let known = rajanOlderShorts;
    // When many new ones came in, some would be missing between the two lists.
    if (!known.shown && (known.uid !== uid || Date.now() - known.at > 600000 || !newest.some(doc => doc.id === known.from)))
        known = {uid, at: Date.now(), from: newest.at(-1).id, docs: [], ended: false, shown: false};
    else if (!known.shown) { known.shown = true; return; }
    const page = await rajanDocs("reels", {order: "createdAt", limit: size, after: known.docs.at(-1) || newest.at(-1)});
    known.docs.push(...page);
    known.ended = page.length < size;
    known.shown = true;
    rajanOlderShorts = known;
}

function loadRajanFriendsPages(list, friends) {
    const pageSize = 100;
    const query = db.collection("reels").orderBy("createdAt", "desc");
    let active = true;
    let cursor = null;
    let more = false;
    let loading = false;
    let autoScanned = false;
    let paged = false;
    let waiting = true;
    let docs = new Map();
    const cards = new Map();
    stopCinema();
    const next = element("button", "Load older shorts", "reel-more");
    next.type = "button";
    next.onclick = loadNext;
    const current = () => active && list.isConnected && rajanReelsTab === "friends";
    const askCollabs = some => Promise.all(some.filter(doc => !friends.has(doc.data().userId)).map(doc => learnRajanCollab(doc.id))).then(() => paint());
    // Cards on screen stay, with their video and open comments.
    const paint = () => {
        if (!current()) return;
        const wanted = [];
        for (const doc of [...docs.values()].sort((a, b) => rajanPhotoTime(b) - rajanPhotoTime(a) || 0)) {
            // Also Shorts of others that a followed member made together with them.
            if (!friends.has(doc.data().userId) && !friends.has(rajanCollabPartner(doc.id))) continue;
            if (!cards.has(doc.id)) cards.set(doc.id, rajanReelCard(doc));
            if (cards.get(doc.id)) wanted.push(cards.get(doc.id));
        }
        if (!wanted.length) wanted.push(element("p", waiting ? RAJAN_NOT_LOADED : more
            ? "Abhi is page par friends ki Shorts nahi mili." : "Jinhe aap follow karte hain unki Shorts yahan dikhengi.", "empty"));
        next.disabled = loading;
        next.textContent = loading ? "Loading..." : "Load older shorts";
        if (more) wanted.push(next);
        keepRajanShort(list, () => {
            const keep = new Set(wanted);
            for (const node of [...list.childNodes]) if (!keep.has(node)) node.remove();
            wanted.forEach((node, i) => { if (list.childNodes[i] !== node) list.insertBefore(node, list.childNodes[i] || null); });
        });
    };
    async function loadNext() {
        if (!current() || loading || !more || !cursor) return;
        loading = true;
        paint();
        const known = docs;
        try {
            // Without a connection a normal read answers with an empty page, which would look like the end.
            const page = await query.startAfter(cursor).limit(pageSize).get({source: "server"});
            if (!current() || known !== docs) return;
            for (const doc of page.docs) docs.set(doc.id, doc);
            void askCollabs(page.docs);
            paged = true;
            if (page.docs.length) cursor = page.docs.at(-1);
            more = page.docs.length === pageSize;
        } catch (error) {
            if (current()) alert(rajanLoadError("Older shorts", error));
        } finally {
            loading = false;
            paint();
        }
    }
    const unsub = watchRajanList(query.limit(pageSize), snapshot => {
        if (!current()) return;
        const first = snapshot.docs, full = first.length === pageSize;
        // After a long time offline there can be unseen shorts between the new page and the old ones.
        if (paged && full && !first.some(doc => docs.has(doc.id))) { docs = new Map(); paged = false; }
        for (const {type, doc} of snapshot.docChanges()) {
            if (type !== "removed") continue;
            // A newer short pushes the last one off the page; anything else was deleted.
            const pushed = full && rajanPhotoTime(doc) <= rajanPhotoTime(first.at(-1));
            if (!pushed) docs.delete(doc.id);
        }
        for (const doc of first) docs.set(doc.id, doc);
        waiting = snapshot.empty && snapshot.metadata.fromCache;
        if (!paged) { cursor = first.at(-1); more = full; }
        paint();
        void askCollabs(first);
        if (more && !autoScanned && !first.some(doc => friends.has(doc.data().userId))) {
            autoScanned = true;
            void loadNext();
        }
    }, error => {
        if (current()) list.replaceChildren(element("p", rajanLoadError("Friends", error), "empty"));
    }, "friend-shorts");
    rajanReelsUnsub = () => { active = false; unsub(); };
}

const RAJAN_SITE = "https://0xr4jan.github.io/RAJAN-SOCIAL/";

function shareRajanReel(reelId, data) {
    return shareRajanLink("Short by " + rajanShownName(data.userId, data.username || data.displayName), RAJAN_SITE + "#reel=" + reelId);
}

async function shareRajanLink(title, url) {
    if (navigator.share) {
        await navigator.share({title, url}).catch(error => {
            if (error.name !== "AbortError") throw error;
        });
        return;
    }
    try {
        await navigator.clipboard.writeText(url);
        alert("Link copy ho gaya.");
    } catch { alert(url); }
}

async function openRajanLink(kind, id) {
    if (kind === "group") return showGroup(id);
    // A link opens nothing between two members when one has blocked the other.
    await rajanSafety.ready;
    if (kind === "live") return watchRajanLive(id);
    if (kind === "story") return viewRajanStory(db.collection("stories").doc(id));
    if (kind === "profile") {
        const uid = (await db.collection("usernames").doc(id).get()).data()?.uid;
        if (!uid) throw new Error("Yeh profile nahi mili.");
        return publicCard(uid);
    }
    if (kind === "post") {
        const photo = await rajanPhotoDoc(id);
        if (!photo.exists) throw new Error("Yeh photo ab nahi hai.");
        if (rajanBlocked(photo.data().userId)) throw new Error("Yeh photo ab nahi hai.");
        return openProfileMedia("posts", photo);
    }
    const doc = await db.collection("reels").doc(id).get();
    if (!doc.exists || rajanBlocked(doc.data().userId)) throw new Error("Yeh Short ab nahi hai.");
    return openProfileMedia("reels", doc);
}

// Opens the photo, reel, story, profile or group from a shared link once the member is logged in.
async function openSharedLink(hash) {
    const link = /^#(reel|story|post|profile|group|live)=([A-Za-z0-9_-]{1,128})$/.exec(hash);
    if (!link) return;
    window.history.replaceState(null, "", window.location.pathname);
    try { await openRajanLink(link[1], link[2]); }
    catch (error) { alert("Link nahi khula: " + error.message); }
}

function showReels(start, fromGallery = false) {
    if (typeof stopRajanChatListeners === "function") stopRajanChatListeners();
    stopRajanReelsListener();

    rajanReelsTab = "all";
    rajanAt("shorts", () => showHome(start?.id));
    document.body.className = "home-page reels-page";
    document.body.innerHTML = `
      <header class="top-bar">
        <button type="button" aria-label="Create" onclick="rajanCreate()">${rajanIcon('plus')}</button>
        <h1 class="reel-tabs">
          <button type="button" data-tab="all" aria-pressed="true" onclick="switchRajanReels('all')">Shorts</button>
          <button type="button" data-tab="friends" aria-pressed="false" onclick="switchRajanReels('friends')">Friends<span id="reelFriends"></span></button>
        </h1>
        <span></span>
      </header>

      <dialog id="reelSheet" ${fromGallery ? 'data-shared-video="true"' : ''} class="rs-panel" onclose="document.getElementById('rajanLocalReelPreview')?.pause();resumeCinema()">
        <header><h2>New short</h2>
          <button type="button" onclick="this.closest('dialog').close()">Close</button></header>
        <section class="reel-upload-box">

        <label>Choose video from Gallery (MP4/WebM, max 50 MiB)</label>
        <input id="rajanReelFile" type="file"
          accept="video/mp4,video/webm"
          onchange="previewRajanLocalReel(this)">
        ${rajanIsPlus() ? '<button type="button" onclick="openRajanShortEditor()">Join and edit clips</button>' : ''}

        <div id="rajanLocalReelPreviewWrap" class="reel-local-preview" hidden>
          <p id="rajanLocalReelFileName"></p>
          <video id="rajanLocalReelPreview"
            controls playsinline preload="metadata"></video>
          <button type="button" onclick="clearRajanLocalReelPreview(); document.getElementById('rajanReelFile').value='';">
            REMOVE VIDEO
          </button>
        </div>

        <p class="reel-note">Gallery video private cloud storage mein upload hoga. Login users Short dekh sakte hain.</p>

        <label>Ya direct HTTPS video URL</label>
        <input id="rajanReelUrl" type="url" maxlength="2000"
          placeholder="https://example.com/video.mp4">

        <label>Caption</label>
        <textarea id="rajanReelCaption" maxlength="1500"
          placeholder="Write a caption..."></textarea>
        ${rajanAiCaption('short')}

        <div id="reelCollabField" hidden>
          <label for="rajanReelCollab">Collab: invite one member</label>
          <input id="rajanReelCollab" maxlength="21" autocapitalize="none" autocomplete="off"
            placeholder="@username">
          <p class="reel-note">If they accept, this Short shows on both profiles.</p>
        </div>

        <details id="reelMore" class="more-options"><summary>More options: hashtags, tags, location, audio, poll, AI label</summary><div>
        <label>Hashtags</label>
        <input id="rajanReelTags" maxlength="300"
          placeholder="#Social #Shorts">

        <label>Tag people (usernames)</label>
        <input id="rajanReelPeople" maxlength="300"
          placeholder="@username">

        <label>Add location</label>
        <input id="rajanReelLocation" maxlength="120"
          placeholder="City or place">

        <label>Rename audio</label>
        <input id="rajanReelAudio" maxlength="80"
          placeholder="Original Audio">

        <div class="reel-poll-editor">
          <h3>Add poll</h3>
          <input id="rajanReelPollQuestion" maxlength="180"
            placeholder="Poll question">
          <input id="rajanReelPollA" maxlength="60"
            placeholder="Option 1">
          <input id="rajanReelPollB" maxlength="60"
            placeholder="Option 2">
        </div>

        <label class="reel-check">
          <input id="rajanReelAI" type="checkbox">
          Add AI label (if applicable)
        </label>
        </div></details>

        <label>Audience</label>
        <select disabled>
          <option>Everyone</option>
        </select>
        <p class="reel-note">Everyone can see this Short.</p>

        <label class="reel-check">
          <input id="rajanReelStory" type="checkbox">
          Add this Short to my story for 24h
        </label>

        <p class="reel-note">${fromGallery
            ? "Is video ka text save nahi hoga. Purana draft Shorts dobara kholne par milega."
            : "Aap jo likhte hain woh apne aap save hota hai. Video dobara chunni hogi."}</p>
        <button type="button" id="rajanReelShareBtn" class="primary"
          onclick="uploadRajanReel()">Share short</button>
      </section></dialog>
      <main id="reelsList" class="reels-container"></main>

      ${rajanNav('Shorts')}
    `;

    loadRajanMe();
    globalThis.rajanCreatorMedia?.mount();
    if (!fromGallery) restoreRajanReelDraft();
    paintRajanInvites();
    void loadRajanCollabs();
    paintRajanFriends();
    loadRajanReels(start);
}

function rajanEscapeProfileText(value) {
    return String(value || "").replace(/[&<>"']/g, ch => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;",
        '"': "&quot;", "'": "&#39;"
    })[ch]);
}

// then runs as soon as the screen is there. It does not wait for the photos.
async function showProfile(then) {
    if (typeof stopRajanReelsListener === 'function') stopRajanReelsListener();
    if (typeof stopRajanChatListeners === "function") stopRajanChatListeners();

    const currentUser = auth.currentUser;
    if (!currentUser) {
        alert("Pehle Login karein.");
        return;
    }

    const profileOrigin = document.body.firstElementChild;
    // Opens at once with the profile in memory, and again if the saved one turns out to differ.
    const fresh = loadRajanMe(true);
    const known = rajanMe?.data.username ? rajanMe.data : null;
    const data = known || await fresh;
    if (auth.currentUser?.uid !== currentUser.uid || document.body.firstElementChild !== profileOrigin) return;
    const user = data.displayName || localStorage.getItem("rajan_user") || "User";
    const username = data.username || localStorage.getItem("rajan_username") || "";
    const website = rajanWebsite(data.website);

    localStorage.setItem("rajan_user", user);
    rajanAt("you", showHome);

    document.body.className = "home-page";
    document.body.innerHTML = `
      <header class="top-bar">
        <button type="button" aria-label="Create" onclick="rajanCreate()">${rajanIcon('plus')}</button>
        <h1><button type="button" id="profileUsername" onclick="rajanProfileMenu()"><span data-name-of="${currentUser.uid}" class="${rajanIsPremium() ? 'premium-name' : ''} ${rajanIsPlus() ? 'plus-name' : ''} ${rajanMarkClass(currentUser.uid)}">${rajanEscapeProfileText(username || user)}</span>${rajanIcon('down')}</button></h1>
        <button type="button" aria-label="Settings" onclick="showSettings()">${rajanIcon('gear')}</button>
      </header>

      <main class="member-profile">
        <div class="profile-main">
          <div class="profile-avatar-wrap">
            <button type="button" id="profileNote" class="bubble" onclick="pickRajanStory()">Share a story...</button>
            <button type="button" class="story-ring none" aria-label="Your story" disabled>${rajanMyAvatar()}</button>
            <label class="plus-badge" for="profilePhotoInput" aria-label="Change profile photo">+</label>
            <input id="profilePhotoInput" type="file" accept="image/*"
              onchange="changeRajanProfilePhoto(this)" hidden>
          </div>
          <div class="profile-summary">
            <strong id="profileDisplayName">${rajanEscapeProfileText(user)}</strong>
            <div class="profile-stats">
              <div><strong id="profilePostCount">—</strong>posts</div>
              <button onclick="peopleList(auth.currentUser.uid,'followingId')"><strong id="profileFollowersCount">—</strong>followers</button>
              <button onclick="peopleList(auth.currentUser.uid,'followerId')"><strong id="profileFollowingCount">—</strong>following</button>
            </div>
          </div>
        </div>

        <div id="profileTrust"></div>
        <div class="profile-bio">
          <p id="bioText">${rajanEscapeProfileText(data.bio)}</p>
          ${website ? `<a href="${rajanEscapeProfileText(website)}" target="_blank" rel="noopener noreferrer">${rajanIcon('link')}${rajanEscapeProfileText(website.replace(/^https:\/\//, ''))}</a>` : ''}
        </div>

        <div class="profile-action-row">
          <button onclick="openRajanProfileEditor()">Edit profile</button>
          <button onclick="shareRajanProfile()">Share profile</button>
          <button aria-label="Find people" onclick="showSearch();document.getElementById('searchInput').focus()">${rajanIcon('addPerson')}</button>
        </div>

        <section id="smartCard" class="smart-card" aria-label="Smart profile" hidden></section>

        <section id="creatorEarnings" class="creator-earnings" aria-label="Creator Earnings"></section>

        <div id="rajanProfileEditor" class="rajan-profile-editor" hidden>
          <label for="rajanEditDisplayName">Name</label>
          <input id="rajanEditDisplayName" maxlength="30"
            value="${rajanEscapeProfileText(user)}">
          <label for="rajanEditUsername">Username</label>
          <button type="button" id="rajanEditUsername" onclick="changeUsernamePanel()"><span data-name-of="${currentUser.uid}" data-name-before="@">${username ? '@' + rajanEscapeProfileText(username) : 'Not set'}</span><span>Change</span></button>
          <label for="rajanEditBio">Bio</label>
          <textarea id="rajanEditBio" maxlength="${rajanBioMost()}"
            placeholder="Apne baare mein likhein">${rajanEscapeProfileText(data.bio)}</textarea>
          <label for="rajanEditWebsite">Link</label>
          <input id="rajanEditWebsite" type="url" maxlength="200" placeholder="https://example.com"
            value="${rajanEscapeProfileText(website)}">
          <input id="rajanEditLinks" type="text" value="${rajanEscapeProfileText(JSON.stringify(rajanLinks(data.links)))}" hidden>
          <div id="rajanLinkRows" class="link-rows" role="group" aria-label="More links"></div>
          <label id="rajanInterestLabel">Interests</label>
          <input id="rajanEditInterests" type="text" value="${rajanEscapeProfileText(JSON.stringify(rajanInterests(data.interests)))}" hidden>
          <div id="rajanInterestChoices" role="group" aria-labelledby="rajanInterestLabel" tabindex="-1"></div>
          <p class="muted note-hint">After you save, other members can see your name, bio, links and interests on your profile.</p>
          <button class="primary" onclick="saveRajanProfile()">Save</button>
          <button onclick="openRajanProfileEditor()">Cancel</button>
        </div>

        <div class="stories highlights">
          <button class="story" type="button" aria-label="New highlight" onclick="openRajanArchive()">
            <span class="new-story">${rajanIcon('plus')}</span><span>New</span>
          </button>
        </div>

        <div class="profile-tabs">
          <button class="active" aria-label="My photos" aria-pressed="true" onclick="switchRajanProfileTab('posts',this)">${rajanIcon('grid')}</button>
          <button aria-label="My shorts" aria-pressed="false" onclick="switchRajanProfileTab('reels',this)">${rajanIcon('reels')}</button>
          <button aria-label="My reposts" aria-pressed="false" onclick="switchRajanProfileTab('reposts',this)">${rajanIcon('repost')}</button>
          <button aria-label="Tagged shorts" aria-pressed="false" onclick="switchRajanProfileTab('tagged',this)">${rajanIcon('tagged')}</button>
        </div>

        <div id="profileGrid" class="profile-grid" aria-live="polite"></div>
        <section id="profileSteps" class="profile-steps" hidden></section>
      </main>

      ${rajanNav('You')}
    `;
    document.getElementById('profileDisplayName').after(rajanGoldBadge(currentUser.uid));

    paintRajanTrust(document.getElementById("profileTrust"), currentUser.uid);
    const screen = document.querySelector(".member-profile");
    screen.querySelector(".profile-bio").append(...rajanSmartBio(data));
    globalThis.rajanDiscover?.shopLink(screen.querySelector(".profile-bio"), currentUser.uid, data);
    globalThis.rajanStudio?.profile(screen.querySelector(".profile-bio"),currentUser.uid);
    paintRajanSmartEditor();
    void fresh.then(saved => shareRajanSmartLater(currentUser.uid, saved));
    paintRajanLook(screen, rajanIsPlus() && rajanLooks.get(currentUser.uid));
    loadRajanLook(currentUser.uid).then(look => paintRajanLook(screen, look));
    if (known) fresh.then(saved => {
        const fields = {displayName: "rajanEditDisplayName", bio: "rajanEditBio", website: "rajanEditWebsite"};
        const changed = Object.keys(fields).filter(key => (saved[key] || "") !== (known[key] || ""));
        const lists = {interests: ["rajanEditInterests", rajanInterests], links: ["rajanEditLinks", rajanLinks]};
        const text = (from, key) => JSON.stringify(lists[key][1](from[key]));
        const changedLists = Object.keys(lists).filter(key => text(saved, key) !== text(known, key));
        if (!(changed.length || changedLists.length) || !saved.username || !screen.isConnected) return;
        if (document.getElementById("rajanProfileEditor").hidden) return showProfile();
        // The editor is open. What the member has not touched gets the newer text, or Save would undo it.
        screen.dataset.old = "true";
        for (const key of changed) {
            const input = document.getElementById(fields[key]);
            if (input.value === input.defaultValue) input.value = input.defaultValue = saved[key] || "";
        }
        for (const key of changedLists) {
            const input = document.getElementById(lists[key][0]);
            if (input.value === input.defaultValue) input.value = input.defaultValue = text(saved, key);
        }
        if (changedLists.length) paintRajanSmartEditor();
    });
    loadRajanFollowCounts().then(following => renderRajanProfileSteps(data, following));
    renderRajanHighlight(currentUser.uid);
    renderRajanProfileNote();
    renderRajanEarnings();
    const photos = renderRajanProfileGrid("posts");
    await Promise.all([photos, typeof then === "function" && then()]);
}

function openRajanProfileEditor(field) {
    const editor = document.getElementById("rajanProfileEditor");
    if (!editor) return;
    editor.hidden = !field && !editor.hidden;
    if (field) document.getElementById(field)?.focus();
    if (!editor.hidden) return;
    // Cancel leaves nothing behind for the next time.
    editor.querySelectorAll("input, textarea").forEach(input => { input.value = input.defaultValue; });
    paintRajanSmartEditor();
    if (editor.closest(".member-profile").dataset.old) showProfile();
}

async function saveRajanProfile() {
    const user = auth.currentUser;
    if (!user) {
        alert("Pehle Login karein.");
        return;
    }

    const nameInput = document.getElementById("rajanEditDisplayName");
    const bioInput = document.getElementById("rajanEditBio");
    const linkInput = document.getElementById("rajanEditWebsite");
    if (!nameInput || !bioInput || !linkInput) return;

    const displayName = nameInput.value.trim();
    const bio = bioInput.value.trim();
    const link = linkInput.value.trim();
    const website = link && rajanWebsite(/^[a-z]+:/i.test(link) ? link : "https://" + link);

    if (!displayName || displayName.length > 30 || bio.length > rajanBioMost()) {
        alert("Display Name 1-30 aur Bio maximum " + rajanBioMost() + " characters rakhein.");
        return;
    }

    if (link && !website) {
        alert("Link https:// wala sahi address hona chahiye.");
        return;
    }

    let smart;
    try { smart = readRajanSmartEditor(); }
    catch (error) { alert(error.message); return; }

    // Only what was changed here. The editor may have opened with a copy of the profile that is not the newest.
    const touched = input => input.value !== input.defaultValue;
    const change = {
        ...((touched(nameInput) || !rajanMe?.data.displayName) && {displayName}),
        ...(touched(bioInput) && {bio}),
        ...(touched(linkInput) && {website}),
        ...(touched(document.getElementById("rajanEditInterests")) && {interests: smart.interests}),
        ...(touched(document.getElementById("rajanEditLinks")) && {links: smart.links})
    };
    const button = document.querySelector("#rajanProfileEditor .primary");
    if (button.disabled) return;
    button.disabled = true;
    button.textContent = "Saving...";
    try {
        await db.collection("users").doc(user.uid).set({
            ...change,
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true });

        localStorage.setItem("rajan_user", displayName);
        if (rajanMe?.uid === user.uid) Object.assign(rajanMe.data, change);
        await shareRajanProfileText(user.uid, {displayName, bio, website, ...smart});
        alert("Profile Firebase mein save ho gayi!");
        // On a slow connection the member may have moved on to something else.
        if (nameInput.isConnected) await showProfile();
    } catch (error) {
        console.error("Profile save error:", error);
        alert("Profile save nahi hui: " + rajanAuthError(error));
    } finally {
        button.disabled = false;
        button.textContent = "Save";
    }
}

async function changeRajanProfilePhoto(input) {
    const file = input.files && input.files[0];
    const user = auth.currentUser;

    if (!file || !file.type.startsWith("image/")) return;
    if (!user) {
        alert("Pehle Login karein.");
        input.value = "";
        return;
    }

    try {
        const imageUrl = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(file);
        });

        const image = await new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = reject;
            img.src = imageUrl;
        });

        const scale = Math.min(1, 480 / Math.max(image.width, image.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));

        const ctx = canvas.getContext("2d");
        // JPEG has no transparency, so clear parts of a PNG would turn black.
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);

        const photoData = canvas.toDataURL("image/jpeg", 0.68);
        if (photoData.length > 650000) {
            throw new Error("Photo abhi bhi badi hai. Chhoti photo select karein.");
        }

        const updatedAt = firebase.firestore.FieldValue.serverTimestamp();
        const userRef = db.collection("users").doc(user.uid);
        const batch = db.batch();
        batch.set(userRef, { photoData, updatedAt }, { merge: true });
        batch.set(db.collection("avatars").doc(user.uid), { photo: await rajanSmallPhoto(photoData), updatedAt });
        try {
            await batch.commit();
        } catch (error) {
            // The public copy needs the newest Firestore rules; the private photo does not.
            if (error.code !== "permission-denied") throw error;
            await userRef.set({ photoData, updatedAt }, { merge: true });
        }

        renderRajanProfileSteps(await loadRajanMe(true),
            Number.parseInt(document.getElementById("profileFollowingCount")?.textContent, 10));
        alert("Profile Photo Firebase mein save ho gayi!");
    } catch (error) {
        console.error("Profile photo save error:", error);
        alert("Photo save nahi hui: " + (error.message || rajanAuthError(error)));
    } finally {
        input.value = "";
    }
}

function shareRajanProfile() {
    const name = localStorage.getItem("rajan_username");
    return shareRajanLink((name ? "@" + name : localStorage.getItem("rajan_user") || "User") + " on Social",
        RAJAN_SITE + (name ? "#profile=" + name : ""));
}

function switchRajanProfileTab(tab, button) {
    document.querySelectorAll(".profile-tabs button").forEach(b => {
        b.classList.toggle("active", b === button);
        b.setAttribute("aria-pressed", String(b === button));
    });
    return renderRajanProfileGrid(tab);
}

// Only request a signed URL when the member actually opens a private reel.
async function openProfileMedia(kind, doc) {
    const user = rajanSocialUser();
    const data = doc.data();
    const view = panel(kind === "posts" ? "Photo" : "Short");
    if (kind === "posts") {
        const image = element("img");
        image.alt = data.caption || "My photo";
        image.src = data.mediaData;
        image.className = "tap-photo";
        image.onclick = rajanTaps(view);
        view.append(image);
        globalThis.rajanCreatorPosts?.decorate(view,doc,image);
    } else {
        const status = element("p", "Loading video…");
        view.append(status);
        try {
            const src = await rajanShortSource(doc.id, data);
            if (!view.open || auth.currentUser?.uid !== user.uid) return;
            const video = element("video");
            keepRajanVideo(video, doc.id);
            video.controls = true;
            video.playsInline = true;
            video.muted = true;
            video.loop = true;
            video.src = src;
            video.onerror = () => {
                if (view.open) frame.replaceWith(element("p", "Video unavailable. Reopen to retry."));
            };
            // Lies over the video, but leaves the browser's own controls at the bottom free.
            const tap = element("button", null, "video-tap");
            tap.type = "button";
            tap.setAttribute("aria-label", "Play or pause");
            tap.onclick = rajanTaps(view, () => { if (video.paused) video.play().catch(() => {}); else video.pause(); });
            const frame = element("div", null, "video-frame");
            frame.append(video, tap);
            status.replaceWith(frame);
            video.play().catch(() => {});
        } catch {
            status.textContent = "Video unavailable. Reopen to retry.";
        }
    }
    view.append(rajanPromoLabel(kind, doc.id));
    if (kind === "reels") {
        const authors = rajanSocialButton("", () => openRajanAuthors(doc.id, data.userId, data.username || data.displayName));
        authors.className = "media-authors";
        authors.append(rajanName(data.userId, data.username || data.displayName, "@"), rajanCollabName(doc.id));
        view.append(authors);
    }
    if (data.caption) view.append(element("p", data.caption), rajanTranslation(data.caption, data.userId) || "");
    globalThis.rajanDiscover?.content(view, kind, doc);
    addRajanActivity(view, kind, doc.id, data);
    if (kind === "reels") {
        const slot = element("div");
        view.append(slot);
        void learnRajanCollab(doc.id).then(() => {
            const collab = rajanCollabOption(doc.id, data.userId);
            if (collab) slot.append(rajanSocialButton(collab[0], () => { view.close(); return collab[1](); }));
        });
    }
    if (rajanPromos.on && data.userId === user.uid) view.append(rajanSocialButton("Promote", () => { view.close(); return promoteRajanPanel(kind, doc.id); }));
    view.append(rajanReportButton(doc.ref.path, data.userId, rajanShownName(data.userId, data.username || data.displayName)));
}

// The list of the member's own photos and its first page, until one is added or deleted.
// Before the first look at the profile it is undefined, and the list saved on this device is good enough to start.
let rajanOwnPhotos;
let profileGridVersion = 0;
async function renderRajanProfileGrid(kind) {
    const grid = document.getElementById("profileGrid");
    const count = document.getElementById("profilePostCount");
    const uid = auth.currentUser?.uid;
    if (!grid || !uid) return;
    const version = ++profileGridVersion;
    const photos = kind === "posts";
    const tagged = kind === "tagged";
    const reposts = kind === "reposts";
    // Tags are saved as text and cannot be queried, so scan the newest reels in larger pages.
    const pageSize = tagged ? 50 : 12;
    let me = null;
    const more = rajanSocialButton("Show more", loadPage);
    more.className = "profile-more";
    grid.replaceChildren(more);
    let cursor;
    let items;
    let shown = 0;

    async function loadPage() {
        more.disabled = true;
        more.textContent = "Loading…";
        let spaces = null;
        try {
            let page, hasMore;
            if (tagged) {
                if (!me) me = await loadRajanMe();
                let query = db.collection("reels").orderBy("createdAt", "desc").limit(pageSize + 1);
                if (cursor) query = query.startAfter(cursor);
                // Without a connection a normal read answers with an empty page, which would look like the end.
                const snap = await query.get({source: "server"});
                page = snap.docs.slice(0, pageSize);
                hasMore = snap.size > pageSize;
            } else {
                const kept = photos && !shown && rajanOwnPhotos?.uid === uid && Date.now() - rajanOwnPhotos.at < 300000 && rajanOwnPhotos;
                const saved = photos && !shown && rajanOwnPhotos === undefined && await readRajanCopy(uid, "own");
                const fresh = photos && !shown && !kept && (rajanOwnPhotos = {uid, at: 0});
                const ask = async () => {
                    const list = await (kind === "reels" ? rajanProfileShorts(uid) : rajanOwnItems(kind, uid));
                    if (photos) keepRajanCopy("own", () => list.map(({id, time}) => ({id, time})));
                    return list;
                };
                items = kept ? kept.items : items || saved || await ask();
                if (saved) ask().then(list => {
                    if (list.map(({id}) => id).join() === saved.map(({id}) => id).join()) return;
                    // Photos were added or deleted since then.
                    if (fresh === rajanOwnPhotos) rajanOwnPhotos = null;
                    if (grid.isConnected && version === profileGridVersion) renderRajanProfileGrid(kind);
                }).catch(error => console.warn("Own photos:", error));
                const look = photos && !kept && (rajanLooks.get(uid) || await loadRajanLook(uid));
                const wanted = (look && rajanIsPlus(uid) ? rajanPinsFirst(items, look) : items).slice(shown, shown + pageSize);
                if (photos && !kept) {
                    if (count.textContent === "—" && grid.isConnected) count.textContent = String(items.length);
                    if (version === profileGridVersion) {
                        // Each photo appears as soon as it is here. An empty tile keeps its place.
                        spaces = wanted.map(() => element("div", null, "profile-grid-item"));
                        more.before(...spaces);
                    }
                    const found = await Promise.all(wanted.map(async ({id, doc}, i) => {
                        const draw = photo => {
                            const tile = photo?.exists && photo.data().userId === uid && rajanMediaTile("posts", photo);
                            if (tile) spaces[i]?.replaceWith(tile);
                            else spaces[i]?.remove();
                            if (tile && spaces[i]) spaces[i] = tile;
                        };
                        if (!doc) return rajanGridPhoto(id, draw);
                        draw(doc);
                        return doc;
                    }));
                    page = found.filter(photo => photo.exists);
                } else page = kept ? kept.page : await rajanItemDocs(kind, wanted);
                // Not kept if a photo was added or deleted while this was loading.
                if (fresh && fresh === rajanOwnPhotos) Object.assign(fresh, {items, page, at: Date.now()});
                hasMore = items.length > shown + pageSize;
            }
            if (!grid.isConnected || auth.currentUser?.uid !== uid) return;
            if (photos && (version === profileGridVersion || count.textContent === "—")) count.textContent = String(items.length);
            if (version !== profileGridVersion) return;
            if (reposts) {
                const tiles = await rajanRepostTiles(page);
                if (version !== profileGridVersion) return;
                more.before(...tiles);
            } else if (!spaces) for (const doc of page) {
                const data = doc.data();
                if (tagged ? !rajanTagsMe(data, me) : data.userId !== uid && !items.some(item => item.collab && item.id === doc.id)) continue;
                const tile = rajanMediaTile(photos ? "posts" : "reels", doc);
                if (!tile) continue;
                grid.insertBefore(tile, more);
            }
            cursor = page.at(-1);
            shown += pageSize;
            if (hasMore) more.textContent = tagged ? "Check older shorts" : "Show more";
            else more.remove();
            if (!grid.children.length) {
                grid.append(element("div", photos ? "No photos yet." : tagged ? "No tagged shorts yet." : reposts ? "No reposts yet." : "No shorts yet.", "profile-empty"));
            }
        } catch {
            spaces?.forEach(tile => tile.remove());
            more.textContent = "Could not load " + kind + ". Retry";
        } finally {
            more.disabled = false;
        }
    }
    await loadPage();
}

const firebaseConfig = {
  apiKey: "AIzaSyBCYIKsbAKAI43rCkw-wS_zTJJ_KtOVq4o",
  authDomain: "rajan-social-73292.firebaseapp.com",
  projectId: "rajan-social-73292",
  storageBucket: "rajan-social-73292.firebasestorage.app",
  messagingSenderId: "360490301187",
  appId: "1:360490301187:web:43a954a2d1f0c4b50ddb36",
  measurementId: "G-ZYJ4PRKKTS"
};

if (!firebase.apps.length) {
  firebase.initializeApp(firebaseConfig);
}

// Each further account of this phone has a login of its own (accounts.js).
const rajanSlotApp = rajanSlot ? firebase.initializeApp(firebaseConfig, rajanSlot) : null;
const auth = rajanSlotApp ? rajanSlotApp.auth() : firebase.auth();
const db = rajanSlotApp ? rajanSlotApp.firestore() : firebase.firestore();

const rajanPersistenceReady = auth.setPersistence(
  firebase.auth.Auth.Persistence.LOCAL
);


let rajanAuthActionInProgress = false;


// The app stays closed until the profile has loaded, but the member stays logged in.
function showRajanRetry(error) {
  document.body.className = "";
  const box = element("div", null, "login");
  const status = element("p", rajanAuthError(error), "otp-status");
  status.setAttribute("role", "status");
  const retry = element("button", "Dobara try karein", "primary");
  const leave = element("button", "Doosre account se login karein", "quiet");
  retry.type = leave.type = "button";
  retry.onclick = () => location.reload();
  leave.onclick = async () => { await auth.signOut(); location.reload(); };
  window.addEventListener("online", retry.onclick, {once: true});
  box.append(element("h1", "Account load nahi hua"), status, retry, leave);
  document.body.replaceChildren(box);
}

async function initializeRajanAuth() {
  try {
    await rajanPersistenceReady;

    auth.onAuthStateChanged(async user => {
      releaseRajanLogin();
      if (rajanAuthActionInProgress) return;

      if (!user) {
        document.documentElement.classList.remove("opening");
        // While an account is being added, the copies on this phone belong to the others.
        if (!rajanAdding) void clearRajanStart();
        leaveRajanAccount(false);
        forgetOtherRajanTastes();
        if (!document.getElementById("username") || !document.getElementById("password")) {
          stopRajanChatListeners();
          stopRajanPostsListener();
          stopRajanReelsListener();
          document.body.replaceChildren();
          location.reload();
        } else showRajanLoginAccounts();
        return;
      }

      // The login can be known before the scripts after this one have run.
      if (document.readyState === "loading") {
        await new Promise(resolve => document.addEventListener("DOMContentLoaded", resolve, {once: true}));
      }
      if (!user.emailVerified) {
        try {
          await user.reload();
          await user.getIdToken(true);
        } catch (error) { console.warn("Account refresh:", error); }
      }
      if (rajanAuthActionInProgress || auth.currentUser?.uid !== user.uid) return;
      rajanAuthActionInProgress = true;
      rajanAuthBusy("Account khul raha hai...");
      let opened = false;
      try {
        if (user.emailVerified) {
          const saved = await readRajanStart(user.uid);
          if (auth.currentUser?.uid !== user.uid) return;
          rajanStart = saved;
          // The block list of the last visit counts until the new one is here.
          if (saved?.blocks) rajanSafety = {...rajanSafety, uid: user.uid, mine: new Set(saved.blocks.mine), by: new Set(saved.blocks.by)};
          loadRajanSafety();
          // The first photos start loading together with the profile.
          openRajanFeed();
          // Whoever used the app here before gets in at once. Their account is checked right after.
          if (saved?.profile?.username && !saved.profile.leavingAt) {
            opened = true;
            rajanMe = {uid: user.uid, data: saved.profile, ready: Promise.resolve(), saved: true};
            openRajanStart();
            rajanAuthActionInProgress = false;
            checkRajanLogin(user);
            const latest = await rajanServerDoc(db.collection("users").doc(user.uid));
            if (auth.currentUser?.uid !== user.uid) return;
            if (!latest.exists) return showRajanCompleteSignup(user);
            return await openRajanAccount(user, latest, true);
          }
        }
        await continueRajanAccount(auth.currentUser, "Aapka Email verify nahi hai. ");
      } catch (error) {
        if (opened) { console.warn("Account check:", error); return; }
        if (auth.currentUser?.uid === user.uid) {
          console.error("Auto login profile error:", error);
          // A weak connection is no reason to log anyone out.
          if (!["permission-denied", "unauthenticated"].includes(error.code)) return showRajanRetry(error);
          alert("Account load nahi hua. Internet check karke Login karein: " + rajanAuthError(error));
          // Reload on successful sign-out; do not expose the app if its profile failed to load.
          try { await auth.signOut(); } catch (logoutError) { console.warn(logoutError); }
        }
      } finally {
        if (!opened) rajanAuthActionInProgress = false;
        rajanAuthBusy("");
        document.documentElement.classList.remove("opening");
      }
    });

  } catch (error) {
    console.error("Firebase persistence initialization failed:", error);
    alert("Login session restore nahi ho paya. Internet aur browser storage check karein.");
  }
}

initializeRajanAuth();

// ================= PRIVATE MESSAGES =================


// ================= REAL-TIME PRIVATE MESSAGES =================

let rajanChatListUnsub = null;
let rajanMessagesUnsub = null;
let rajanActiveChatId = null;

function stopRajanChatListeners() {
    stopRajanGroup();
    [rajanChatListUnsub, rajanMessagesUnsub].forEach(unsub => {
        if (typeof unsub === "function") {
            try { unsub(); } catch (e) { console.warn(e); }
        }
    });

    rajanChatListUnsub = null;
    rajanMessagesUnsub = null;
    rajanActiveChatId = null;
}

function rajanTimeValue(value) {
    return value && typeof value.toMillis === "function" ? value.toMillis() : 0;
}

function rajanMakeChatId(uid1, uid2) {
    return [uid1, uid2].sort().join("_");
}

async function ensureRajanChat(otherUid, otherUsername) {
    const uid = rajanSocialUser().uid;
    if (rajanBlocked(otherUid)) throw new Error("You can't message this account.");
    const chatRef = db.collection("chats").doc(rajanMakeChatId(uid, otherUid));
    const save = (own, other) => chatRef.set({
        members: [uid, otherUid].sort(),
        usernames: {
            [uid]: own || "You",
            [otherUid]: other || "User"
        },
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });
    const names = [localStorage.getItem("rajan_username") || "", rajanShownName(otherUid, otherUsername)];
    try { await save(...names); }
    catch (error) {
        if (error.code !== "permission-denied") throw error;
        // The rules accept only current usernames. One of the two may have changed since it was loaded.
        const now = await Promise.all([uid, otherUid].map(id => handleFor(id, true)));
        if (now.every((name, i) => name === names[i])) throw error;
        await save(...now);
    }
    return chatRef;
}

async function openChatWithUser(otherUid, otherUsername) {
    const current = auth.currentUser;

    if (!current) {
        alert("Pehle login karein");
        return;
    }

    if (!otherUid || otherUid === current.uid) {
        alert("Apne aap ko message nahi bhej sakte.");
        return;
    }

    const origin = document.body.firstElementChild;
    try {
        const chatId = (await ensureRajanChat(otherUid, otherUsername)).id;
        // Without a connection this waits until it is back. By then the member may be doing something else.
        if (document.body.firstElementChild !== origin || document.querySelector("dialog[open]")) return;
        await showChat(chatId, otherUsername || "User");
    } catch (error) {
        console.error("Chat error:", error);
        alert("Chat error: " + error.message);
    }
}

// A first message from someone the member does not follow waits in Requests.
// Opening a chat normally sets lastReadAt, so for a request that write is what accepts it.
async function isRajanRequest(data, uid) {
    if (!data.lastSenderId || data.lastSenderId === uid || uid in (data.lastReadAt || {})) return false;
    const id = uid + '_' + data.lastSenderId;
    if (!rajanFollowing.has(id)) rajanFollowing.set(id, db.collection('follows').doc(id).get().then(doc => doc.exists));
    try { return !await rajanFollowing.get(id); }
    catch { rajanFollowing.delete(id); return false; }
}

function showRajanRequestBar(chatRef, name, blocked) {
    const uid = auth.currentUser.uid;
    const bar = document.querySelector('.chat-input-area');
    bar.classList.add('request-bar');
    const remove = rajanSocialButton('Delete', async () => {
        if (!confirm('Delete this request?')) return;
        const latest = (await chatRef.get()).data();
        await db.collection('users').doc(uid).set(
            {hiddenChats: {[chatRef.id]: rajanTimeValue(latest.lastMessageAt)}}, {merge: true});
        await loadRajanMe(true);
        if (bar.isConnected) showMessages();
    });
    const accept = rajanSocialButton('Accept', async () => {
        await chatRef.update({[`lastReadAt.${uid}`]: firebase.firestore.FieldValue.serverTimestamp()});
        if (bar.isConnected) await showChat(chatRef.id, name);
    });
    accept.className = 'primary';
    if (blocked) bar.replaceChildren(element('p', 'You can\'t message this account.'), remove);
    else bar.replaceChildren(element('p', name + ' aapko message bhejna chahte hain.'), remove, accept);
}

function showMessages() {
    if (typeof stopRajanReelsListener === 'function') stopRajanReelsListener();
    const current = auth.currentUser;

    if (!current) {
        alert("Pehle login karein");
        return;
    }

    stopRajanChatListeners();
    rajanAt("chats", showHome);

    document.body.className = "home-page";
    document.body.innerHTML = `
      <header class="top-bar">
        <span></span>
        <h1 data-name-of="${current.uid}">${rajanEscapeProfileText(localStorage.getItem('rajan_username') || 'Chats')}</h1>
        <button type="button" aria-label="New message" onclick="showSearch();document.getElementById('searchInput').focus()">${rajanIcon('compose')}</button>
      </header>
      <label class="search-pill">${rajanIcon('search')}
        <input id="chatSearch" type="search" aria-label="Search chats" placeholder="Search" oninput="filterRajanChats()">
      </label>
      <div class="notes" id="notesList"></div>
      <button type="button" id="groupsButton" class="set-row" onclick="showGroups()" hidden>${rajanIcon('groups')}<span class="set-text">Groups<small>People from all over the world</small></span>${rajanIcon('next')}</button>
      <div class="section-title"><h2 id="chatListTitle">Messages</h2><button type="button" id="requestsButton">Requests</button></div>
      <p id="requestsHint" class="muted" hidden>Aap in logon ko follow nahi karte. Accept karne tak unhe "Seen" nahi dikhega.</p>
      <main id="chatList"><p class="empty">Chats load ho rahe hain...</p></main>
      ${rajanNav('Chats')}
    `;
    loadRajanMe();
    renderRajanNotes();
    showRajanGroupsButton(document.getElementById("groupsButton"));

    const list = document.getElementById("chatList");
    const requestsButton = document.getElementById("requestsButton");
    let requestsOpen = false;
    let latestChats = null;
    let waiting = false;
    let version = 0;
    requestsButton.onclick = () => {
        requestsOpen = !requestsOpen;
        document.getElementById("chatListTitle").textContent = requestsOpen ? "Requests" : "Messages";
        document.getElementById("requestsHint").hidden = !requestsOpen;
        if (latestChats) return drawChats();
    };

    async function drawChats() {
        const current = auth.currentUser;
        const drawing = ++version;
        const hidden = (await loadRajanMe()).hiddenChats || {};
        await rajanSafety.ready;
        const requests = [];
        const chats = [];
        // Unblocking brings the chat back. A chat that the other member only opened appears with its first message.
        const open = latestChats.filter(doc => {
            const data = doc.data();
            return !(data.members || []).some(rajanBlockedByMe) && !rajanEmptiedChat(data)
                && (data.lastSenderId || data.lastMessage || current.uid in (data.lastReadAt || {}));
        });
        await Promise.all(open.map(async doc =>
            (await isRajanRequest(doc.data(), current.uid) ? requests : chats).push(doc)));
        if (drawing !== version || !list.isConnected) return;
        // A deleted request returns only when its sender writes again.
        const openRequests = requests.filter(doc => !(hidden[doc.id] >= rajanTimeValue(doc.data().lastMessageAt)));
        requestsButton.textContent = requestsOpen ? "Messages" : openRequests.length ? "Requests (" + openRequests.length + ")" : "Requests";
        // The last message decides the order, because updatedAt also changes when a chat is only opened.
        // A message that is still saving has no server time yet and is the newest.
        const newest = ({lastMessageAt, updatedAt}) =>
            rajanTimeValue(lastMessageAt === undefined ? updatedAt : lastMessageAt) || Infinity;
        const docs = (requestsOpen ? openRequests : chats).sort((a, b) => newest(b.data()) - newest(a.data()) || 0);
        list.replaceChildren();
        if (!docs.length) {
            list.append(element('p', waiting ? RAJAN_NOT_LOADED : requestsOpen ? "Koi message request nahi hai." :
                "Abhi koi chat nahi hai. Search se user dhoondhein.", 'empty'));
            return;
        }

        docs.forEach(doc => {
            const data = doc.data();
            const otherUid = (data.members || []).find(id => id !== current.uid);
            if (!otherUid) return;

            const username = rajanShownName(otherUid, data.usernames && data.usernames[otherUid]);
            const readAt = rajanTimeValue(data.lastReadAt && data.lastReadAt[current.uid]);
            const messageAt = rajanTimeValue(data.lastMessageAt);
            const unread = data.lastMessage && data.lastSenderId && data.lastSenderId !== current.uid &&
                messageAt > readAt;

            const row = rajanSocialButton('', () => showChat(doc.id, username, doc));
            row.className = "chat-row" + (unread ? " unread" : "");

            const preview = element('span', null, 'preview');
            preview.append(element('span', data.lastMessage
                ? (data.lastSenderId === current.uid ? "You: " : "") + data.lastMessage
                : data.lastSenderId && data.usernames?.[otherUid] !== RAJAN_LEFT ? "Message deleted" : "No messages yet"));
            if (messageAt) preview.append(' · ' + rajanAgo(messageAt));

            const text = element('span', null, 'chat-text');
            text.append(rajanName(otherUid, data.usernames?.[otherUid], '', 'span'), preview);
            row.append(rajanAvatar(username, otherUid), text);
            if (unread) {
                const dot = element('i', null, 'unread-dot');
                dot.setAttribute('role', 'img');
                dot.setAttribute('aria-label', 'New message');
                row.append(dot);
            }
            list.appendChild(row);
        });
        filterRajanChats();
    }

    // All of them: without an index of its own the server cannot tell which chats are the newest.
    rajanChatListUnsub = watchRajanList(db.collection("chats")
        .where("members", "array-contains", current.uid), snapshot => {
            if (!document.getElementById("chatList")) return;

            latestChats = snapshot.docs;
            waiting = snapshot.metadata.fromCache;
            drawChats();
        }, error => {
            if (list) list.textContent = "Messages error: " + error.message;
        }, "chats");
}

// Messages on their way to the server, by chat. Their drafts are kept until they are saved.
const rajanSending = new Map();

// known is the chat from the list, so that a tap opens it without waiting for the network.
async function showChat(chatId, otherUsername, known) {
    const current = auth.currentUser;

    if (!current) {
        alert("Pehle login karein");
        return;
    }

    stopRajanChatListeners();
    const chatOrigin = document.body.firstElementChild;
    // Reserve the requested chat while its document is loading.
    rajanActiveChatId = chatId;

    try {
        const chatRef = db.collection("chats").doc(chatId);
        const chatSnap = known || await chatRef.get();
        if (rajanActiveChatId !== chatId || auth.currentUser?.uid !== current.uid
            || document.body.firstElementChild !== chatOrigin) return;

        if (!chatSnap.exists || !(chatSnap.data().members || []).includes(current.uid)) {
            alert("Chat access nahi mila.");
            showMessages();
            return;
        }

        rajanActiveChatId = chatId;
        rajanAt("chats", showMessages);

        document.body.className = "home-page";
        document.body.innerHTML = `
          <header class="top-bar chat-top">
            <button type="button" aria-label="Back" onclick="showMessages()">${rajanIcon('back')}</button>
            <h1 id="chatTitle"></h1>
            <button type="button" id="chatMenu" aria-label="Chat options">${rajanIcon('more')}</button>
          </header>
          <div id="chatTrust"></div>
          <main id="chatMessages">Messages load ho rahe hain...</main>
          <div class="chat-input-area">
            <input id="chatText" maxlength="2000" aria-label="Message" placeholder="Message...">
            <button id="sendChatBtn">Send</button>
          </div>
        `;

        const request = await isRajanRequest(chatSnap.data(), current.uid);
        if (rajanActiveChatId !== chatId || !document.getElementById("chatTitle")) return;
        const otherId = chatSnap.data().members.find(id => id !== current.uid);
        document.getElementById("chatTitle").append(
            rajanAvatar(otherUsername || "User", otherId), rajanName(otherId, otherUsername, "", "span"));

        const trust = document.getElementById("chatTrust");
        paintRajanTrust(trust, otherId, rajanShownName(otherId, otherUsername));
        // A stranger's full name is looked at too, before the member answers.
        if (request && rajanMarks.on) db.collection("profiles").doc(otherId).get()
            .then(doc => paintRajanTrust(trust, otherId, rajanShownName(otherId, otherUsername), doc.data()?.name)).catch(() => {});

        document.getElementById("chatMenu").onclick = rajanSocialButton("", () => rajanChatMenu(chatId, otherId, otherUsername || "User")).onclick;

        if (chatSnap.data().usernames?.[otherId] === RAJAN_LEFT) {
            document.getElementById("chatMenu").hidden = true;
            const bar = document.querySelector(".chat-input-area");
            bar.classList.add("request-bar");
            bar.replaceChildren(element("p", "This account was deleted."));
            loadChatMessages(chatId, true);
            return;
        }
        if (rajanBlocked(otherId) && (!request || rajanBlockedByMe(otherId))) {
            showRajanBlockedBar(chatId, otherId, otherUsername || "User");
            // Reading takes the mark off the list, also in a chat that cannot go on.
            loadChatMessages(chatId, rajanBlockedByMe(otherId));
            return;
        }
        if (request) {
            showRajanRequestBar(chatRef, otherUsername || "User", rajanBlocked(otherId));
            loadChatMessages(chatId, true);
            return;
        }

        const chatText = document.getElementById("chatText");
        const draft = "chat:" + chatId, unsent = "sending:" + chatId;
        const saved = name => localStorage.getItem(rajanDraftKey(name)) || "";
        // A text that was still on its way when the app was closed has not been sent. It goes back into the box.
        if (!rajanSending.has(chatId) && saved(unsent)) {
            keepRajanDraft(draft, [saved(unsent), saved(draft)].filter(Boolean).join(" "));
            keepRajanDraft(unsent, "");
        }
        restoreRajanDraft(draft, chatText);
        const send = async () => {
            const text = chatText.value;
            const sending = sendChatMessage(chatId);
            // The box empties at once when a message is on its way.
            if (!text.trim() || chatText.value) return sending;
            const texts = rajanSending.get(chatId) || [];
            rajanSending.set(chatId, texts);
            texts.push(text);
            keepRajanDraft(unsent, texts.join(" "));
            keepRajanDraft(draft, "");
            await sending;
            texts.splice(texts.indexOf(text), 1);
            keepRajanDraft(unsent, texts.join(" "));
            if (!texts.length) rajanSending.delete(chatId);
            // A refused text is back in its box. After leaving the chat, a newer draft belongs to another box.
            if (chatText.isConnected || (chatText.value && !saved(draft))) keepRajanDraft(draft, chatText.value);
        };
        document.getElementById("sendChatBtn").onclick = send;
        // On a computer, Enter also confirms a word typed in Hindi and other languages. Browsers mark that
        // key with 229. isComposing would be wrong here: it is also set for Enter on Android keyboards.
        chatText.addEventListener("keydown", event => { if (event.key === "Enter" && event.keyCode !== 229) send(); });

        // The messages do not wait for the read receipt.
        const receipt = chatRef.update({
            [`lastReadAt.${current.uid}`]: firebase.firestore.FieldValue.serverTimestamp()
        });
        loadChatMessages(chatId);
        rajanMayWrite(chatSnap.data()).then(may => {
            if (may || !chatText.isConnected) return;
            const bar = chatText.parentElement;
            bar.classList.add("request-bar");
            bar.replaceChildren(element("p", "This account does not take messages from you."));
        });
        await receipt;
    } catch (error) {
        if (rajanActiveChatId !== chatId || auth.currentUser?.uid !== current.uid) return;
        console.error("Open chat error:", error);
        alert("Chat open error: " + error.message);
    }
}

// Links to a photo, reel, story or profile in this app open in place; all other text stays plain.
function appendRajanText(line, text) {
    const link = /https:\/\/0xr4jan\.github\.io\/RAJAN-SOCIAL\/#(reel|story|post|profile|group|live)=([A-Za-z0-9_-]{1,128})/.exec(text);
    if (!link) { line.textContent = text; return; }
    const open = rajanSocialButton("Open " + (link[1] === "reel" ? "short" : link[1] === "post" ? "photo" : link[1]), () => openRajanLink(link[1], link[2]));
    open.className = "chat-link";
    line.append(text.slice(0, link.index), open, text.slice(link.index + link[0].length));
}

function loadChatMessages(chatId, request) {
    const current = auth.currentUser;
    const area = document.getElementById("chatMessages");
    if (!current || !area) return;
    if (rajanMessagesUnsub) rajanMessagesUnsub();

    const chatRef = db.collection("chats").doc(chatId);
    const query = chatRef.collection("messages").orderBy("createdAt");
    const pageSize = 100;
    const rows = new Map();
    const docs = new Map();
    let latest = [], chatData = null, oldest = null;
    let active = true, loading = false, more = false, firstPage = true;
    let receiptPending = 0, showsSeen = false, ownMenus = false, seen = null, newestId = null, endHeight = 0;
    const valid = () => active && area.isConnected && rajanActiveChatId === chatId
        && auth.currentUser?.uid === current.uid;
    const oldestButton = element("button", "Load older messages", "chat-older");
    oldestButton.type = "button";
    const updateButton = () => {
        oldestButton.hidden = !more;
        oldestButton.disabled = loading;
        oldestButton.textContent = loading ? "Loading..." : "Load older messages";
    };
    function paintSeen() {
        if (!valid() || !chatData || !showsSeen) return;
        const other = (chatData.members || []).find(id => id !== current.uid);
        const readAt = rajanTimeValue(chatData.lastReadAt?.[other]);
        const lastOwn = [...docs.values()].reverse().find(doc => doc.data().senderId === current.uid &&
            rajanTimeValue(doc.data().createdAt) && rajanTimeValue(doc.data().createdAt) <= readAt);
        // Parent receipt updates do not repaint the conversation or move the scroll position.
        if (seen) seen.remove();
        seen = null;
        if (lastOwn && rows.has(lastOwn.id)) {
            seen = element("small", "Seen");
            rows.get(lastOwn.id).after(seen);
        }
    }
    function markRead() {
        if (!valid() || request || !chatData || !latest.length || document.hidden) return;
        const data = latest.at(-1).data();
        const messageAt = rajanTimeValue(data.createdAt);
        if (data.senderId === current.uid || messageAt <= Math.max(receiptPending, rajanTimeValue(chatData.lastReadAt?.[current.uid]))) return;
        receiptPending = messageAt;
        chatRef.update({[`lastReadAt.${current.uid}`]: firebase.firestore.FieldValue.serverTimestamp()})
            .catch(error => { receiptPending = 0; console.warn("Read status update:", error); });
    }
    // "end" shows the newest message, "older" keeps the place while older ones are added above it,
    // and "stay" does not move the page.
    function render(scroll) {
        if (!valid()) return;
        const previousHeight = document.body.scrollHeight;
        const previousY = window.scrollY || 0;
        // Messages that are still saving are all in the latest list. One that was refused is not in it any more.
        for (const [id, doc] of docs) if (!doc.data().createdAt) docs.delete(id);
        for (const doc of latest) docs.set(doc.id, doc);
        // A message that is still saving has no server time yet and is the newest.
        const time = doc => rajanTimeValue(doc.data().createdAt) || Infinity;
        const place = new Map(latest.map((doc, i) => [doc.id, i]));
        const ordered = [...docs.values()].sort((a,b) => time(a) - time(b)
            || (time(a) === Infinity && place.get(a.id) - place.get(b.id)) || a.id.localeCompare(b.id));
        docs.clear();
        for (const doc of ordered) docs.set(doc.id, doc);
        rows.clear();
        area.replaceChildren(oldestButton);
        updateButton();
        if (!ordered.length) area.append(element("p", "Abhi koi message nahi hai."));
        for (const doc of ordered) {
            const data = doc.data();
            const line = document.createElement("p");
            line.className = data.senderId === current.uid ? "own" : "";
            line.classList.toggle("sending", !data.createdAt);
            appendRajanText(line, data.text || "");
            line.append(rajanTranslation(data.text, data.senderId, rajanChatTranslates(chatId)) || "");
            if (ownMenus && data.senderId === current.uid && data.createdAt)
                addRajanMessageMenu(line, chatId, doc.id, () => { docs.delete(doc.id); latest = latest.filter(({id}) => id !== doc.id); render("stay"); });
            rows.set(doc.id, line);
            area.append(line);
        }
        paintSeen();
        window.scrollTo(0, scroll === "end" ? document.body.scrollHeight
            : scroll === "older" ? previousY + document.body.scrollHeight - previousHeight : previousY);
        if (scroll === "end") endHeight = window.innerHeight;
    }
    // Both wait for the privacy choices, which the conversation does not.
    rajanShowsSeen(chatId.split("_").find(id => id !== current.uid)).then(on => { showsSeen = on; paintSeen(); });
    rajanPrivacyOn().then(on => { ownMenus = on; if (on && docs.size) render("stay"); });
    oldestButton.onclick = async () => {
        if (!valid() || !more || loading || !oldest) return;
        loading = true; updateButton();
        try {
            // Without a connection the library would answer that there are no older ones.
            const page = await query.endBefore(oldest).limitToLast(pageSize).get({source: "server"});
            if (!valid()) return;
            for (const doc of page.docs) docs.set(doc.id, doc);
            oldest = page.docs[0] || oldest;
            firstPage = false;
            more = page.docs.length === pageSize;
            render("older");
        } catch (error) {
            if (valid()) alert(rajanLoadError("Older messages", error));
        } finally { loading = false; if (valid()) updateButton(); }
    };
    const parentUnsub = chatRef.onSnapshot(snapshot => {
        if (!valid()) return;
        // A chat is deleted only when both members have deleted their accounts. It also looks missing without a
        // connection, and for a moment when the read receipt is saved before the chat itself has arrived.
        // The chat follows then, so nothing is cleared.
        if (!snapshot.exists) return;
        if (!snapshot.data().members?.includes(current.uid)) {
            active = false;
            area.replaceChildren();
            return;
        }
        // A receipt that is still saving counts as read, or it would be sent twice.
        chatData = snapshot.data({serverTimestamps: 'estimate'});
        paintSeen(); markRead();
    }, error => { if (valid()) { active = false; chatData = null; area.replaceChildren(element("p", "Chat access nahi mila.")); } });
    // The messages this device saw last are readable at once.
    const saved = "messages-" + chatId;
    savedRajanList(saved).then(known => {
        if (!valid() || !known.length || docs.size) return;
        latest = known;
        newestId = known.at(-1).id;
        render("end");
    });
    const messagesUnsub = query.limitToLast(pageSize).onSnapshot({includeMetadataChanges: true}, snapshot => {
        if (!valid()) return;
        keepRajanList(saved, snapshot);
        // Only the server's first full answer matters here beyond the messages themselves.
        if (!snapshot.docChanges().length && !(firstPage && !snapshot.metadata.fromCache)) return;
        // Until the server has answered in full, messages can still be missing.
        const partial = !!snapshot.metadata?.fromCache;
        if (partial && !snapshot.docs.length && !docs.size) return;
        // The server's answer replaces the saved messages.
        if (firstPage && !partial) docs.clear();
        latest = snapshot.docs;
        // The list holds the newest messages. One that left it is either older than all of them, or was deleted.
        const from = latest.length === pageSize ? rajanTimeValue(latest[0].data().createdAt) : 0;
        for (const {type, doc} of snapshot.docChanges())
            if (type === "removed" && !latest.some(({id}) => id === doc.id) && rajanTimeValue(doc.data().createdAt) >= from) docs.delete(doc.id);
        const newest = latest.at(-1);
        // A member who scrolled up to read keeps their place, unless they just sent a message. The screen is
        // shorter while the keyboard is open, so its height at the last jump to the end counts as well.
        const left = document.body.scrollHeight - (window.scrollY || 0);
        const follow = newestId === null || left <= Math.max(endHeight, window.innerHeight) + 150
            || (newest && newest.id !== newestId && newest.data().senderId === current.uid);
        newestId = newest?.id;
        if (firstPage) {
            oldest = latest[0] || null;
            more = latest.length === pageSize;
            firstPage = partial;
        }
        render(follow ? "end" : "stay");
        markRead();
    }, error => {
        if (valid()) area.textContent = "Message load error: " + error.message;
    });
    // A message that arrives while the app is in the background is read when the member comes back.
    document.addEventListener("visibilitychange", markRead);
    rajanMessagesUnsub = () => {
        active = false;
        document.removeEventListener("visibilitychange", markRead);
        parentUnsub();
        messagesUnsub();
    };
}

async function deliverRajanMessage(chatRef, text) {
    const uid = rajanSocialUser().uid;
    const batch = db.batch();
    batch.set(chatRef.collection("messages").doc(), {
        senderId: uid,
        text: text,
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
    });
    batch.update(chatRef, {
        lastMessage: text,
        lastSenderId: uid,
        lastMessageAt: firebase.firestore.FieldValue.serverTimestamp(),
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    });
    try { await batch.commit(); }
    catch (error) {
        if (error.code === "permission-denied" && !await rajanMayWrite((await chatRef.get()).data()))
            throw new Error("This account does not take messages from you.");
        throw error;
    }
}

async function sendChatMessage(chatId) {
    const input = document.getElementById("chatText");
    const current = auth.currentUser;

    if (!input || !current) {
        alert("Pehle login karein");
        return;
    }

    const messageText = input.value.trim();

    if (!messageText) return;
    if (messageText.length > 2000) {
        alert("Message 2000 characters se chhota rakhein.");
        return;
    }

    const sendButton = document.getElementById("sendChatBtn");
    if (sendButton?.disabled) return;
    if (sendButton) sendButton.disabled = true;

    try {
        // The message is on screen at once, so the box empties at once. The rules check the membership.
        const sending = deliverRajanMessage(db.collection("chats").doc(chatId), messageText);
        input.value = "";
        await sending;
    } catch (error) {
        input.value = [messageText, input.value].filter(Boolean).join(" ");
        console.error("Send message error:", error);
        alert("Message send error: " + error.message);
    } finally {
        if (sendButton) sendButton.disabled = false;
    }
}


// Phase 3. Public views resolve names from the username directory only.
function element(tag,text,cls) {
    const node=document.createElement(tag);
    if(text!=null) node.textContent=text;
    if(cls) node.className=cls;
    return node;
}
function panel(title) {
    const d=element('dialog',null,'rs-panel');
    const header=element('header');
    header.append(element('h2',title),rajanSocialButton('Close',()=>d.close()));
    d.append(header);
    d.onclose=()=>{d.querySelectorAll('video').forEach(v=>v.pause());d.remove()};
    document.body.append(d);
    d.showModal();
    return d;
}
async function peopleList(uid,field) {
    const inbound=field==='followingId';
    const d=panel(inbound?'Followers':'Following');
    const rows=element('div');
    const more=rajanSocialButton('Show more',load);
    d.append(rows,more);
    let cursor;
    const removable=inbound&&uid===auth.currentUser?.uid&&await rajanPrivacyOn();
    async function load(){
        let q=db.collection('follows').where(field,'==',uid).limit(15);
        if(cursor) q=q.startAfter(cursor);
        const snap=await q.get();
        const ids=snap.docs.map(x=>x.data()[inbound?'followerId':'followingId']);
        const names=await Promise.all(ids.map(handleFor));
        ids.forEach((id,i)=>{
            if(rajanBlocked(id)) return;
            const row=element('div',null,'rs-row');
            const person=rajanSocialButton('',()=>publicCard(id));
            person.className='person';
            person.append(rajanAvatar(names[i],id),rajanName(id,names[i]||'unknown','@'));
            row.append(person);
            addRajanFollow(row,id);
            if(removable) row.append(rajanSocialButton('Remove',async()=>{
                if(!confirm('Remove @'+(names[i]||'unknown')+' from your followers? They are not told, and can follow you again. To stop that, block them.')) return;
                await db.collection('follows').doc(id+'_'+uid).delete();
                row.remove();
            }));
            rows.append(row);
        });
        cursor=snap.docs.at(-1);more.hidden=snap.size<15;
        if(rows.children.length) return;
        // A page of blocked accounts shows nothing, so go on to the next one.
        if(more.hidden) rows.textContent=snap.metadata?.fromCache?RAJAN_NOT_LOADED:'No accounts yet.';
        else await load();
    }
    more.disabled=true;
    try{await load()}finally{more.disabled=false}
}
// Read existing activity on demand. No client may write notifications for another user.
async function activityInbox(){
    const d=panel('Notifications'),uid=auth.currentUser.uid;
    void addRajanInvites(d).catch(err=>console.warn('Invitations:',err));
    const status=element('p','Checking recent activity…');
    d.append(status);
    try{
        const events=[],words=rajanSettings().hiddenWords||[];
        const add=(actor,label,data)=>{
            // Comments with a hidden word are not shown under a post either.
            const text=(data.text||'').toLowerCase();
            if(actor!==uid&&!rajanBlocked(actor)&&rajanNotifies(label)&&!words.some(word=>text.includes(word))) events.push({actor,label,time:data.createdAt?.toMillis()||0});
        };
        // They come in no useful order, so only the whole list has the newest followers for sure.
        (await rajanAllFollows('followingId',uid)).forEach(f=>add(f.data().followerId,'followed you',f.data()));
        (await db.collection('collabs').where('ownerId','==',uid).where('status','==','accepted').limit(50).get().catch(()=>[]))
            .forEach(c=>add(c.data().partnerId,'accepted your collab',{createdAt:c.data().answeredAt}));
        await Promise.all(['posts','reels'].map(async kind=>{
            const feed=await rajanNewestAuthors(kind,20);
            for(const item of feed) if(item.time>rajanSettings().bells?.[item.userId]) add(item.userId,kind==='posts'?'shared a new photo':'shared a new short',{createdAt:{toMillis:()=>item.time}});
            const mine=feed.filter(item=>item.userId===uid).slice(0,5).map(item=>({id:item.id,ref:db.collection(kind).doc(item.id)}));
            await Promise.all(mine.map(async doc=>{
                const label=kind==='posts'?'photo':'short';
                const reposts=await db.collection('reposts').where('contentId','==',doc.id).limit(5).get().catch(()=>[]);
                reposts.forEach(r=>add(r.data().userId,'reposted your '+label,r.data()));
                await Promise.all(['likes','comments'].map(async action=>{
                    const records=await doc.ref.collection(action).orderBy('createdAt','desc').limit(5).get();
                    records.forEach(r=>action==='likes'?add(r.id,'liked your '+label,r.data()):add(r.data().userId,'commented on your '+label+' · '+r.data().text.slice(0,80),r.data()));
                }));
            }));
        }));
        if(!d.isConnected||auth.currentUser?.uid!==uid)return;
        const recent=events.sort((a,b)=>b.time-a.time).slice(0,20);
        status.textContent=recent.length?'Recent follows, activity on your latest posts, and new posts from members whose bell is on.':'No recent activity.';
        const names=new Map();
        for(const e of recent){
            if(!d.isConnected)return;
            if(!names.has(e.actor)) names.set(e.actor,await handleFor(e.actor)||'unknown');
            const item=rajanSocialButton('',()=>publicCard(e.actor));
            item.className='rs-event';
            item.append(rajanName(e.actor,names.get(e.actor),'@','span'),' '+e.label,element('small',new Date(e.time).toLocaleString()));
            d.append(item);
        }
    }catch(err){status.textContent=rajanLoadError('Notifications',err)}
}
const storyDay=86400000;
// The rules refuse a start more than 24 hours ago, which is what a slow phone clock asks for.
let rajanClockSpare=60000;
async function askRajanDay(query){
    for(const spare of [rajanClockSpare,3600000,storyDay/2]){
        if(spare<rajanClockSpare)continue;
        try{const found=await query(new Date(Date.now()-storyDay+spare));rajanClockSpare=spare;return found}
        catch(err){if(err.code!=='permission-denied'||spare===storyDay/2)throw err}
    }
}
// Adds a story for 24 hours. The document under the member's id is a copy of the newest one,
// so lists need one read per member. Returns false when the caption and music could not be kept.
async function saveStory(photo,reelId,{caption,music,audio,video,close,onProgress}={}){
    const user=rajanSocialUser(),username=await handleFor(user.uid,true);
    if(!username)throw Error('Set up a username first.');
    const createdAt=firebase.firestore.FieldValue.serverTimestamp();
    const plain={username,photo,reelId,createdAt};
    const story={...plain,...(caption&&{caption}),...(music&&{music})};
    const [ref,other]=(close?['closeStories','stories']:['stories','closeStories']).map(name=>db.collection(name).doc(user.uid));
    const item=ref.collection('items').doc();
    const music1=doc=>doc.collection('media').doc('music');
    const denied=err=>{if(err.code!=='permission-denied')throw err;return true};
    const batch=db.batch();
    let parts=[];
    if(video){
        const {blob,seconds}=video;
        try{parts=await uploadRajanStoryVideo(item,blob,onProgress)}
        catch(err){throw err.code==='permission-denied'?Error('Video stories need the latest Firebase rules. Your story was not shared.'):err}
        story.video={seconds,parts:parts.length,type:blob.type.split(';')[0]};
    }
    batch.set(ref,{...story,itemId:item.id});
    batch.set(item,story);
    if(audio)batch.set(music1(item),{audio,createdAt});
    batch.delete(music1(ref));
    try{await batch.commit();return true}
    catch(err){
        // Do not leave a video behind that no story uses.
        await Promise.all(parts.map(part=>part.delete().catch(()=>{})));
        if(video)throw err;
        denied(err);
    }
    // Rules from before v26 keep one story per account, so the new one replaces the old one.
    const single=db.batch();
    single.set(ref,story);
    if(audio)single.set(music1(ref),{audio,createdAt});else single.delete(music1(ref));
    single.delete(other);
    single.delete(music1(other));
    try{await single.commit();return true}catch(err){denied(err)}
    if(close)throw Error('Close Friends needs the latest Firebase rules. Your story was not shared.');
    // Still older rules accept only a plain story.
    await ref.set(plain);
    return !caption&&!music;
}
// One Firestore document holds at most 1 MiB, so a video is saved in parts.
async function uploadRajanStoryVideo(item,blob,onProgress){
    const size=900000,count=Math.ceil(blob.size/size);
    if(count>8)throw Error('This video is too large. Choose a shorter part.');
    const parts=[];
    try{
        for(let i=0;i<count;i++){
            onProgress?.(i/count);
            const bytes=new Uint8Array(await blob.slice(i*size,(i+1)*size).arrayBuffer());
            const part=item.collection('media').doc('video'+i);
            await part.set({data:firebase.firestore.Blob.fromUint8Array(bytes)});
            parts.push(part);
        }
        onProgress?.(1);
        return parts;
    }catch(err){await Promise.all(parts.map(part=>part.delete().catch(()=>{})));throw err}
}
async function renderRajanStories(){
    const list=document.getElementById('storiesList');
    if(!list)return;
    let painted;
    const paint=stories=>{
        if(!list.isConnected)return;
        const seen=rajanStorySeen();
        const key=stories.map(doc=>[doc.ref.path,rajanStoryKey(doc),seen.includes(doc.data().itemId)].join()).join('|');
        if(key===painted)return;
        painted=key;
        list.replaceChildren(list.querySelector('#addStoryButton'),...list.querySelectorAll('.live-item'));
        for(const doc of stories){
            const data=doc.data();
            const item=rajanStoryItem(doc);
            if(doc.id===auth.currentUser?.uid){
                // "Your story" opens the story, where its views are. The + beside it adds another one.
                // The style sheet shows this in place of the add circle until the story expires.
                item.append(element('small','Your story'));
                const add=rajanSocialButton('+',async()=>pickRajanStory());
                add.className='plus-badge';
                add.setAttribute('aria-label','Add story');
                const mine=element('div',null,'my-story');
                mine.append(item,add);
                list.querySelector('#addStoryButton').after(mine);
                continue;
            }
            item.append(rajanName(doc.id,data.username,'@','small'));
            list.append(markRajanContent(item,doc.id,data.caption));
        }
    };
    try{paint(await activeRajanStories(paint))}
    catch(err){list.replaceChildren(list.querySelector('#addStoryButton'),...list.querySelectorAll('.live-item'),element('small','Stories unavailable. Refresh to try again.'))}
}
// Phones may refuse sound until the next tap. The short then starts without it.
function playRajanShort(video){
    video.play().catch(error=>{
        if(error.name!=='NotAllowedError'||video.muted)return;
        video.muted=true;
        video.play().catch(()=>{});
    });
}
let cinemaObserver,cinemaActive;
// Shorts play by themselves unless Data saver is on in Social's own settings. The phone's data saver only stops
// loading ahead, and its "remove animations" (which battery savers also turn on) is about effects, not videos.
function startRajanShort(video){
    if(rajanSettings().dataSaver)return;
    if(video.getAttribute('src')&&!video.error){playRajanShort(video);return}
    // Nothing is loaded yet, or the link that was prepared ahead no longer works.
    const card=video.closest('article');
    if(card.loadVideo){card.loadVideo();return}
    const load=card.querySelector('.load-reel');
    if(load&&!load.disabled)load.click();
}
// Goes on with the short on screen after the app or the upload sheet was in front of it.
function resumeCinema(){
    const video=cinemaActive;
    if(!video?.isConnected||!video.paused||document.hidden||document.querySelector('#reelSheet[open]'))return;
    // On Home a story or a panel lies over the feed.
    if(video.closest('.feed-short')&&document.querySelector('dialog[open]'))return;
    if(!video.closest('article').stoppedByTap)startRajanShort(video);
}
function stopCinema(){
    cinemaObserver?.disconnect();cinemaObserver=null;
    cinemaActive?.pause();cinemaActive=null;
}
// Gets the next reel ready and closes the ones more than two away.
function tidyRajanVideos(video){
    const card=video.closest('.reel-card'),cards=card?.parentNode?[...card.parentNode.querySelectorAll('.reel-card')]:[];
    const at=cards.indexOf(card);
    cards.forEach((other,i)=>{if(Math.abs(i-at)>2)other.releaseVideo?.()});
    if(rajanSettings().dataSaver||navigator.connection?.saveData)return;
    const next=cards.slice(at+1).find(other=>!other.hidden);
    if(!next)return;
    // The one on screen comes first: the next one starts to load when it plays, or after a moment if it does not.
    let asked=false;
    const ready=()=>{
        if(asked||cinemaActive!==video)return;
        asked=true;
        next.prepareVideo?.();
        // Only the link of the one after that, so that quick swipes do not wait for it.
        cards.slice(cards.indexOf(next)+1).find(other=>!other.hidden)?.prepareLink?.();
    };
    if(!video.paused&&video.readyState>2)ready();
    else{video.addEventListener('playing',ready,{once:true});setTimeout(ready,700)}
}
function watchVideo(video){
    if(!window.IntersectionObserver)return;
    cinemaObserver??=new IntersectionObserver(entries=>{
        for(const e of entries){
            const v=e.target;
            if(!v.isConnected||e.intersectionRatio<0.6){
                v.pause();if(cinemaActive===v)cinemaActive=null;continue;
            }
            if(cinemaActive!==v)cinemaActive?.pause();
            cinemaActive=v;
            // It starts when the app is in front again.
            if(document.hidden){v.pause();continue}
            tidyRajanVideos(v);
            startRajanShort(v);
        }
    },{threshold:[0,.6]});
    cinemaObserver.observe(video);
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)cinemaActive?.pause();else resumeCinema()});
document.addEventListener('toggle',({target,newState})=>{
    if(target.tagName==='DIALOG'&&newState==='open'&&cinemaActive?.closest('.feed-short'))cinemaActive.pause();
},true);
document.addEventListener('close',()=>resumeCinema(),true);

// Every screen is black, so the Android system bars stay dark.
window.SocialAndroid?.setDarkBars(true);

function rajanNav(active) {
    const items = [
        ['Home', 'showHome()', 'home'],
        ['Shorts', 'showReels()', 'reels'],
        ['Chats', 'showMessages()', 'chats'],
        ['Search', 'showSearch()', 'search'],
        ['You', 'showProfile()']
    ];
    return '<nav class="bottom-nav" aria-label="Main">' + items.map(([name, action, icon]) =>
        '<button type="button" aria-label="' + (globalThis.rajanDiscover?.nav(name) || name) + '" ' +
        (name === active ? 'aria-current="page"' : 'onclick="' + action + '"') + '>' +
        (icon ? rajanIcon(icon) : rajanMyAvatar()) + '</button>'
    ).join('') + '</nav>';
}

function rajanCreate() {
    cinemaActive?.pause();
    if (!document.getElementById('reelSheet') && !document.getElementById('createSheet')) showHome();
    (document.getElementById('reelSheet') || document.getElementById('createSheet')).showModal();
    void offerRajanAssistant();
}

// ================= SHARED SCREEN PARTS =================

// Two speech bubbles that overlap: the Social logo. The same leaf shape is used for photos and cards.
const RAJAN_MARK = '<svg class="mark" aria-hidden="true" viewBox="0 0 64 56">' +
    '<path fill="#22d3ee" d="M2 46V23a21 21 0 1 1 21 21H4a2 2 0 0 1-2-2Z"/>' +
    '<path fill="#ffffff" d="M62 54V33a21 21 0 1 0-21 21h19a2 2 0 0 0 2-2Z"/>' +
    '<path fill="#0e7490" d="M41 12a21 21 0 0 0-18 31.900A21 21 0 0 0 41 12Z"/></svg>';

const RAJAN_ICONS = {
    chats: '<path d="M2.500 15.500V9a6 6 0 0 1 6-6h2a6 6 0 0 1 0 12.500Z"/><path d="M19 9.500a5.500 5.500 0 0 1 2.500 4.600V21H14a5.500 5.500 0 0 1-4.500-2.300"/>',
    gear: '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.800"/><circle cx="8" cy="17" r="2.800"/>',
    bell: '<path d="M12 2.500a6.500 6.500 0 0 0-6.500 6.500c0 4-2.500 5.500-2.500 8 0 .8.6 1.200 1.300 1.200h15.400c.7 0 1.300-.4 1.300-1.200 0-2.500-2.500-4-2.500-8A6.500 6.500 0 0 0 12 2.500ZM9 18.500a3 3 0 0 0 6 0"/>',
    home: '<path d="M3.500 11.500 10.700 4.600a1.900 1.900 0 0 1 2.600 0l7.200 6.900V18a3 3 0 0 1-3 3h-11a3 3 0 0 1-3-3Z"/><path d="M9 16.200c1.800 1.300 4.200 1.300 6 0"/>',
    reels: '<path d="M3 20.500V12a9 9 0 1 1 9 9H3.500a.5.5 0 0 1-.5-.5Z"/><path d="m10.200 8.500 5.300 3.500-5.300 3.500Z"/>',
    send: '<path d="M13.500 5.500 20.500 12l-7 6.500V14.500C8.500 14.500 5.500 16 3.500 19c0-6 3.500-9.500 10-9.500Z"/>',
    search: '<circle cx="10.8" cy="10.8" r="7.8"/><path d="m16.5 16.5 5 5"/>',
    plus: '<path d="M12 3v18M3 12h18"/>',
    like: '<path d="M12 20.8C5.800 16.200 2.600 12.900 2.600 8.900a5.100 5.100 0 0 1 9.400-2.700 5.100 5.100 0 0 1 9.400 2.700c0 4-3.200 7.300-9.400 11.900Z"/>',
    comment: '<path d="M3 20.500V12a9 9 0 1 1 9 9H3.500a.5.5 0 0 1-.5-.5Z"/><path d="M8.500 12h.01M12 12h.01M15.500 12h.01"/>',
    bookmark: '<path d="M6 3h12a2 2 0 0 1 2 2v14.500a1.500 1.500 0 0 1-2.400 1.200L12 16.500l-5.600 4.200A1.500 1.500 0 0 1 4 19.500V5a2 2 0 0 1 2-2Z"/>',
    close: '<path d="m5 5 14 14M19 5 5 19"/>',
    dots: '<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>',
    mention: '<circle cx="12" cy="12" r="3.8"/><path d="M15.8 8.2v5a2.6 2.6 0 0 0 5.2 0V12a9 9 0 1 0-3.5 7.1"/>',
    play: '<path d="M7 4.5v15a1 1 0 0 0 1.5.9l12-7.5a1 1 0 0 0 0-1.8l-12-7.5A1 1 0 0 0 7 4.5Z"/>',
    sound: '<path d="M4 9.5h3.5L12.5 5v14l-5-4.5H4ZM16 9a4.5 4.5 0 0 1 0 6M18.5 6a8.5 8.5 0 0 1 0 12"/>',
    muted: '<path d="M4 9.5h3.5L12.5 5v14l-5-4.5H4ZM16.5 9.5l5 5m0-5-5 5"/>',
    menu: '<path d="M3 5h18M3 12h18M3 19h18"/>',
    eye: '<path d="M1.8 12S5.5 5.5 12 5.5 22.2 12 22.2 12 18.5 18.5 12 18.5 1.8 12 1.8 12Z"/><circle cx="12" cy="12" r="3"/>',
    repost: '<path d="M5 14V9a3.5 3.5 0 0 1 3.5-3.5H17M14 2.5l3 3-3 3M19 10v5a3.5 3.5 0 0 1-3.5 3.5H7M10 21.5l-3-3 3-3"/>',
    more: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3.400"/>',
    text: '<path d="M2.5 19 8 5l5.5 14M4.5 14.5h7"/><circle cx="18" cy="15.5" r="3.5"/><path d="M21.5 12v7"/>',
    sticker: '<path d="M13.5 21H8a5 5 0 0 1-5-5V8a5 5 0 0 1 5-5h8a5 5 0 0 1 5 5v5.5Z"/><path d="M21 13.5h-3a4.5 4.5 0 0 0-4.5 4.5v3M8.5 8.5v1M15 8.5v1M7.5 13c1 1.600 2.400 2.300 4 2.200"/>',
    music: '<path d="M9 18V5.500l11-2.500v12.500M9 10l11-2.500"/><circle cx="6.300" cy="18" r="2.700"/><circle cx="17.300" cy="15.500" r="2.700"/>',
    brush: '<path d="M20.500 3.500c-4 1.500-8 5.500-10 9.500l2.500 2.500c4-2 6.500-7 7.500-12ZM10 13.500c-3 0-4 2-4 4 0 1.500-1 2.500-2.500 3 4 1.500 9 0 9-4.500M5 3v5M2.500 5.500h5"/>',
    effects: '<path d="M12.500 4H8a4.500 4.500 0 0 0-4.500 4.500V16A4.500 4.500 0 0 0 8 20.500h7.500A4.500 4.500 0 0 0 20 16v-4.500M18 2.500l1 2.800 2.800 1-2.800 1-1 2.800-1-2.800-2.800-1 2.800-1Z"/>',
    highlight: '<path d="M3 20.500V12a9 9 0 1 1 9 9H3.500a.5.5 0 0 1-.5-.5Z"/><path d="M12 8v8M8 12h8"/>',
    star: '<path d="m12 3 2.700 5.800 6.300.8-4.600 4.300 1.200 6.300L12 17.100l-5.600 3.100 1.200-6.300L3 9.600l6.300-.8Z"/>',
    next: '<path d="m9 5 7 7-7 7"/>',
    down: '<path d="m5 9 7 7 7-7"/>',
    back: '<path d="M21 12H4m7-8-8 8 8 8"/>',
    compose: '<path d="M12 3.5H8A4.5 4.5 0 0 0 3.5 8v8A4.5 4.5 0 0 0 8 20.5h8a4.5 4.5 0 0 0 4.5-4.5v-4"/><path d="m9 15 .7-3.5L18.5 2.7a1.7 1.7 0 0 1 2.8 2.8L12.5 14.3Z"/>',
    addPerson: '<circle cx="14.5" cy="7.5" r="3.7"/><path d="M8 20c0-3.5 2.8-5.5 6.5-5.5S21 16.5 21 20ZM5 7v7M1.5 10.5h7"/>',
    person: '<circle cx="12" cy="8" r="4"/><path d="M5 20.5c0-4 2.8-6 7-6s7 2 7 6"/>',
    trash: '<path d="M4 6.500h16M9 6.500V4.500a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6 6.500l.9 12.700a1.500 1.500 0 0 0 1.500 1.300h7.200a1.500 1.500 0 0 0 1.500-1.300L18 6.500M10 10.500v6M14 10.500v6"/>',
    camera: '<path d="M3 8.5a2 2 0 0 1 2-2h2.5L9.5 4h5l2 2.5H19a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><circle cx="12" cy="13" r="3.7"/>',
    link: '<path d="M9.5 14.5 14.5 9.5M10.5 6.5l2-2a5 5 0 0 1 7 7l-2 2M13.5 17.5l-2 2a5 5 0 0 1-7-7l2-2"/>',
    grid: '<rect x="3.500" y="3.500" width="7" height="9.500" rx="2"/><rect x="13.500" y="3.500" width="7" height="6" rx="2"/><rect x="3.500" y="16" width="7" height="4.500" rx="2"/><rect x="13.500" y="12.500" width="7" height="8" rx="2"/>',
    tagged: '<path d="M8.5 5 12 2l3.5 3H18a2.5 2.5 0 0 1 2.5 2.5v11A2.5 2.5 0 0 1 18 21H6a2.5 2.5 0 0 1-2.5-2.5v-11A2.5 2.5 0 0 1 6 5Z"/><circle cx="12" cy="11" r="2.8"/><path d="M7 20.5c.5-3 2.3-4 5-4s4.5 1 5 4"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>'
};
function rajanIcon(name, filled) {
    return '<svg class="icon' + (filled ? ' filled' : '') + '" aria-hidden="true" viewBox="0 0 24 24">' + RAJAN_ICONS[name] + '</svg>';
}

function rajanAgo(time) {
    const minutes = Math.max(0, Math.floor((Date.now() - time) / 60000));
    if (minutes < 1) return 'now';
    if (minutes < 60) return minutes + 'm';
    if (minutes < 1440) return Math.floor(minutes / 60) + 'h';
    if (minutes < 10080) return Math.floor(minutes / 1440) + 'd';
    return Math.floor(minutes / 10080) + 'w';
}

// The signed-in member's private profile, shared by every screen.
let rajanMe = null;
const rajanSavedWrites = new Map();
function toggleRajanSaved(user, key) {
    const uid = user.uid;
    const previous = rajanSavedWrites.get(uid) || Promise.resolve();
    const pending = previous.catch(() => {}).then(async () => {
        if (auth.currentUser?.uid !== uid) throw Error("Login changed.");
        const ref = db.collection('users').doc(uid);
        const next = await db.runTransaction(async tx => {
            const snapshot = await tx.get(ref);
            const stored = snapshot.data()?.saved;
            const saved = Array.isArray(stored) ? stored : [];
            const changed = saved.includes(key) ? saved.filter(item => item !== key) : [...saved, key].slice(-200);
            tx.set(ref, {saved: changed}, {merge: true});
            return changed;
        });
        if (rajanMe?.uid === uid && auth.currentUser?.uid === uid) rajanMe.data.saved = next;
        return next;
    });
    rajanSavedWrites.set(uid, pending);
    return pending.finally(() => {
        if (rajanSavedWrites.get(uid) === pending) rajanSavedWrites.delete(uid);
    });
}
// Puts a profile that was just read in place of the copy from the last visit.
function refreshRajanMe(uid, data) {
    rajanMe = {uid, data, ready: Promise.resolve()};
    void loadRajanMe();
}
async function loadRajanMe(fresh) {
    const uid = auth.currentUser?.uid;
    if (!uid) return {};
    if (fresh || rajanMe?.uid !== uid || rajanMe.failed) {
        const known = rajanMe?.uid === uid ? rajanMe : null;
        const entry = {uid, data: known?.data || {}, saved: known?.saved};
        entry.ready = db.collection('users').doc(uid).get().then(doc => {
            // While a change to it is being saved, the profile can look missing for a moment.
            entry.data = doc.data() || entry.data;
            entry.saved = false;
        }).catch(error => {
            console.error('Profile load error:', error);
            // What is known stays, or a moment without a connection would empty the profile and undo every choice.
            entry.failed = true;
        });
        rajanMe = entry;
    }
    const entry = rajanMe;
    await entry.ready;
    if (auth.currentUser?.uid !== uid) return {};
    // Many cards ask for this at once; the screen only needs it once for each load.
    if (!entry.painted) {
        entry.painted = true;
        paintRajanMe();
        applyRajanSettings();
        // The copy from the last visit may be out of date.
        if (!entry.saved && !entry.failed) {
            shareRajanAvatar(uid, entry.data);
            keepRajanName(uid, entry.data.username || '');
            // A new name or photo also shows in the list of accounts.
            if (rajanAccounts().some(item => item.uid === uid)) keepRajanAccount(uid, entry.data);
        }
    }
    return entry.data;
}
function rajanMyAvatar() {
    return '<span class="avatar' + (rajanIsPremium() ? ' gold-avatar' : '') + '" data-my-avatar>' + rajanMyAvatarContent() + '</span>';
}
function rajanMyAvatarContent() {
    const photo = rajanMe?.uid === auth.currentUser?.uid ? rajanMe?.data.photoData : '';
    if (RAJAN_PHOTO.test(photo || '')) return '<img alt="" src="' + photo + '">';
    const name = localStorage.getItem('rajan_username') || localStorage.getItem('rajan_user') || 'U';
    return rajanEscapeProfileText([...name][0].toUpperCase());
}
function paintRajanMe() {
    document.querySelectorAll('[data-my-avatar]').forEach(node => { node.innerHTML = rajanMyAvatarContent(); });
}
// Private profiles cannot be read by others, so a small copy of the photo lives in avatars/.
async function rajanSmallPhoto(photoData) {
    const image = await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('Photo could not be opened.'));
        img.src = photoData;
    });
    const scale = Math.min(1, 240 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.75);
}
// Once per visit, copy a photo that was saved before avatars/ existed or by an older app.
let rajanAvatarChecked = null;
async function shareRajanAvatar(uid, data) {
    if (rajanAvatarChecked === uid || !RAJAN_PHOTO.test(data.photoData || '')) return;
    rajanAvatarChecked = uid;
    try {
        const ref = db.collection('avatars').doc(uid);
        const shared = await ref.get();
        if (shared.exists && rajanTimeValue(shared.data().updatedAt) >= rajanTimeValue(data.updatedAt)) return;
        const photo = await rajanSmallPhoto(data.photoData);
        if (auth.currentUser?.uid !== uid) return;
        await ref.set({photo, updatedAt: firebase.firestore.FieldValue.serverTimestamp()});
    } catch (error) { console.warn('Profile photo copy:', error); }
}
const RAJAN_PHOTO = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;
const rajanAvatars = new Map();
function rajanAvatarPhoto(uid) {
    if (!rajanAvatars.has(uid)) {
        rajanAvatars.set(uid, db.collection('avatars').doc(uid).get().then(doc => {
            const photo = doc.data()?.photo;
            const found = RAJAN_PHOTO.test(photo || '') ? photo : '';
            if (found !== (rajanKnown.avatars[uid] || '')) {
                delete rajanKnown.avatars[uid];
                if (found) rajanKnown.avatars[uid] = found;
                keepRajanKnown();
            }
            return found;
        }).catch(error => {
            if (error.code !== 'permission-denied') rajanAvatars.delete(uid);
            return rajanKnown.avatars[uid] || '';
        }));
    }
    return rajanAvatars.get(uid);
}
// Members without a shared photo get a coloured initial.
function rajanAvatar(name, uid) {
    const node = element('span', [...(name || 'U')][0].toUpperCase(), 'avatar');
    if (uid) { node.dataset.avatarOf = uid; goldRajanAvatar(node, uid); }
    if (uid && uid === auth.currentUser?.uid) {
        node.dataset.myAvatar = '';
        node.innerHTML = rajanMyAvatarContent();
    } else {
        const pick = [...(name || '')].reduce((sum, ch) => (sum * 31 + ch.codePointAt(0)) % 360, 7);
        node.style.background = ['#0e7490', '#b23c12', '#2f6b3a', '#8a5a00', '#3b4f8f', '#8c2f4b'][pick % 6];
        node.style.color = 'white';
        const show = photo => {
            if (!photo) return node.replaceChildren([...(name || 'U')][0].toUpperCase());
            const image = element('img');
            image.alt = '';
            image.src = photo;
            node.replaceChildren(image);
        };
        // The photo from last time is there at once. A new one replaces it.
        const known = uid && rajanKnown.avatars[uid] || '';
        if (known) show(known);
        if (uid) rajanAvatarPhoto(uid).then(photo => { if (photo !== known) show(photo); });
    }
    node.setAttribute('aria-hidden', 'true');
    return node;
}

let rajanViewObserver;
const rajanViewCallbacks = new WeakMap();
function onFirstView(node, callback) {
    if (!window.IntersectionObserver) { callback(); return; }
    rajanViewObserver ??= new IntersectionObserver(entries => entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        rajanViewObserver.unobserve(entry.target);
        rajanViewCallbacks.get(entry.target)?.();
    }));
    rajanViewCallbacks.set(node, callback);
    rajanViewObserver.observe(node);
}

const rajanFollowing = new Map();

// Header laid over the top of a photo or reel.
function rajanCardHead(kind, doc, subtitle, remove) {
    const data = doc.data();
    const saved = data.username || data.displayName;
    const name = rajanShownName(data.userId, saved);
    const head = element('header', null, 'card-head');
    const short = kind === 'reels';
    const person = rajanSocialButton('', () => short ? openRajanAuthors(doc.id, data.userId, saved) : publicCard(data.userId));
    person.className = 'person';
    const text = element('span', null, 'person-text');
    const who = rajanName(data.userId, saved);
    if (short) {
        const both = element('span', null, 'both-names');
        both.append(who, rajanCollabName(doc.id));
        text.append(both);
    } else text.append(who);
    text.append(element('small', subtitle), rajanPromoLabel(kind, doc.id), rajanBoostLabel(kind, doc.id));
    person.append(rajanAvatar(name, data.userId), text);
    head.append(person);
    addRajanFollow(head, data.userId, true);
    const more = rajanSocialButton('', () => {
        const menu = panel(name);
        const options = element('div', null, 'menu-list');
        const option = (label, action) => options.append(rajanSocialButton(label, () => { menu.close(); return action(); }));
        option('View profile', () => publicCard(data.userId));
        const collab = short && rajanCollabOption(doc.id, data.userId);
        if (collab) option(...collab);
        if (data.userId !== auth.currentUser?.uid) {
            option('Not interested', () => refuseRajanPost(kind, doc));
            option(rajanIsMuted(data.userId) ? 'Unmute' : 'Mute', () => toggleRajanMute(data.userId, name));
            addRajanSafetyOptions(option, kind + '/' + doc.id, data.userId, name);
        } else {
            if (rajanPromos.on) option('Promote', () => promoteRajanPanel(kind, doc.id));
            if (kind === 'posts' && rajanIsPlus()) option(rajanPinned(data.userId, doc.id) ? 'Unpin from profile' : 'Pin to profile', () => toggleRajanPin(doc.id));
            option(kind === 'posts' ? 'Delete post' : 'Delete short', () => remove(doc.id, more));
            options.lastChild.classList.add('danger');
        }
        menu.append(options);
    });
    more.innerHTML = rajanIcon('more');
    more.className = 'more';
    more.setAttribute('aria-label', 'More options');
    head.append(more);
    return head;
}

// Wikimedia makes a picture of each of its videos, so a Short linked from there needs no download to show one.
// Its servers make pictures only in fixed widths, such as 330 and 500.
function rajanShortPicture(data, width) {
    if (data.storagePath != null || typeof data.videoUrl !== "string") return null;
    const [, folder, name] = /^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/(?:transcoded\/)?([0-9a-f]\/[0-9a-f]{2})\/([^/?#]+\.(?:webm|ogv|mp4))(?:[/?#]|$)/i.exec(data.videoUrl) || [];
    return name ? "https://upload.wikimedia.org/wikipedia/commons/thumb/" + folder + "/" + name + "/" + width + "px--" + name + ".jpg" : null;
}

// Returns null for content that is not safe to display.
function rajanMediaTile(kind, doc) {
    const data = doc.data();
    if (rajanBlocked(data.userId)) return null;
    const photo = kind === 'posts';
    if (photo) {
        if (typeof data.mediaData !== "string" ||
            !data.mediaData.startsWith("data:image/jpeg;base64,") ||
            data.mediaData.length > 710 * 1024) return null;
    } else if (data.storagePath != null) {
        if (!validRajanStoragePath(data.storagePath, data.userId)) return null;
    } else {
        try {
            const link = new URL(data.videoUrl);
            if (link.protocol !== "https:" || link.username || link.password) return null;
        } catch { return null; }
    }
    const tile = rajanSocialButton("", () => openProfileMedia(kind, doc));
    tile.className = "profile-grid-item";
    tile.classList.toggle("pinned", photo && rajanPinned(data.userId, doc.id));
    if (photo) {
        const image = element("img");
        image.loading = "lazy";
        image.decoding = "async";
        image.alt = data.caption || "Photo";
        image.src = data.mediaData;
        tile.append(image);
    } else {
        const badge = element('span', null, 'reel-badge');
        badge.innerHTML = rajanIcon('reels');
        tile.classList.add('reel-tile');
        const picture = rajanShortPicture(data, 330);
        if (picture) {
            const image = element("img");
            image.loading = "lazy";
            image.decoding = "async";
            image.alt = "";
            image.onerror = () => image.remove();
            image.src = picture;
            tile.append(image);
        }
        // A tile has room for a title only. The Short itself shows the whole caption.
        tile.append(badge, element("small", String(data.caption || "").trim().split("\n")[0] || "Play short"));
    }
    const views = element('span', null, 'views');
    views.hidden = true;
    tile.append(views);
    onFirstView(tile, () => paintRajanViews(views, kind, doc.id));
    return tile;
}

function filterRajanChats() {
    const q = document.getElementById('chatSearch')?.value.trim().toLowerCase().replace(/^@/, '') || '';
    document.querySelectorAll('.chat-row').forEach(row => { row.hidden = !row.querySelector('.chat-text > span').textContent.toLowerCase().includes(q); });
}

// ================= VIEWS AND REPOSTS =================
// These need the newest Firestore rules, so each stays hidden while its reads are refused.

let rajanShortNumber;
const rajanViewed = new Set();
// Adds one view per member, never for the owner, and returns the total. Pass no owner to only read it.
async function rajanViewCount(kind, contentId, ownerId) {
    const ref = db.collection(kind).doc(contentId);
    const total = ref.collection('stats').doc('views');
    const uid = auth.currentUser?.uid;
    const key = uid + '/' + kind + '/' + contentId;
    if (ownerId && uid && ownerId !== uid && !rajanViewed.has(key)) {
        rajanViewed.add(key);
        try {
            const mine = ref.collection('views').doc(uid);
            await db.runTransaction(async tx => {
                if ((await tx.get(mine)).exists) return;
                tx.set(mine, {createdAt: firebase.firestore.FieldValue.serverTimestamp()});
                tx.set(total, {count: firebase.firestore.FieldValue.increment(1)}, {merge: true});
            });
        } catch (error) {
            if (error.code !== 'permission-denied') rajanViewed.delete(key);
        }
    }
    return (await total.get()).data()?.count || 0;
}

async function paintRajanViews(node, kind, contentId, ownerId) {
    try {
        const count = await rajanViewCount(kind, contentId, ownerId);
        node.innerHTML = rajanIcon('eye');
        // Building the formatter is slow on phones, and small numbers do not need it.
        node.append(count < 1000 ? String(count) : (rajanShortNumber ??= new Intl.NumberFormat('en', {notation: 'compact', maximumFractionDigits: 1})).format(count));
        node.setAttribute('role', 'img');
        node.setAttribute('aria-label', count + (count === 1 ? ' view' : ' views'));
        node.hidden = false;
    } catch { /* The count stays hidden. */ }
}

// ================= CREATOR EARNINGS =================
// On the member's own profile only. It adds up the views of their Shorts, which count every member once
// per Short. Ads are never part of it: Google closes ad accounts that pay people for ad views.
// The page only shows the total. Nothing is paid or requested here.

const RAJAN_EARNING_VIEWS = 1000;
let rajanEarnings = null;

async function rajanShortsViews(uid) {
    const ids = (await rajanOwnItems('reels', uid)).map(({id}) => id);
    const root = 'projects/' + firebaseConfig.projectId + '/databases/(default)/documents/reels/';
    let total = 0;
    for (let at = 0; at < ids.length; at += 100) {
        const answer = await askRajanServer('', 'batchGet', {documents: ids.slice(at, at + 100).map(id => root + id + '/stats/views')});
        for (const {found} of answer) total += Number(found?.fields?.count?.integerValue) || 0;
    }
    return total;
}

function paintRajanEarnings(box, views, message) {
    const known = Number.isFinite(views);
    const eligible = known && views >= RAJAN_EARNING_VIEWS;
    const refresh = rajanSocialButton('Refresh', () => renderRajanEarnings(true));
    const head = element('header');
    head.append(element('h2', 'Creator Earnings'), refresh);
    const total = element('p', null, 'earning-total');
    total.append(element('strong', known ? views.toLocaleString('en-IN') : '—'), ' / ' + RAJAN_EARNING_VIEWS.toLocaleString('en-IN') + ' Shorts views');
    const bar = element('progress');
    bar.max = RAJAN_EARNING_VIEWS;
    bar.value = known ? Math.min(views, RAJAN_EARNING_VIEWS) : 0;
    bar.setAttribute('aria-label', 'Shorts views');
    const left = RAJAN_EARNING_VIEWS - views;
    const status = element('p', message || (eligible ? 'Eligible' : left.toLocaleString('en-IN') + (left === 1 ? ' more view' : ' more views') + ' to become eligible'),
        'earning-status' + (eligible && !message ? ' eligible' : ''));
    status.setAttribute('role', 'status');
    const how = element('details');
    how.append(element('summary', 'How it works'),
        element('p', 'Each member counts once per Short. Your own views do not count, and deleting a Short removes its views.'),
        element('p', 'Ads never count. Do not ask anyone to watch or tap ads. Fake views or Shorts that are not yours can end your eligibility.'));
    box.replaceChildren(head, total, bar, status,
        element('p', 'Payments have not started yet. Eligible does not mean a payment is guaranteed: the owner of Social reviews every creator first.', 'muted'), how);
}

// Each Short costs a read, so the total is asked for again only after ten minutes or by the button.
async function renderRajanEarnings(again) {
    const box = document.getElementById('creatorEarnings');
    const uid = auth.currentUser?.uid;
    if (!box || !uid) return;
    const here = () => box.isConnected && auth.currentUser?.uid === uid;
    let known = rajanEarnings?.uid === uid ? rajanEarnings : null;
    if (!known) {
        paintRajanEarnings(box, NaN, 'Counting views…');
        known = await readRajanCopy(uid, 'earnings');
        if (!here()) return;
    }
    if (known) paintRajanEarnings(box, known.views, again ? 'Counting views…' : '');
    if (known && !again && Date.now() - known.at < 600000) return;
    box.querySelector('header button').disabled = true;
    try {
        const views = await rajanShortsViews(uid);
        if (auth.currentUser?.uid !== uid) return;
        rajanEarnings = {uid, views, at: Date.now()};
        keepRajanCopy('earnings', () => ({views, at: rajanEarnings.at}));
        if (here()) paintRajanEarnings(box, views);
    } catch (error) {
        console.warn('Earnings:', error);
        if (here()) paintRajanEarnings(box, known ? known.views : NaN, 'Could not count the views. Tap Refresh.');
    }
}

function rajanRepostButton(kind, contentId, section, data) {
    const reposts = db.collection('reposts');
    const paint = (reposted, size) => {
        button.innerHTML = rajanIcon('repost');
        if (size) button.append(element('span', rajanCountLabel(size)));
        button.classList.toggle('reposted', reposted);
        button.setAttribute('aria-label', reposted ? 'Remove repost' : 'Repost');
    };
    const load = async () => {
        const user = rajanSocialUser();
        const [mine, total] = await Promise.all([
            reposts.doc(user.uid + '_' + kind + '_' + contentId).get(),
            rajanCount('', 'reposts', [['contentId', contentId], ['kind', kind]])
        ]);
        if (!section.isConnected || auth.currentUser?.uid !== user.uid) return;
        paint(mine.exists, total);
        button.hidden = false;
    };
    const button = rajanSocialButton('', async () => {
        const user = rajanSocialUser();
        const ref = reposts.doc(user.uid + '_' + kind + '_' + contentId);
        const username = (await loadRajanMe()).username || 'User';
        const reposted = await db.runTransaction(async tx => {
            const before = (await tx.get(ref)).exists;
            if (before) tx.delete(ref);
            else tx.set(ref, {userId: user.uid, username, kind, contentId, createdAt: firebase.firestore.FieldValue.serverTimestamp()});
            return !before;
        });
        if (reposted) didRajanDaily('repost');
        learnRajanTaste(data, reposted ? 3 : -3);
        await load();
    });
    button.hidden = true;
    paint(false);
    return {button, refresh: () => load().catch(() => {})};
}

// Marks feed cards that other members reposted and adds older reposted items by repost time.
// The returned function repeats this after the live feed redraws.
async function rajanRepostGroups(kind) {
    const uid = auth.currentUser?.uid;
    const snap = await db.collection('reposts').orderBy('createdAt', 'desc').limit(20).get();
    await rajanSafety.ready;
    const found = new Map();
    snap.forEach(entry => {
        const data = entry.data();
        if (data.kind !== kind || data.userId === uid || rajanBlocked(data.userId)) return;
        const group = found.get(data.contentId) || {id: data.contentId, members: [], time: rajanTimeValue(data.createdAt)};
        group.members.push([data.userId, data.username]);
        found.set(data.contentId, group);
    });
    return Promise.all([...found.values()].map(async ({members, ...group}) =>
        ({...group, names: await Promise.all(members.map(([id, name]) => handleFor(id).catch(() => '').then(now => now || name)))})));
}
function labelRajanRepost(card, names) {
    if (card.querySelector('.repost-label')) return;
    const label = element('p', null, 'repost-label');
    label.innerHTML = rajanIcon('repost');
    label.append(names[0] + (names.length > 1 ? ' and ' + (names.length - 1) + ' more' : '') + ' reposted');
    const info = card.querySelector('.reel-info');
    if (info) info.prepend(label);
    else card.querySelector('.social-actions').after(label);
}
function loadRajanReposts(kind, feed, buildCard) {
    let groups = [];
    const show = target => {
        for (const {doc, names, time} of groups) {
            if (rajanGoneShorts.has(doc.id)) continue;
            const cards = [...target.children];
            let card = cards.find(node => node.dataset.id === doc.id);
            if (!card) {
                card = buildCard(doc);
                if (!card) continue;
                card.dataset.time = time;
                target.insertBefore(card, cards.find(node => Number(node.dataset.time) < time) || null);
            }
            labelRajanRepost(card, names);
        }
    };
    (async () => {
        const loaded = await Promise.all((await rajanRepostGroups(kind)).map(async group =>
            ({...group, doc: await rajanContentDoc(kind, group.id)})));
        groups = loaded.filter(group => group.doc.exists);
        // Until the feed has drawn its first cards it calls show() itself.
        if (feed.isConnected && feed.querySelector('article') && (kind !== 'reels' || rajanReelsTab === 'all')) show(feed);
    })().catch(error => console.warn('Reposts:', error));
    return show;
}

async function rajanRepostTiles(docs) {
    const tiles = await Promise.all(docs.map(async entry => {
        const {kind, contentId} = entry.data();
        const doc = await rajanContentDoc(kind, contentId);
        return doc.exists && rajanMediaTile(kind, doc);
    }));
    return tiles.filter(Boolean);
}

async function savedPanel() {
    const view = panel('Saved');
    const grid = element('div', null, 'profile-grid');
    view.append(grid);
    grid.append(element('p', 'Loading...', 'empty'));
    const keys = ((await loadRajanMe(true)).saved || []).slice().reverse();
    const page = 24;
    let shown = 0;
    const more = rajanSocialButton('Show more', load);
    async function load() {
        const docs = await Promise.all(keys.slice(shown, shown + page).map(async key => {
            const [kind, id] = key.split('/');
            const doc = await rajanContentDoc(kind, id);
            return doc.exists && rajanMediaTile(kind, doc);
        }));
        if (!shown) grid.replaceChildren();
        shown += page;
        grid.append(...docs.filter(Boolean));
        more.hidden = shown >= keys.length;
        if (!grid.children.length && more.hidden) grid.append(element('p', 'Nothing saved yet.', 'empty'));
    }
    more.hidden = true;
    view.append(more);
    try { await load(); }
    catch (error) { grid.replaceChildren(element('p', 'Could not load saved items. ' + error.message, 'empty')); }
}

function rajanWebsite(value) {
    try {
        const url = new URL(value);
        return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
    } catch { return ''; }
}

function rajanProfileMenu() {
    const menu = panel('Menu');
    menu.append(rajanAccountList());
    const options = element('div', null, 'menu-list');
    const option = (label, action) => options.append(rajanSocialButton(label, () => { menu.close(); return action(); }));
    option('Edit profile', () => openRajanProfileEditor('rajanEditDisplayName'));
    option('View public profile', () => publicCard(auth.currentUser.uid));
    option('Saved', savedPanel);
    option('Log out', logoutRajan);
    options.lastChild.classList.add('danger');
    menu.append(options);
}

function renderRajanProfileSteps(data, following) {
    const box = document.getElementById('profileSteps');
    if (!box) return;
    const steps = rajanProfileSteps(data, following);
    renderRajanSmartCard(steps);
    const done = steps.filter(step => step[3]).length;
    box.hidden = done === steps.length;
    if (box.hidden) return;
    const progress = element('p', null, 'muted');
    progress.append(element('strong', done + ' of ' + steps.length), ' Complete');
    const row = element('div', null, 'step-row');
    for (const [title, text, icon, complete, again, action] of steps) {
        const card = element('article', null, 'step');
        const mark = element('span', null, 'step-icon');
        mark.innerHTML = rajanIcon(icon) + (complete ? '<i>' + rajanIcon('check') + '</i>' : '');
        const button = rajanSocialButton(complete ? again : title, action);
        if (!complete) button.className = 'primary';
        card.append(mark, element('h3', title), element('p', text), button);
        row.append(card);
    }
    box.replaceChildren(element('h2', 'Complete your profile'), progress, row);
}

function pickRajanStory() {
    const input = element('input');
    input.type = 'file';
    input.accept = 'image/*,video/*';
    input.hidden = true;
    input.onchange = async () => {
        input.remove();
        if (!input.files[0]) return;
        try { await openRajanStoryEditor(input.files[0]); }
        catch (error) { alert('Story failed: ' + error.message); }
    };
    document.body.append(input);
    input.click();
}

// The public stories from the last look, with their pictures.
let rajanStoryCache = null;
const rajanStoryKey = doc => doc.id + '@' + rajanTimeValue(doc.data().createdAt) + '@' + (doc.data().itemId || '');

// The lists stop at the newest 20 stories and 50 notes. The member's own one is always among them.
async function withOwnRajanDoc(name, docs, limit) {
    const uid = auth.currentUser?.uid;
    if (docs.length < limit || docs.some(doc => doc.id === uid)) return docs;
    // The rules refuse one that has expired or never existed.
    const own = await db.collection(name).doc(uid).get({source: 'server'}).catch(() => null);
    return own?.exists ? [...docs, own] : docs;
}

async function publicRajanStories() {
    const uid = auth.currentUser?.uid;
    const since = new Date(Date.now() - storyDay + rajanClockSpare);
    if (rajanStoryCache?.uid === uid) {
        // Ask only for ids and times first. The pictures are fetched again when something changed.
        const list = await rajanStoryKeys(since).catch(error => { console.warn('Story list:', error); return null; });
        if (list && list.join() === rajanStoryCache.docs.map(rajanStoryKey).join()) return rajanStoryCache.docs;
    }
    // On a slow connection the first photos go before the story pictures.
    await rajanFeed?.first;
    const docs = await askRajanDay(start => rajanDocs('stories', {where: ['createdAt', '>', start], order: 'createdAt', limit: 20}))
        .catch(async error => {
            const kept = error.code === 'unavailable' ? await keptRajanDocs('stories', 20, Date.now() - storyDay) : [];
            if (kept.length) return kept;
            throw error;
        });
    rajanStoryCache = {uid, docs, close: rajanStoryCache?.uid === uid ? rajanStoryCache.close : []};
    return docs;
}

// early gets the stories known so far, before the slower Close Friends lookup has finished.
async function activeRajanStories(early) {
    const uid = auth.currentUser?.uid;
    const kept = rajanStoryCache?.uid === uid ? rajanStoryCache : null;
    if (kept) early?.(mergeRajanStories(kept.docs, kept.close));
    // After opening the app: the circles this phone saw last.
    else if (early) void keptRajanDocs('stories', 20, Date.now() - storyDay).then(docs => {
        if (docs.length && auth.currentUser?.uid === uid && rajanStoryCache?.uid !== uid) early(mergeRajanStories(docs, []));
    });
    const closeStories = closeRajanStories().catch(error => { console.warn('Close Friends:', error); return []; });
    const docs = await withOwnRajanDoc('stories', await publicRajanStories(), 20);
    const cache = rajanStoryCache;
    early?.(mergeRajanStories(docs, cache.close));
    // A slow Close Friends lookup must not hold back the public stories. Its stories are added when they arrive.
    const late = closeStories.then(close => {
        cache.close = close;
        early?.(mergeRajanStories(docs, close));
        return close;
    });
    const close = await Promise.race([
        late,
        new Promise(resolve => setTimeout(() => resolve(cache.close), 3000))
    ]);
    return mergeRajanStories(docs, close);
}

function mergeRajanStories(docs, close) {
    const time = doc => doc.data().createdAt.toMillis();
    // One circle per member, with their newest story.
    const members = new Set();
    return [...docs, ...close].filter(doc => time(doc) + storyDay > Date.now()).sort((a, b) => time(b) - time(a))
        .filter(doc => !members.has(doc.id) && members.add(doc.id));
}

// Close Friends stories by this member and by everyone who has them on their list.
async function closeRajanStories() {
    const uid = rajanSocialUser().uid;
    const lists = await db.collection('closeFriends').where('friendId', '==', uid).limit(100).get({source: 'server'});
    const found = await Promise.all([uid, ...lists.docs.map(doc => doc.data().ownerId)].map(id =>
        // The rules refuse a story that has expired or never existed.
        db.collection('closeStories').doc(id).get({source: 'server'}).catch(() => null)));
    return found.filter(doc => doc?.exists && doc.data().createdAt.toMillis() + storyDay > Date.now());
}

// Story circle that disappears when the story expires. The caller adds the label.
function rajanStoryItem(doc) {
    const data = doc.data();
    const item = rajanSocialButton('', () => viewRajanStory(doc.ref));
    item.className = 'story';
    item.dataset.story = doc.id;
    item.classList.toggle('close-friends', doc.ref.parent.id === 'closeStories');
    item.dataset.newest = data.itemId || '';
    item.classList.toggle('seen', rajanStorySeen().includes(data.itemId));
    const ring = element('span', null, 'story-ring');
    if (data.photo) {
        const thumb = element('img');
        thumb.src = data.photo;
        thumb.alt = '';
        ring.append(thumb);
    } else ring.append(element('strong', '▶'));
    item.append(ring);
    setTimeout(() => item.remove(), Math.max(0, data.createdAt.toMillis() + storyDay - Date.now()));
    return item;
}

// ================= NOTES =================
// One short text per member that verified members can see for 24 hours.

async function activeRajanNotes() {
    let snap;
    try {
        snap = await askRajanDay(start => db.collection('notes').where('createdAt', '>', start)
            .orderBy('createdAt', 'desc').limit(50).get({source: 'server'}));
        keepRajanList('notes', snap);
    } catch (error) {
        if (error.code !== 'unavailable') throw error;
        return (await savedRajanList('notes')).filter(doc => rajanTimeValue(doc.data().createdAt) + storyDay > Date.now());
    }
    return withOwnRajanDoc('notes', snap.docs, 50);
}

function openRajanNote(text, onChange) {
    const ref = db.collection('notes').doc(rajanSocialUser().uid);
    const view = panel('Your note');
    const input = element('input');
    input.maxLength = 60;
    input.placeholder = 'Share a note...';
    input.setAttribute('aria-label', 'Note');
    input.value = text || '';
    const done = async () => { view.close(); await onChange(); };
    const share = rajanSocialButton('Share', async () => {
        const note = input.value.trim();
        if (!note) throw new Error('Pehle note likhein.');
        const username = await handleFor(ref.id, true);
        if (!username) throw new Error('Set up a username first.');
        await ref.set({username, text: note, createdAt: firebase.firestore.FieldValue.serverTimestamp()});
        didRajanDaily('note');
        await done();
    });
    share.className = 'primary';
    view.append(input, element('p', 'Verified members ko 24 ghante tak dikhega.', 'muted note-hint'), share);
    if (text) view.append(rajanSocialButton('Remove note', async () => { await ref.delete(); await done(); }));
    input.focus();
}

function viewRajanNote(doc, story) {
    const data = doc.data();
    const name = rajanShownName(doc.id, data.username);
    const view = panel(name);
    const photo = rajanAvatar(name, doc.id);
    photo.classList.add('large');
    view.append(photo, element('p', data.text, 'note-text'),
        element('p', rajanAgo(data.createdAt.toMillis()), 'muted note-hint'));
    view.append(rajanSocialButton('Message', () => { view.close(); return openChatWithUser(doc.id, name); }));
    if (story) view.append(rajanSocialButton('View story', () => { view.close(); return viewRajanStory(story.ref); }));
}

async function renderRajanNotes() {
    const list = document.getElementById('notesList');
    if (!list) return;
    const uid = auth.currentUser?.uid;
    // Without the notes rules this row keeps showing stories only.
    const [notes, stories] = await Promise.all([
        activeRajanNotes().catch(error => { console.warn('Notes:', error); return null; }),
        activeRajanStories().catch(error => { console.warn('Stories:', error); return []; })
    ]);
    if (!list.isConnected) return;
    const own = notes?.find(doc => doc.id === uid)?.data().text;
    const mine = rajanSocialButton('', async () => notes ? openRajanNote(own, renderRajanNotes) : pickRajanStory());
    mine.className = 'note';
    mine.innerHTML = '<span class="bubble"></span>' + rajanMyAvatar() + '<span class="muted"></span>';
    mine.firstChild.append(element('span', own || (notes ? 'Share a note...' : 'Share a story...')));
    mine.firstChild.classList.toggle('filled', !!own);
    mine.lastChild.textContent = notes ? 'Your note' : 'Your story';
    list.replaceChildren(mine);
    const others = (notes || []).filter(doc => doc.id !== uid);
    for (const doc of others) {
        const data = doc.data();
        const item = rajanSocialButton('', async () => viewRajanNote(doc, stories.find(story => story.id === doc.id)));
        item.className = 'note';
        if (stories.some(story => story.id === doc.id)) item.dataset.story = doc.id;
        const bubble = element('span', null, 'bubble filled');
        bubble.append(element('span', data.text));
        item.append(bubble, rajanAvatar(rajanShownName(doc.id, data.username), doc.id), rajanName(doc.id, data.username, '', 'span'));
        list.append(markRajanContent(item, doc.id, data.text));
    }
    for (const doc of stories) {
        if (doc.id === uid || others.some(note => note.id === doc.id)) continue;
        const item = rajanStoryItem(doc);
        item.classList.replace('story', 'note');
        item.prepend(element('span', doc.data().photo ? 'New story' : 'New short', 'bubble'));
        item.append(rajanName(doc.id, doc.data().username, '', 'span'));
        list.append(markRajanContent(item, doc.id, doc.data().caption));
    }
}

async function renderRajanProfileNote() {
    const bubble = document.getElementById('profileNote');
    try {
        const doc = await db.collection('notes').doc(auth.currentUser.uid).get();
        if (!bubble?.isConnected) return;
        const data = doc.data();
        const text = data && rajanTimeValue(data.createdAt) + storyDay > Date.now() ? data.text : '';
        bubble.replaceChildren(element('span', text || 'Share a note...'));
        bubble.classList.toggle('filled', !!text);
        bubble.onclick = () => openRajanNote(text, renderRajanProfileNote);
    } catch { /* The story shortcut stays until the notes rules are published. */ }
}

// The current story, then the saved highlights, in the row on the profile.
async function renderRajanHighlight(uid) {
    const list = document.querySelector('.highlights');
    if (!list) return;
    try {
        const story = (await loadRajanStories(uid)).at(-1);
        if (!list.isConnected) return;
        const item = rajanStoryItem({id: uid, ref: db.collection(story.close ? 'closeStories' : 'stories').doc(uid),
            data: () => ({itemId: story.item && story.id, ...story.data})});
        item.append(element('span', 'Story'));
        list.append(item);
        // The profile photo opens the story too.
        const photo = document.querySelector('.profile-avatar-wrap .story-ring');
        if (photo && uid === auth.currentUser?.uid) {
            photo.disabled = false;
            photo.classList.remove('none');
            photo.onclick = () => item.onclick();
        }
    } catch { /* The rules also refuse a story that has expired or never existed. */ }
    const sets = await rajanHighlightItems(uid).catch(() => []);
    if (list.isConnected) list.append(...sets);
}

// Poll votes live beside the reel, one document per member, so a vote can be changed but not repeated.
function addRajanPoll(card, reelId, data) {
    const votes = db.collection('reels').doc(reelId).collection('votes');
    const box = element('div', null, 'reel-poll');
    const status = element('p');
    status.setAttribute('role', 'status');
    const options = [['A', data.poll.optionA], ['B', data.poll.optionB]].map(([key, label]) => {
        const result = element('span');
        const button = rajanSocialButton('', async () => {
            const user = rajanSocialUser();
            await votes.doc(user.uid).set({option: key, createdAt: firebase.firestore.FieldValue.serverTimestamp()});
            await showResults(user, key);
        });
        button.className = 'reel-poll-option';
        button.setAttribute('aria-pressed', 'false');
        button.append(element('span', label), result);
        return {key, button, result};
    });
    async function showResults(user, chosen) {
        const [a, b] = await Promise.all(options.map(o =>
            rajanCount(votes.parent.path, 'votes', [['option', o.key]])));
        if (!box.isConnected || auth.currentUser?.uid !== user.uid) return;
        const total = a + b;
        const exact = a <= 100 && b <= 100;
        [a, b].forEach((size, i) => {
            const {key, button, result} = options[i];
            const share = total ? Math.round(100 * size / total) : 0;
            // Counts stop at 100, so a percentage would be wrong beyond that.
            result.textContent = rajanCountLabel(size) + (exact ? ' · ' + share + '%' : '');
            button.style.setProperty('--share', exact ? share + '%' : '0%');
            button.setAttribute('aria-pressed', String(key === chosen));
        });
        status.textContent = chosen ? 'Vote ho gaya. Badalne ke liye dusra option dabayein.' : 'Abhi tak ke votes.';
    }
    box.append(element('strong', data.poll.question), ...options.map(o => o.button), status);
    card.append(box);
    // Members see results after voting; the reel's owner always sees them.
    const user = auth.currentUser;
    if (!user) return;
    votes.doc(user.uid).get().then(mine => {
        const chosen = mine.exists ? mine.data().option : null;
        if (chosen || data.userId === user.uid) return showResults(user, chosen);
    }).catch(() => { status.textContent = 'Poll results abhi load nahi hue.'; });
}

function rajanTagsMember(taggedPeople, handle) {
    return String(taggedPeople || '').toLowerCase().split(/[\s,]+/)
        .some(name => name.replace(/^@/, '') === handle);
}
