const ACCOUNT_KEY = "uzb_telegram_user_v7";
const DIRECTORY_KEY = "uzb_telegram_directory_v7";
const CHATS_PREFIX = "uzb_telegram_chats_v7_";
const PEER_PREFIX = "uzbtg_v7_";
const LOBBY_PREFIX = "uzbtg_v7_slot_";
const LOBBY_SLOTS = 8;

const peerRtcConfig = {
  config: {
    iceServers: [
      { urls: "stun:stun.l.google.com:19302" },
      { urls: "stun:stun1.l.google.com:19302" }
    ]
  }
};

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

const addContactForm = document.getElementById("addContactForm");
const filterInput = document.getElementById("filterInput");
const refreshUsersBtn = document.getElementById("refreshUsersBtn");
const networkBadge = document.getElementById("networkBadge");
const testDevicesBtn = document.getElementById("testDevicesBtn");

const contactsList = document.getElementById("contactsList");

const headerPartnerAvatar = document.getElementById("headerPartnerAvatar");
const headerPartnerName = document.getElementById("headerPartnerName");
const headerPartnerStatus = document.getElementById("headerPartnerStatus");

const startVideoCallBtn = document.getElementById("startVideoCallBtn");
const startAudioCallBtn = document.getElementById("startAudioCallBtn");
const toggleCamBtn = document.getElementById("toggleCamBtn");
const toggleMicBtn = document.getElementById("toggleMicBtn");
const endCallBtn = document.getElementById("endCallBtn");

const callStage = document.getElementById("callStage");
const callStateText = document.getElementById("callStateText");
const remoteVideo = document.getElementById("remoteVideo");
const remoteVideoLabel = document.getElementById("remoteVideoLabel");
const localVideo = document.getElementById("localVideo");

const messagesContainer = document.getElementById("messagesContainer");
const messageForm = document.getElementById("messageForm");
const messageInput = document.getElementById("messageInput");

const attachImageBtn = document.getElementById("attachImageBtn");
const imageFileInput = document.getElementById("imageFileInput");
const attachPdfBtn = document.getElementById("attachPdfBtn");
const pdfFileInput = document.getElementById("pdfFileInput");

const imageModal = document.getElementById("imageModal");
const modalImagePreview = document.getElementById("modalImagePreview");
const closeModalBtn = document.getElementById("closeModalBtn");

let currentUser = null;
let peer = null;
let lobbyPeer = null;
let lobbyConns = new Map();
let activeTargetUsername = null;
let localStream = null;
let activeCall = null;
let broadcastChan = null;

// Map<username, { username, fullName, online, conn, messages: [], outbox: [], lastText, lastTime }>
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

