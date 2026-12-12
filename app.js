const ACCOUNT_KEY = "uzb_telegram_user_v3";
const PEER_PREFIX = "uzbtg_v3_";
const LOBBY_PREFIX = "uzbtg_lobby_slot_";
const LOBBY_SLOTS = 24;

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

const lobbyStatusPill = document.getElementById("lobbyStatusPill");
const refreshLobbyBtn = document.getElementById("refreshLobbyBtn");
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
let lobbyPeer = null;
let lobbyConnections = new Map(); // peerId -> conn
let activeTargetUsername = null;
let localStream = null;
let activeCall = null;

// Map<username, { username, fullName, online, conn, messages: [], lastText, lastTime }>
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

function getMyProfilePayload() {
  return {
    type: "presence",
    username: currentUser.username,
    firstName: currentUser.firstName,
    lastName: currentUser.lastName,
    fullName: `${currentUser.firstName} ${currentUser.lastName}`
  };
}

function upsertDirectoryUser({ username, fullName, online = true }) {
  const clean = normalizeUsername(username);
  if (!clean || (currentUser && clean === currentUser.username)) return null;

  if (!chats.has(clean)) {
    chats.set(clean, {
      username: clean,
      fullName: fullName || `@${clean}`,
      online,
      conn: null,
      messages: [],
      lastText: online ? "Onlayn • Yozish uchun bosing" : "Aloqa kutilmoqda",
      lastTime: nowTime()
    });
  } else {
    const entry = chats.get(clean);
    if (fullName) entry.fullName = fullName;
    entry.online = online;
  }
  return chats.get(clean);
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
    const statusDot = chat.online ? "🟢 Onlayn" : "⚪ Kutilmoqda";
    previewEl.textContent = `@${uname} • ${statusDot} • ${chat.lastText}`;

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
    note.className = "system-note glass";
    note.innerHTML =
      "Chap tomondagi <strong>Barcha Akkaunt Ochganlar</strong> ro‘yxatidan biror kishini bosing — qidirish shart emas, darhol yozishishingiz yoki qo‘ng‘iroq qilishingiz mumkin.";
    messagesContainer.appendChild(note);
    return;
  }

  const chat = chats.get(activeTargetUsername);
  if (!chat || chat.messages.length === 0) {
    const note = document.createElement("div");
    note.className = "system-note glass";
    note.textContent = `${chat?.fullName || "@" + activeTargetUsername} bilan suhbat oynasi ochildi. Pastga xabar yozib yuboring!`;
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
    headerPartnerName.textContent = "Suhbatdosh tanlang";
    headerPartnerStatus.textContent = "Chap ro‘yxatdan foydalanuvchini bosing";
    return;
  }

  const chat = chats.get(activeTargetUsername);
  const directOpen = Boolean(chat.conn && chat.conn.open);
  headerPartnerAvatar.textContent = initialsFromName(chat.fullName);
  headerPartnerName.textContent = chat.fullName;
  headerPartnerStatus.textContent = directOpen
    ? `@${chat.username} • Aloqa ulangan (xabarlar darhol boradi)`
    : `@${chat.username} • Ulanishga tayyor`;
}

function selectChat(username) {
  const clean = normalizeUsername(username);
  if (!clean) return;
  activeTargetUsername = clean;
  upsertDirectoryUser({ username: clean, online: true });
  renderContactsSidebar();
  updateChatHeader();
  renderActiveMessages();
  ensureDirectDataConnection(clean);
}

