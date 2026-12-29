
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
      <span>Messages</span>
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
      <span>SEARCH</span>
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
      <span>SEARCH</span>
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
      <span>SEARCH</span>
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
