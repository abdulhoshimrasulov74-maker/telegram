const ACCOUNT_KEY = "uzb_telegram_user_v2";
const PEER_PREFIX = "uzbtg_v2_";

const authScreen = document.getElementById("authScreen");
const authForm = document.getElementById("authForm");
const firstNameInput = document.getElementById("firstNameInput");
const lastNameInput = document.getElementById("lastNameInput");
const usernameInput = document.getElementById("usernameInput");
const passwordInput = document.getElementById("passwordInput");

const appShell = document.getElementById("appShell");
const userAvatar = document.getElementById("userAvatar");
const userFullName = document.getElementById("userFullName");
const userHandleLine = document.getElementById("userHandleLine");
const logoutBtn = document.getElementById("logoutBtn");

const searchUsernameInput = document.getElementById("searchUsernameInput");
const findUserBtn = document.getElementById("findUserBtn");
const myConnectionStatus = document.getElementById("myConnectionStatus");
const copyProfileLinkBtn = document.getElementById("copyProfileLinkBtn");

const contactsList = document.getElementById("contactsList");
const emptyContactsHint = document.getElementById("emptyContactsHint");

const headerPartnerAvatar = document.getElementById("headerPartnerAvatar");
const headerPartnerName = document.getElementById("headerPartnerName");
const headerPartnerStatus = document.getElementById("headerPartnerStatus");

const startVideoCallBtn = document.getElementById("startVideoCallBtn");
const startAudioCallBtn = document.getElementById("startAudioCallBtn");
const toggleCamBtn = document.getElementById("toggleCamBtn");
const toggleMicBtn = document.getElementById("toggleMicBtn");
const endCallBtn = document.getElementById("endCallBtn");

const callStage = document.getElementById("callStage");
const localVideo = document.getElementById("localVideo");
const remoteVideo = document.getElementById("remoteVideo");

const messagesContainer = document.getElementById("messagesContainer");
const messageForm = document.getElementById("messageForm");
const messageInput = document.getElementById("messageInput");

let currentUser = null;
let peer = null;
let activeTargetUsername = null;
let localStream = null;
let activeCall = null;

// Map<username, { username, fullName, conn, messages: [], lastText, lastTime }>
const chats = new Map();

function normalizeUsername(raw) {
  return (raw || "")
    .trim()
    .toLowerCase()
    .replace(/^@+/, "")
    .replace(/[^a-z0-9_]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 24);
}

function toPeerId(username) {
  return `${PEER_PREFIX}${normalizeUsername(username)}`;
}

function fromPeerId(peerId) {
  if (!peerId || !peerId.startsWith(PEER_PREFIX)) return null;
  return normalizeUsername(peerId.slice(PEER_PREFIX.length));
}

function nowTime() {
  return new Date().toTimeString().slice(0, 5);
}

function initialsFromName(name) {
  const parts = (name || "UT").trim().split(/\s+/);
  return ((parts[0]?.[0] || "") + (parts[1]?.[0] || parts[0]?.[1] || "")).toUpperCase() || "UT";
}

function ensureChatEntry(username, fullName = "") {
  const cleanUser = normalizeUsername(username);
  if (!cleanUser) return null;

  if (!chats.has(cleanUser)) {
    chats.set(cleanUser, {
      username: cleanUser,
      fullName: fullName || `@${cleanUser}`,
      conn: null,
      messages: [],
      lastText: "Suhbat boshlashga tayyor",
      lastTime: nowTime()
    });
  } else if (fullName) {
    chats.get(cleanUser).fullName = fullName;
  }
  return chats.get(cleanUser);
}

function renderContactsSidebar() {
  contactsList.innerHTML = "";
  if (chats.size === 0) {
    contactsList.appendChild(emptyContactsHint);
    return;
  }

  for (const [uname, chat] of chats.entries()) {
    const item = document.createElement("div");
    item.className = `contact-item ${activeTargetUsername === uname ? "active" : ""}`;
    item.addEventListener("click", () => selectChat(uname));

    const av = document.createElement("div");
    av.className = "avatar small";
    av.textContent = initialsFromName(chat.fullName);

    const info = document.createElement("div");
    info.className = "contact-info";

    const top = document.createElement("div");
    top.className = "contact-top";

    const nameEl = document.createElement("strong");
    nameEl.textContent = chat.fullName;

    const timeEl = document.createElement("span");
    timeEl.textContent = chat.lastTime || "";

    const previewEl = document.createElement("p");
    previewEl.textContent = `@${uname} • ${chat.lastText}`;

    top.appendChild(nameEl);
    top.appendChild(timeEl);
    info.appendChild(top);
    info.appendChild(previewEl);

    item.appendChild(av);
    item.appendChild(info);
    contactsList.appendChild(item);
  }
}

