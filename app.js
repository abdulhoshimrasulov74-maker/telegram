const ACCOUNT_KEY = "tg_clone_user_v8";
const DIRECTORY_KEY = "tg_clone_dir_v8";
const CHATS_PREFIX = "tg_clone_chats_v8_";
const PEER_PREFIX = "tgv8_";
const LOBBY_PREFIX = "tgv8_hub_";
const LOBBY_SLOTS = 10;

const rtcConfig = {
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
const menuBtn = document.getElementById("menuBtn");
const drawerOverlay = document.getElementById("drawerOverlay");
const drawerSavedBtn = document.getElementById("drawerSavedBtn");
const testDevicesBtn = document.getElementById("testDevicesBtn");
const logoutBtn = document.getElementById("logoutBtn");

const userAvatar = document.getElementById("userAvatar");
const userFullName = document.getElementById("userFullName");
const userHandleLine = document.getElementById("userHandleLine");

const addContactForm = document.getElementById("addContactForm");
const filterInput = document.getElementById("filterInput");
const refreshUsersBtn = document.getElementById("refreshUsersBtn");
const contactsList = document.getElementById("contactsList");

const headerPartnerAvatar = document.getElementById("headerPartnerAvatar");
const headerPartnerName = document.getElementById("headerPartnerName");
const headerPartnerStatus = document.getElementById("headerPartnerStatus");

const startAudioCallBtn = document.getElementById("startAudioCallBtn");
const startVideoCallBtn = document.getElementById("startVideoCallBtn");
const toggleCamBtn = document.getElementById("toggleCamBtn");
const toggleMicBtn = document.getElementById("toggleMicBtn");
const endCallBtn = document.getElementById("endCallBtn");

const callStage = document.getElementById("callStage");
const callStateText = document.getElementById("callStateText");
const networkBadge = document.getElementById("networkBadge");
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
let activeTarget = null;
let localStream = null;
let activeCall = null;
let bus = null;

// Map<username, { username, fullName, online, conn, messages: [], outbox: [], lastText, lastTime }>
const chats = new Map();

function normUser(raw) {
  return (raw || "")
    .trim()
    .toLowerCase()
    .replace(/^@+/, "")
    .replace(/[^a-z0-9_]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 24);
}

function toPeerId(u) {
  return `${PEER_PREFIX}${normUser(u)}`;
}

function fromPeerId(pid) {
  if (!pid || !pid.startsWith(PEER_PREFIX)) return null;
  return normUser(pid.slice(PEER_PREFIX.length));
}

function curTime() {
  return new Date().toTimeString().slice(0, 5);
}

function initials(name) {
  const parts = (name || "TG").trim().split(/\s+/);
  return ((parts[0]?.[0] || "") + (parts[1]?.[0] || parts[0]?.[1] || "")).toUpperCase() || "TG";
}

function fmtSize(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function profilePayload() {
  return {
    type: "presence",
    username: currentUser.username,
    fullName: `${currentUser.firstName} ${currentUser.lastName}`
  };
}

function saveDirectoryEntry(u) {
  try {
    const raw = localStorage.getItem(DIRECTORY_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    const next = Array.isArray(arr) ? arr.filter((x) => x.username !== u.username) : [];
    next.unshift({
      username: u.username,
      fullName: `${u.firstName} ${u.lastName}`
    });
    localStorage.setItem(DIRECTORY_KEY, JSON.stringify(next.slice(0, 60)));
  } catch (_) {}
}

function syncDirectoryInstant() {
  try {
    const raw = localStorage.getItem(DIRECTORY_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(arr)) return;
    for (const u of arr) {
      if (u && u.username) {
        const title = currentUser && u.username === currentUser.username
          ? "Saqlangan xabarlar"
          : (u.fullName || u.username);
        ensureChat(u.username, title, true);
      }
    }
  } catch (_) {}
}

function persistChats() {
  if (!currentUser) return;
  const out = {};
  for (const [uname, c] of chats.entries()) {
    out[uname] = {
      username: c.username,
      fullName: c.fullName,
      messages: c.messages.slice(-50),
      lastText: c.lastText,
      lastTime: c.lastTime
    };
  }
  try {
    localStorage.setItem(CHATS_PREFIX + currentUser.username, JSON.stringify(out));
  } catch (_) {}
}

function restoreChats() {
  if (!currentUser) return;
  try {
    const raw = localStorage.getItem(CHATS_PREFIX + currentUser.username);
    if (!raw) return;
    const obj = JSON.parse(raw);
    for (const uname of Object.keys(obj)) {
      const item = obj[uname];
      chats.set(uname, {
        username: uname,
        fullName: item.fullName || uname,
        online: true,
        conn: null,
        messages: Array.isArray(item.messages) ? item.messages : [],
        outbox: [],
        lastText: item.lastText || "",
        lastTime: item.lastTime || ""
      });
    }
  } catch (_) {}
}

function ensureChat(username, fullName = "", online = true) {
  const clean = normUser(username);
  if (!clean) return null;

  const isSelf = currentUser && clean === currentUser.username;
  const title = isSelf ? "Saqlangan xabarlar" : (fullName || clean);

  if (!chats.has(clean)) {
    chats.set(clean, {
      username: clean,
      fullName: title,
      online,
      conn: null,
      messages: [],
      outbox: [],
      lastText: isSelf ? "Shaxsiy xabarlar" : "onlayn",
      lastTime: ""
    });
  } else {
    const c = chats.get(clean);
    if (!isSelf && fullName && fullName !== clean) c.fullName = fullName;
    if (online) c.online = true;
  }
  return chats.get(clean);
}

function renderChatList() {
  const q = (filterInput.value || "").trim().toLowerCase().replace(/^@+/, "");
  contactsList.innerHTML = "";

  const list = Array.from(chats.values()).filter((c) => {
    if (!q) return true;
    return c.fullName.toLowerCase().includes(q) || c.username.includes(q);
  });

  for (const chat of list) {
    const item = document.createElement("div");
    item.className = `tg-chat-item ${activeTarget === chat.username ? "active" : ""}`;
    item.addEventListener("click", () => selectChat(chat.username));

    const av = document.createElement("div");
    av.className = "tg-avatar tg-avatar-list";
    av.textContent = initials(chat.fullName);

    const body = document.createElement("div");
    body.className = "tg-chat-item-body";

    const r1 = document.createElement("div");
    r1.className = "tg-chat-item-row1";

    const nameEl = document.createElement("span");
    nameEl.className = "tg-chat-item-name";
    nameEl.textContent = chat.fullName;

    const timeEl = document.createElement("span");
    timeEl.className = "tg-chat-item-time";
    timeEl.textContent = chat.lastTime || "";

    r1.appendChild(nameEl);
    r1.appendChild(timeEl);

    const r2 = document.createElement("div");
    r2.className = "tg-chat-item-row2";
    r2.textContent = chat.lastText || `@${chat.username}`;

    body.appendChild(r1);
    body.appendChild(r2);

    item.appendChild(av);
    item.appendChild(body);
    contactsList.appendChild(item);
  }
}

function renderHeader() {
  if (!activeTarget || !chats.has(activeTarget)) {
    headerPartnerAvatar.textContent = "TG";
    headerPartnerName.textContent = "Saqlangan xabarlar";
    headerPartnerStatus.textContent = "onlayn";
    return;
  }
  const c = chats.get(activeTarget);
  headerPartnerAvatar.textContent = initials(c.fullName);
  headerPartnerName.textContent = c.fullName;
  headerPartnerStatus.textContent = c.username === currentUser?.username ? "onlayn" : `@${c.username} • onlayn`;
}

function renderThread() {
  messagesContainer.innerHTML = "";

  if (!activeTarget || !chats.has(activeTarget)) {
    const chip = document.createElement("div");
    chip.className = "tg-date-chip";
    chip.textContent = "Xabar yozing";
    messagesContainer.appendChild(chip);
    return;
  }

  const c = chats.get(activeTarget);
  if (c.messages.length === 0) {
    const chip = document.createElement("div");
    chip.className = "tg-date-chip";
    chip.textContent = c.fullName;
    messagesContainer.appendChild(chip);
    return;
  }

  for (const m of c.messages) {
    const bubble = document.createElement("div");
    bubble.className = `tg-msg-bubble ${m.isMe ? "out" : "in"}`;

    if (!m.isMe && m.sender) {
      const author = document.createElement("div");
      author.className = "tg-msg-author";
      author.textContent = m.sender;
      bubble.appendChild(author);
    }

    if (m.imageData) {
      const img = document.createElement("img");
      img.className = "tg-msg-img";
      img.src = m.imageData;
      img.alt = "Rasm";
      img.addEventListener("click", () => {
        modalImagePreview.src = m.imageData;
        imageModal.classList.remove("hidden");
      });
      bubble.appendChild(img);
    }

    if (m.pdfFile && m.pdfFile.dataUrl) {
      const pdfCard = document.createElement("div");
      pdfCard.className = "tg-pdf-box";

      const info = document.createElement("div");
      info.className = "tg-pdf-info";

      const pName = document.createElement("div");
      pName.className = "tg-pdf-name";
      pName.textContent = m.pdfFile.name || "hujjat.pdf";

      const pSize = document.createElement("div");
      pSize.className = "tg-pdf-size";
      pSize.textContent = `PDF • ${fmtSize(m.pdfFile.size)}`;

      info.appendChild(pName);
      info.appendChild(pSize);

      const link = document.createElement("a");
      link.className = "tg-pdf-dl";
      link.href = m.pdfFile.dataUrl;
      link.download = m.pdfFile.name || "hujjat.pdf";
      link.textContent = "Yuklash";

      pdfCard.appendChild(info);
      pdfCard.appendChild(link);
      bubble.appendChild(pdfCard);
    }

    if (m.text) {
      const textEl = document.createElement("span");
      textEl.textContent = m.text;
      bubble.appendChild(textEl);
    }

    const meta = document.createElement("div");
    meta.className = "tg-msg-meta";
    meta.textContent = m.time || curTime();
    bubble.appendChild(meta);

    messagesContainer.appendChild(bubble);
  }

  messagesContainer.scrollTop = messagesContainer.scrollHeight;
}

function flushOutbox(c) {
  if (!c || !c.conn || !c.conn.open || c.outbox.length === 0) return;
  while (c.outbox.length > 0) {
    c.conn.send(c.outbox.shift());
  }
}

function handleIncomingChat(fromUser, senderName, text, imageData, pdfFile, time) {
  const clean = normUser(fromUser);
  if (!clean) return;
  if (!activeTarget) activeTarget = clean;

  const c = ensureChat(clean, senderName || clean, true);
  let preview = text || "";
  if (pdfFile && pdfFile.name) {
    preview = text ? `${pdfFile.name}: ${text}` : `${pdfFile.name} (PDF)`;
  } else if (imageData) {
    preview = text ? `Rasm: ${text}` : "Rasm";
  }

  const t = time || curTime();
  c.messages.push({
    sender: senderName || clean,
    text: text || "",
    imageData: imageData || null,
    pdfFile: pdfFile || null,
    time: t,
    isMe: false
  });
  c.lastText = preview;
  c.lastTime = t;
  persistChats();
  renderChatList();
  renderHeader();
  if (activeTarget === clean) renderThread();
}

function bindPeerConn(conn, remoteUsername) {
  const clean = normUser(remoteUsername || fromPeerId(conn.peer));
  if (!clean || (currentUser && clean === currentUser.username)) return;

  const c = ensureChat(clean, "", true);
  c.conn = conn;

  conn.on("open", () => {
    c.online = true;
    conn.send(profilePayload());
    flushOutbox(c);
    renderChatList();
  });

  conn.on("data", (msg) => {
    if (!msg) return;
    if (msg.type === "presence") {
      ensureChat(clean, msg.fullName || clean, true);
      if (!activeTarget) activeTarget = clean;
      renderChatList();
      renderHeader();
    } else if (msg.type === "chat") {
      handleIncomingChat(clean, msg.sender, msg.text, msg.imageData, msg.pdfFile, msg.time);
    }
  });

  conn.on("close", () => {
    if (c.conn === conn) c.conn = null;
  });
}

function dialPeer(targetUsername) {
  const clean = normUser(targetUsername);
  if (!clean || !peer || peer.disconnected || (currentUser && clean === currentUser.username)) return null;

  const c = ensureChat(clean, "", true);
  if (c.conn && c.conn.open) return c.conn;

  const conn = peer.connect(toPeerId(clean), { reliable: true });
  bindPeerConn(conn, clean);
  return conn;
}

function selectChat(username) {
  const clean = normUser(username);
  if (!clean) return;
  activeTarget = clean;
  ensureChat(clean, "", true);
  if (!currentUser || clean !== currentUser.username) {
    dialPeer(clean);
  }
  renderChatList();
  renderHeader();
  renderThread();
}

function initBus() {
  if (!("BroadcastChannel" in window)) return;
  if (bus) bus.close();
  bus = new BroadcastChannel("tg_clone_bus_v8");
  bus.onmessage = (ev) => {
    const d = ev.data;
    if (!d || !currentUser) return;
    if (d.type === "presence" && d.username !== currentUser.username) {
      ensureChat(d.username, d.fullName, true);
      renderChatList();
      dialPeer(d.username);
    } else if (d.type === "chat" && d.to === currentUser.username) {
      handleIncomingChat(d.from, d.sender, d.text, d.imageData, d.pdfFile, d.time);
    }
  };
}

window.addEventListener("storage", (ev) => {
  if (!currentUser) return;
  if (ev.key === DIRECTORY_KEY) {
    syncDirectoryInstant();
    renderChatList();
  }
});

function broadcastPresence() {
  if (!currentUser) return;
  const payload = profilePayload();
  if (bus) bus.postMessage(payload);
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
        ensureChat(msg.username, msg.fullName, true);
        renderChatList();
        dialPeer(msg.username);
      }
    });
    conn.on("close", () => lobbyConns.delete(slotId));
    conn.on("error", () => lobbyConns.delete(slotId));
  }
}

