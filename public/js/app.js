


function rajanAuthError(error) {
  const messages = {
    "auth/invalid-email": "Email address sahi nahi hai.",
    "auth/user-not-found": "Is Email se account nahi mila.",
    "auth/wrong-password": "Password galat hai.",
    "auth/invalid-credential": "Email ya Password galat hai.",
    "auth/email-already-in-use": "Is Email se account pehle se bana hai.",
    "auth/weak-password": "Password kam se kam 6 characters ka rakhein.",
    "auth/too-many-requests": "Bahut attempts hue. Thodi der baad try karein.",
    "auth/network-request-failed": "Internet connection check karein.",
    "auth/operation-not-allowed": "Firebase Console mein Email/Password Login enable karein.",
    "auth/user-disabled": "Yeh account disable hai."
  };

  return messages[error.code] || error.message || "Kuch galat hua. Dobara try karein.";
}

async function signup() {
  const email = document.getElementById("username").value.trim().toLowerCase();
  const password = document.getElementById("password").value;
  const displayName = document.getElementById("displayName").value.trim();
  const username = document.getElementById("newUsername").value.trim().toLowerCase();

  if (!email || !password || !displayName || !username) {
    alert("Sabhi fields bhariye.");
    return;
  }

  if (!/^[a-z0-9_]{3,20}$/.test(username)) {
    alert("Username 3-20 characters ka hona chahiye. Sirf a-z, 0-9 aur _ use karein.");
    return;
  }

  if (password.length < 6) {
    alert("Password kam se kam 6 characters ka hona chahiye.");
    return;
  }

  let newUser = null;
  let accountSaved = false;
  rajanAuthActionInProgress = true;

  try {
    await rajanPersistenceReady;

    const result = await auth.createUserWithEmailAndPassword(email, password);
    newUser = result.user;

    const uid = newUser.uid;
    const usernameRef = db.collection("usernames").doc(username);
    const userRef = db.collection("users").doc(uid);

    await db.runTransaction(async transaction => {
      const usernameDoc = await transaction.get(usernameRef);

      if (usernameDoc.exists) {
        throw new Error("RAJAN_USERNAME_TAKEN");
      }

      transaction.set(usernameRef, { uid, username });
      transaction.set(userRef, {
        uid,
        email,
        displayName,
        username,
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      });
    });

    accountSaved = true;

    await newUser.sendEmailVerification();
    await auth.signOut();

    localStorage.removeItem("rajan_user");
    localStorage.removeItem("rajan_username");

    alert("Account ban gaya! Email par verification link bheja gaya hai. Email verify karke Login karein.");

  } catch (error) {
    if (newUser && !accountSaved) {
      try {
        await newUser.delete();
      } catch (cleanupError) {
        console.error("Incomplete account cleanup:", cleanupError);
      }
    }

    if (error.message === "RAJAN_USERNAME_TAKEN") {
      alert("Yeh Username pehle se liya ja chuka hai. Dusra Username chunein.");
    } else {
      alert("Signup Error: " + rajanAuthError(error));
    }
  } finally {
    rajanAuthActionInProgress = false;
  }
}

async function login() {
  const email = document.getElementById("username").value.trim();
  const password = document.getElementById("password").value;

  if (!email || !password) {
    alert("Email aur Password bhariye.");
    return;
  }

  rajanAuthActionInProgress = true;

  try {
    await rajanPersistenceReady;

    const result = await auth.signInWithEmailAndPassword(email, password);
    const user = result.user;

    if (!user.emailVerified) {
      try {
        await user.sendEmailVerification();
      } catch (mailError) {
        console.error("Verification email error:", mailError);
      }

      await auth.signOut();
      alert("Email abhi verify nahi hua hai. Inbox mein verification link check karein. Link nahi mila to Signup ke baad dobara try karein.");
      return;
    }

    const userRef = db.collection("users").doc(user.uid);
    const userDoc = await userRef.get();

    if (!userDoc.exists) {
      await userRef.set({
        uid: user.uid,
        email: user.email,
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      });
    }

    const data = userDoc.exists ? userDoc.data() : {};

    localStorage.setItem(
      "rajan_user",
      data.displayName || data.username || user.email || "User"
    );

    if (data.username) {
      localStorage.setItem("rajan_username", data.username);
    } else {
      localStorage.removeItem("rajan_username");
    }

    showHome();

  } catch (error) {
    alert("Login Error: " + rajanAuthError(error));
  } finally {
    rajanAuthActionInProgress = false;
  }
}

async function forgotPassword() {
  const email = document.getElementById("username").value.trim();

  if (!email) {
    alert("Pehle Email Address bhariye.");
    return;
  }

  try {
    await rajanPersistenceReady;
    await auth.sendPasswordResetEmail(email);
    alert("Password Reset Link aapke Email par bhej diya gaya hai. Inbox aur Spam folder check karein.");
  } catch (error) {
    alert("Reset Error: " + rajanAuthError(error));
  }
}

