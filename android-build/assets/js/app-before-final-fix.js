
async function signup() {
  const email = document.getElementById("username").value.trim();
  const password = document.getElementById("password").value;
  const displayName = document.getElementById("displayName").value.trim();
  const username = document.getElementById("newUsername").value.trim().toLowerCase();

  if (!email || !password || !displayName || !username) {
    alert("Sabhi fields bhariye");
    return;
  }

  if (!/^[a-z0-9_]{3,20}$/.test(username)) {
    alert("Username 3-20 characters ka ho. Sirf a-z, 0-9 aur underscore use karein.");
    return;
  }

  try {
    const result = await auth.createUserWithEmailAndPassword(email, password);
    const uid = result.user.uid;

    const usernameRef = db.collection("usernames").doc(username);
    const userRef = db.collection("users").doc(uid);

    await db.runTransaction(async (transaction) => {
      const usernameDoc = await transaction.get(usernameRef);

      if (usernameDoc.exists) {
        throw new Error("Ye username pehle se liya ja chuka hai.");
      }

      transaction.set(usernameRef, {
        uid: uid,
        username: username
      });

      transaction.set(userRef, {
        uid: uid,
        email: result.user.email,
        displayName: displayName,
        username: username,
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      });
    });

    localStorage.setItem("rajan_user", displayName);
    localStorage.setItem("rajan_username", username);
    showHome();

  } catch (error) {
    alert(error.message);
  }
}

async function login() {
  const u = document.getElementById("username").value.trim();
  const p = document.getElementById("password").value;

  if (!u || !p) {
    alert("Email aur Password bhariye");
    return;
  }

  try {
    const result = await auth.signInWithEmailAndPassword(u, p);
    const userRef = db.collection("users").doc(result.user.uid);
    const userDoc = await userRef.get();

    if (!userDoc.exists) {
      await userRef.set({
        email: result.user.email,
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      });
    }

    localStorage.setItem("rajan_user", result.user.email);
    showHome();
  } catch (error) {
    alert(error.message);
  }
}

function showHome() {
    let user = localStorage.getItem("rajan_user") || "User";

    document.body.className = "home-page";

    document.body.innerHTML = `
    <div class="home-header">
      <h1>RAJAN SOCIAL</h1>
      <span onclick="showMessages()">Messages</span>
    </div>

    <h3>Stories</h3>

    <div class="stories">
      <div class="story">ADD</div>
      <div class="story">USER</div>
      <div class="story">USER</div>
      <div class="story">USER</div>
    </div>

    <h2>Welcome ${user}</h2>

    <div class="upload-box">
      <h3>Create Post</h3>
      <input type="file" id="media" accept="image/*,video/*">
      <textarea id="caption" placeholder="Write a caption..."></textarea>
      <button onclick="uploadPost()">SHARE POST</button>
    </div>

    <div id="feed"></div>

    <div class="bottom-nav">
      <span>HOME</span>
      <span onclick="showReels()">REELS</span>
      <span onclick="document.getElementById('media').click()">UPLOAD</span>
      <span onclick="showSearch()">SEARCH</span>
      <span onclick="showProfile()">PROFILE</span>
    </div>
    `;
}

function uploadPost() {
    let file = document.getElementById("media").files[0];
    let caption = document.getElementById("caption").value;

    if (!file) {
        alert("Pehle photo ya video select karein");
        return;
    }

    if (file.size > 15 * 1024 * 1024) {
        alert("File 15 MB se chhoti honi chahiye");
        return;
    }

    if (!file.type.startsWith("image/") &&
        !file.type.startsWith("video/")) {
        alert("Sirf photo ya video upload karein");
        return;
    }

    let reader = new FileReader();

    reader.onload = function(e) {
        let media = file.type.startsWith("video/")
        ? `<video src="${e.target.result}" controls></video>`
        : `<img src="${e.target.result}">`;

        let post = document.createElement("div");
        post.className = "post";

        let title = document.createElement("h3");
        title.textContent = localStorage.getItem("rajan_user");

        let description = document.createElement("p");
        description.textContent = caption;

        let actions = document.createElement("div");
        actions.innerHTML = `
        <button onclick="likePost(this)">LIKE</button>
        <button onclick="commentPost()">COMMENT</button>
        `;

        let content = document.createElement("div");
        content.innerHTML = media;

        post.append(title, content, description, actions);

        document.getElementById("feed").prepend(post);

        document.getElementById("media").value = "";
        document.getElementById("caption").value = "";

        alert("Post uploaded successfully!");
    };

    reader.readAsDataURL(file);
}