function renderActiveMessages() {
  messagesContainer.innerHTML = "";

  if (!activeTargetUsername) {
    const note = document.createElement("div");
    note.className = "system-note";
    note.innerHTML =
      "Suhbat boshlash uchun chap tomondan boshqa odamning <strong>username</strong>’ini yozib <strong>Topish va Yozish</strong> tugmasini bosing (masalan: <code>ali_uz</code>).";
    messagesContainer.appendChild(note);
    return;
  }

  const chat = chats.get(activeTargetUsername);
  if (!chat || chat.messages.length === 0) {
    const note = document.createElement("div");
    note.className = "system-note";
    note.textContent = `@${activeTargetUsername} bilan yangi suhbat. Pastga xabar yozib yuboring!`;
    messagesContainer.appendChild(note);
    return;
  }

  for (const m of chat.messages) {
    const row = document.createElement("div");
    row.className = `msg-row ${m.isMe ? "me" : "other"}`;

    const senderEl = document.createElement("div");
    senderEl.className = "msg-sender";
    senderEl.textContent = m.sender;

    const bubbleEl = document.createElement("div");
    bubbleEl.className = "msg-bubble";
    bubbleEl.textContent = m.text;

    const timeEl = document.createElement("div");
    timeEl.className = "msg-time";
    timeEl.textContent = m.time;

    row.appendChild(senderEl);
    row.appendChild(bubbleEl);
    row.appendChild(timeEl);
    messagesContainer.appendChild(row);
  }

  messagesContainer.scrollTop = messagesContainer.scrollHeight;
}

function updateChatHeader() {
  if (!activeTargetUsername || !chats.has(activeTargetUsername)) {
    headerPartnerAvatar.textContent = "?";
    headerPartnerName.textContent = "Suhbatdosh tanlanmagan";
    headerPartnerStatus.textContent = "Username orqali odamni toping";
    return;
  }

  const chat = chats.get(activeTargetUsername);
  const isOnlineConn = Boolean(chat.conn && chat.conn.open);
  headerPartnerAvatar.textContent = initialsFromName(chat.fullName);
  headerPartnerName.textContent = chat.fullName;
  headerPartnerStatus.textContent = isOnlineConn
    ? `@${chat.username} • Aloqa ulangan (xabarlar darhol boradi)`
    : `@${chat.username} • Ulanish kutilmoqda (foydalanuvchi saytda ochiq bo‘lishi kerak)`;
}

function selectChat(username) {
  const clean = normalizeUsername(username);
  if (!clean) return;
  activeTargetUsername = clean;
  ensureChatEntry(clean);
  renderContactsSidebar();
  updateChatHeader();
  renderActiveMessages();
}

function pushMessageToChat(username, { sender, text, time, isMe, fullName }) {
  const clean = normalizeUsername(username);
  const chat = ensureChatEntry(clean, fullName);
  if (!chat) return;

  const msgTime = time || nowTime();
  chat.messages.push({ sender, text, time: msgTime, isMe });
  chat.lastText = text;
  chat.lastTime = msgTime;

  renderContactsSidebar();
  if (activeTargetUsername === clean) {
    renderActiveMessages();
  }
}

function bindDataConnection(conn, knownUsername = null) {
  const remoteUser = normalizeUsername(knownUsername || fromPeerId(conn.peer));
  if (!remoteUser) return;

  const chat = ensureChatEntry(remoteUser);
  chat.conn = conn;

  conn.on("open", () => {
    conn.send({
      type: "profile",
      username: currentUser.username,
      fullName: `${currentUser.firstName} ${currentUser.lastName}`
    });
    if (activeTargetUsername === remoteUser) {
      updateChatHeader();
    }
    renderContactsSidebar();
  });

  conn.on("data", (data) => {
    if (!data) return;
    if (data.type === "profile") {
      ensureChatEntry(remoteUser, data.fullName || `@${remoteUser}`);
      if (!activeTargetUsername) {
        activeTargetUsername = remoteUser;
      }
      renderContactsSidebar();
      updateChatHeader();
    } else if (data.type === "chat") {
      if (!activeTargetUsername) {
        activeTargetUsername = remoteUser;
      }
      pushMessageToChat(remoteUser, {
        sender: data.sender || `@${remoteUser}`,
        text: data.text,
        time: data.time || nowTime(),
        isMe: false,
        fullName: data.sender
      });
      if (activeTargetUsername === remoteUser) {
        updateChatHeader();
      }
    }
  });

  conn.on("close", () => {
    if (chat.conn === conn) {
      chat.conn = null;
    }
    if (activeTargetUsername === remoteUser) {
      updateChatHeader();
    }
    renderContactsSidebar();
  });
}