function formatFileSize(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getMyProfile() {
  return {
    type: "presence",
    username: currentUser.username,
    fullName: `${currentUser.firstName} ${currentUser.lastName}`
  };
}

function registerInSharedDirectory(userObj) {
  try {
    const raw = localStorage.getItem(DIRECTORY_KEY);
    const list = raw ? JSON.parse(raw) : [];
    const filtered = Array.isArray(list) ? list.filter((u) => u.username !== userObj.username) : [];
    filtered.unshift({
      username: userObj.username,
      fullName: `${userObj.firstName} ${userObj.lastName}`
    });
    localStorage.setItem(DIRECTORY_KEY, JSON.stringify(filtered.slice(0, 60)));
  } catch (_) {}
}

function loadSharedDirectoryInstant() {
  try {
    const raw = localStorage.getItem(DIRECTORY_KEY);
    const list = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return;
    for (const u of list) {
      if (u && u.username) {
        const label = currentUser && u.username === currentUser.username
          ? "Saqlangan xabarlar (Siz)"
          : (u.fullName || `@${u.username}`);
        upsertUser(u.username, label, true);
      }
    }
  } catch (_) {}
}

function saveChats() {
  if (!currentUser) return;
  const data = {};
  for (const [uname, c] of chats.entries()) {
    data[uname] = {
      username: c.username,
      fullName: c.fullName,
      messages: c.messages.slice(-50),
      lastText: c.lastText,
      lastTime: c.lastTime
    };
  }
  try {
    localStorage.setItem(CHATS_PREFIX + currentUser.username, JSON.stringify(data));
  } catch (_) {}
}

function loadSavedChats() {
  if (!currentUser) return;
  try {
    const raw = localStorage.getItem(CHATS_PREFIX + currentUser.username);
    if (!raw) return;
    const obj = JSON.parse(raw);
    for (const uname of Object.keys(obj)) {
      const item = obj[uname];
      chats.set(uname, {
        username: uname,
        fullName: item.fullName || `@${uname}`,
        online: true,
        conn: null,
        messages: Array.isArray(item.messages) ? item.messages : [],
        outbox: [],
        lastText: item.lastText || "Online",
        lastTime: item.lastTime || ""
      });
    }
  } catch (_) {}
}

function upsertUser(username, fullName = "", online = true) {
  const clean = normalizeUsername(username);
  if (!clean) return null;

  const isSelf = currentUser && clean === currentUser.username;
  const defaultTitle = isSelf ? "Saqlangan xabarlar (Siz)" : (fullName || `@${clean}`);

  if (!chats.has(clean)) {
    chats.set(clean, {
      username: clean,
      fullName: defaultTitle,
      online,
      conn: null,
      messages: [],
      outbox: [],
      lastText: isSelf ? "Xabar, rasm va PDF saqlash" : "Suhbat uchun bosing",
      lastTime: nowTime()
    });
  } else {
    const entry = chats.get(clean);
    if (!isSelf && fullName && fullName !== `@${clean}`) entry.fullName = fullName;
    if (online) entry.online = true;
  }
  return chats.get(clean);
}

function renderSidebar() {
  const q = (filterInput.value || "").trim().toLowerCase().replace(/^@+/, "");
  contactsList.innerHTML = "";

  const items = Array.from(chats.values()).filter((c) => {
    if (!q) return true;
    return c.fullName.toLowerCase().includes(q) || c.username.includes(q);
  });

  for (const chat of items) {
    const row = document.createElement("div");
    row.className = `contact-item ${activeTargetUsername === chat.username ? "active" : ""}`;
    row.addEventListener("click", () => openChatWith(chat.username));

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

    const prev = document.createElement("p");
    prev.textContent = `@${chat.username} • ${chat.lastText}`;

    top.appendChild(nameEl);
    top.appendChild(timeEl);
    info.appendChild(top);
    info.appendChild(prev);

    row.appendChild(av);
    row.appendChild(info);
    contactsList.appendChild(row);
  }
}

function updateHeader() {
  if (!activeTargetUsername || !chats.has(activeTargetUsername)) {
    headerPartnerAvatar.textContent = "UT";
    headerPartnerName.textContent = "Suhbatdosh tanlang";
    headerPartnerStatus.textContent = "Chapdagi akkaunt ustiga bosing";
    return;
  }
  const chat = chats.get(activeTargetUsername);
  headerPartnerAvatar.textContent = initialsFromName(chat.fullName);
  headerPartnerName.textContent = chat.fullName;
  headerPartnerStatus.textContent = `@${chat.username} • Online (Xabar, Rasm, PDF, Video/Ovoz)`;
}

function renderMessages() {
  messagesContainer.innerHTML = "";

  if (!activeTargetUsername || !chats.has(activeTargetUsername)) {
    const note = document.createElement("div");
    note.className = "system-note glass";
    note.textContent = "Chapdagi foydalanuvchi ustiga bosing va xabar, rasm yoki PDF yuboring.";
    messagesContainer.appendChild(note);
    return;
  }

  const chat = chats.get(activeTargetUsername);
  if (chat.messages.length === 0) {
    const note = document.createElement("div");
    note.className = "system-note glass";
    note.textContent = `${chat.fullName} (@${chat.username}) bilan chat ochildi. Xabar, 📷 Rasm yoki 📄 PDF yuboring!`;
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

    if (m.imageData) {
      const img = document.createElement("img");
      img.className = "msg-image";
      img.src = m.imageData;
      img.alt = "Yuborilgan rasm";
      img.addEventListener("click", () => {
        modalImagePreview.src = m.imageData;
        imageModal.classList.remove("hidden");
      });
      bubbleEl.appendChild(img);
    }

    if (m.pdfFile && m.pdfFile.dataUrl) {
      const pdfBox = document.createElement("div");
      pdfBox.className = "pdf-card";

      const pdfMeta = document.createElement("div");
      pdfMeta.className = "pdf-meta";

      const pdfName = document.createElement("strong");
      pdfName.textContent = `📄 ${m.pdfFile.name || "hujjat.pdf"}`;

      const pdfSize = document.createElement("span");
      pdfSize.textContent = `PDF • ${formatFileSize(m.pdfFile.size)}`;

      pdfMeta.appendChild(pdfName);
      pdfMeta.appendChild(pdfSize);

      const dlLink = document.createElement("a");
      dlLink.className = "pdf-download-btn";
      dlLink.href = m.pdfFile.dataUrl;
      dlLink.download = m.pdfFile.name || "hujjat.pdf";
      dlLink.textContent = "Yuklab olish";

      pdfBox.appendChild(pdfMeta);
      pdfBox.appendChild(dlLink);
      bubbleEl.appendChild(pdfBox);
    }

    if (m.text) {
      const txt = document.createElement("span");
      txt.textContent = m.text;
      bubbleEl.appendChild(txt);
    }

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

function flushOutbox(chat) {
  if (!chat || !chat.conn || !chat.conn.open || chat.outbox.length === 0) return;
  while (chat.outbox.length > 0) {
    chat.conn.send(chat.outbox.shift());
  }
}

function receiveIncomingMessage(fromUser, senderName, text, imageData, pdfFile, time) {
  const clean = normalizeUsername(fromUser);
  if (!clean) return;
  if (!activeTargetUsername) activeTargetUsername = clean;

  const entry = upsertUser(clean, senderName || `@${clean}`, true);
  let summary = text || "Xabar";
  if (pdfFile && pdfFile.name) {
    summary = text ? `📄 ${pdfFile.name} — ${text}` : `📄 ${pdfFile.name}`;
  } else if (imageData) {
    summary = text ? `📷 ${text}` : "📷 Rasm";
  }

  entry.messages.push({
    sender: senderName || `@${clean}`,
    text: text || "",
    imageData: imageData || null,
    pdfFile: pdfFile || null,
    time: time || nowTime(),
    isMe: false
  });
  entry.lastText = summary;
  entry.lastTime = time || nowTime();
  saveChats();
  renderSidebar();
  updateHeader();
  if (activeTargetUsername === clean) renderMessages();
}

function attachDirectConn(conn, remoteUsername) {
  const clean = normalizeUsername(remoteUsername || fromPeerId(conn.peer));
  if (!clean || (currentUser && clean === currentUser.username)) return;

  const chat = upsertUser(clean, "", true);
  chat.conn = conn;

  conn.on("open", () => {
    chat.online = true;
    conn.send(getMyProfile());
    flushOutbox(chat);
    renderSidebar();
  });

  conn.on("data", (msg) => {
    if (!msg) return;
    if (msg.type === "presence") {
      upsertUser(clean, msg.fullName || `@${clean}`, true);
      if (!activeTargetUsername) activeTargetUsername = clean;
      renderSidebar();
      updateHeader();
    } else if (msg.type === "chat") {
      receiveIncomingMessage(clean, msg.sender, msg.text, msg.imageData, msg.pdfFile, msg.time);
    }
  });

  conn.on("close", () => {
    if (chat.conn === conn) chat.conn = null;
  });
}

function connectDirect(targetUsername) {
  const clean = normalizeUsername(targetUsername);
  if (!clean || !peer || peer.disconnected || (currentUser && clean === currentUser.username)) return null;

  const chat = upsertUser(clean, "", true);
  if (chat.conn && chat.conn.open) return chat.conn;

  const conn = peer.connect(toPeerId(clean), { reliable: true });
  attachDirectConn(conn, clean);
  return conn;
}

function openChatWith(username) {
  const clean = normalizeUsername(username);
  if (!clean) return;
  activeTargetUsername = clean;
  upsertUser(clean, "", true);
  if (!currentUser || clean !== currentUser.username) {
    connectDirect(clean);
  }
  renderSidebar();
  updateHeader();
  renderMessages();
}

/* INSTANT CROSS-TAB & SAME-DEVICE SYNC */
function setupBroadcastChannel() {
  if (!("BroadcastChannel" in window)) return;
  if (broadcastChan) broadcastChan.close();
  broadcastChan = new BroadcastChannel("uzb_telegram_bus_v7");

  broadcastChan.onmessage = (ev) => {
    const data = ev.data;
    if (!data || !currentUser) return;
    if (data.type === "presence" && data.username !== currentUser.username) {
      upsertUser(data.username, data.fullName, true);
      renderSidebar();
      connectDirect(data.username);
    } else if (data.type === "chat" && data.to === currentUser.username) {
      receiveIncomingMessage(data.from, data.sender, data.text, data.imageData, data.pdfFile, data.time);
    }
  };
}

window.addEventListener("storage", (ev) => {
  if (!currentUser) return;
  if (ev.key === DIRECTORY_KEY) {
    loadSharedDirectoryInstant();
    renderSidebar();
  }
});

function announcePresenceEverywhere() {
  if (!currentUser) return;
  const payload = getMyProfile();
  if (broadcastChan) broadcastChan.postMessage(payload);
  if (!lobbyPeer || lobbyPeer.disconnected) return;

  for (let i = 0; i < LOBBY_SLOTS; i++) {
    const slotId = `${LOBBY_PREFIX}${i}`;
    if (slotId === lobbyPeer.id) continue;
    if (lobbyConns.has(slotId) && lobbyConns.get(slotId).open) {
      lobbyConns.get(slotId).send(payload);
      continue;
    }

    const conn = lobbyPeer.connect(slotId, { reliable: true });
    conn.on("open", () => {
      lobbyConns.set(slotId, conn);
      conn.send(payload);
    });
    conn.on("data", (msg) => {
      if (msg && msg.type === "presence" && msg.username && msg.username !== currentUser.username) {
        upsertUser(msg.username, msg.fullName, true);
        renderSidebar();
        connectDirect(msg.username);
      }
    });
    conn.on("close", () => lobbyConns.delete(slotId));
    conn.on("error", () => lobbyConns.delete(slotId));
  }
}

function initLobbySlot(slotIndex = 0) {
  if (lobbyPeer) {
    lobbyPeer.destroy();
    lobbyPeer = null;
  }
  lobbyConns.clear();

  if (slotIndex >= LOBBY_SLOTS) return;

  const slotId = `${LOBBY_PREFIX}${slotIndex}`;
  lobbyPeer = new Peer(slotId, peerRtcConfig);

  lobbyPeer.on("open", () => {
    networkBadge.textContent = "Online • Tayyor";
    networkBadge.classList.add("online");
    announcePresenceEverywhere();
  });

  lobbyPeer.on("connection", (conn) => {
    conn.on("open", () => conn.send(getMyProfile()));
    conn.on("data", (msg) => {
      if (msg && msg.type === "presence" && msg.username && msg.username !== currentUser.username) {
        upsertUser(msg.username, msg.fullName, true);
        renderSidebar();
        connectDirect(msg.username);
      }
    });
  });

  lobbyPeer.on("error", (err) => {
    if (err.type === "unavailable-id") {
      initLobbySlot(slotIndex + 1);
    }
  });
}

/* CAMERA + AUDIO MEDIA */
async function acquireMediaStream({ wantVideo = true, wantAudio = true }) {
  stopLocalMedia();

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error("Kamera/mikrofon uchun HTTPS (Vercel) yoki localhost kerak.");
  }

  let stream = null;
  if (wantVideo && wantAudio) {
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
    } catch (_) {
      stream = await navigator.mediaDevices.getUserMedia({
        video: false,
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
    }
  } else {
    stream = await navigator.mediaDevices.getUserMedia({
      video: wantVideo,
      audio: wantAudio ? { echoCancellation: true, noiseSuppression: true, autoGainControl: true } : false
    });
  }

  localStream = stream;
  localVideo.srcObject = localStream;
  localVideo.muted = true;
  localVideo.playsInline = true;
  try {
    await localVideo.play();
  } catch (_) {}

  callStage.classList.remove("hidden");

  const vTrack = localStream.getVideoTracks()[0];
  const aTrack = localStream.getAudioTracks()[0];
  toggleCamBtn.textContent = vTrack ? (vTrack.enabled ? "Kamera: Yoniq" : "Kamera: O‘chiq") : "Kamera: Yo‘q";
  toggleMicBtn.textContent = aTrack ? (aTrack.enabled ? "Mikrofon: Yoniq" : "Mikrofon: O‘chiq") : "Mikrofon: Yo‘q";

  return localStream;
}

function stopLocalMedia() {
  if (localStream) {
    localStream.getTracks().forEach((t) => t.stop());
    localStream = null;
  }
  localVideo.srcObject = null;
}

function closeCall() {
  if (activeCall) {
    activeCall.close();
    activeCall = null;
  }
  stopLocalMedia();
  remoteVideo.srcObject = null;
  callStage.classList.add("hidden");
  callStateText.textContent = "Qo‘ng‘iroq tugatildi";
}

function bindMediaCall(call, partnerLabel = "Suhbatdosh") {
  if (activeCall && activeCall !== call) activeCall.close();
  activeCall = call;
  callStage.classList.remove("hidden");
  remoteVideoLabel.textContent = partnerLabel;
  callStateText.textContent = `${partnerLabel} bilan ulanmoqda...`;

  call.on("stream", async (remoteStream) => {
    remoteVideo.srcObject = remoteStream;
    remoteVideo.muted = false;
    remoteVideo.volume = 1.0;
    remoteVideo.playsInline = true;
    remoteVideo.autoplay = true;
    try {
      await remoteVideo.play();
    } catch (_) {}
    callStateText.textContent = `${partnerLabel} bilan jonli video va ovoz faol`;
  });

  call.on("close", () => {
    remoteVideo.srcObject = null;
    callStage.classList.add("hidden");
  });

  call.on("error", (err) => {
    callStateText.textContent = `Xato: ${err.message}`;
  });
}

function initUserPeer(user) {
  if (peer) {
    peer.destroy();
    peer = null;
  }

  peer = new Peer(toPeerId(user.username), peerRtcConfig);

  peer.on("open", () => {
    initLobbySlot(0);
    for (const uname of chats.keys()) {
      if (uname !== user.username) connectDirect(uname);
    }
  });

  peer.on("connection", (conn) => {
    const sender = fromPeerId(conn.peer);
    if (sender) {
      upsertUser(sender, `@${sender}`, true);
      if (!activeTargetUsername) activeTargetUsername = sender;
      attachDirectConn(conn, sender);
      renderSidebar();
      updateHeader();
      renderMessages();
    }
  });

  peer.on("call", async (call) => {
    const caller = fromPeerId(call.peer) || "Suhbatdosh";
    if (caller !== "Suhbatdosh") {
      activeTargetUsername = caller;
      upsertUser(caller, `@${caller}`, true);
      renderSidebar();
      updateHeader();
    }
    const partnerName = chats.get(caller)?.fullName || `@${caller}`;
    const wantVideo = call.metadata && typeof call.metadata.wantVideo === "boolean" ? call.metadata.wantVideo : true;

    try {
      const stream = await acquireMediaStream({ wantVideo, wantAudio: true });
      call.answer(stream);
      bindMediaCall(call, partnerName);
    } catch (err) {
      alert(`Mikrofon/kamera ruxsati berilmadi: ${err.message}`);
    }
  });

  peer.on("error", (err) => {
    if (err.type === "unavailable-id") {
      networkBadge.textContent = `@${user.username} boshqa oynada aktiv`;
    }
  });
}

function launchMessengerInstant(user) {
  currentUser = user;
  const fullName = `${user.firstName} ${user.lastName}`;
  userFullName.textContent = fullName;
  userHandleLine.textContent = `@${user.username} • Online`;
  userAvatar.textContent = initialsFromName(fullName);
  networkBadge.textContent = "Online • Tayyor";
  networkBadge.classList.add("online");

  registerInSharedDirectory(user);

  authScreen.classList.add("hidden");
  appShell.classList.remove("hidden");

  // Darhol (0ms kutish bilan) foydalanuvchilar va chatni ko'rsatadi
  loadSavedChats();
  loadSharedDirectoryInstant();
  upsertUser(user.username, "Saqlangan xabarlar (Siz)", true);

  if (!activeTargetUsername || !chats.has(activeTargetUsername)) {
    const otherUser = Array.from(chats.keys()).find((u) => u !== user.username);
    activeTargetUsername = otherUser || user.username;
  }

  renderSidebar();
  updateHeader();
  renderMessages();

  setupBroadcastChannel();
  announcePresenceEverywhere();
  initUserPeer(user);

  setInterval(() => announcePresenceEverywhere(), 2000);
}

/* SEND TEXT, IMAGE OR PDF */
function dispatchOutgoingMessage({ text = "", imageData = null, pdfFile = null }) {
  if (!currentUser) return;
  if (!activeTargetUsername) {
    activeTargetUsername = currentUser.username;
  }

  const sender = `${currentUser.firstName} ${currentUser.lastName}`;
  const time = nowTime();

  let summary = text || "Xabar";
  if (pdfFile && pdfFile.name) {
    summary = text ? `📄 ${pdfFile.name} — ${text}` : `📄 ${pdfFile.name}`;
  } else if (imageData) {
    summary = text ? `📷 ${text}` : "📷 Rasm";
  }

  const chat = upsertUser(activeTargetUsername, "", true);
  chat.messages.push({
    sender,
    text,
    imageData,
    pdfFile,
    time,
    isMe: true
  });
  chat.lastText = summary;
  chat.lastTime = time;
  saveChats();
  renderSidebar();
  renderMessages();

  if (activeTargetUsername === currentUser.username) return;

  const packet = {
    type: "chat",
    from: currentUser.username,
    to: activeTargetUsername,
    sender,
    text,
    imageData,
    pdfFile,
    time
  };

  if (broadcastChan) {
    broadcastChan.postMessage(packet);
  }

  if (chat.conn && chat.conn.open) {
    chat.conn.send(packet);
  } else {
    chat.outbox.push(packet);
    connectDirect(activeTargetUsername);
  }
}

/* IMAGE UPLOAD */
function compressImageToDataUrl(file, maxDim = 900, quality = 0.78) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Rasm o‘qilmadi"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Noto‘g‘ri rasm formati"));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

attachImageBtn.addEventListener("click", () => {
  imageFileInput.click();
});

imageFileInput.addEventListener("change", async () => {
  const file = imageFileInput.files && imageFileInput.files[0];
  if (!file) return;
  try {
    const dataUrl = await compressImageToDataUrl(file);
    const caption = messageInput.value.trim();
    dispatchOutgoingMessage({ text: caption, imageData: dataUrl, pdfFile: null });
    messageInput.value = "";
  } catch (err) {
    alert(`Rasm yuborishda xato: ${err.message}`);
  } finally {
    imageFileInput.value = "";
  }
});

/* PDF UPLOAD */
attachPdfBtn.addEventListener("click", () => {
  pdfFileInput.click();
});

pdfFileInput.addEventListener("change", () => {
  const file = pdfFileInput.files && pdfFileInput.files[0];
  if (!file) return;
  if (file.size > 6 * 1024 * 1024) {
    alert("PDF fayl hajmi 6 MB dan oshmasligi kerak.");
    pdfFileInput.value = "";
    return;
  }

  const reader = new FileReader();
  reader.onerror = () => {
    alert("PDF faylni o‘qishda xato yuz berdi.");
    pdfFileInput.value = "";
  };
  reader.onload = () => {
    const caption = messageInput.value.trim();
    dispatchOutgoingMessage({
      text: caption,
      imageData: null,
      pdfFile: {
        name: file.name,
        size: file.size,
        dataUrl: reader.result
      }
    });
    messageInput.value = "";
    pdfFileInput.value = "";
  };
  reader.readAsDataURL(file);
});

closeModalBtn.addEventListener("click", () => {
  imageModal.classList.add("hidden");
  modalImagePreview.src = "";
});

imageModal.addEventListener("click", (e) => {
  if (e.target === imageModal) {
    imageModal.classList.add("hidden");
    modalImagePreview.src = "";
  }
});

authForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const firstName = firstNameInput.value.trim();
  const lastName = lastNameInput.value.trim();
  const username = normalizeUsername(usernameInput.value);
  const password = passwordInput.value;

  if (!firstName || !lastName || !username || password.length < 4) {
    alert("Ism, familiya, username va kamida 4 belgili parol kiriting.");
    return;
  }

  const userObj = { firstName, lastName, username, password };
  localStorage.setItem(ACCOUNT_KEY, JSON.stringify(userObj));
  launchMessengerInstant(userObj);
});