function connectHub(slot = 0) {
  if (lobbyPeer) {
    lobbyPeer.destroy();
    lobbyPeer = null;
  }
  lobbyConns.clear();
  if (slot >= LOBBY_SLOTS) return;

  const hubId = `${LOBBY_PREFIX}${slot}`;
  lobbyPeer = new Peer(hubId, rtcConfig);

  lobbyPeer.on("open", () => {
    networkBadge.textContent = "onlayn";
    broadcastPresence();
  });

  lobbyPeer.on("connection", (conn) => {
    conn.on("open", () => conn.send(profilePayload()));
    conn.on("data", (msg) => {
      if (msg && msg.type === "presence" && msg.username && msg.username !== currentUser.username) {
        ensureChat(msg.username, msg.fullName, true);
        renderChatList();
        dialPeer(msg.username);
      }
    });
  });

  lobbyPeer.on("error", (err) => {
    if (err.type === "unavailable-id") {
      connectHub(slot + 1);
    }
  });
}

/* MEDIA & CALLS */
async function getCallStream({ wantVideo = true, wantAudio = true }) {
  stopCallStream();
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error("HTTPS yoki localhost talab etiladi.");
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
  try { await localVideo.play(); } catch (_) {}

  callStage.classList.remove("hidden");
  const vt = localStream.getVideoTracks()[0];
  const at = localStream.getAudioTracks()[0];
  toggleCamBtn.textContent = vt ? (vt.enabled ? "Kamera" : "Kamera off") : "Kamera yo‘q";
  toggleMicBtn.textContent = at ? (at.enabled ? "Mikrofon" : "Mikrofon off") : "Mikrofon yo‘q";
  return localStream;
}