function likePost(btn) {
    btn.innerText = btn.innerText === "LIKE" ? "LIKED" : "LIKE";
}

function commentPost() {
    let comment = prompt("Write your comment:");
    if (comment) alert("Comment: " + comment);
}

function showReels() {
    let videos = document.querySelectorAll("#feed video");
    document.body.className = "home-page";

    document.body.innerHTML = `
    <div class="home-header">
      <h1>RAJAN REELS</h1>
      <span onclick="showHome()">HOME</span>
    </div>

    <h3>Watch Videos</h3>
    <div id="reelsList" class="reels-container"></div>

    <div class="bottom-nav">
      <span onclick="showHome()">HOME</span>
      <span>REELS</span>
      <span onclick="showHome()">UPLOAD</span>
      <span onclick="showSearch()">SEARCH</span>
      <span>PROFILE</span>
    </div>
    `;


    if (!videos.length) {
        document.getElementById("reelsList").innerHTML =
        "<p>No Reels Yet! Upload a video first.</p>";
        return;
    }

    videos.forEach(video => {
        let card = document.createElement("div");
        card.className = "reel-card";

        let copy = document.createElement("video");
        copy.src = video.src;
        copy.controls = true;
        copy.loop = true;
        copy.playsInline = true;

        let caption = document.createElement("p");
        caption.textContent = "RAJAN SOCIAL";

        let like = document.createElement("button");
        like.textContent = "LIKE";
        like.onclick = function() {
            this.textContent =
            this.textContent === "LIKE" ? "LIKED" : "LIKE";
        };

        card.append(copy, caption, like);
        document.getElementById("reelsList").appendChild(card);
    });
}

function showProfile() {
    let user = localStorage.getItem("rajan_user") || "User";
    let bio = localStorage.getItem("rajan_bio") || "Welcome to RAJAN SOCIAL";

    document.body.className = "home-page";

    document.body.innerHTML = `
    <div class="home-header">
      <h1>RAJAN SOCIAL</h1>
      <span>PROFILE</span>
    </div>

    <div class="profile-box">
      <div class="profile-pic">👤</div>
      <h2>${user}</h2>
      <p id="bioText">${bio}</p>

      <div class="profile-stats">
        <div><strong>0</strong>Posts</div>
        <div><strong>0</strong>Followers</div>
        <div><strong>0</strong>Following</div>
      </div>

      <input id="newBio" placeholder="Write your bio">
      <button onclick="saveBio()">EDIT PROFILE</button>
    </div>

    <div class="bottom-nav">
      <span onclick="showHome()">HOME</span>
      <span onclick="showReels()">REELS</span>
      <span onclick="showHome()">UPLOAD</span>
      <span onclick="showSearch()">SEARCH</span>
      <span onclick="showProfile()">PROFILE</span>
    </div>
    `;
}

function saveBio() {
    let bio = document.getElementById("newBio").value.trim();

    if (!bio) {
        alert("Bio likhiye!");
        return;
    }

    localStorage.setItem("rajan_bio", bio);
    showProfile();
    alert("Profile updated!");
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


// ================= SEARCH USERS =================

function showSearch() {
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
      <div class="bottom-nav">
        <span onclick="showHome()">HOME</span>
        <span onclick="showReels()">REELS</span>
        <span onclick="showHome()">UPLOAD</span>
        <span onclick="showSearch()">SEARCH</span>
        <span onclick="showProfile()">PROFILE</span>
      </div>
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

            item.append(name, button);
            results.appendChild(item);
        });
    } catch (error) {
        alert("Search error: " + error.message);
    }
}