logoutBtn.addEventListener("click", () => {
  closeCall();
  if (peer) {
    peer.destroy();
    peer = null;
  }
  if (lobbyPeer) {
    lobbyPeer.destroy();
    lobbyPeer = null;
  }
  if (broadcastChan) {
    broadcastChan.close();
    broadcastChan = null;
  }
  lobbyConns.clear();
  chats.clear();
  activeTargetUsername = null;
  localStorage.removeItem(ACCOUNT_KEY);
  currentUser = null;
  appShell.classList.add("hidden");
  authScreen.classList.remove("hidden");
});

filterInput.addEventListener("input", () => renderSidebar());

addContactForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const clean = normalizeUsername(filterInput.value);
  if (!clean) return;
  filterInput.value = "";
  openChatWith(clean);
});

refreshUsersBtn.addEventListener("click", () => {
  loadSharedDirectoryInstant();
  announcePresenceEverywhere();
  for (const uname of chats.keys()) {
    if (!currentUser || uname !== currentUser.username) connectDirect(uname);
  }
  renderSidebar();
});

testDevicesBtn.addEventListener("click", async () => {
  try {
    await acquireMediaStream({ wantVideo: true, wantAudio: true });
    callStateText.textContent = "Kamera va mikrofon ishlayapti!";
  } catch (err) {
    alert(`Kamera/mikrofon xatosi: ${err.message}`);
  }
});