function stopCallStream() {
  if (localStream) {
    localStream.getTracks().forEach((t) => t.stop());
    localStream = null;
  }
  localVideo.srcObject = null;
}

function teardownCall() {
  if (activeCall) {
    activeCall.close();
    activeCall = null;
  }
  stopCallStream();
  remoteVideo.srcObject = null;
  callStage.classList.add("hidden");
}

function attachMediaCall(call, label = "Suhbatdosh") {
  if (activeCall && activeCall !== call) activeCall.close();
  activeCall = call;
  callStage.classList.remove("hidden");
  remoteVideoLabel.textContent = label;
  callStateText.textContent = `${label} • ulanmoqda...`;

  call.on("stream", async (remStream) => {
    remoteVideo.srcObject = remStream;
    remoteVideo.muted = false;
    remoteVideo.volume = 1.0;
    remoteVideo.playsInline = true;
    remoteVideo.autoplay = true;
    try { await remoteVideo.play(); } catch (_) {}
    callStateText.textContent = `${label} • aloqa faol`;
  });

  call.on("close", () => {
    remoteVideo.srcObject = null;
    callStage.classList.add("hidden");
  });
}

function initPeer(user) {
  if (peer) {
    peer.destroy();
    peer = null;
  }
  peer = new Peer(toPeerId(user.username), rtcConfig);

  peer.on("open", () => {
    connectHub(0);
    for (const uname of chats.keys()) {
      if (uname !== user.username) dialPeer(uname);
    }
  });

  peer.on("connection", (conn) => {
    const sender = fromPeerId(conn.peer);
    if (sender) {
      ensureChat(sender, sender, true);
      if (!activeTarget) activeTarget = sender;
      bindPeerConn(conn, sender);
      renderChatList();
      renderHeader();
      renderThread();
    }
  });

  peer.on("call", async (call) => {
    const caller = fromPeerId(call.peer) || "Suhbatdosh";
    if (caller !== "Suhbatdosh") {
      activeTarget = caller;
      ensureChat(caller, caller, true);
      renderChatList();
      renderHeader();
    }
    const partnerTitle = chats.get(caller)?.fullName || caller;
    const wantVideo = call.metadata && typeof call.metadata.wantVideo === "boolean" ? call.metadata.wantVideo : true;
    try {
      const stream = await getCallStream({ wantVideo, wantAudio: true });
      call.answer(stream);
      attachMediaCall(call, partnerTitle);
    } catch (err) {
      alert(err.message);
    }
  });
}