function connectToUsername(targetUsername, openImmediately = true) {
  const cleanTarget = normalizeUsername(targetUsername);
  if (!cleanTarget) return;

  if (currentUser && cleanTarget === currentUser.username) {
    alert("O‘zingizning username’ingizga emas, boshqa odamning username’ini kiriting.");
    return;
  }

  ensureChatEntry(cleanTarget);
  if (openImmediately) {
    activeTargetUsername = cleanTarget;
  }
  renderContactsSidebar();
  updateChatHeader();
  renderActiveMessages();

  if (!peer || peer.disconnected) return;

  const existing = chats.get(cleanTarget)?.conn;
  if (existing && existing.open) return;

  const conn = peer.connect(toPeerId(cleanTarget), { reliable: true });
  bindDataConnection(conn, cleanTarget);
}

async function startMedia({ video = true, audio = true }) {
  stopMedia();
  localStream = await navigator.mediaDevices.getUserMedia({ video, audio });
  localVideo.srcObject = localStream;
  callStage.classList.remove("hidden");

  const vTrack = localStream.getVideoTracks()[0];
  const aTrack = localStream.getAudioTracks()[0];
  toggleCamBtn.textContent = vTrack && vTrack.enabled ? "Kamera: Yoniq" : "Kamera: O‘chiq";
  toggleMicBtn.textContent = aTrack && aTrack.enabled ? "Mikrofon: Yoniq" : "Mikrofon: O‘chiq";

  return localStream;
}

function stopMedia() {
  if (localStream) {
    localStream.getTracks().forEach((t) => t.stop());
    localStream = null;
  }
  localVideo.srcObject = null;
}

function endCall() {
  if (activeCall) {
    activeCall.close();
    activeCall = null;
  }
  stopMedia();
  remoteVideo.srcObject = null;
  callStage.classList.add("hidden");
}

function attachCall(call) {
  activeCall = call;
  callStage.classList.remove("hidden");

  call.on("stream", (stream) => {
    remoteVideo.srcObject = stream;
  });

  call.on("close", () => {
    remoteVideo.srcObject = null;
    callStage.classList.add("hidden");
  });
}

function initPeerForUser(user) {
  if (peer) {
    peer.destroy();
    peer = null;
  }

  const myPeerId = toPeerId(user.username);
  myConnectionStatus.textContent = `@${user.username} ulanmoqda...`;

  peer = new Peer(myPeerId);

  peer.on("open", () => {
    myConnectionStatus.textContent = `Online: @${user.username}`;
    const urlUser = normalizeUsername(new URLSearchParams(window.location.search).get("u") || "");
    if (urlUser && urlUser !== user.username) {
      connectToUsername(urlUser, true);
    }
  });

  peer.on("connection", (conn) => {
    const senderUser = fromPeerId(conn.peer);
    if (senderUser) {
      ensureChatEntry(senderUser, `@${senderUser}`);
      if (!activeTargetUsername) {
        activeTargetUsername = senderUser;
      }
      bindDataConnection(conn, senderUser);
      renderContactsSidebar();
      updateChatHeader();
      renderActiveMessages();
    }
  });

  peer.on("call", async (call) => {
    const callerUser = fromPeerId(call.peer);
    if (callerUser) {
      activeTargetUsername = callerUser;
      ensureChatEntry(callerUser, `@${callerUser}`);
      updateChatHeader();
    }
    try {
      const withVideo = Boolean(call.metadata && call.metadata.withVideo);
      const stream = await startMedia({ video: withVideo, audio: true });
      call.answer(stream);
      attachCall(call);
    } catch (err) {
      alert(`Kamera/mikrofon ruxsati berilmadi: ${err.message}`);
    }
  });

  peer.on("error", (err) => {
    if (err.type === "unavailable-id") {
      myConnectionStatus.textContent = `@${user.username} boshqa oynada aktiv`;
    } else if (err.type === "peer-unavailable") {
      updateChatHeader();
    } else {
      myConnectionStatus.textContent = `Tarmoq: ${err.type}`;
    }
  });
}

function enterApp(user) {
  currentUser = user;
  const fullName = `${user.firstName} ${user.lastName}`;
  userFullName.textContent = fullName;
  userHandleLine.textContent = `@${user.username} • Uzb Telegram`;
  userAvatar.textContent = initialsFromName(fullName);

  authScreen.classList.add("hidden");
  appShell.classList.remove("hidden");

  renderContactsSidebar();
  updateChatHeader();
  renderActiveMessages();
  initPeerForUser(user);
}

authForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const firstName = firstNameInput.value.trim();
  const lastName = lastNameInput.value.trim();
  const cleanUser = normalizeUsername(usernameInput.value);
  const password = passwordInput.value;

  if (!firstName || !lastName || !cleanUser || password.length < 4) {
    alert("Ism, familiya, to‘g‘ri username va kamida 4 belgili parol kiriting.");
    return;
  }

  const userObj = {
    firstName,
    lastName,
    username: cleanUser,
    password
  };

  localStorage.setItem(ACCOUNT_KEY, JSON.stringify(userObj));
  enterApp(userObj);
});

logoutBtn.addEventListener("click", () => {
  endCall();
  if (peer) {
    peer.destroy();
    peer = null;
  }
  chats.clear();
  activeTargetUsername = null;
  localStorage.removeItem(ACCOUNT_KEY);
  currentUser = null;
  appShell.classList.add("hidden");
  authScreen.classList.remove("hidden");
});

findUserBtn.addEventListener("click", () => {
  const target = normalizeUsername(searchUsernameInput.value);
  if (!target) {
    alert("Qidirish uchun username kiriting.");
    return;
  }
  searchUsernameInput.value = target;
  connectToUsername(target, true);
});

copyProfileLinkBtn.addEventListener("click", async () => {
  if (!currentUser) return;
  const shareUrl = new URL(window.location.href);
  shareUrl.searchParams.set("u", currentUser.username);
  try {
    await navigator.clipboard.writeText(shareUrl.toString());
    alert(`Sizning shaxsiy havolangiz nusxalandi: ${shareUrl.toString()}`);
  } catch {
    alert(`Havola: ${shareUrl.toString()}`);
  }
});

async function makeCall(withVideo) {
  if (!activeTargetUsername || !peer) {
    alert("Avval suhbatdoshni username orqali toping.");
    return;
  }
  try {
    const stream = await startMedia({ video: withVideo, audio: true });
    const call = peer.call(toPeerId(activeTargetUsername), stream, {
      metadata: { withVideo }
    });
    attachCall(call);
  } catch (err) {
    alert(`Qo‘ng‘iroq xatosi: ${err.message}`);
  }
}

startVideoCallBtn.addEventListener("click", () => makeCall(true));
startAudioCallBtn.addEventListener("click", () => makeCall(false));

toggleCamBtn.addEventListener("click", () => {
  if (!localStream) return;
  const t = localStream.getVideoTracks()[0];
  if (!t) return;
  t.enabled = !t.enabled;
  toggleCamBtn.textContent = t.enabled ? "Kamera: Yoniq" : "Kamera: O‘chiq";
});

toggleMicBtn.addEventListener("click", () => {
  if (!localStream) return;
  const t = localStream.getAudioTracks()[0];
  if (!t) return;
  t.enabled = !t.enabled;
  toggleMicBtn.textContent = t.enabled ? "Mikrofon: Yoniq" : "Mikrofon: O‘chiq";
});

endCallBtn.addEventListener("click", () => endCall());

messageForm.addEventListener("submit", (e) => {
  e.preventDefault();
  if (!currentUser) return;

  if (!activeTargetUsername) {
    alert("Avval chap tomondan suhbatdosh username’ini yozib toping.");
    return;
  }

  const text = messageInput.value.trim();
  if (!text) return;

  const sender = `${currentUser.firstName} ${currentUser.lastName}`;
  const time = nowTime();

  pushMessageToChat(activeTargetUsername, {
    sender,
    text,
    time,
    isMe: true,
    fullName: `@${activeTargetUsername}`
  });

  const chat = chats.get(activeTargetUsername);
  if (chat && chat.conn && chat.conn.open) {
    chat.conn.send({
      type: "chat",
      sender,
      username: currentUser.username,
      text,
      time
    });
  } else {
    connectToUsername(activeTargetUsername, true);
    setTimeout(() => {
      const retryChat = chats.get(activeTargetUsername);
      if (retryChat && retryChat.conn && retryChat.conn.open) {
        retryChat.conn.send({
          type: "chat",
          sender,
          username: currentUser.username,
          text,
          time
        });
      }
    }, 900);
  }

  messageInput.value = "";
});

const savedUserRaw = localStorage.getItem(ACCOUNT_KEY);
if (savedUserRaw) {
  try {
    const parsed = JSON.parse(savedUserRaw);
    if (parsed && parsed.firstName && parsed.lastName && parsed.username) {
      enterApp(parsed);
    }
  } catch {
    localStorage.removeItem(ACCOUNT_KEY);
  }
}