async function placeCall(wantVideo) {
  if (!activeTargetUsername || !peer) {
    alert("Avval chap tomondan suhbatdoshni tanlang.");
    return;
  }
  if (currentUser && activeTargetUsername === currentUser.username) {
    try {
      await acquireMediaStream({ wantVideo, wantAudio: true });
      callStateText.textContent = "O‘zingizning kamera va mikrofoningiz sinov rejimida yoqildi.";
    } catch (err) {
      alert(`Kamera/mikrofon ochilmadi: ${err.message}`);
    }
    return;
  }

  const partnerName = chats.get(activeTargetUsername)?.fullName || `@${activeTargetUsername}`;
  try {
    const stream = await acquireMediaStream({ wantVideo, wantAudio: true });
    const call = peer.call(toPeerId(activeTargetUsername), stream, {
      metadata: { wantVideo }
    });
    bindMediaCall(call, partnerName);
  } catch (err) {
    alert(`Kamera/mikrofon ochilmadi: ${err.message}`);
  }
}

startVideoCallBtn.addEventListener("click", () => placeCall(true));
startAudioCallBtn.addEventListener("click", () => placeCall(false));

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

endCallBtn.addEventListener("click", () => closeCall());

messageForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const text = messageInput.value.trim();
  if (!text) return;
  dispatchOutgoingMessage({ text, imageData: null, pdfFile: null });
  messageInput.value = "";
});

const savedRaw = localStorage.getItem(ACCOUNT_KEY);
if (savedRaw) {
  try {
    const parsed = JSON.parse(savedRaw);
    if (parsed && parsed.firstName && parsed.lastName && parsed.username) {
      launchMessengerInstant(parsed);
    }
  } catch {
    localStorage.removeItem(ACCOUNT_KEY);
  }
}