function enterAppInstant(user) {
  currentUser = user;
  const full = `${user.firstName} ${user.lastName}`;
  userFullName.textContent = full;
  userHandleLine.textContent = `@${user.username}`;
  userAvatar.textContent = initials(full);

  saveDirectoryEntry(user);

  authScreen.classList.add("hidden");
  appShell.classList.remove("hidden");

  restoreChats();
  syncDirectoryInstant();
  ensureChat(user.username, "Saqlangan xabarlar", true);

  if (!activeTarget || !chats.has(activeTarget)) {
    const other = Array.from(chats.keys()).find((u) => u !== user.username);
    activeTarget = other || user.username;
  }

  renderChatList();
  renderHeader();
  renderThread();

  initBus();
  broadcastPresence();
  initPeer(user);

  setInterval(() => broadcastPresence(), 2000);
}

/* SEND TEXT, IMAGE, PDF */
function sendMessage({ text = "", imageData = null, pdfFile = null }) {
  if (!currentUser) return;
  if (!activeTarget) activeTarget = currentUser.username;

  const sender = `${currentUser.firstName} ${currentUser.lastName}`;
  const time = curTime();

  let preview = text || "";
  if (pdfFile && pdfFile.name) {
    preview = text ? `${pdfFile.name}: ${text}` : `${pdfFile.name} (PDF)`;
  } else if (imageData) {
    preview = text ? `Rasm: ${text}` : "Rasm";
  }

  const c = ensureChat(activeTarget, "", true);
  c.messages.push({
    sender,
    text,
    imageData,
    pdfFile,
    time,
    isMe: true
  });
  c.lastText = preview;
  c.lastTime = time;
  persistChats();
  renderChatList();
  renderThread();

  if (activeTarget === currentUser.username) return;

  const packet = {
    type: "chat",
    from: currentUser.username,
    to: activeTarget,
    sender,
    text,
    imageData,
    pdfFile,
    time
  };

  if (bus) bus.postMessage(packet);

  if (c.conn && c.conn.open) {
    c.conn.send(packet);
  } else {
    c.outbox.push(packet);
    dialPeer(activeTarget);
  }
}