async function logoutRajan() {
  if (!confirm("Kya aap Logout karna chahte hain?")) return;

  try {
    rajanAuthActionInProgress = true;
    if (typeof stopRajanChatListeners === "function") {
      stopRajanChatListeners();
    }

    await auth.signOut();

    localStorage.removeItem("rajan_user");
    localStorage.removeItem("rajan_username");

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
}

function showHome() {
    if (typeof stopRajanReelsListener === 'function') stopRajanReelsListener();
    if (typeof stopRajanChatListeners === "function") stopRajanChatListeners();
    stopRajanPostsListener();

    let user = localStorage.getItem("rajan_user") || "User";
    user = String(user).replace(/[&<>"']/g, ch => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[ch]);

    document.body.className = "home-page";
    document.body.innerHTML = `
    <div class="home-header">
      <h1>RAJAN SOCIAL</h1>
      <button onclick="activityInbox()">Alerts</button><button onclick="showMessages()">Messages</button>
      <span onclick="logoutRajan()" style="cursor:pointer;margin-left:12px">Logout</span>
    </div>

    <h3>Stories · 24h</h3>
    <div class="stories" id="storiesList">
      <button id="addStoryButton" class="story" type="button"
        onclick="document.getElementById('storyFile').click()">ADD +</button>
    </div>
    <input id="storyFile" type="file" accept="image/*"
      hidden onchange="uploadRajanStory(this)">

    <h2>Welcome ${user}</h2>

    <div class="upload-box">
      <h3>Create Photo Post</h3>
      <input type="file" id="media" accept="image/jpeg,image/png,image/webp,image/gif">
      <textarea id="caption" maxlength="2000" placeholder="Write a caption..."></textarea>
      <button id="sharePostButton" onclick="uploadPost()">SHARE POST</button>
      <p id="postUploadStatus" aria-live="polite"></p>
      <small>Photo posts only. Images are compressed before saving.</small>
    </div>

    <h3>Latest Posts</h3>
    <div id="feed"><p>Loading posts...</p></div>

    ${rajanNav('Home')}
    `;

    loadRajanPosts();
    renderRajanStories();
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
    if (status) status.textContent = "Photo compress aur save ho rahi hai...";

    try {
        const mediaData = await rajanCompressImage(file);
        const userDoc = await db.collection("users").doc(currentUser.uid).get();
        const profile = userDoc.exists ? userDoc.data() : {};

        await db.collection("posts").add({
            userId: currentUser.uid,
            displayName: String(profile.displayName || currentUser.displayName || localStorage.getItem("rajan_user") || "User").slice(0, 80),
            username: String(profile.username || localStorage.getItem("rajan_username") || "").slice(0, 40),
            caption: caption,
            mediaData: mediaData,
            mediaType: "image/jpeg",
            createdAt: firebase.firestore.FieldValue.serverTimestamp()
        });

        fileInput.value = "";
        captionInput.value = "";
        if (status) status.textContent = "Post successfully saved!";
        alert("Post Firestore mein save ho gayi!");
    } catch (error) {
        console.error("RAJAN SOCIAL post upload:", error);
        const message = error && error.message ? error.message : String(error);
        if (status) status.textContent = "Upload failed: " + message;
        alert("Post save nahi hui: " + message);
    } finally {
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
        catch (error) { alert('Action failed: ' + (error.message || error)); }
        finally { button.disabled = false; }
    };
    return button;
}

function rajanSocialUser() {
    const user = auth.currentUser;
    if (!user || !user.emailVerified) throw new Error('Login with a verified email first.');
    return user;
}

function rajanCountLabel(size) {
    return size > 100 ? '100+' : String(size);
}

function addRajanActivity(card, kind, contentId, data) {
    const ref = db.collection(kind).doc(contentId);
    const section = document.createElement('div');
    const comments = document.createElement('div');
    comments.hidden = true;
    const status = document.createElement('p');
    status.setAttribute('aria-live', 'polite');
    const refreshLikes = async (button) => {
        const user = rajanSocialUser();
        const [mine, list] = await Promise.all([
            ref.collection('likes').doc(user.uid).get(),
            ref.collection('likes').limit(101).get()
        ]);
        if (!section.isConnected || auth.currentUser?.uid !== user.uid) return;
        button.textContent = (mine.exists ? 'UNLIKE' : 'LIKE') + ' · ' + rajanCountLabel(list.size);
    };
    const like = rajanSocialButton('LIKE / UNLIKE', async button => {
        const user = rajanSocialUser();
        const mine = ref.collection('likes').doc(user.uid);
        const liked = await db.runTransaction(async tx => {
            const before = await tx.get(mine);
            if (before.exists) tx.delete(mine);
            else tx.set(mine, {createdAt: firebase.firestore.FieldValue.serverTimestamp()});
            return !before.exists;
        });
        button.textContent = liked ? 'UNLIKE' : 'LIKE';
        await refreshLikes(button);
    });
    const loadComments = async () => {
        const user = rajanSocialUser();
        const snapshot = await ref.collection('comments').orderBy('createdAt', 'desc').limit(30).get();
        if (!section.isConnected || auth.currentUser?.uid !== user.uid) return;
        comments.replaceChildren();
        const heading = document.createElement('p');
        heading.textContent = snapshot.empty ? 'No comments yet.' : 'Latest comments';
        comments.appendChild(heading);
        const input = document.createElement('textarea');
        input.maxLength = 500;
        input.placeholder = 'Write a comment';
        input.setAttribute('aria-label', 'Write a comment');
        const send = rajanSocialButton('SEND COMMENT', async () => {
            const current = rajanSocialUser();
            const text = input.value.trim();
            if (!text || text.length > 500) throw new Error('Comment must be 1–500 characters.');
            const profile = await db.collection('users').doc(current.uid).get();
            if (!profile.exists || auth.currentUser?.uid !== current.uid) throw new Error('Profile not available.');
            await ref.collection('comments').add({userId: current.uid, username: profile.data().username || 'User', text, createdAt: firebase.firestore.FieldValue.serverTimestamp()});
            input.value = '';
            await loadComments();
        });
        comments.append(input, send);
        snapshot.forEach(comment => {
            const entry = comment.data();
            const line = document.createElement('div');
            const content = document.createElement('p');
            content.textContent = '@' + entry.username + ': ' + entry.text;
            line.appendChild(content);
            if (entry.userId === user.uid || data.userId === user.uid) {
                line.appendChild(rajanSocialButton('DELETE COMMENT', async () => {
                    if (!confirm('Delete this comment?')) return;
                    await comment.ref.delete();
                    await loadComments();
                }));
            }
            comments.appendChild(line);
        });
    };
    const toggle = rajanSocialButton('COMMENTS', async button => {
        if (!comments.hidden) { comments.hidden = true; button.textContent = 'COMMENTS'; return; }
        await loadComments();
        comments.hidden = false;
        button.textContent = 'HIDE COMMENTS';
    });
    const counts = rajanSocialButton('REFRESH LIKES', async () => refreshLikes(like));
    section.className = "social-actions";
    section.append(like, toggle, counts, comments, status);
    card.appendChild(section);
}

function addRajanFollow(container, targetUid) {
    const user = auth.currentUser;
    if (!user || user.uid === targetUid || !/^[A-Za-z0-9-]{1,128}$/.test(targetUid || '')) return;
    const ref = db.collection('follows').doc(user.uid + '_' + targetUid);
    const button = rajanSocialButton('FOLLOW / UNFOLLOW', async (control) => {
        const current = rajanSocialUser();
        if (current.uid !== user.uid) return;
        const following = await db.runTransaction(async tx => {
            const before = await tx.get(ref);
            if (before.exists) tx.delete(ref);
            else tx.set(ref, {followerId: current.uid, followingId: targetUid, createdAt: firebase.firestore.FieldValue.serverTimestamp()});
            return !before.exists;
        });
        control.textContent = following ? 'UNFOLLOW' : 'FOLLOW';
    });
    container.appendChild(button);
    ref.get().then(doc => {
        if (button.isConnected && auth.currentUser?.uid === user.uid) button.textContent = doc.exists ? 'UNFOLLOW' : 'FOLLOW';
    }).catch(() => {});
}

async function loadRajanFollowCounts() {
    const user = auth.currentUser;
    if (!user) return;
    const followers = document.getElementById('profileFollowersCount');
    const following = document.getElementById('profileFollowingCount');
    if (!followers || !following) return;
    try {
        const [inbound, outbound] = await Promise.all([
            db.collection('follows').where('followingId', '==', user.uid).limit(101).get(),
            db.collection('follows').where('followerId', '==', user.uid).limit(101).get()
        ]);
        if (auth.currentUser?.uid === user.uid && followers.isConnected) {
            followers.textContent = rajanCountLabel(inbound.size);
            following.textContent = rajanCountLabel(outbound.size);
        }
    } catch (_) { followers.textContent = '—'; following.textContent = '—'; }
}

function loadRajanPosts() {
    const feed = document.getElementById("feed");
    if (!feed) return;

    stopRajanPostsListener();
    feed.textContent = "Loading posts...";

    if (!auth.currentUser) {
        feed.textContent = "Please login to view posts.";
        return;
    }

    rajanPostsUnsub = db.collection("posts")
        .orderBy("createdAt", "desc")
        .limit(30)
        .onSnapshot(snapshot => {
            const currentFeed = document.getElementById("feed");
            if (!currentFeed) return;

            currentFeed.replaceChildren();

            if (snapshot.empty) {
                const empty = document.createElement("p");
                empty.textContent = "Abhi koi post nahi hai. Pehli photo share karein!";
                currentFeed.appendChild(empty);
                return;
            }

            snapshot.forEach(doc => {
                const data = doc.data() || {};
                if (typeof data.mediaData !== "string" ||
                    !data.mediaData.startsWith("data:image/jpeg;base64,") ||
                    data.mediaData.length > 710 * 1024) return;

                const post = document.createElement("article");
                post.className = "post";

                const title = document.createElement("h3");
                title.textContent = data.displayName || data.username || "User";

                const img = document.createElement("img");
                img.src = data.mediaData;
                img.alt = "Shared photo";
                img.loading = "lazy";

                const description = document.createElement("p");
                description.className = "post-caption";
                description.textContent = data.caption || "";

                post.append(title, img, description);

                if (auth.currentUser && data.userId === auth.currentUser.uid) {
                    const deleteButton = document.createElement("button");
                    deleteButton.type = "button";
                    deleteButton.textContent = "DELETE POST";
                    deleteButton.onclick = () => deleteRajanPost(doc.id, deleteButton);
                    post.appendChild(deleteButton);
                }

                addRajanActivity(post, "posts", doc.id, data);
                currentFeed.appendChild(post);
            });
        }, error => {
            console.error("RAJAN SOCIAL feed:", error);
            const currentFeed = document.getElementById("feed");
            if (currentFeed) {
                currentFeed.textContent = "Feed load nahi hua: " + (error.message || "Unknown error");
            }
        });
}

async function deleteRajanPost(postId, button) {
    if (!auth.currentUser) return;
    if (!confirm("Kya aap apni post delete karna chahte hain?")) return;

    if (button) button.disabled = true;

    try {
        await db.collection("posts").doc(postId).delete();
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
    const fields = [
        "rajanReelUrl", "rajanReelCaption", "rajanReelTags",
        "rajanReelPeople", "rajanReelLocation", "rajanReelAudio",
        "rajanReelPollQuestion", "rajanReelPollA", "rajanReelPollB"
    ];
    const draft = {};
    fields.forEach(id => {
        const el = document.getElementById(id);
        draft[id] = el ? el.value : "";
    });
    draft.rajanReelAI = !!document.getElementById("rajanReelAI")?.checked;
    draft.rajanReelStory = !!document.getElementById("rajanReelStory")?.checked;

    try {
        localStorage.setItem("rajan_reel_draft:" + auth.currentUser.uid, JSON.stringify(draft));
        alert("Draft text save ho gaya. Gallery video file save nahi hoti; dobara select karni hogi.");
    } catch (error) {
        alert("Draft save nahi hua: " + error.message);
    }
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
    if (!response.ok) throw new Error("Reel service error (" + response.status + ")");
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

async function rajanReelViewUrl(user, reelId, path) {
    const { signedUrl } = await rajanReelRequest(user, { action: "get-view-url", reelId });
    const signed = new URL(signedUrl);
    if (signed.origin !== RAJAN_STORAGE_ORIGIN || signed.username || signed.password ||
        signed.pathname !== "/storage/v1/object/sign/" + RAJAN_REEL_BUCKET + "/" + path ||
        !signed.searchParams.get("token")) throw new Error("Invalid video playback URL.");
    return signed.href;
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

    let storagePath = "";
    let published = false;
    try {
        const profileDoc = await db.collection("users").doc(user.uid).get();
        const profile = profileDoc.exists ? profileDoc.data() || {} : {};

        if (localFile) storagePath = await uploadGalleryVideo(user, localFile, button);
        if (auth.currentUser?.uid !== user.uid) throw new Error("Login changed.");
        button.textContent = "Publishing...";
        const publishedReel = await db.collection("reels").add({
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
            try { await saveStory(null, publishedReel.id); storyMessage = "Shared to your story."; }
            catch (err) { storyMessage = "Story failed: " + err.message; }
        }
        try { localStorage.removeItem("rajan_reel_draft:" + user.uid); } catch {}
        if (button.isConnected) showReels();
        alert("Reel successfully post ho gayi! " + storyMessage);
    } catch (error) {
        console.error("Reel upload error:", error);
        alert(published ? "Reel post ho gayi. Feed reload karein." : "Reel post status check karein: " + (error.message || error));
    } finally {
        button.disabled = false;
        button.textContent = "SHARE REEL";
    }
}

async function deleteRajanReel(reelId, button) {
    if (!auth.currentUser) return;
    if (!confirm("Kya aap apni Reel delete karna chahte hain?")) return;
    button.disabled = true;
    try {
        const user = auth.currentUser;
        const ref = db.collection("reels").doc(reelId);
        const snapshot = await ref.get();
        if (!snapshot.exists || snapshot.data().userId !== user.uid) throw new Error("Access denied.");
        const path = snapshot.data().storagePath;
        if (path) {
            if (!validRajanStoragePath(path, user.uid)) throw new Error("Invalid storage path.");
            await rajanReelRequest(user, { action: "delete", path });
        }
        await ref.delete();
    } catch (error) {
        alert("Delete nahi hua: " + (error.message || error));
        button.disabled = false;
    }
}

function loadRajanReels() {
    stopRajanReelsListener();
    const list = document.getElementById("reelsList");
    if (!list) return;
    list.textContent = "Loading Reels...";

    rajanReelsUnsub = db.collection("reels")
        .orderBy("createdAt", "desc")
        .limit(30)
        .onSnapshot(snapshot => {
            const target = document.getElementById("reelsList");
            if (!target) return;
            stopCinema();
            target.replaceChildren();

            if (snapshot.empty) {
                target.textContent = "No Reels Yet! Apni pehli Reel post karein.";
                return;
            }

            snapshot.forEach(doc => {
                const d = doc.data() || {};
                const privateVideo = validRajanStoragePath(d.storagePath, d.userId);
                if (!privateVideo && (typeof d.videoUrl !== "string" ||
                    !d.videoUrl.startsWith("https://"))) return;

                const card = document.createElement("article");
                card.className = "reel-card";

                const video = document.createElement("video");
                if (!privateVideo) video.src = d.videoUrl;
                video.controls = true;
                video.loop = true;
                video.playsInline = true;
                video.preload = "none";
                video.muted = true;

                const author = document.createElement("p");
                author.className = "reel-author";
                author.textContent = (d.displayName || "User") +
                    (d.username ? " @" + d.username : "");

                const caption = document.createElement("p");
                caption.className = "reel-caption";
                caption.textContent = d.caption || "";

                const details = document.createElement("p");
                details.className = "reel-details";
                details.textContent = [
                    d.hashtags,
                    d.location,
                    d.audioName || "Original Audio",
                    d.aiLabel ? "AI-generated label" : ""
                ].filter(Boolean).join(" · ");

                card.append(video, author, caption, details);
                if (privateVideo) {
                    const play = document.createElement("button");
                    play.textContent = "LOAD VIDEO";
                    const status = document.createElement("p");
                    status.className = "reel-details";
                    status.setAttribute("role", "status");
                    status.hidden = true;
                    const message = text => {
                        status.textContent = text;
                        status.hidden = !text;
                    };
                    video.addEventListener("waiting", () => message("Buffering..."));
                    video.addEventListener("playing", () => message(""));
                    video.addEventListener("canplay", () => message(video.paused ? "Tap ▶ to play" : ""));
                    video.addEventListener("error", () => {
                        if (!video.error) return;
                        message("Video nahi chala. RETRY VIDEO dabayein.");
                        play.textContent = "RETRY VIDEO";
                    });
                    card.appendChild(status);
                    play.onclick = async (event) => {
                        play.disabled = true;
                        play.textContent = "Loading...";
                        message("Loading video...");
                        try {
                            const user = auth.currentUser;
                            const src = await rajanReelViewUrl(user, doc.id, d.storagePath);
                            if (!card.isConnected || auth.currentUser?.uid !== user.uid) return;
                            video.src = src;
                            play.textContent = "REFRESH VIDEO";
                            if (!document.hidden && (cinemaActive === video ||
                                (event.isTrusted && !cinemaActive))) {
                                video.play().catch(() => {
                                    if (!video.error && video.src === src && video.paused) message("Tap ▶ to play");
                                });
                            } else message("Tap ▶ to play");
                        } catch (error) {
                            play.textContent = "RETRY VIDEO";
                            message("Video load nahi hua. RETRY VIDEO dabayein.");
                        } finally {
                            play.disabled = false;
                        }
                    };
                    play.className = "load-reel";
                    card.appendChild(play);
                }

                if (d.poll && d.poll.question) {
                    addRajanPoll(card, doc.id, d);
                }

                if (auth.currentUser && d.userId === auth.currentUser.uid) {
                    const del = document.createElement("button");
                    del.textContent = "DELETE REEL";
                    del.onclick = () => deleteRajanReel(doc.id, del);
                    card.appendChild(del);
                }
                addRajanActivity(card, "reels", doc.id, d);
                target.appendChild(card);
                watchVideo(video);
            });

            if (!target.children.length) target.textContent = "Koi valid Reel nahi mili.";
        }, error => {
            const target = document.getElementById("reelsList");
            if (target) target.textContent = "Feed error: " + error.message;
        });
}

function showReels() {
    stopRajanPostsListener();
    if (typeof stopRajanChatListeners === "function") stopRajanChatListeners();
    stopRajanReelsListener();

    document.body.className = "home-page";
    document.body.innerHTML = `
      <div class="home-header">
        <h1>RAJAN REELS</h1>
        <span onclick="showHome()">HOME</span>
      </div>

      <details class="composer"><summary>＋ Create Reel</summary><section class="reel-upload-box">
        <h2>＋ New Reel</h2>

        <label>Choose video from Gallery (MP4/WebM, max 50 MiB)</label>
        <input id="rajanReelFile" type="file"
          accept="video/mp4,video/webm"
          onchange="previewRajanLocalReel(this)">

        <div id="rajanLocalReelPreviewWrap" class="reel-local-preview" hidden>
          <p id="rajanLocalReelFileName"></p>
          <video id="rajanLocalReelPreview"
            controls playsinline preload="metadata"></video>
          <button type="button" onclick="clearRajanLocalReelPreview(); document.getElementById('rajanReelFile').value='';">
            REMOVE VIDEO
          </button>
        </div>

        <p class="reel-note">Gallery video private cloud storage mein upload hoga. Login users Reel dekh sakte hain.</p>

        <label>Ya direct HTTPS video URL</label>
        <input id="rajanReelUrl" type="url" maxlength="2000"
          placeholder="https://example.com/video.mp4">

        <label>Caption</label>
        <textarea id="rajanReelCaption" maxlength="1500"
          placeholder="Write a caption..."></textarea>

        <label>Hashtags</label>
        <input id="rajanReelTags" maxlength="300"
          placeholder="#RajanSocial #Reels">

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
          <h3>▤ Add Poll</h3>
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

        <label>Audience</label>
        <select disabled>
          <option>Everyone</option>
        </select>
        <p class="reel-note">Everyone can see this Reel.</p>

        <label class="reel-check">
          <input id="rajanReelStory" type="checkbox">
          Replace my 24h story with this Reel
        </label>

        <button type="button" onclick="saveRajanReelDraft()">
          SAVE DRAFT
        </button>
        <button type="button" id="rajanReelShareBtn"
          onclick="uploadRajanReel()">SHARE REEL</button>
      </section></details>
      <button onclick="openCinema()">Full screen</button>
      <div id="reelsList" class="reels-container"></div>

      ${rajanNav('Reels')}
    `;

    restoreRajanReelDraft();
    loadRajanReels();
}

function rajanEscapeProfileText(value) {
    return String(value || "").replace(/[&<>"']/g, ch => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;",
        '"': "&quot;", "'": "&#39;"
    })[ch]);
}

async function showProfile() {
    stopRajanPostsListener();
    if (typeof stopRajanReelsListener === 'function') stopRajanReelsListener();
    if (typeof stopRajanChatListeners === "function") stopRajanChatListeners();

    const currentUser = auth.currentUser;
    if (!currentUser) {
        alert("Pehle Login karein.");
        return;
    }

    let data = {};
    try {
        const doc = await db.collection("users").doc(currentUser.uid).get();
        if (doc.exists) data = doc.data() || {};
    } catch (error) {
        console.error("Profile load error:", error);
        alert("Profile load nahi ho payi. Internet check karein.");
    }

    const user = data.displayName || localStorage.getItem("rajan_user") || "User";
    const username = data.username || localStorage.getItem("rajan_username") || "";
    const bio = data.bio || "Welcome to RAJAN SOCIAL";
    const photo = data.photoData || "";

    localStorage.setItem("rajan_user", user);

    document.body.className = "home-page";
    document.body.innerHTML = `
      <div class="home-header profile-topbar">
        <span onclick="showHome()">⌂</span>
        <h1>PROFILE</h1>
        <span onclick="logoutRajan()">Logout</span>
      </div>

      <div class="instagram-profile">
        <div class="profile-main">
          <div class="profile-avatar-wrap">
            <img id="profileAvatar"
              src="${rajanEscapeProfileText(photo || 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 100 100%22%3E%3Crect width=%22100%22 height=%22100%22 fill=%22%23333%22/%3E%3Ctext x=%2250%22 y=%2265%22 font-size=%2255%22 text-anchor=%22middle%22 fill=%22white%22%3E%F0%9F%91%A4%3C/text%3E%3C/svg%3E')}">
            <label class="avatar-add" for="profilePhotoInput">＋</label>
            <input id="profilePhotoInput" type="file" accept="image/*"
              onchange="changeRajanProfilePhoto(this)" hidden>
          </div>

          <div class="profile-stats">
            <div><strong id="profilePostCount">—</strong>Posts</div>
            <button onclick="peopleList(auth.currentUser.uid,'followingId')"><strong id="profileFollowersCount">—</strong>Followers</button>
            <button onclick="peopleList(auth.currentUser.uid,'followerId')"><strong id="profileFollowingCount">—</strong>Following</button>
          </div>
        </div>

        <div class="profile-bio">
          <strong id="profileDisplayName">${rajanEscapeProfileText(user)}</strong>
          <p id="profileUsername">@${rajanEscapeProfileText(username)}</p>
          <p id="bioText">${rajanEscapeProfileText(bio)}</p>
        </div>

        <div class="profile-dashboard">
          <button onclick="publicCard(auth.currentUser.uid)">View public profile</button>
        </div>

        <div class="profile-action-row">
          <button onclick="openRajanProfileEditor()">Edit profile</button>
          <button onclick="shareRajanProfile()">Share profile</button>
        </div>

        <div id="rajanProfileEditor" class="rajan-profile-editor" hidden>
          <label>Display Name</label>
          <input id="rajanEditDisplayName" maxlength="30"
            value="${rajanEscapeProfileText(user)}">
          <label>Username (cannot be changed here)</label>
          <input value="@${rajanEscapeProfileText(username)}" disabled>
          <label>Bio</label>
          <textarea id="rajanEditBio" maxlength="150"
            placeholder="Apne baare mein likhein">${rajanEscapeProfileText(data.bio || "")}</textarea>
          <button onclick="saveRajanProfile()">Save Profile</button>
          <button onclick="document.getElementById('rajanProfileEditor').hidden=true">Cancel</button>
        </div>

        <div class="profile-tabs">
          <button class="active" aria-label="My posts" aria-pressed="true" onclick="switchRajanProfileTab('posts',this)">▦</button>
          <button aria-label="My reels" aria-pressed="false" onclick="switchRajanProfileTab('reels',this)">▷</button>
          <button aria-label="Tagged reels" aria-pressed="false" onclick="switchRajanProfileTab('tagged',this)">♧</button>
        </div>

        <div id="profileGrid" class="profile-grid" aria-live="polite"></div>
      </div>

      ${rajanNav('Profile')}
    `;

    loadRajanFollowCounts();
    await renderRajanProfileGrid("posts");
}

function openRajanProfileEditor() {
    const editor = document.getElementById("rajanProfileEditor");
    if (editor) editor.hidden = !editor.hidden;
}

async function saveRajanProfile() {
    const user = auth.currentUser;
    if (!user) {
        alert("Pehle Login karein.");
        return;
    }

    const nameInput = document.getElementById("rajanEditDisplayName");
    const bioInput = document.getElementById("rajanEditBio");
    if (!nameInput || !bioInput) return;

    const displayName = nameInput.value.trim();
    const bio = bioInput.value.trim();

    if (!displayName || displayName.length > 30 || bio.length > 150) {
        alert("Display Name 1-30 aur Bio maximum 150 characters rakhein.");
        return;
    }

    try {
        await db.collection("users").doc(user.uid).set({
            displayName,
            bio,
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true });

        localStorage.setItem("rajan_user", displayName);
        alert("Profile Firebase mein save ho gayi!");
        await showProfile();
    } catch (error) {
        console.error("Profile save error:", error);
        alert("Profile save nahi hui: " + rajanAuthError(error));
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
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);

        const photoData = canvas.toDataURL("image/jpeg", 0.68);
        if (photoData.length > 650000) {
            throw new Error("Photo abhi bhi badi hai. Chhoti photo select karein.");
        }

        await db.collection("users").doc(user.uid).set({
            photoData,
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true });

        const avatar = document.getElementById("profileAvatar");
        if (avatar) avatar.src = photoData;
        alert("Profile Photo Firebase mein save ho gayi!");
    } catch (error) {
        console.error("Profile photo save error:", error);
        alert("Photo save nahi hui: " + (error.message || rajanAuthError(error)));
    } finally {
        input.value = "";
    }
}

function shareRajanProfile() {
    const name = localStorage.getItem("rajan_user") || "User";
    const data = {title: "RAJAN SOCIAL", text: "Check out " + name + " on RAJAN SOCIAL"};

    if (navigator.share) {
        navigator.share(data).catch(() => {});
    } else if (navigator.clipboard) {
        navigator.clipboard.writeText(data.text)
          .then(() => alert("Profile text copied!"))
          .catch(() => alert(data.text));
    } else {
        alert(data.text);
    }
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
    const view = panel(kind === "posts" ? "Photo" : "Reel");
    if (kind === "posts") {
        const image = element("img");
        image.alt = data.caption || "My photo";
        image.src = data.mediaData;
        view.append(image);
    } else {
        const status = element("p", "Loading video…");
        view.append(status);
        try {
            const src = data.storagePath
                ? await rajanReelViewUrl(user, doc.id, data.storagePath)
                : data.videoUrl;
            if (!view.open || auth.currentUser?.uid !== user.uid) return;
            const video = element("video");
            video.controls = true;
            video.playsInline = true;
            video.muted = true;
            video.src = src;
            video.onerror = () => {
                if (view.open) video.replaceWith(element("p", "Video unavailable. Reopen to retry."));
            };
            status.replaceWith(video);
            video.play().catch(() => {});
        } catch {
            status.textContent = "Video unavailable. Reopen to retry.";
        }
    }
    if (data.caption) view.append(element("p", data.caption));
    addRajanActivity(view, kind, doc.id, data);
}

let profileGridVersion = 0;
async function renderRajanProfileGrid(kind) {
    const grid = document.getElementById("profileGrid");
    const count = document.getElementById("profilePostCount");
    const uid = auth.currentUser?.uid;
    if (!grid || !uid) return;
    const version = ++profileGridVersion;
    const photos = kind === "posts";
    const tagged = kind === "tagged";
    // Tags are saved as text and cannot be queried, so scan the newest reels in larger pages.
    const pageSize = tagged ? 50 : 12;
    let handle = "";
    const more = rajanSocialButton("Show more", loadPage);
    more.className = "profile-more";
    grid.replaceChildren(more);
    let cursor;
    let total = 0;

    async function loadPage() {
        more.disabled = true;
        more.textContent = "Loading…";
        try {
            if (tagged && !handle) handle = await handleFor(uid);
            let query = tagged
                ? db.collection("reels").orderBy("createdAt", "desc").limit(pageSize + 1)
                : db.collection(kind).where("userId", "==", uid).limit(pageSize + 1);
            if (cursor) query = query.startAfter(cursor);
            const snap = await query.get();
            if (!grid.isConnected || auth.currentUser?.uid !== uid) return;
            const page = snap.docs.slice(0, pageSize);
            total += page.length;
            const hasMore = snap.size > pageSize;
            if (photos && (version === profileGridVersion || count.textContent === "—")) {
                count.textContent = String(total) + (hasMore ? "+" : "");
            }
            if (version !== profileGridVersion) return;
            for (const doc of page) {
                const data = doc.data();
                if (tagged ? !handle || !rajanTagsMember(data.taggedPeople, handle) : data.userId !== uid) continue;
                if (photos) {
                    if (typeof data.mediaData !== "string" ||
                        !data.mediaData.startsWith("data:image/jpeg;base64,") ||
                        data.mediaData.length > 710 * 1024) continue;
                } else if (data.storagePath != null) {
                    if (!validRajanStoragePath(data.storagePath, data.userId)) continue;
                } else {
                    try {
                        const link = new URL(data.videoUrl);
                        if (link.protocol !== "https:" || link.username || link.password) continue;
                    } catch { continue; }
                }
                const tile = rajanSocialButton("", () => openProfileMedia(photos ? "posts" : "reels", doc));
                tile.className = "profile-grid-item";
                if (photos) {
                    const image = element("img");
                    image.loading = "lazy";
                    image.alt = data.caption || "My photo";
                    image.src = data.mediaData;
                    tile.append(image);
                } else {
                    tile.append(element("span", "▶"), element("small", data.caption || "Play reel"));
                }
                grid.insertBefore(tile, more);
            }
            cursor = page.at(-1);
            if (hasMore) more.textContent = tagged ? "Check older reels" : "Show more";
            else more.remove();
            if (!grid.children.length) {
                grid.append(element("div", photos ? "No photos yet." : tagged ? "No tagged reels yet." : "No reels yet.", "profile-empty"));
            }
        } catch {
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

const auth = firebase.auth();
const db = firebase.firestore();

const rajanPersistenceReady = auth.setPersistence(
  firebase.auth.Auth.Persistence.LOCAL
);


let rajanAuthActionInProgress = false;


async function initializeRajanAuth() {
  try {
    await rajanPersistenceReady;

    auth.onAuthStateChanged(async user => {
      if (rajanAuthActionInProgress) return;

      if (!user) {
        localStorage.removeItem("rajan_user");
        localStorage.removeItem("rajan_username");
        return;
      }

      if (!user.emailVerified) {
        try {
          await user.sendEmailVerification();
        } catch (error) {
          console.error("Verification resend failed:", error);
        }

        await auth.signOut();
        alert("Aapka Email verify nahi hai. Email mein verification link check karein.");
        return;
      }

      try {
        const userDoc = await db.collection("users").doc(user.uid).get();
        const data = userDoc.exists ? userDoc.data() : {};

        localStorage.setItem(
          "rajan_user",
          data.displayName || data.username || user.email || "User"
        );

        if (data.username) {
          localStorage.setItem("rajan_username", data.username);
        } else {
          localStorage.removeItem("rajan_username");
        }

        if (!rajanAuthActionInProgress) showHome();

      } catch (error) {
        console.error("Auto login profile error:", error);
        localStorage.setItem("rajan_user", user.email || "User");

        if (!rajanAuthActionInProgress) showHome();
      }
    });

  } catch (error) {
    console.error("Firebase persistence initialization failed:", error);
    alert("Login session restore nahi ho paya. Internet aur browser storage check karein.");
  }
}

initializeRajanAuth();

// ================= SEARCH USERS =================

function showSearch() {
    stopRajanPostsListener();
    if (typeof stopRajanReelsListener === 'function') stopRajanReelsListener();
    if (typeof stopRajanChatListeners === 'function') stopRajanChatListeners();
    document.body.className = "home-page";
    document.body.innerHTML = `
      <div class="home-header">
        <h1>RAJAN SOCIAL</h1>
        <span onclick="showHome()">HOME</span>
      </div>
      <h2>Search Users</h2>
      <input id="searchInput" placeholder="Username search karein">
      <button onclick="searchUsers()">SEARCH</button>
      <div id="searchResults"></div>
      ${rajanNav('Search')}
    `;
}

async function searchUsers() {
    const input = document.getElementById("searchInput");
    const results = document.getElementById("searchResults");
    const q = input.value.trim().toLowerCase();

    results.replaceChildren();

    if (!auth.currentUser) {
        alert("Pehle login karein");
        return;
    }
    if (q.length < 2) {
        results.textContent = "Kam se kam 2 letters likhein.";
        return;
    }

    try {
        const snapshot = await db.collection("usernames")
            .orderBy("username")
            .startAt(q)
            .endAt(q + "\uf8ff")
            .limit(20)
            .get();

        if (snapshot.empty) {
            results.textContent = "Koi user nahi mila.";
            return;
        }

        snapshot.forEach(doc => {
            const data = doc.data();
            const item = document.createElement("div");
            const name = document.createElement("p");
            const button = document.createElement("button");

            name.textContent = "@" + (data.username || doc.id);
            button.textContent = "MESSAGE";
            button.onclick = () => openChatWithUser(data.uid, data.username || doc.id);

            item.append(name, rajanSocialButton("Profile", () => publicCard(data.uid)), button);
            addRajanFollow(item, data.uid);
            results.appendChild(item);
        });
    } catch (error) {
        alert("Search error: " + error.message);
    }
}

// ================= PRIVATE MESSAGES =================


// ================= REAL-TIME PRIVATE MESSAGES =================

let rajanChatListUnsub = null;
let rajanMessagesUnsub = null;
let rajanChatInfoUnsub = null;
let rajanActiveChatId = null;

function stopRajanChatListeners() {
    [rajanChatListUnsub, rajanMessagesUnsub, rajanChatInfoUnsub].forEach(unsub => {
        if (typeof unsub === "function") {
            try { unsub(); } catch (e) { console.warn(e); }
        }
    });

    rajanChatListUnsub = null;
    rajanMessagesUnsub = null;
    rajanChatInfoUnsub = null;
    rajanActiveChatId = null;
}

function rajanTimeValue(value) {
    return value && typeof value.toMillis === "function" ? value.toMillis() : 0;
}

function rajanMakeChatId(uid1, uid2) {
    return [uid1, uid2].sort().join("_");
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

    const members = [current.uid, otherUid].sort();
    const chatId = rajanMakeChatId(current.uid, otherUid);
    const chatRef = db.collection("chats").doc(chatId);

    try {
        await chatRef.set({
            members,
            usernames: {
                [current.uid]: localStorage.getItem("rajan_username") || "You",
                [otherUid]: otherUsername || "User"
            },
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true });

        await showChat(chatId, otherUsername || "User");
    } catch (error) {
        console.error("Chat error:", error);
        alert("Chat error: " + error.message);
    }
}

function showMessages() {
    stopRajanPostsListener();
    if (typeof stopRajanReelsListener === 'function') stopRajanReelsListener();
    const current = auth.currentUser;

    if (!current) {
        alert("Pehle login karein");
        return;
    }

    stopRajanChatListeners();

    document.body.className = "home-page";
    document.body.innerHTML = `
      <div class="home-header">
        <h1>MESSAGES</h1>
        <span onclick="showHome()">HOME</span>
      </div>
      <div id="chatList">Chats load ho rahe hain...</div>
      ${rajanNav('Messages')}
    `;

    const list = document.getElementById("chatList");

    rajanChatListUnsub = db.collection("chats")
        .where("members", "array-contains", current.uid)
        .limit(50)
        .onSnapshot(snapshot => {
            if (!document.getElementById("chatList")) return;

            list.replaceChildren();

            if (snapshot.empty) {
                list.textContent = "Abhi koi chat nahi hai. Search se user dhoondhein.";
                return;
            }

            const docs = [...snapshot.docs].sort((a, b) =>
                rajanTimeValue(b.data().updatedAt) - rajanTimeValue(a.data().updatedAt)
            );

            docs.forEach(doc => {
                const data = doc.data();
                const otherUid = (data.members || []).find(id => id !== current.uid);
                if (!otherUid) return;

                const username = (data.usernames && data.usernames[otherUid]) || "User";
                const card = document.createElement("div");
                card.className = "user-card";

                const title = document.createElement("p");
                title.textContent = "@" + username;

                const preview = document.createElement("p");
                preview.textContent = data.lastMessage
                    ? ((data.lastSenderId === current.uid ? "You: " : "") + data.lastMessage)
                    : "No messages yet";

                const readAt = rajanTimeValue(data.lastReadAt && data.lastReadAt[current.uid]);
                const messageAt = rajanTimeValue(data.lastMessageAt);
                const unread = data.lastSenderId && data.lastSenderId !== current.uid &&
                    messageAt > readAt;

                const status = document.createElement("span");
                status.textContent = unread ? " • NEW MESSAGE" : "";

                const button = document.createElement("button");
                button.textContent = "OPEN CHAT";
                button.onclick = () => showChat(doc.id, username);

                card.append(title, preview, status, button);
                list.appendChild(card);
            });
        }, error => {
            if (list) list.textContent = "Messages error: " + error.message;
        });
}

async function showChat(chatId, otherUsername) {
    const current = auth.currentUser;

    if (!current) {
        alert("Pehle login karein");
        return;
    }

    stopRajanChatListeners();

    try {
        const chatRef = db.collection("chats").doc(chatId);
        const chatSnap = await chatRef.get();

        if (!chatSnap.exists || !(chatSnap.data().members || []).includes(current.uid)) {
            alert("Chat access nahi mila.");
            showMessages();
            return;
        }

        rajanActiveChatId = chatId;

        document.body.className = "home-page";
        document.body.innerHTML = `
          <div class="home-header">
            <h1 id="chatTitle"></h1>
            <span onclick="showMessages()">BACK</span>
          </div>
          <div id="chatStatus"></div>
          <div id="chatMessages">Messages load ho rahe hain...</div>
          <div class="chat-input-area">
            <input id="chatText" maxlength="2000" placeholder="Message likhein">
            <button id="sendChatBtn">SEND</button>
          </div>
        `;

        document.getElementById("chatTitle").textContent = "@" + (otherUsername || "User");

        document.getElementById("sendChatBtn").onclick = () => sendChatMessage(chatId);
        document.getElementById("chatText").addEventListener("keydown", event => {
            if (event.key === "Enter") sendChatMessage(chatId);
        });

        await chatRef.update({
            [`lastReadAt.${current.uid}`]: firebase.firestore.FieldValue.serverTimestamp()
        });

        rajanChatInfoUnsub = chatRef.onSnapshot(doc => {
            if (!doc.exists || rajanActiveChatId !== chatId) return;

            const data = doc.data();
            const status = document.getElementById("chatStatus");
            if (status) {
                const otherUid = (data.members || []).find(id => id !== current.uid);
                const otherRead = rajanTimeValue(data.lastReadAt && data.lastReadAt[otherUid]);
                status.textContent = otherRead ? "Read status available" : "";
            }
        });

        loadChatMessages(chatId);
    } catch (error) {
        console.error("Open chat error:", error);
        alert("Chat open error: " + error.message);
    }
}

function loadChatMessages(chatId) {
    const current = auth.currentUser;
    if (!current) return;

    const area = document.getElementById("chatMessages");
    if (!area) return;

    if (rajanMessagesUnsub) {
        rajanMessagesUnsub();
        rajanMessagesUnsub = null;
    }

    const chatRef = db.collection("chats").doc(chatId);

    rajanMessagesUnsub = chatRef.collection("messages")
        .orderBy("createdAt")
        .limit(100)
        .onSnapshot(async snapshot => {
            if (rajanActiveChatId !== chatId) return;

            const currentArea = document.getElementById("chatMessages");
            if (!currentArea) return;

            currentArea.replaceChildren();

            if (snapshot.empty) {
                currentArea.textContent = "Abhi koi message nahi hai.";
                return;
            }

            const chatSnap = await chatRef.get();
            const chatData = chatSnap.exists ? chatSnap.data() : {};
            const otherUid = (chatData.members || []).find(id => id !== current.uid);
            const otherReadAt = rajanTimeValue(
                chatData.lastReadAt && chatData.lastReadAt[otherUid]
            );

            snapshot.forEach(doc => {
                const data = doc.data();
                const line = document.createElement("p");
                const ownMessage = data.senderId === current.uid;

                line.textContent = (ownMessage ? "You: " : "User: ") + (data.text || "");

                if (ownMessage && rajanTimeValue(data.createdAt) &&
                    otherReadAt >= rajanTimeValue(data.createdAt)) {
                    line.textContent += "  ✓✓ Seen";
                }

                currentArea.appendChild(line);
            });

            currentArea.scrollTop = currentArea.scrollHeight;

            const latest = snapshot.docs[snapshot.docs.length - 1];
            if (latest && latest.data().senderId !== current.uid) {
                const lastRead = rajanTimeValue(
                    chatData.lastReadAt && chatData.lastReadAt[current.uid]
                );
                if (rajanTimeValue(latest.data().createdAt) > lastRead) {
                    chatRef.update({
                        [`lastReadAt.${current.uid}`]:
                            firebase.firestore.FieldValue.serverTimestamp()
                    }).catch(error => console.warn("Read status update:", error));
                }
            }
        }, error => {
            const currentArea = document.getElementById("chatMessages");
            if (currentArea) currentArea.textContent = "Message load error: " + error.message;
        });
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
    if (sendButton) sendButton.disabled = true;

    try {
        const chatRef = db.collection("chats").doc(chatId);
        const chatSnap = await chatRef.get();

        if (!chatSnap.exists || !(chatSnap.data().members || []).includes(current.uid)) {
            throw new Error("Aap is chat ke member nahi hain.");
        }

        await chatRef.collection("messages").add({
            senderId: current.uid,
            text: messageText,
            createdAt: firebase.firestore.FieldValue.serverTimestamp()
        });

        await chatRef.update({
            lastMessage: messageText,
            lastSenderId: current.uid,
            lastMessageAt: firebase.firestore.FieldValue.serverTimestamp(),
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        });

        input.value = "";
    } catch (error) {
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
async function handleFor(uid) {
    const found=await db.collection('usernames').where('uid','==',uid).limit(1).get();
    return found.docs[0]?.id || '';
}
async function publicCard(uid) {
    const name=await handleFor(uid);
    if(!name) throw Error('Profile is unavailable.');
    const d=panel('@'+name);
    addRajanFollow(d,uid);
    if(uid!==auth.currentUser.uid) d.append(rajanSocialButton('Message',()=>{document.querySelectorAll('dialog').forEach(x=>x.close());return openChatWithUser(uid,name)}));
    d.append(rajanSocialButton('Followers',()=>peopleList(uid,'followingId')),rajanSocialButton('Following',()=>peopleList(uid,'followerId')));
    d.append(element('h3','Photos'));
    const grid=element('div',null,'rs-grid');
    d.append(grid);
    const posts=await db.collection('posts').where('userId','==',uid).limit(12).get();
    posts.forEach(p=>{
        const data=p.data();
        if(!/^data:image\/jpeg;base64,/.test(data.mediaData)) return;
        const img=element('img');
        img.src=data.mediaData;
        img.alt=data.caption||'Photo by @'+name;
        const b=rajanSocialButton('',()=>{const view=panel('@'+name);view.append(img.cloneNode(),element('p',data.caption));addRajanActivity(view,'posts',p.id,data)});
        b.append(img);grid.append(b);
    });
    if(!grid.children.length) grid.textContent='No photos yet.';
}
async function peopleList(uid,field) {
    const inbound=field==='followingId';
    const d=panel(inbound?'Followers':'Following');
    const rows=element('div');
    const more=rajanSocialButton('Show more',load);
    d.append(rows,more);
    let cursor;
    async function load(){
        let q=db.collection('follows').where(field,'==',uid).limit(15);
        if(cursor) q=q.startAfter(cursor);
        const snap=await q.get();
        const ids=snap.docs.map(x=>x.data()[inbound?'followerId':'followingId']);
        const names=await Promise.all(ids.map(handleFor));
        ids.forEach((id,i)=>{
            const row=element('div',null,'rs-row');
            row.append(rajanSocialButton('@'+(names[i]||'unknown'),()=>publicCard(id)));
            addRajanFollow(row,id);
            rows.append(row);
        });
        if(!rows.children.length) rows.textContent='No accounts yet.';
        cursor=snap.docs.at(-1);more.hidden=snap.size<15;
    }
    more.disabled=true;
    try{await load()}finally{more.disabled=false}
}
// Read existing activity on demand. No client may write notifications for another user.
async function activityInbox(){
    const d=panel('Notifications'),uid=auth.currentUser.uid;
    const status=element('p','Checking recent activity…');
    d.append(status);
    try{
        const events=[];
        const add=(actor,label,data)=>{
            if(actor!==uid) events.push({actor,label,time:data.createdAt?.toMillis()||0});
        };
        const follows=await db.collection('follows').where('followingId','==',uid).limit(30).get();
        follows.forEach(f=>add(f.data().followerId,'followed you',f.data()));
        await Promise.all(['posts','reels'].map(async kind=>{
            const feed=await db.collection(kind).orderBy('createdAt','desc').limit(20).get();
            const mine=feed.docs.filter(doc=>doc.data().userId===uid).slice(0,5);
            await Promise.all(mine.map(async doc=>{
                const label=kind==='posts'?'photo':'reel';
                await Promise.all(['likes','comments'].map(async action=>{
                    const records=await doc.ref.collection(action).orderBy('createdAt','desc').limit(5).get();
                    records.forEach(r=>action==='likes'?add(r.id,'liked your '+label,r.data()):add(r.data().userId,'commented on your '+label+' · '+r.data().text.slice(0,80),r.data()));
                }));
            }));
        }));
        if(!d.isConnected||auth.currentUser?.uid!==uid)return;
        const recent=events.sort((a,b)=>b.time-a.time).slice(0,20);
        status.textContent=recent.length?'Recent follows and activity on your latest posts in the feed.':'No recent activity.';
        const names=new Map();
        for(const e of recent){
            if(!d.isConnected)return;
            if(!names.has(e.actor)) names.set(e.actor,await handleFor(e.actor));
            const item=rajanSocialButton('@'+(names.get(e.actor)||'unknown')+' '+e.label,()=>publicCard(e.actor));
            item.className='rs-event';
            item.append(element('small',new Date(e.time).toLocaleString()));
            d.append(item);
        }
    }catch(err){status.textContent='Could not load notifications. '+err.message}
}
const storyDay=86400000;
async function saveStory(photo,reelId){
    const user=rajanSocialUser(),username=await handleFor(user.uid);
    if(!username)throw Error('Set up a username first.');
    await db.collection('stories').doc(user.uid).set({username,photo,reelId,createdAt:firebase.firestore.FieldValue.serverTimestamp()});
}
async function uploadRajanStory(input){
    const file=input.files[0];if(!file)return;
    input.value='';
    if(!confirm('Share this photo with verified members for 24 hours? It replaces your current story.'))return;
    const b=document.getElementById('addStoryButton');b.disabled=true;
    try{await saveStory(await rajanCompressImage(file),null);await renderRajanStories()}
    catch(err){alert('Story failed: '+err.message)}finally{b.disabled=false}
}
async function renderRajanStories(){
    const list=document.getElementById('storiesList');
    if(!list)return;
    list.replaceChildren(list.querySelector('#addStoryButton'));
    try{
        const stories=await db.collection('stories').where('createdAt','>',new Date(Date.now()-storyDay+60000)).orderBy('createdAt','desc').limit(20).get({source:'server'});
        if(!list.isConnected)return;
        for(const doc of stories.docs){
            const data=doc.data();
            const item=rajanSocialButton('',()=>viewRajanStory(doc.ref));
            item.className='story';
            const thumb=element('img');
            if(data.photo){thumb.src=data.photo;thumb.alt='';item.append(thumb)}
            else item.append(element('strong','▶'));
            item.append(element('small','@'+data.username));
            list.append(item);
            setTimeout(()=>item.remove(),Math.max(0,data.createdAt.toMillis()+storyDay-Date.now()));
        }
    }catch(err){list.append(element('small','Stories unavailable. Refresh to try again.'))}
}
async function viewRajanStory(ref){
    const snap=await ref.get({source:'server'});
    const data=snap.data();
    if(!data||Date.now()>=data.createdAt.toMillis()+storyDay)throw Error('Story expired.');
    const d=panel('@'+data.username);
    const timer=setTimeout(()=>d.close(),data.createdAt.toMillis()+storyDay-Date.now());
    d.addEventListener('close',()=>clearTimeout(timer));
    if(data.photo){
        const img=element('img');img.src=data.photo;img.alt='Story';d.append(img);
    }else{
        const r=await db.collection('reels').doc(data.reelId).get();
        if(!r.exists||r.data().userId!==ref.id){d.append(element('p','Reel unavailable'));return}
        const x=r.data(),video=element('video');
        const url=validRajanStoragePath(x.storagePath,x.userId)?await rajanReelViewUrl(auth.currentUser,r.id,x.storagePath):x.videoUrl;
        if(!d.open||!/^https:\/\//.test(url))return;
        video.controls=true;video.playsInline=true;video.muted=true;video.src=url;d.append(video);video.play().catch(()=>{});
    }
    if(ref.id===auth.currentUser.uid)d.append(rajanSocialButton('Remove story',async()=>{
        if(!confirm('Remove your story?'))return;
        await db.runTransaction(async tx=>{
            const latest=await tx.get(ref);
            if(!latest.data()?.createdAt.isEqual(data.createdAt))throw Error('Story changed. Refresh first.');
            tx.delete(ref);
        });d.close();renderRajanStories();
    }));
}
let cinemaObserver,cinemaActive;
function stopCinema(){
    cinemaObserver?.disconnect();cinemaObserver=null;
    cinemaActive?.pause();cinemaActive=null;
}
function watchVideo(video){
    if(!window.IntersectionObserver)return;
    cinemaObserver??=new IntersectionObserver(entries=>{
        for(const e of entries){
            const v=e.target;
            if(!v.isConnected||e.intersectionRatio<0.6||document.hidden){
                v.pause();if(cinemaActive===v)cinemaActive=null;continue;
            }
            if(cinemaActive!==v)cinemaActive?.pause();
            cinemaActive=v;
            if(matchMedia('(prefers-reduced-motion: reduce)').matches||navigator.connection?.saveData)continue;
            if(v.getAttribute('src'))v.play().catch(()=>{});
            else {const b=v.closest('article').querySelector('.load-reel');if(b&&!b.disabled&&b.textContent==='LOAD VIDEO')b.click()}
        }
    },{threshold:[0,.6]});
    cinemaObserver.observe(video);
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)cinemaActive?.pause()});
function openCinema(){
    const list=document.getElementById('reelsList');
    if(!list?.querySelector('video'))return;
    const exit=rajanSocialButton('Exit',()=>{list.classList.remove('rs-cinema');exit.remove();if(document.fullscreenElement===list)document.exitFullscreen().catch(()=>{})});
    exit.className='rs-exit';list.append(exit);list.classList.add('rs-cinema');
    list.requestFullscreen?.().catch(()=>{});
    list.onfullscreenchange=()=>{if(!document.fullscreenElement){list.classList.remove('rs-cinema');exit.remove()}};
}

function rajanNav(active) {
    const items = [
        ['Home', 'showHome()', 'M3 10 12 3l9 7v11h-6v-7H9v7H3Z'],
        ['Reels', 'showReels()', 'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2ZM3 8h18M8 3l3 5m3-5 3 5m-7 3v7l6-3.5Z'],
        ['Create', 'rajanCreate()', 'M5 12h14M12 5v14'],
        ['Search', 'showSearch()', 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM16 16l5 5'],
        ['Profile', 'showProfile()', 'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21a8 7 0 0 1 16 0Z']
    ];
    if (active === 'Profile' || active === 'Messages') {
        items[2] = ['Messages', 'showMessages()', 'M3 4h18v13H9l-6 4ZM7 9h10M7 13h6'];
    }
    return '<nav class="bottom-nav" aria-label="Main">' + items.map(([name,action,path]) =>
        '<button type="button" ' + (name === active ? 'aria-current="page"' : 'onclick="' + action + '"') + '>' +
        '<svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="' + path + '"/></svg>' + name + '</button>'
    ).join('') + '</nav>';
}

function rajanCreate() {
    const composer = document.querySelector('details.composer');
    if (composer) {
        composer.open = true;
        composer.scrollIntoView({block: 'start'});
        composer.querySelector('summary').focus({preventScroll:true});
        return;
    }
    if (!document.getElementById('media')) showHome();
    const input = document.getElementById('media');
    input?.scrollIntoView({block:'center'});
    input?.click();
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
            votes.where('option', '==', o.key).limit(101).get()));
        if (!box.isConnected || auth.currentUser?.uid !== user.uid) return;
        const total = a.size + b.size;
        const exact = a.size <= 100 && b.size <= 100;
        [a.size, b.size].forEach((size, i) => {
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