// ================= PRIVATE MESSAGES =================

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
    const chatId = members.join("_");
    const chatRef = db.collection("chats").doc(chatId);

    try {
        const chatDoc = await chatRef.get();

        if (!chatDoc.exists) {
            await chatRef.set({
                members: members,
                usernames: {
                    [current.uid]: localStorage.getItem("rajan_username") || "You",
                    [otherUid]: otherUsername
                },
                createdAt: firebase.firestore.FieldValue.serverTimestamp(),
                updatedAt: firebase.firestore.FieldValue.serverTimestamp()
            });
        }

        showChat(chatId, otherUsername);
    } catch (error) {
        alert("Chat error: " + error.message);
    }
}

async function showMessages() {
    const current = auth.currentUser;

    if (!current) {
        alert("Pehle login karein");
        return;
    }

    document.body.className = "home-page";
    document.body.innerHTML = `
      <div class="home-header">
        <h1>MESSAGES</h1>
        <span onclick="showHome()">HOME</span>
      </div>
      <div id="chatList">Chats load ho rahe hain...</div>
      <div class="bottom-nav">
        <span onclick="showHome()">HOME</span>
        <span onclick="showReels()">REELS</span>
        <span onclick="showHome()">UPLOAD</span>
        <span onclick="showSearch()">SEARCH</span>
        <span onclick="showProfile()">PROFILE</span>
      </div>
    `;

    try {
        const snapshot = await db.collection("chats")
            .where("members", "array-contains", current.uid)
            .limit(50)
            .get();

        const list = document.getElementById("chatList");
        list.replaceChildren();

        if (snapshot.empty) {
            list.textContent = "Abhi koi chat nahi hai. Search se user dhoondhein.";
            return;
        }

        snapshot.forEach(doc => {
            const data = doc.data();
            const otherUid = (data.members || []).find(id => id !== current.uid);
            const username = (data.usernames && data.usernames[otherUid]) || "User";

            const button = document.createElement("button");
            button.textContent = "@" + username;
            button.onclick = () => showChat(doc.id, username);
            list.appendChild(button);
        });
    } catch (error) {
        document.getElementById("chatList").textContent =
            "Messages error: " + error.message;
    }
}

async function showChat(chatId, otherUsername) {
    document.body.className = "home-page";
    document.body.innerHTML = `
      <div class="home-header">
        <h1>@${otherUsername}</h1>
        <span onclick="showMessages()">BACK</span>
      </div>
      <div id="chatMessages">Messages load ho rahe hain...</div>
      <div>
        <input id="chatText" placeholder="Message likhein">
        <button onclick="sendChatMessage('${chatId}')">SEND</button>
      </div>
    `;

    await loadChatMessages(chatId);
}

async function loadChatMessages(chatId) {
    const area = document.getElementById("chatMessages");
    if (!area) return;

    try {
        const snapshot = await db.collection("chats").doc(chatId)
            .collection("messages")
            .orderBy("createdAt")
            .limit(100)
            .get();

        area.replaceChildren();

        if (snapshot.empty) {
            area.textContent = "Abhi koi message nahi hai.";
            return;
        }

        snapshot.forEach(doc => {
            const data = doc.data();
            const line = document.createElement("p");
            line.textContent =
                (data.senderId === auth.currentUser.uid ? "You: " : "User: ") +
                (data.text || "");
            area.appendChild(line);
        });
    } catch (error) {
        area.textContent = "Message load error: " + error.message;
    }
}

async function sendChatMessage(chatId) {
    const input = document.getElementById("chatText");
    const text = input.value.trim();

    if (!text) return;
    if (text.length > 2000) {
        alert("Message 2000 characters se chhota rakhein.");
        return;
    }

    const current = auth.currentUser;
    if (!current) {
        alert("Pehle login karein");
        return;
    }

    try {
        const chatRef = db.collection("chats").doc(chatId);

        await chatRef.collection("messages").add({
            senderId: current.uid,
            text: text,
            createdAt: firebase.firestore.FieldValue.serverTimestamp()
        });

        await chatRef.update({
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        });

        input.value = "";
        await loadChatMessages(chatId);
    } catch (error) {
        alert("Message send error: " + error.message);
    }
}