function shrinkImage(file, maxDim = 900, quality = 0.78) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onerror = () => reject(new Error("Rasm o‘qilmadi"));
    fr.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Rasm formati xato"));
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
        canvas.getContext("2d").drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  });
}

attachImageBtn.addEventListener("click", () => imageFileInput.click());

imageFileInput.addEventListener("change", async () => {
  const file = imageFileInput.files && imageFileInput.files[0];
  if (!file) return;
  try {
    const dataUrl = await shrinkImage(file);
    const caption = messageInput.value.trim();
    sendMessage({ text: caption, imageData: dataUrl, pdfFile: null });
    messageInput.value = "";
  } catch (err) {
    alert(err.message);
  } finally {
    imageFileInput.value = "";
  }
});

attachPdfBtn.addEventListener("click", () => pdfFileInput.click());

pdfFileInput.addEventListener("change", () => {
  const file = pdfFileInput.files && pdfFileInput.files[0];
  if (!file) return;
  if (file.size > 6 * 1024 * 1024) {
    alert("PDF hajmi 6 MB dan oshmasligi kerak.");
    pdfFileInput.value = "";
    return;
  }
  const fr = new FileReader();
  fr.onerror = () => {
    alert("PDF o‘qilmadi.");
    pdfFileInput.value = "";
  };
  fr.onload = () => {
    const caption = messageInput.value.trim();
    sendMessage({
      text: caption,
      imageData: null,
      pdfFile: { name: file.name, size: file.size, dataUrl: fr.result }
    });
    messageInput.value = "";
    pdfFileInput.value = "";
  };
  fr.readAsDataURL(file);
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

menuBtn.addEventListener("click", () => drawerOverlay.classList.remove("hidden"));
drawerOverlay.addEventListener("click", (e) => {
  if (e.target === drawerOverlay) drawerOverlay.classList.add("hidden");
});

drawerSavedBtn.addEventListener("click", () => {
  drawerOverlay.classList.add("hidden");
  if (currentUser) selectChat(currentUser.username);
});

testDevicesBtn.addEventListener("click", async () => {
  drawerOverlay.classList.add("hidden");
  try {
    await getCallStream({ wantVideo: true, wantAudio: true });
    callStateText.textContent = "Kamera va mikrofon ishlayapti";
  } catch (err) {
    alert(err.message);
  }
});

authForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const firstName = firstNameInput.value.trim();
  const lastName = lastNameInput.value.trim();
  const username = normUser(usernameInput.value);
  const password = passwordInput.value;
  if (!firstName || !lastName || !username || password.length < 4) return;

  const user = { firstName, lastName, username, password };
  localStorage.setItem(ACCOUNT_KEY, JSON.stringify(user));
  enterAppInstant(user);
});

