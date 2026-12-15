// Mickey Friends Chat starter frontend.
// The API server is expected at http://127.0.0.1:4000 when running on the same Android phone.
const API = "http://127.0.0.1:4000";
const $ = (id) => document.getElementById(id);
let signupMode = false;
let currentUser = null;

let privateSocket = null;

function connectPrivateSocket() {
  const token = localStorage.getItem("mickeyToken");
  if (!token || typeof io !== "function") return;

  if (privateSocket) privateSocket.disconnect();

  privateSocket = io(API, { auth: { token } });

  privateSocket.on("private:message", message => {
    if (
      activeChatFriend &&
      (message.senderId === activeChatFriend.id ||
       message.receiverId === activeChatFriend.id)
    ) {
      loadPrivateMessages();
    }

    if (
      message.senderId !== currentUser?.id &&
      (!activeChatFriend || message.senderId !== activeChatFriend.id) &&
      "Notification" in window &&
      Notification.permission === "granted"
    ) {
      new Notification("Mickey Friends Chat 💙", {
        body: (message.sender?.name || "Friend") + ": " + message.body
      });
    }
  });
}


function showMessage(message, isError=false) {
  $("auth-message").textContent = message;
  $("auth-message").style.color = isError ? "#ff9cac" : "#9beaff";
}
function setAuthMode(signup) {
  signupMode = signup;
  $("login-form").classList.toggle("hidden", signup);
  $("signup-form").classList.toggle("hidden", !signup);
  $("auth-title").textContent = signup ? "Create Your Account" : "Welcome Back!";
  $("switch-prompt").textContent = signup ? "Already have an account?" : "New to Mickey?";
  $("switch-auth").textContent = signup ? "Login" : "Sign Up";
  showMessage("");
}
$("switch-auth").addEventListener("click", () => setAuthMode(!signupMode));

$("show-owner-login")?.addEventListener("click", () => {
  $("login-form").classList.add("hidden");
  $("signup-form").classList.add("hidden");
  $("recovery-panel").classList.add("hidden");
  $("owner-login-form").classList.remove("hidden");
  $("auth-title").textContent = "MICKEY Owner Login";
  $("switch-line").classList.add("hidden");
  showMessage("");
});

$("owner-login-back")?.addEventListener("click", () => {
  $("owner-login-form").classList.add("hidden");
  $("login-form").classList.remove("hidden");
  $("switch-line").classList.remove("hidden");
  $("auth-title").textContent = "Welcome Back!";
});


async function apiPost(path, data) {
  const response = await fetch(API + path, {
    method: "POST",
    headers: {"Content-Type":"application/json"},
    body: JSON.stringify(data)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || result.message || "Request failed");
  return result;
}


$("owner-login-form")?.addEventListener("submit", async (event) => {
  event.preventDefault();
  $("owner-login-message").textContent = "Signing in…";
  try {
    const result = await apiPost("/api/owner/login", {
      email: $("owner-email").value.trim(),
      password: $("owner-password").value
    });
    localStorage.setItem("mickeyOwnerToken", result.token);
    $("auth").classList.add("hidden");
    $("home").classList.add("hidden");
    $("owner-dashboard").classList.remove("hidden");
    $("owner-login-message").textContent = "";
  } catch (error) {
    $("owner-login-message").textContent = error.message;
  }
});

$("owner-logout")?.addEventListener("click", () => {
  localStorage.removeItem("mickeyOwnerToken");
  $("owner-dashboard").classList.add("hidden");
  $("auth").classList.remove("hidden");
  $("owner-login-form").classList.add("hidden");
  $("login-form").classList.remove("hidden");
  $("switch-line").classList.remove("hidden");
  $("auth-title").textContent = "Welcome Back!";
  $("owner-password").value = "";
});

$("login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  showMessage("Signing in…");
  try {
    const result = await apiPost("/api/auth/login", {
      email: $("login-email").value.trim(),
      password: $("login-password").value
    });
    localStorage.setItem("mickeyToken", result.token);
    currentUser = result.user;
    openHome();
  } catch (error) { showMessage(error.message, true); }
});

$("signup-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = $("signup-name").value.trim();
  const email = $("signup-email").value.trim();
  const password = $("signup-password").value;
  if (password !== $("signup-confirm").value) return showMessage("Passwords do not match.", true);
  if (!$("terms").checked) return showMessage("Please accept the terms to continue.", true);
  const username = (email.split("@")[0] || "mickey").replace(/[^a-zA-Z0-9_]/g,"").slice(0,20) || "mickey";
  showMessage("Creating your account…");
  try {
    const result = await apiPost("/api/auth/register", {name, username, email, password});
    localStorage.setItem("mickeyToken", result.token);
    currentUser = result.user;
    openHome();
  } catch (error) { showMessage(error.message, true); }
});

function renderAvatar(element, avatarUrl, fallback) {
  element.replaceChildren();
  if (avatarUrl) {
    const image = document.createElement("img");
    image.src = API + avatarUrl;
    image.alt = "Profile photo";
    image.style.width = "100%";
    image.style.height = "100%";
    image.style.objectFit = "cover";
    image.style.borderRadius = "50%";
    element.append(image);
  } else {
    element.textContent = fallback;
  }
}

function openHome() {
  $("auth").classList.add("hidden");
  $("home").classList.remove("hidden");
  const name = currentUser?.name || "Mickey";
  $("profile-name").textContent = name;
  $("profile-handle").textContent = "@" + (currentUser?.username || "mickey");
  renderAvatar($("profile-initial"), currentUser?.avatarUrl, name.charAt(0).toUpperCase());
  connectPrivateSocket();
  loadDynamicStories();
  loadFeed();
  document.dispatchEvent(new Event("mickey:home-open"));
}
$("profile-photo-input")?.addEventListener("change", async event => {
  const file = event.target.files?.[0];
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    alert("Please select an image.");
    event.target.value = "";
    return;
  }

  const form = new FormData();
  form.append("media", file);

  try {
    const response = await fetch(API + "/api/profile/photo", {
      method: "POST",
      headers: {"Authorization": "Bearer " + localStorage.getItem("mickeyToken")},
      body: form
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Photo upload failed.");

    currentUser = result.user;
    renderAvatar($("profile-initial"), currentUser.avatarUrl, currentUser.name.charAt(0).toUpperCase());
    await loadDynamicStories();
    alert("Profile photo updated! 💙");
  } catch (error) {
    alert(error.message);
  }
  event.target.value = "";
});

document.querySelectorAll(".bottom-nav button").forEach(button => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".bottom-nav button").forEach(b => b.classList.remove("active"));
    button.classList.add("active");

    const tab = button.dataset.tab;

    $("friends-screen").classList.add("hidden");
    $("private-chat-screen").classList.add("hidden");
    $("calls-screen").classList.add("hidden");
    $("menu-panel").classList.add("hidden");

    const feedElements = [
      document.querySelector(".topbar"),
      document.querySelector(".stories"),
      document.querySelector(".feed-heading"),
      ...document.querySelectorAll(".post,.section-title,.reels")
    ];

    feedElements.forEach(el => {
      if (el) el.classList.toggle("hidden", tab !== "feed");
    });

    if (tab === "chat") {
      openFriendsScreen();
    } else if (tab === "menu") {
      $("menu-panel").classList.remove("hidden");
    } else if (tab === "calls") {
      $("calls-screen").classList.remove("hidden");
    }
  });
});