function pushMessageToChat(username, { sender, text, time, isMe, fullName }) {
  const clean = normalizeUsername(username);
  const chat = upsertDirectoryUser({ username: clean, fullName, online: true });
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

function bindDirectConnection(conn, knownUsername = null) {
  const remoteUser = normalizeUsername(knownUsername || fromPeerId(conn.peer));
  if (!remoteUser || (currentUser && remoteUser === currentUser.username)) return;

  const chat = upsertDirectoryUser({ username: remoteUser, online: true });
  chat.conn = conn;

  conn.on("open", () => {
    conn.send(getMyProfilePayload());
    if (activeTargetUsername === remoteUser) {
      updateChatHeader();
    }
    renderContactsSidebar();
  });

  conn.on("data", (data) => {
    if (!data) return;
    if (data.type === "presence" || data.type === "profile") {
      upsertDirectoryUser({
        username: remoteUser,
        fullName: data.fullName || `@${remoteUser}`,
        online: true
      });
      if (!activeTargetUsername) {
        activeTargetUsername = remoteUser;
      }
      renderContactsSidebar();
      updateChatHeader();
      renderActiveMessages();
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
      updateChatHeader();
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

function ensureDirectDataConnection(targetUsername) {
  const cleanTarget = normalizeUsername(targetUsername);
  if (!cleanTarget || !peer || peer.disconnected) return null;

  const existing = chats.get(cleanTarget)?.conn;
  if (existing && existing.open) return existing;

  const conn = peer.connect(toPeerId(cleanTarget), { reliable: true });
  bindDirectConnection(conn, cleanTarget);
  return conn;
}

/* LOBBY / AUTOMATIC DISCOVERY OF ALL ONLINE USERS */
function announceToLobbySlots() {
  if (!lobbyPeer || lobbyPeer.disconnected || !currentUser) return;

  for (let i = 0; i < LOBBY_SLOTS; i++) {
    const slotId = `${LOBBY_PREFIX}${i}`;
    if (slotId === lobbyPeer.id) continue;
    if (lobbyConnections.has(slotId) && lobbyConnections.get(slotId).open) continue;

    const conn = lobbyPeer.connect(slotId, { reliable: true });
    conn.on("open", () => {
      lobbyConnections.set(slotId, conn);
      conn.send(getMyProfilePayload());
    });
    conn.on("data", (msg) => {
      if (msg && msg.type === "presence" && msg.username && msg.username !== currentUser.username) {
        upsertDirectoryUser({
          username: msg.username,
          fullName: msg.fullName,
          online: true
        });
        renderContactsSidebar();
      }
    });
    conn.on("close", () => {
      lobbyConnections.delete(slotId);
    });
    conn.on("error", () => {
      lobbyConnections.delete(slotId);
    });
  }
}

function initLobbyPeer(slotIndex = 0) {
  if (lobbyPeer) {
    lobbyPeer.destroy();
    lobbyPeer = null;
  }
  lobbyConnections.clear();

  if (slotIndex >= LOBBY_SLOTS) {
    lobbyStatusPill.textContent = "Onlayn (Asosiy kanal)";
    lobbyStatusPill.classList.add("online");
    return;
  }

  const slotId = `${LOBBY_PREFIX}${slotIndex}`;
  lobbyPeer = new Peer(slotId);

  lobbyPeer.on("open", () => {
    lobbyStatusPill.textContent = "Onlayn • Barcha foydalanuvchilar ko‘rinadi";
    lobbyStatusPill.classList.add("online");
    announceToLobbySlots();
  });

  lobbyPeer.on("connection", (conn) => {
    conn.on("open", () => {
      conn.send(getMyProfilePayload());
    });
    conn.on("data", (msg) => {
      if (msg && msg.type === "presence" && msg.username && msg.username !== currentUser.username) {
        upsertDirectoryUser({
          username: msg.username,
          fullName: msg.fullName,
          online: true
        });
        renderContactsSidebar();
      }
    });
  });

  lobbyPeer.on("error", (err) => {
    if (err.type === "unavailable-id") {
      initLobbyPeer(slotIndex + 1);
    } else {
      lobbyStatusPill.textContent = "Tarmoq ulanmoqda...";
      lobbyStatusPill.classList.remove("online");
    }
  });
}

/* CAMERA & MICROPHONE WEBRTC CALLS */
async function startCameraAndMic({ video = true, audio = true }) {
  stopCameraAndMic();

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error("Brauzerda kamera/mikrofon API qo‘llab-quvvatlanmaydi (HTTPS yoki localhost kerak).");
  }

  const constraints = video
    ? {
        video: {
          facingMode: "user",
          width: { ideal: 1280 },
          height: { ideal: 720 }
        },
        audio: {
          echoCancellation: true,
          noiseSuppression: true
        }
      }
    : {
        video: false,
        audio: {
          echoCancellation: true,
          noiseSuppression: true
        }
      };

  localStream = await navigator.mediaDevices.getUserMedia(constraints);
  localVideo.srcObject = localStream;
  localVideo.muted = true;
  try {
    await localVideo.play();
  } catch (_) {}

  callStage.classList.remove("hidden");

  const vTrack = localStream.getVideoTracks()[0];
  const aTrack = localStream.getAudioTracks()[0];
  toggleCamBtn.textContent = vTrack && vTrack.enabled ? "Kamera: Yoniq" : "Kamera: O‘chiq";
  toggleMicBtn.textContent = aTrack && aTrack.enabled ? "Mikrofon: Yoniq" : "Mikrofon: O‘chiq";

  return localStream;
}

function stopCameraAndMic() {
  if (localStream) {
    localStream.getTracks().forEach((track) => track.stop());
    localStream = null;
  }
  localVideo.srcObject = null;
}

function endCall() {
  if (activeCall) {
    activeCall.close();
    activeCall = null;
  }
  stopCameraAndMic();
  remoteVideo.srcObject = null;
  callStage.classList.add("hidden");
}

function attachCallEvents(call) {
  if (activeCall && activeCall !== call) {
    activeCall.close();
  }
  activeCall = call;
  callStage.classList.remove("hidden");

  call.on("stream", async (remoteStream) => {
    remoteVideo.srcObject = remoteStream;
    remoteVideo.playsInline = true;
    remoteVideo.autoplay = true;
    try {
      await remoteVideo.play();
    } catch (_) {}
  });

  call.on("close", () => {
    remoteVideo.srcObject = null;
    callStage.classList.add("hidden");
  });

  call.on("error", (err) => {
    alert(`Video/ovoz oqimi xatosi: ${err.message}`);
  });
}

function initUserPeer(user) {
  if (peer) {
    peer.destroy();
    peer = null;
  }

  peer = new Peer(toPeerId(user.username));

  peer.on("open", () => {
    initLobbyPeer(0);
  });

  peer.on("connection", (conn) => {
    const senderUser = fromPeerId(conn.peer);
    if (senderUser) {
      upsertDirectoryUser({ username: senderUser, fullName: `@${senderUser}`, online: true });
      if (!activeTargetUsername) {
        activeTargetUsername = senderUser;
      }
      bindDirectConnection(conn, senderUser);
      renderContactsSidebar();
      updateChatHeader();
      renderActiveMessages();
    }
  });

  peer.on("call", async (call) => {
    const callerUser = fromPeerId(call.peer);
    if (callerUser) {
      activeTargetUsername = callerUser;
      upsertDirectoryUser({ username: callerUser, fullName: `@${callerUser}`, online: true });
      updateChatHeader();
      renderContactsSidebar();
    }

    const wantsVideo = call.metadata && typeof call.metadata.withVideo === "boolean"
      ? call.metadata.withVideo
      : true;

    try {
      const stream = await startCameraAndMic({ video: wantsVideo, audio: true });
      call.answer(stream);
      attachCallEvents(call);
    } catch (err) {
      alert(`Kiruvchi qo‘ng‘iroqda kamera/mikrofon ochilmadi: ${err.message}`);
    }
  });

  peer.on("error", (err) => {
    if (err.type === "unavailable-id") {
      alert(`@${user.username} hozir boshqa oynada ochiq. Boshqa username kiriting.`);
    }
  });
}

function enterApp(user) {
  currentUser = user;
  const fullName = `${user.firstName} ${user.lastName}`;
  userFullName.textContent = fullName;
  userHandleLine.textContent = `@${user.username} • Online`;
  userAvatar.textContent = initialsFromName(fullName);

  authScreen.classList.add("hidden");
  appShell.classList.remove("hidden");

  renderContactsSidebar();
  updateChatHeader();
  renderActiveMessages();
  initUserPeer(user);

  setInterval(() => {
    announceToLobbySlots();
  }, 5000);
}

authForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const firstName = firstNameInput.value.trim();
  const lastName = lastNameInput.value.trim();
  const cleanUser = normalizeUsername(usernameInput.value);
  const password = passwordInput.value;

  if (!firstName || !lastName || !cleanUser || password.length < 4) {
    alert("Ism, familiya, username va kamida 4 belgili parol kiriting.");
    return;
  }

  const userData = {
    firstName,
    lastName,
    username: cleanUser,
    password
  };

  localStorage.setItem(ACCOUNT_KEY, JSON.stringify(userData));
  enterApp(userData);
});

logoutBtn.addEventListener("click", () => {
  endCall();
  if (peer) {
    peer.destroy();
    peer = null;
  }
  if (lobbyPeer) {
    lobbyPeer.destroy();
    lobbyPeer = null;
  }
  lobbyConnections.clear();
  chats.clear();
  activeTargetUsername = null;
  localStorage.removeItem(ACCOUNT_KEY);
  currentUser = null;
  appShell.classList.add("hidden");
  authScreen.classList.remove("hidden");
});

refreshLobbyBtn.addEventListener("click", () => {
  announceToLobbySlots();
  renderContactsSidebar();
});

async function startOutgoingCall(withVideo) {
  if (!activeTargetUsername || !peer) {
    alert("Avval chap ro‘yxatdan suhbatdoshni tanlang.");
    return;
  }
  try {
    const stream = await startCameraAndMic({ video: withVideo, audio: true });
    const call = peer.call(toPeerId(activeTargetUsername), stream, {
      metadata: { withVideo }
    });
    attachCallEvents(call);
  } catch (err) {
    alert(`Kamera/mikrofon ishga tushmadi: ${err.message}. Chrome sozlamalarida kamera va mikrofonga ruxsat bering.`);
  }
}

startVideoCallBtn.addEventListener("click", () => startOutgoingCall(true));
startAudioCallBtn.addEventListener("click", () => startOutgoingCall(false));

toggleCamBtn.addEventListener("click", () => {
  if (!localStream) return;
  const track = localStream.getVideoTracks()[0];
  if (!track) return;
  track.enabled = !track.enabled;
  toggleCamBtn.textContent = track.enabled ? "Kamera: Yoniq" : "Kamera: O‘chiq";
});

toggleMicBtn.addEventListener("click", () => {
  if (!localStream) return;
  const track = localStream.getAudioTracks()[0];
  if (!track) return;
  track.enabled = !track.enabled;
  toggleMicBtn.textContent = track.enabled ? "Mikrofon: Yoniq" : "Mikrofon: O‘chiq";
});

endCallBtn.addEventListener("click", () => endCall());

messageForm.addEventListener("submit", (e) => {
  e.preventDefault();
  if (!currentUser) return;

  if (!activeTargetUsername) {
    alert("Avval chap tomondan suhbatdoshni bosing.");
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

  const conn = ensureDirectDataConnection(activeTargetUsername);
  const payload = {
    type: "chat",
    sender,
    username: currentUser.username,
    text,
    time
  };

  if (conn && conn.open) {
    conn.send(payload);
  } else if (conn) {
    conn.once("open", () => {
      conn.send(payload);
      updateChatHeader();
    });
  }

  messageInput.value = "";
});

const savedRaw = localStorage.getItem(ACCOUNT_KEY);
if (savedRaw) {
  try {
    const parsed = JSON.parse(savedRaw);
    if (parsed && parsed.firstName && parsed.lastName && parsed.username) {
      enterApp(parsed);
    }
  } catch {
    localStorage.removeItem(ACCOUNT_KEY);
  }
}