logoutBtn.addEventListener("click", () => {
  drawerOverlay.classList.add("hidden");
  teardownCall();
  if (peer) { peer.destroy(); peer = null; }
  if (lobbyPeer) { lobbyPeer.destroy(); lobbyPeer = null; }
  if (bus) { bus.close(); bus = null; }
  lobbyConns.clear();
  chats.clear();
  activeTarget = null;
  localStorage.removeItem(ACCOUNT_KEY);
  currentUser = null;
  appShell.classList.add("hidden");
  authScreen.classList.remove("hidden");
});

filterInput.addEventListener("input", () => renderChatList());

addContactForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const clean = normUser(filterInput.value);
  if (!clean) return;
  filterInput.value = "";
  selectChat(clean);
});

refreshUsersBtn.addEventListener("click", () => {
  syncDirectoryInstant();
  broadcastPresence();
  for (const uname of chats.keys()) {
    if (!currentUser || uname !== currentUser.username) dialPeer(uname);
  }
  renderChatList();
});

async function startCall(wantVideo) {
  if (!activeTarget || !peer) return;
  if (currentUser && activeTarget === currentUser.username) {
    try {
      await getCallStream({ wantVideo, wantAudio: true });
      callStateText.textContent = "Sinov aloqasi";
    } catch (err) {
      alert(err.message);
    }
    return;
  }
  const title = chats.get(activeTarget)?.fullName || activeTarget;
  try {
    const stream = await getCallStream({ wantVideo, wantAudio: true });
    const call = peer.call(toPeerId(activeTarget), stream, { metadata: { wantVideo } });
    attachMediaCall(call, title);
  } catch (err) {
    alert(err.message);
  }
}

startVideoCallBtn.addEventListener("click", () => startCall(true));
startAudioCallBtn.addEventListener("click", () => startCall(false));

toggleCamBtn.addEventListener("click", () => {
  if (!localStream) return;
  const vt = localStream.getVideoTracks()[0];
  if (!vt) return;
  vt.enabled = !vt.enabled;
  toggleCamBtn.textContent = vt.enabled ? "Kamera" : "Kamera off";
});

toggleMicBtn.addEventListener("click", () => {
  if (!localStream) return;
  const at = localStream.getAudioTracks()[0];
  if (!at) return;
  at.enabled = !at.enabled;
  toggleMicBtn.textContent = at.enabled ? "Mikrofon" : "Mikrofon off";
});

endCallBtn.addEventListener("click", () => teardownCall());

messageForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const text = messageInput.value.trim();
  if (!text) return;
  sendMessage({ text, imageData: null, pdfFile: null });
  messageInput.value = "";
});

const savedUser = localStorage.getItem(ACCOUNT_KEY);
if (savedUser) {
  try {
    const parsed = JSON.parse(savedUser);
    if (parsed && parsed.firstName && parsed.lastName && parsed.username) {
      enterAppInstant(parsed);
    }
  } catch {
    localStorage.removeItem(ACCOUNT_KEY);
  }
}