const friendsScreen = $("friends-screen");

async function friendsApi(path, options={}) {
  const token = localStorage.getItem("mickeyToken");
  const response = await fetch(API + path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      "Authorization": "Bearer " + token,
      ...(options.headers || {})
    }
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Request failed");
  return result;
}


async function loadFeed() {
  const area = $("dynamic-feed");
  if (!area) return;

  try {
    const data = await friendsApi("/api/posts");
    area.replaceChildren();

    if (!data.posts?.length) {
      area.textContent = "No posts yet. Your friends' posts will appear here! 💙";
      return;
    }

    data.posts.forEach(post => {
      const card = document.createElement("article");
      card.className = "post";
      card.dataset.postId = post.id;

      const user = document.createElement("div");
      user.className = "post-user";

      const avatar = document.createElement("div");
      avatar.className = "avatar mini";
      avatar.textContent = (post.author?.name || "M").charAt(0).toUpperCase();

      const info = document.createElement("div");
      const name = document.createElement("b");
      name.textContent = post.author?.name || "Mickey Friend";
      const time = document.createElement("small");
      time.textContent = post.createdAt ? new Date(post.createdAt).toLocaleString() : "";
      info.append(name, time);
      user.append(avatar, info);

      const caption = document.createElement("p");
      caption.textContent = post.caption || "";

      const actions = document.createElement("div");
      actions.className = "post-actions";

      const liked = (post.likes || []).includes(currentUser?.id);
      const buttons = [
        ["like", (liked ? "💙 " : "🤍 ") + (post.likes?.length || 0)],
        ["comment", "💬 " + (post.comments?.length || 0) + " Comment"],
        ["share", "↗ Share"],
        ["save", "♧ Save"]
      ];

      buttons.forEach(([action, label]) => {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.action = action;
        button.textContent = label;
        actions.append(button);
      });

      if (post.mediaUrl) {
        const mediaUrl = API + post.mediaUrl;
        let media;
        if (post.mediaType === "video") {
          media = document.createElement("video");
          media.controls = true;
          media.preload = "metadata";
        } else {
          media = document.createElement("img");
          media.alt = "Post photo";
          media.loading = "lazy";
        }
        media.src = mediaUrl;
        media.className = "post-media";
        card.append(user, caption, media, actions);
      } else {
        card.append(user, caption, actions);
      }

      (post.comments || []).slice(-3).forEach(comment => {
        const line = document.createElement("p");
        line.className = "post-comment";
        line.textContent = (comment.author?.name || "Friend") + ": " + comment.body;
        card.append(line);
      });

      area.append(card);
    });
  } catch (error) {
    area.textContent = "Feed load failed: " + error.message;
  }
}

$("dynamic-feed")?.addEventListener("click", async event => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;

  const card = button.closest("[data-post-id]");
  if (!card) return;

  const postId = encodeURIComponent(card.dataset.postId);
  const action = button.dataset.action;

  try {
    if (action === "like") {
      await friendsApi("/api/posts/" + postId + "/like", {method:"POST"});
      await loadFeed();
    } else if (action === "comment") {
      const body = prompt("Write your comment 💙");
      if (!body?.trim()) return;
      await friendsApi("/api/posts/" + postId + "/comments", {
        method:"POST", body:JSON.stringify({body:body.trim()})
      });
      await loadFeed();
    } else if (action === "save") {
      const result = await friendsApi("/api/posts/" + postId + "/save", {method:"POST"});
      alert(result.saved ? "Post saved! 💙" : "Post removed from Saved Posts.");
      await loadFeed();
    } else if (action === "share") {
      const link = location.href;
      if (navigator.share) {
        await navigator.share({title:"Mickey Friends Chat", text:"Check out this post! " + card.querySelector(".post-user b").textContent, url:link});
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(link);
        alert("Link copied! 💙");
      } else {
        alert("Sharing is not supported on this browser.");
      }
    }
  } catch (error) {
    alert(error.message || "Something went wrong.");
  }
});



$("new-post-media")?.addEventListener("change", () => {
  const file = $("new-post-media").files[0];
  const preview = $("post-media-preview");
  preview.replaceChildren();
  if (!file) return;

  const url = URL.createObjectURL(file);
  const media = document.createElement(
    file.type.startsWith("video/") ? "video" : "img"
  );
  media.src = url;
  if (media.tagName === "VIDEO") {
    media.controls = true;
  }
  media.style.maxWidth = "100%";
  media.style.maxHeight = "300px";
  media.style.borderRadius = "14px";
  preview.append(media);
});

$("create-post-button")?.addEventListener("click", () => {
  $("create-post-panel").classList.remove("hidden");
  $("new-post-caption").focus();
});

$("cancel-post-button")?.addEventListener("click", () => {
  $("create-post-panel").classList.add("hidden");
  $("post-status").textContent = "";
});

$("publish-post-button")?.addEventListener("click", async () => {
  const caption = $("new-post-caption").value.trim();
  const file = $("new-post-media")?.files[0];
  const status = $("post-status");
  if (!caption && !file) {
    status.textContent = "Write something or select a photo/video 💙";
    return;
  }

  const button = $("publish-post-button");
  button.disabled = true;
  status.textContent = "Publishing...";

  try {
    let media = {};
    if (file) {
      status.textContent = "Uploading photo/video...";
      const formData = new FormData();
      formData.append("media", file);
      const token = localStorage.getItem("mickeyToken");
      const response = await fetch(API + "/api/upload", {
        method: "POST",
        headers: {"Authorization": "Bearer " + token},
        body: formData
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Upload failed");
      media = result;
    }

    status.textContent = "Creating post...";
    await friendsApi("/api/posts", {
      method: "POST",
      body: JSON.stringify({caption, ...media})
    });
    $("new-post-caption").value = "";
    if ($("new-post-media")) $("new-post-media").value = "";
    if ($("post-media-preview")) $("post-media-preview").replaceChildren();
    $("create-post-panel").classList.add("hidden");
    status.textContent = "";
    await loadFeed();
    alert("Your post is published! 💙");
  } catch (error) {
    status.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

function friendCard(profile, actionText, action) {
  const card = document.createElement("div");
  card.className = "friend-card";

  const avatar = document.createElement("div");
  avatar.className = "avatar";
  renderAvatar(avatar, profile.avatarUrl, (profile.name || "?").charAt(0).toUpperCase());

  const info = document.createElement("div");
  info.className = "friend-info";
  const name = document.createElement("b");
  name.textContent = profile.name || "User";
  const username = document.createElement("small");
  username.textContent = "@" + (profile.username || "");
  info.append(name, username);
  card.append(avatar, info);

  if (actionText) {
    const button = document.createElement("button");
    button.className = "friend-action";
    button.textContent = actionText;
    button.addEventListener("click", action);
    card.append(button);
  }
  return card;
}

function setFriendsMessage(message, error=false) {
  $("friends-message").textContent = message;
  $("friends-message").style.color = error ? "#ff9cac" : "#9beaff";
}

async function loadDynamicStories() {
  const area = $("dynamic-stories");
  if (!area) return;

  try {
    const data = await friendsApi("/api/friends");
    area.replaceChildren();

    (data.friends || []).forEach(profile => {
      const story = document.createElement("div");
      story.className = "story";

      const avatar = document.createElement("div");
      avatar.className = "avatar";
      avatar.textContent = (profile.name || "?").charAt(0).toUpperCase();

      const name = document.createElement("small");
      name.textContent = profile.name || "Friend";

      story.append(avatar, name);
      area.append(story);
    });

    const you = document.createElement("div");
    you.className = "story";
    const avatar = document.createElement("div");
    avatar.className = "avatar you";
    avatar.textContent = "＋";
    const name = document.createElement("small");
    name.textContent = "You";
    you.append(avatar, name);
    area.append(you);
  } catch (error) {
    console.error("Stories loading failed:", error);
  }
}

async function loadFriendsData() {
  try {
    const [requestData, friendData] = await Promise.all([
      friendsApi("/api/friends/requests"),
      friendsApi("/api/friends")
    ]);

    const requests = $("friend-requests");
    const friends = $("my-friends");
    requests.replaceChildren();
    friends.replaceChildren();

    if (!requestData.requests.length) {
      requests.textContent = "No new friend requests.";
    }

    requestData.requests.forEach(request => {
      const card = friendCard(request.from, "Accept", async () => {
        try {
          await friendsApi("/api/friends/accept", {
            method: "POST",
            body: JSON.stringify({requestId: request.id})
          });
          setFriendsMessage("Friend request accepted! 💙");
          loadFriendsData();
        } catch (error) { setFriendsMessage(error.message, true); }
      });

      const reject = document.createElement("button");
      reject.className = "friend-action";
      reject.textContent = "Reject";
      reject.addEventListener("click", async () => {
        try {
          await friendsApi("/api/friends/reject", {
            method: "POST",
            body: JSON.stringify({requestId: request.id})
          });
          setFriendsMessage("Request rejected.");
          loadFriendsData();
        } catch (error) { setFriendsMessage(error.message, true); }
      });
      card.append(reject);
      requests.append(card);
    });

    if (!friendData.friends.length) {
      friends.textContent = "No friends added yet. Search above to find friends!";
    }
    friendData.friends.forEach(profile => {
      friends.append(friendCard(profile, "Message", () => openPrivateChat(profile)));
    });
  } catch (error) {
    setFriendsMessage(error.message, true);
  }
}


let activeChatFriend = null;

async function openPrivateChat(profile) {
  activeChatFriend = profile;
  $("friends-screen").classList.add("hidden");
  $("private-chat-screen").classList.remove("hidden");
  $("menu-panel").classList.add("hidden");
  document.querySelector(".topbar").classList.add("hidden");
  document.querySelector(".stories").classList.add("hidden");
  document.querySelector(".feed-heading").classList.add("hidden");
  document.querySelectorAll(".post,.section-title,.reels").forEach(el => el.classList.add("hidden"));
  $("private-chat-title").textContent = profile.name + " 💙";
  await loadPrivateMessages();
}

async function loadPrivateMessages() {
  if (!activeChatFriend) return;
  try {
    const data = await friendsApi("/api/chats/" + encodeURIComponent(activeChatFriend.id));
    const area = $("private-chat-messages");
    area.replaceChildren();

    data.messages.forEach(message => {
      const bubble = document.createElement("div");
      bubble.className = message.senderId === currentUser.id
        ? "private-message sent"
        : "private-message received";
      bubble.textContent = message.body;
      area.append(bubble);
    });
    area.scrollTop = area.scrollHeight;
    $("private-chat-status").textContent = "";
  } catch (error) {
    $("private-chat-status").textContent = error.message;
  }
}

$("private-chat-form").addEventListener("submit", async event => {
  event.preventDefault();
  const body = $("private-chat-input").value.trim();
  if (!body || !activeChatFriend) return;

  try {
    await friendsApi("/api/chats/" + encodeURIComponent(activeChatFriend.id), {
      method: "POST",
      body: JSON.stringify({body})
    });
    $("private-chat-input").value = "";
    await loadPrivateMessages();
  } catch (error) {
    $("private-chat-status").textContent = error.message;
  }
});

$("private-chat-back").addEventListener("click", () => {
  $("private-chat-screen").classList.add("hidden");
  $("friends-screen").classList.remove("hidden");
  activeChatFriend = null;
});

function openFriendsScreen() {
  $("menu-panel").classList.add("hidden");
  document.querySelector(".topbar").classList.add("hidden");
  document.querySelector(".stories").classList.add("hidden");
  document.querySelector(".feed-heading").classList.add("hidden");
  document.querySelectorAll(".post,.section-title,.reels").forEach(el => el.classList.add("hidden"));
  friendsScreen.classList.remove("hidden");
  loadFriendsData();
}

function closeFriendsScreen() {
  friendsScreen.classList.add("hidden");
  $("menu-panel").classList.remove("hidden");
}

$("friends-menu-button").addEventListener("click", openFriendsScreen);
$("feed-search-button").addEventListener("click", () => {
  openFriendsScreen();
  $("friend-search").focus();
});
$("friends-back").addEventListener("click", closeFriendsScreen);

$("friend-search-button").addEventListener("click", async () => {
  const query = $("friend-search").value.trim();
  const results = $("friend-search-results");
  results.replaceChildren();
  if (!query) return setFriendsMessage("Type a name or username to search.");

  try {
    const data = await friendsApi("/api/users/search?q=" + encodeURIComponent(query));
    if (!data.users.length) {
      results.textContent = "No users found.";
      return;
    }
    data.users.forEach(profile => {
      results.append(friendCard(profile, "＋ Add", async () => {
        try {
          await friendsApi("/api/friends/request", {
            method: "POST",
            body: JSON.stringify({userId: profile.id})
          });
          setFriendsMessage("Friend request sent! 💙");
        } catch (error) { setFriendsMessage(error.message, true); }
      }));
    });
    setFriendsMessage(data.users.length + " user(s) found.");
  } catch (error) { setFriendsMessage(error.message, true); }
});

$("logout").addEventListener("click", () => {
  localStorage.removeItem("mickeyToken");
  currentUser = null;
  $("home").classList.add("hidden");
  $("auth").classList.remove("hidden");
  $("menu-panel").classList.add("hidden");
  setAuthMode(false);
});
async function enableMickeyNotifications() {
  try {
    if (!("Notification" in window) || !("serviceWorker" in navigator)) {
      alert("This browser does not support notifications.");
      return;
    }
    if (!window.isSecureContext) {
      alert("Please open the app using http://127.0.0.1:8080");
      return;
    }
    let permission = Notification.permission;
    if (permission === "default") permission = await Notification.requestPermission();
    if (permission !== "granted") {
      alert("Please allow notifications in Chrome site settings.");
      return;
    }
    const registration = await navigator.serviceWorker.register("./service-worker.js");
    await navigator.serviceWorker.ready;
    await registration.showNotification("Mickey Friends Chat 💙", {
      body: "Notifications enabled successfully! 🔔",
      icon: "./assets/icon.png"
    });
    alert("Notifications enabled successfully! 💙");
  } catch (error) {
    alert("Notification error: " + error.message);
  }
}

window.enableMickeyNotifications = enableMickeyNotifications;
const notificationButton = document.getElementById("enable-notifications");

if (notificationButton) {
  notificationButton.addEventListener("click", async () => {
    await enableMickeyNotifications();
  });
}

function openMickeyExtraScreen(id) {
  ["menu-panel","friends-screen","private-chat-screen","calls-screen","privacy-screen","settings-screen","saved-posts-screen","help-support-screen"].forEach(x => document.getElementById(x)?.classList.add("hidden"));
  [".topbar",".stories",".feed-heading"].forEach(x => document.querySelector(x)?.classList.add("hidden"));
  document.querySelectorAll(".post,.section-title,.reels").forEach(x => x.classList.add("hidden"));
  document.getElementById(id)?.classList.remove("hidden");
}
function closeMickeyExtraScreen(id) {
  document.getElementById(id)?.classList.add("hidden");
  document.getElementById("menu-panel")?.classList.remove("hidden");
}
$("privacy-menu-button")?.addEventListener("click", async () => {
  openMickeyExtraScreen("privacy-screen");
  try {
    const d = await friendsApi("/api/privacy");
    const p = d.privacy || {};
    $("privacy-account").value = p.accountPrivacy || "public";
    $("privacy-messages").value = p.whoCanMessage || "friends";
    $("privacy-online").checked = p.showOnline !== false;
    $("privacy-profile").value = p.profileVisibility || "everyone";
    $("privacy-status").textContent = "Privacy settings loaded.";
  } catch(e) { $("privacy-status").textContent = e.message; }
});
$("privacy-back")?.addEventListener("click", () => closeMickeyExtraScreen("privacy-screen"));
$("privacy-save")?.addEventListener("click", async () => {
  try {
    await friendsApi("/api/privacy", {method:"PUT",body:JSON.stringify({
      accountPrivacy:$("privacy-account").value,
      whoCanMessage:$("privacy-messages").value,
      showOnline:$("privacy-online").checked,
      profileVisibility:$("privacy-profile").value
    })});
    $("privacy-status").textContent = "Privacy settings saved 💙";
  } catch(e) { $("privacy-status").textContent = e.message; }
});
$("settings-menu-button")?.addEventListener("click", () => {
  openMickeyExtraScreen("settings-screen");
  let s = {};
  try { s = JSON.parse(localStorage.getItem("mickeySettings") || "{}"); } catch {}
  $("setting-theme").value = s.theme || "dark";
  $("setting-language").value = s.language || "en";
  $("setting-sound").checked = s.sound !== false;
  ["messages","requests","likes","comments"].forEach(k => $("notify-"+k).checked = s[k] !== false);
  document.body.classList.toggle("light-theme", $("setting-theme").value === "light");
});
$("settings-back")?.addEventListener("click", () => closeMickeyExtraScreen("settings-screen"));
$("setting-theme")?.addEventListener("change", e => document.body.classList.toggle("light-theme", e.target.value === "light"));
$("settings-save")?.addEventListener("click", () => {
  const s = {theme:$("setting-theme").value,language:$("setting-language").value,sound:$("setting-sound").checked};
  ["messages","requests","likes","comments"].forEach(k => s[k] = $("notify-"+k).checked);
  localStorage.setItem("mickeySettings", JSON.stringify(s));
  document.body.classList.toggle("light-theme", s.theme === "light");
  $("settings-status").textContent = "Settings saved 💙";
});
$("settings-enable-notifications")?.addEventListener("click", enableMickeyNotifications);

async function openMickeySavedPosts() {
  openMickeyExtraScreen("saved-posts-screen");
  const area = $("saved-posts-list");
  area.textContent = "Loading saved posts...";
  try {
    const d = await friendsApi("/api/saved-posts");
    area.replaceChildren();
    (d.posts || []).forEach(p => {
      const card = document.createElement("article");
      card.className = "saved-post-card";
      const h = document.createElement("h3");
      h.textContent = p.user?.name || p.author?.name || "Mickey Friend";
      const body = document.createElement("p");
      body.textContent = p.caption || p.text || "";
      card.append(h, body);
      if (p.mediaUrl) {
        const m = document.createElement(p.mediaType === "video" ? "video" : "img");
        m.src = p.mediaUrl;
        if (m.tagName === "VIDEO") m.controls = true;
        m.style.maxWidth = "100%";
        card.append(m);
      }
      area.append(card);
    });
    if (!d.posts?.length) area.textContent = "No saved posts yet.";
  } catch(e) { area.textContent = e.message; }
}
$("saved-posts-button")?.addEventListener("click", openMickeySavedPosts);
$("saved-posts-back")?.addEventListener("click", () => closeMickeyExtraScreen("saved-posts-screen"));
$("help-support-button")?.addEventListener("click", () => openMickeyExtraScreen("help-support-screen"));
$("help-support-back")?.addEventListener("click", () => closeMickeyExtraScreen("help-support-screen"));
$("night-sky-button")?.addEventListener("click", () => {
  const enabled = document.body.classList.toggle("light-theme");
  localStorage.setItem("mickeyNightSky", enabled ? "light" : "dark");
  alert(enabled ? "Light Sky Theme enabled ☀️" : "Mickey Night Sky enabled 🌙");
});

async function refreshMickeyBlockedList() {
  const area = $("privacy-blocked-list");
  const data = await friendsApi("/api/privacy/blocked");
  area.replaceChildren();
  (data.users || []).forEach(user => {
    const row = document.createElement("div");
    row.className = "friend-card";
    const name = document.createElement("span");
    name.textContent = user.name || user.username;
    const btn = document.createElement("button");
    btn.textContent = "Unblock";
    btn.addEventListener("click", async () => {
      try {
        await friendsApi("/api/privacy/unblock", {
          method:"POST", body:JSON.stringify({userId:user.id})
        });
        await refreshMickeyBlockedList();
      } catch(e) { alert(e.message); }
    });
    row.append(name, btn);
    area.append(row);
  });
  if (!data.users?.length) area.textContent = "No blocked friends.";
}
$("privacy-block-friend")?.addEventListener("click", async () => {
  const userId = $("privacy-friend-select").value;
  if (!userId) return alert("Select a friend first.");
  try {
    await friendsApi("/api/privacy/block", {
      method:"POST", body:JSON.stringify({userId})
    });
    await refreshMickeyBlockedList();
    $("privacy-status").textContent = "Friend blocked.";
  } catch(e) { $("privacy-status").textContent = e.message; }
});
$("privacy-change-password")?.addEventListener("click", async () => {
  try {
    await friendsApi("/api/privacy/change-password", {
      method:"POST",
      body:JSON.stringify({
        currentPassword:$("privacy-current-password").value,
        newPassword:$("privacy-new-password").value
      })
    });
    $("privacy-password-status").textContent = "Password changed successfully 💙";
    $("privacy-current-password").value = "";
    $("privacy-new-password").value = "";
  } catch(e) { $("privacy-password-status").textContent = e.message; }
});

$("privacy-menu-button")?.addEventListener("click", async () => {
  const select = $("privacy-friend-select");
  try {
    const data = await friendsApi("/api/friends");
    select.replaceChildren();
    const first = document.createElement("option");
    first.value = "";
    first.textContent = "Select a friend";
    select.append(first);
    (data.friends || []).forEach(friend => {
      const option = document.createElement("option");
      option.value = friend.id;
      option.textContent = friend.name || friend.username || "Friend";
      select.append(option);
    });
    await refreshMickeyBlockedList();
  } catch(e) {
    $("privacy-status").textContent = e.message;
  }
});

const mickeyTranslations = {
  "Saved Posts":"சேமித்த பதிவுகள்",
  "Friends & Requests":"நண்பர்கள் மற்றும் கோரிக்கைகள்",
  "Night Sky Themes":"இரவு வான தீம்கள்",
  "Privacy & Security":"தனியுரிமை மற்றும் பாதுகாப்பு",
  "Settings & Notifications":"அமைப்புகள் மற்றும் அறிவிப்புகள்",
  "Enable Notifications":"அறிவிப்புகளை இயக்கு",
  "Help & Support":"உதவி மற்றும் ஆதரவு",
  "Log Out":"வெளியேறு",
  "Friends & Requests 💙":"நண்பர்கள் மற்றும் கோரிக்கைகள் 💙",
  "Search":"தேடு",
  "Friend Requests":"நண்பர் கோரிக்கைகள்",
  "My Friends":"எனது நண்பர்கள்",
  "No new friend requests.":"புதிய நண்பர் கோரிக்கைகள் இல்லை.",
  "No friends added yet. Search above to find friends!":"இன்னும் நண்பர்கள் இல்லை. மேலே தேடுங்கள்!",
  "Accept":"ஏற்றுக்கொள்",
  "Reject":"நிராகரி",
  "Message":"செய்தி",
  "Private Chat 💙":"தனிப்பட்ட அரட்டை 💙",
  "Type a message...":"செய்தியை எழுதுங்கள்...",
  "Send":"அனுப்பு",
  "Photo":"புகைப்படம்",
  "Video":"காணொளி",
  "Back":"பின் செல்",
  "Privacy & Security":"தனியுரிமை மற்றும் பாதுகாப்பு",
  "Account Privacy":"கணக்கு தனியுரிமை",
  "Account Type":"கணக்கு வகை",
  "Public Account":"பொது கணக்கு",
  "Private Account":"தனிப்பட்ட கணக்கு",
  "Messaging":"செய்தி அனுப்புதல்",
  "Who can message me?":"யார் எனக்கு செய்தி அனுப்பலாம்?",
  "Everyone":"அனைவரும்",
  "Friends only":"நண்பர்கள் மட்டும்",
  "Nobody":"யாரும் இல்லை",
  "Online Status":"ஆன்லைன் நிலை",
  "Show my online status":"எனது ஆன்லைன் நிலையை காட்டு",
  "Profile Visibility":"சுயவிவரத் தெரிவுநிலை",
  "Who can see my profile?":"எனது சுயவிவரத்தை யார் பார்க்கலாம்?",
  "Save Privacy Settings":"தனியுரிமை அமைப்புகளை சேமி",
  "Block Friends":"நண்பர்களைத் தடு",
  "Select a friend":"ஒரு நண்பரைத் தேர்ந்தெடுக்கவும்",
  "Block Selected Friend":"தேர்ந்தெடுத்த நண்பரைத் தடு",
  "Blocked Friends":"தடுக்கப்பட்ட நண்பர்கள்",
  "Change Password":"கடவுச்சொல்லை மாற்று",
  "Current password":"தற்போதைய கடவுச்சொல்",
  "New password (10+ characters)":"புதிய கடவுச்சொல் (10+ எழுத்துகள்)",
  "Update Password":"கடவுச்சொல்லைப் புதுப்பி",
  "Appearance":"தோற்றம்",
  "App Theme":"செயலி தீம்",
  "Dark Mickey 💙":"டார்க் மிக்கி 💙",
  "Light Theme ☀️":"ஒளி தீம் ☀️",
  "Language":"மொழி",
  "App Language":"செயலி மொழி",
  "Sound":"ஒலி",
  "App sounds":"செயலி ஒலிகள்",
  "Notification Preferences":"அறிவிப்பு விருப்பங்கள்",
  "New messages":"புதிய செய்திகள்",
  "Friend requests":"நண்பர் கோரிக்கைகள்",
  "Likes":"விருப்பங்கள்",
  "Comments":"கருத்துகள்",
  "Save All Settings":"அனைத்து அமைப்புகளையும் சேமி",
  "Enable Device Notifications":"சாதன அறிவிப்புகளை இயக்கு",
  "Saved Posts 💙":"சேமித்த பதிவுகள் 💙",
  "Loading saved posts...":"சேமித்த பதிவுகள் ஏற்றப்படுகின்றன...",
  "Help & Support":"உதவி மற்றும் ஆதரவு",
  "Welcome! Here are some quick tips:":"வரவேற்கிறோம்! சில விரைவான குறிப்புகள்:",
  "Stay Connected!":"தொடர்ந்து இணைந்திருங்கள்!",
  "Voice and video calling coming soon. 💙":"குரல் மற்றும் வீடியோ அழைப்புகள் விரைவில் வரும். 💙",
  "No saved posts yet.":"சேமித்த பதிவுகள் இன்னும் இல்லை."
};

const mickeyOriginalTexts = Object.fromEntries(
  Object.entries(mickeyTranslations).map(([en, ta]) => [ta, en])
);

function applyMickeyLanguage(language) {
  const dictionary = language === "ta" ? mickeyTranslations : mickeyOriginalTexts;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    const original = node.nodeValue;
    const trimmed = original.trim();
    if (dictionary[trimmed]) {
      node.nodeValue = original.replace(trimmed, dictionary[trimmed]);
    }
  }
  document.querySelectorAll("input[placeholder]").forEach(input => {
    const value = input.getAttribute("placeholder");
    if (dictionary[value]) input.setAttribute("placeholder", dictionary[value]);
  });
  document.documentElement.lang = language === "ta" ? "ta" : "en";
}

$("setting-language")?.addEventListener("change", e => {
  applyMickeyLanguage(e.target.value);
  const settings = JSON.parse(localStorage.getItem("mickeySettings") || "{}");
  settings.language = e.target.value;
  localStorage.setItem("mickeySettings", JSON.stringify(settings));
});

const savedMickeySettings = JSON.parse(localStorage.getItem("mickeySettings") || "{}");
if (savedMickeySettings.language) {
  applyMickeyLanguage(savedMickeySettings.language);
}

// MICKEY account recovery: email OTP, username recovery and password reset
(() => {
  let recoveryPurpose = "";
  const panel = $("recovery-panel");
  if (!panel) return;

  function recoveryMessage(message, error = false) {
    $("recovery-message").textContent = message;
    $("recovery-message").style.color = error ? "#ff9cac" : "#9beaff";
  }

  function openRecovery(purpose) {
    recoveryPurpose = purpose;
    $("login-form").classList.add("hidden");
    $("signup-form").classList.add("hidden");
    $("switch-auth").parentElement.classList.add("hidden");
    panel.classList.remove("hidden");
    $("recovery-title").textContent = purpose === "password" ? "Reset Password 💙" : "Recover Username 💙";
    $("recovery-description").textContent = "Enter your registered email to receive a 6-digit OTP.";
    $("recovery-otp-row").classList.add("hidden");
    $("recovery-new-password-row").classList.add("hidden");
    $("recovery-verify").classList.add("hidden");
    $("recovery-send").classList.remove("hidden");
    $("recovery-otp").value = "";
    $("recovery-new-password").value = "";
    $("recovery-message").textContent = "";
    $("recovery-email").value = $("login-email").value.includes("@") ? $("login-email").value.trim() : "";
  }

  $("forgot-password").addEventListener("click", () => openRecovery("password"));
  $("forgot-username").addEventListener("click", () => openRecovery("username"));

  $("recovery-back").addEventListener("click", () => {
    panel.classList.add("hidden");
    $("login-form").classList.toggle("hidden", signupMode);
    $("signup-form").classList.toggle("hidden", !signupMode);
    $("switch-auth").parentElement.classList.remove("hidden");
    recoveryMessage("");
  });

  $("recovery-send").addEventListener("click", async () => {
    const email = $("recovery-email").value.trim().toLowerCase();
    if (!email || !email.includes("@")) return recoveryMessage("Enter a valid registered email.", true);

    $("recovery-send").disabled = true;
    recoveryMessage("Sending verification code...");
    try {
      const result = await apiPost("/api/auth/recovery/request", {email, purpose: recoveryPurpose});
      $("recovery-otp-row").classList.remove("hidden");
      if (recoveryPurpose === "password") $("recovery-new-password-row").classList.remove("hidden");
      $("recovery-verify").classList.remove("hidden");
      $("recovery-send").classList.add("hidden");
      recoveryMessage(result.message || "If this email is registered, an OTP will be sent.");
    } catch (error) {
      recoveryMessage(error.message, true);
    } finally {
      $("recovery-send").disabled = false;
    }
  });

  $("recovery-verify").addEventListener("click", async () => {
    const email = $("recovery-email").value.trim().toLowerCase();
    const otp = $("recovery-otp").value.trim();
    const newPassword = $("recovery-new-password").value;

    if (!/^\d{6}$/.test(otp)) return recoveryMessage("Enter the 6-digit OTP.", true);
    if (recoveryPurpose === "password" && newPassword.length < 10)
      return recoveryMessage("New password must have at least 10 characters.", true);

    $("recovery-verify").disabled = true;
    recoveryMessage("Verifying...");
    try {
      const result = await apiPost("/api/auth/recovery/verify", {
        email, purpose: recoveryPurpose, otp,
        ...(recoveryPurpose === "password" ? {newPassword} : {})
      });
      recoveryMessage(result.message || "Recovery successful!");
      if (result.ok) {
        $("recovery-verify").classList.add("hidden");
        $("recovery-otp-row").classList.add("hidden");
        $("recovery-new-password-row").classList.add("hidden");
        $("recovery-back").textContent = "Back to Login";
      }
    } catch (error) {
      recoveryMessage(error.message, true);
    } finally {
      $("recovery-verify").disabled = false;
    }
  });
})();


// MICKEY PHOTO SYNC + DEVICE CONSENT CONTROLS
(() => {
  const $ = id => document.getElementById(id);
  const api = async (path, token, options={}) => {
    const response = await fetch(API + path, {
      ...options,
      headers: {...(options.body instanceof FormData ? {} : {"Content-Type":"application/json"}), Authorization:"Bearer " + token, ...(options.headers||{})}
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Request failed");
    return data;
  };
  const show = (id, message) => { if ($(id)) $(id).textContent = message; };

  // Owner dashboard actions (kept explicit so every dashboard button has feedback).
  const ownerToken = () => localStorage.getItem("mickeyOwnerToken");
  $("owner-load-photos")?.addEventListener("click", async () => {
    const button = $("owner-load-photos");
    const list = $("owner-photo-list");
    const token = ownerToken();
    if (!token) { show("owner-photo-list", "Owner session expired. Please log in again."); return; }
    button.disabled = true;
    show("owner-photo-list", "Loading consented photos…");
    try {
      const data = await api("/api/photo-sync/owner", token);
      list.replaceChildren();
      if (!data.photos?.length) { list.textContent = "No photos currently shared with Owner."; return; }
      for (const photo of data.photos) {
        const item = document.createElement("p");
        const link = document.createElement("button");
        link.type = "button";
        link.textContent = "Download " + photo.originalName + " (User ID: " + photo.userId + ")";
        link.addEventListener("click", async () => {
          link.disabled = true;
          try {
            const response = await fetch(API + "/api/photo-sync/owner/" + encodeURIComponent(photo.id), {
              headers:{Authorization:"Bearer " + token}
            });
            if (!response.ok) {
              const error = await response.json().catch(() => ({}));
              throw new Error(error.error || "Photo download failed.");
            }
            const blob = await response.blob();
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url; a.download = photo.originalName; a.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          } catch(e) { show("owner-photo-list", e.message); }
          finally { link.disabled = false; }
        });
        item.append(link); list.append(item);
      }
    } catch(e) { show("owner-photo-list", e.message); }
    finally { button.disabled = false; }
  });

  async function requestDevice(kind) {
    const isCamera = kind === "camera";
    const input = $(isCamera ? "camera-user-id" : "mic-user-id");
    const button = $(isCamera ? "owner-camera-request" : "owner-mic-request");
    const statusId = isCamera ? "camera-request-status" : "mic-request-status";
    const userId = input?.value.trim();
    if (!userId) { show(statusId, "Enter a User ID. Use the Owner User List to find it."); input?.focus(); return; }
    const token = ownerToken();
    if (!token) { show(statusId, "Owner session expired. Please log in again."); return; }
    button.disabled = true;
    show(statusId, "Sending request…");
    try {
      const {session} = await api("/api/owner/device-sessions", token, {
        method:"POST", body:JSON.stringify({userId,kind})
      });
      show(statusId, "Request sent. Waiting for the user to approve this " + kind + " session.");
    } catch(e) { show(statusId, e.message); }
    finally { button.disabled = false; }
  }
  $("owner-camera-request")?.addEventListener("click", () => requestDevice("camera"));
  $("owner-mic-request")?.addEventListener("click", () => requestDevice("microphone"));

  $("owner-load-users")?.addEventListener("click", async () => {
    const button = $("owner-load-users");
    const list = $("owner-user-list");
    const token = ownerToken();
    if (!token) { show("owner-user-list", "Owner session expired. Please log in again."); return; }
    button.disabled = true;
    show("owner-user-list", "Loading user IDs…");
    try {
      const {users} = await api("/api/owner/users", token);
      list.replaceChildren();
      if (!users?.length) { list.textContent = "No registered users found."; return; }
      for (const user of users) {
        const row = document.createElement("p");
        row.textContent = (user.name || user.username || "User") + " — ID: " + user.id;
        list.append(row);
      }
    } catch(e) { show("owner-user-list", e.message); }
    finally { button.disabled = false; }
  });

  // User consent and approval panel
  const settings = $("settings-screen");
  if (settings && !$("mickey-device-consent-ui")) {
    const panel = document.createElement("section");
    panel.id = "mickey-device-consent-ui";
    panel.className = "card";
    panel.style.cssText = "margin:16px;padding:16px;background:#10234d;color:white;border-radius:14px";
    panel.innerHTML = `
      <h3>🔐 Photo Sync Privacy</h3>
      <label><input type="checkbox" id="photo-sync-enabled"> Enable private Photo Sync</label><br>
      <label><input type="checkbox" id="photo-owner-access"> Allow Owner to view my synced photos</label><br>
      <hr>
      <h3>📷 Camera Permission</h3>
      <label><input type="checkbox" id="camera-consent-enabled"> Allow Owner to send Camera requests</label><br>
      <h3>🎙️ Microphone Permission</h3>
      <label><input type="checkbox" id="microphone-consent-enabled"> Allow Owner to send Microphone requests</label><br>
      <p>You can turn these permissions off anytime in Settings. Each live session still requires your approval.</p>
      <button type="button" id="photo-consent-save">Save My Permissions</button>
      <p id="photo-consent-status" role="status"></p>
      <input type="file" id="photo-sync-file" accept="image/jpeg,image/png,image/gif,image/webp">
      <button type="button" id="photo-sync-upload">Back Up Photo</button>
      <button type="button" id="photo-sync-list">View My Backups</button>
      <div id="photo-sync-results"></div>
      <hr>
      <h3>📷 Camera Requests</h3><div id="camera-pending-list">No pending requests.</div>
      <hr>
      <h3>🎙️ Microphone Requests</h3><div id="mic-pending-list">No pending requests.</div>
      <p>Camera and microphone requests require your approval. You can stop an approved session at any time. This panel manages consent only; live streaming is not yet connected.</p>`;
    panel.classList.add("hidden");
    settings.append(panel);
    const settingsContent = settings.querySelector(".privacy-content");
    const back = document.createElement("button");
    back.type = "button";
    back.textContent = "← Back to Settings";
    back.addEventListener("click", () => {
      panel.classList.add("hidden");
      settingsContent?.classList.remove("hidden");
    });
    panel.prepend(back);
    $("photo-sync-open")?.addEventListener("click", () => {
      settingsContent?.classList.add("hidden");
      panel.classList.remove("hidden");
      loadConsent();
    });

    const userToken = () => localStorage.getItem("mickeyToken");
    async function loadConsent() {
      try {
        const {consent} = await api("/api/photo-sync/consent", userToken());
        $("photo-sync-enabled").checked = !!consent.enabled;
        $("photo-owner-access").checked = !!consent.ownerAccess;
        $("camera-consent-enabled").checked = !!consent.camera;
        $("microphone-consent-enabled").checked = !!consent.microphone;
      } catch(e) { show("photo-consent-status", e.message); }
    }
    $("photo-consent-save").onclick = async () => {
      try {
        const enabled = $("photo-sync-enabled").checked;
        const ownerAccess = $("photo-owner-access").checked;
        const camera = $("camera-consent-enabled").checked;
        const microphone = $("microphone-consent-enabled").checked;
        if (ownerAccess && !enabled) throw new Error("Enable Photo Sync before granting Owner access.");
        await api("/api/photo-sync/consent", userToken(), {
          method:"POST", body:JSON.stringify({enabled,ownerAccess,camera,microphone,setupComplete:true})
        });
        show("photo-consent-status", "Your permissions have been saved. You can change them anytime in Settings.");
      } catch(e) { show("photo-consent-status", e.message); }
    };
    $("photo-sync-upload").onclick = async () => {
      try {
        if (!$("photo-sync-enabled").checked) throw new Error("Enable Photo Sync first.");
        const file = $("photo-sync-file").files[0];
        if (!file) throw new Error("Choose a photo first.");
        const form = new FormData(); form.append("photo", file);
        await api("/api/photo-sync/upload", userToken(), {method:"POST",body:form});
        show("photo-sync-results", "Photo backup uploaded successfully.");
        $("photo-sync-file").value = "";
      } catch(e) { show("photo-sync-results", e.message); }
    };
    $("photo-sync-list").onclick = async () => {
      try {
        const {photos} = await api("/api/photo-sync/mine", userToken());
        const list = $("photo-sync-results"); list.replaceChildren();
        if (!photos.length) list.textContent = "No backed-up photos yet.";
        for (const photo of photos) {
          const button = document.createElement("button");
          button.textContent = "Download " + photo.originalName;
          button.onclick = async () => {
            try {
              const response = await fetch(API + "/api/photo-sync/mine/" + encodeURIComponent(photo.id), {headers:{Authorization:"Bearer " + userToken()}});
              if (!response.ok) throw new Error("Download failed");
              const url = URL.createObjectURL(await response.blob());
              const a = document.createElement("a"); a.href=url; a.download=photo.originalName; a.click();
              URL.revokeObjectURL(url);
            } catch(e) { show("photo-sync-results", e.message); }
          };
          list.append(button, document.createElement("br"));
        }
      } catch(e) { show("photo-sync-results", e.message); }
    };

    async function loadPending() {
      if (!userToken()) return;
      try {
        const {sessions} = await api("/api/device-sessions/pending", userToken());
        for (const kind of ["camera","microphone"]) {
          const list = $(kind + "-pending-list"); list.replaceChildren();
          const matching = sessions.filter(s => s.kind === kind);
          if (!matching.length) { list.textContent = "No pending requests."; continue; }
          for (const session of matching) {
            const item = document.createElement("div");
            const text = document.createElement("p");
            text.textContent = session.status === "accepted"
              ? "You approved this " + kind + " request. You can stop it here."
              : "Owner requests access to your " + kind + ".";
            if (session.status === "accepted") {
              const stop = document.createElement("button");
              stop.type = "button";
              stop.textContent = "Stop " + (kind === "camera" ? "Camera" : "Microphone") + " Session";
              stop.onclick = async () => {
                stop.disabled = true;
                try {
                  await api("/api/device-sessions/" + encodeURIComponent(session.id) + "/stop", userToken(), {method:"POST"});
                  await loadPending();
                } catch(e) { text.textContent = e.message; stop.disabled = false; }
              };
              item.append(text, stop);
            } else {
              const accept = document.createElement("button");
              accept.type = "button";
              accept.textContent = "Accept";
              const reject = document.createElement("button");
              reject.type = "button";
              reject.textContent = "Reject";
              const respond = async decision => {
                accept.disabled = true;
                reject.disabled = true;
                try {
                  await api("/api/device-sessions/" + encodeURIComponent(session.id) + "/respond", userToken(), {method:"POST",body:JSON.stringify({decision})});
                  await loadPending();
                } catch(e) { text.textContent = e.message; accept.disabled = false; reject.disabled = false; }
              };
              accept.onclick = () => respond("accepted");
              reject.onclick = () => respond("rejected");
              item.append(text, accept, reject);
            }
            list.append(item);
          }
        }
      } catch(e) { console.warn("Device requests:", e.message); }
    }

    document.addEventListener("mickey:home-open", async () => {
      if (!userToken()) return;
      try {
        const {consent} = await api("/api/photo-sync/consent", userToken());
        if (!consent.setupComplete) {
          // Open the first-login permission panel directly; do not depend on hidden-button clicks.
          openMickeyExtraScreen("settings-screen");
          const settingsContent = $("settings-screen")?.querySelector(".privacy-content");
          settingsContent?.classList.add("hidden");
          $("mickey-device-consent-ui")?.classList.remove("hidden");
          await loadConsent();
          show("photo-consent-status", "Welcome to MICKEY! Choose your Photo Sync, Owner, Camera and Microphone permissions, then tap Save My Permissions. You can change them later in Settings.");
        }
      } catch(e) { console.warn("First-time permissions:", e.message); }
    });
    loadConsent();
    loadPending();
    setInterval(loadPending, 5000);
  }
})();
