const STORAGE_KEY = "uzb_telegram_account_v1";

const authScreen = document.getElementById("authScreen");
const authForm = document.getElementById("authForm");
const firstNameInput = document.getElementById("firstNameInput");
const lastNameInput = document.getElementById("lastNameInput");
const passwordInput = document.getElementById("passwordInput");
const roomCodeInput = document.getElementById("roomCodeInput");

const appShell = document.getElementById("appShell");
const userAvatar = document.getElementById("userAvatar");
const userFullName = document.getElementById("userFullName");
const logoutBtn = document.getElementById("logoutBtn");

const createHostBtn = document.getElementById("createHostBtn");
const copyInviteBtn = document.getElementById("copyInviteBtn");
const joinRoomInput = document.getElementById("joinRoomInput");
const joinRoomBtn = document.getElementById("joinRoomBtn");
const peerStatusPill = document.getElementById("peerStatusPill");

const partnerAvatar = document.getElementById("partnerAvatar");
const partnerNameLabel = document.getElementById("partnerNameLabel");
const headerPartnerAvatar = document.getElementById("headerPartnerAvatar");
const headerPartnerName = document.getElementById("headerPartnerName");
const connectionInfo = document.getElementById("connectionInfo");
const lastMsgTime = document.getElementById("lastMsgTime");
const lastMsgPreview = document.getElementById("lastMsgPreview");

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
let dataConn = null;
let activeCall = null;
let localStream = null;
let remotePeerId = null;

function sanitizeId(raw) {
  return (raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 32);
}

function nowTime() {
  const d = new Date();
  return d.toTimeString().slice(0, 5);
}

function getInitials(first, last) {
  const f = (first || "").trim()[0] || "U";
  const l = (last || "").trim()[0] || "T";
  return (f + l).toUpperCase();
}

function setPeerStatus(label, connected = false) {
  peerStatusPill.textContent = label;
  peerStatusPill.classList.toggle("connected", connected);
  connectionInfo.textContent = label;
}

function updatePartnerName(name) {
  const clean = (name || "Shaxsiy Suhbatdosh").trim();
  const initials = getInitials(clean, clean.split(" ")[1] || "");
  partnerNameLabel.textContent = clean;
  headerPartnerName.textContent = clean;
  partnerAvatar.textContent = initials;
  headerPartnerAvatar.textContent = initials;
}

function appendMessage({ sender, text, time, isMe }) {
  const row = document.createElement("div");
  row.className = `msg-row ${isMe ? "me" : "other"}`;

  const senderEl = document.createElement("div");
  senderEl.className = "msg-sender";
  senderEl.textContent = sender;

  const bubbleEl = document.createElement("div");
  bubbleEl.className = "msg-bubble";
  bubbleEl.textContent = text;

  const timeEl = document.createElement("div");
  timeEl.className = "msg-time";
  timeEl.textContent = time || nowTime();

  row.appendChild(senderEl);
  row.appendChild(bubbleEl);
  row.appendChild(timeEl);

  messagesContainer.appendChild(row);
  messagesContainer.scrollTop = messagesContainer.scrollHeight;

  lastMsgTime.textContent = time || nowTime();
  lastMsgPreview.textContent = text;
}

function appendSystemNote(text) {
  const note = document.createElement("div");
  note.className = "system-note";
  note.textContent = text;
  messagesContainer.appendChild(note);
  messagesContainer.scrollTop = messagesContainer.scrollHeight;
}

function setUrlRoom(roomId) {
  const url = new URL(window.location.href);
  if (roomId) {
    url.searchParams.set("room", roomId);
  } else {
    url.searchParams.delete("room");
  }
  window.history.replaceState({}, "", url);
}

function getUrlRoom() {
  return sanitizeId(new URLSearchParams(window.location.search).get("room") || "");
}

async function startLocalMedia({ video = true, audio = true }) {
  stopLocalMedia();
  localStream = await navigator.mediaDevices.getUserMedia({ video, audio });
  localVideo.srcObject = localStream;
  callStage.classList.remove("hidden");

  const camTrack = localStream.getVideoTracks()[0];
  const micTrack = localStream.getAudioTracks()[0];
  toggleCamBtn.textContent = camTrack && camTrack.enabled ? "Kamera: Yoniq" : "Kamera: O‘chiq";
  toggleMicBtn.textContent = micTrack && micTrack.enabled ? "Mikrofon: Yoniq" : "Mikrofon: O‘chiq";

  return localStream;
}

function stopLocalMedia() {
  if (localStream) {
    localStream.getTracks().forEach((track) => track.stop());
    localStream = null;
  }
  localVideo.srcObject = null;
}

function endActiveCall() {
  if (activeCall) {
    activeCall.close();
    activeCall = null;
  }
  stopLocalMedia();
  remoteVideo.srcObject = null;
  callStage.classList.add("hidden");
  setPeerStatus(dataConn && dataConn.open ? "Ulangan (Chat faol)" : "Tayyor", Boolean(dataConn && dataConn.open));
}

function attachCallHandlers(call) {
  activeCall = call;
  callStage.classList.remove("hidden");

  call.on("stream", (remoteStream) => {
    remoteVideo.srcObject = remoteStream;
    setPeerStatus("Qo‘ng‘iroq davom etmoqda", true);
  });

  call.on("close", () => {
    remoteVideo.srcObject = null;
    callStage.classList.add("hidden");
    setPeerStatus(dataConn && dataConn.open ? "Ulangan" : "Tayyor", Boolean(dataConn && dataConn.open));
  });
}

function attachDataConnection(conn) {
  dataConn = conn;
  remotePeerId = conn.peer;

  conn.on("open", () => {
    setPeerStatus(`Ulangan (${conn.peer})`, true);
    conn.send({
      type: "hello",
      fullName: `${currentUser.firstName} ${currentUser.lastName}`
    });
    appendSystemNote("1-ga-1 shaxsiy aloqa o‘rnatildi. Endi erkin yozishishingiz mumkin.");
  });

  conn.on("data", (payload) => {
    if (!payload) return;
    if (payload.type === "hello") {
      if (payload.fullName) updatePartnerName(payload.fullName);
    } else if (payload.type === "chat") {
      if (payload.sender) updatePartnerName(payload.sender);
      appendMessage({
        sender: payload.sender || "Suhbatdosh",
        text: payload.text,
        time: payload.time || nowTime(),
        isMe: false
      });
    }
  });

  conn.on("close", () => {
    setPeerStatus("Suhbatdosh uzildi", false);
    appendSystemNote("Suhbatdosh aloqani uzdi.");
  });
}

function createPeerInstance(customId) {
  if (peer) {
    peer.destroy();
    peer = null;
  }

  peer = customId ? new Peer(customId) : new Peer();

  peer.on("open", (id) => {
    setPeerStatus(`Xona: ${id}`, false);
    joinRoomInput.value = id;
    setUrlRoom(id);
  });

  peer.on("connection", (conn) => {
    attachDataConnection(conn);
  });

  peer.on("call", async (call) => {
    try {
      const wantsVideo = Boolean(call.metadata && call.metadata.withVideo);
      const stream = await startLocalMedia({ video: wantsVideo, audio: true });
      call.answer(stream);
      attachCallHandlers(call);
      appendSystemNote(wantsVideo ? "Kiruvchi video qo‘ng‘iroq qabul qilindi." : "Kiruvchi ovozli qo‘ng‘iroq qabul qilindi.");
    } catch (err) {
      appendSystemNote(`Qo‘ng‘iroq ruxsati berilmadi: ${err.message}`);
    }
  });

  peer.on("error", (err) => {
    setPeerStatus(`Xato: ${err.type}`, false);
    appendSystemNote(`Ulanish xatosi: ${err.message}`);
  });
}

function openHostRoom(desiredId) {
  const roomId = sanitizeId(desiredId) || `uztg-${Math.random().toString(36).slice(2, 8)}`;
  createPeerInstance(roomId);
  appendSystemNote(`Shaxsiy xona yaratildi: "${roomId}". "Link nusxalash" tugmasi bilan suhbatdoshga yuboring.`);
}

function connectToRoom(targetRoomId) {
  const cleanTarget = sanitizeId(targetRoomId);
  if (!cleanTarget) {
    appendSystemNote("Avval suhbatdosh xona kodini kiriting.");
    return;
  }
  joinRoomInput.value = cleanTarget;
  setUrlRoom(cleanTarget);
  createPeerInstance(null);

  peer.once("open", () => {
    setPeerStatus("Ulanmoqda...", false);
    const conn = peer.connect(cleanTarget);
    attachDataConnection(conn);
  });
}

function showAppForUser(user) {
  currentUser = user;
  userFullName.textContent = `${user.firstName} ${user.lastName}`;
  userAvatar.textContent = getInitials(user.firstName, user.lastName);
  authScreen.classList.add("hidden");
  appShell.classList.remove("hidden");

  const urlRoom = getUrlRoom();
  const preferredRoom = sanitizeId(user.roomCode);

  if (urlRoom) {
    connectToRoom(urlRoom);
  } else if (preferredRoom) {
    openHostRoom(preferredRoom);
  } else {
    openHostRoom(`uztg-${Math.random().toString(36).slice(2, 7)}`);
  }
}

authForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const firstName = firstNameInput.value.trim();
  const lastName = lastNameInput.value.trim();
  const password = passwordInput.value;
  const roomCode = sanitizeId(roomCodeInput.value);

  if (!firstName || !lastName || password.length < 4) return;

  const accountData = {
    firstName,
    lastName,
    password,
    roomCode,
    createdAt: new Date().toISOString()
  };

  localStorage.setItem(STORAGE_KEY, JSON.stringify(accountData));
  showAppForUser(accountData);
});

logoutBtn.addEventListener("click", () => {
  endActiveCall();
  if (dataConn) {
    dataConn.close();
    dataConn = null;
  }
  if (peer) {
    peer.destroy();
    peer = null;
  }
  localStorage.removeItem(STORAGE_KEY);
  currentUser = null;
  appShell.classList.add("hidden");
  authScreen.classList.remove("hidden");
});

createHostBtn.addEventListener("click", () => {
  openHostRoom(joinRoomInput.value);
});

joinRoomBtn.addEventListener("click", () => {
  connectToRoom(joinRoomInput.value);
});

copyInviteBtn.addEventListener("click", async () => {
  const activeRoom = sanitizeId(joinRoomInput.value) || getUrlRoom();
  if (!activeRoom) {
    openHostRoom();
  }
  try {
    await navigator.clipboard.writeText(window.location.href);
    appendSystemNote("Shaxsiy havola nusxalandi! Uni Chrome’da ochish uchun suhbatdoshga yuboring.");
  } catch {
    appendSystemNote(`Havola: ${window.location.href}`);
  }
});

async function initiateCall(withVideo) {
  if (!peer || !remotePeerId) {
    appendSystemNote("Qo‘ng‘iroq qilish uchun avval suhbatdosh xonaga ulanishi kerak.");
    return;
  }
  try {
    const stream = await startLocalMedia({ video: withVideo, audio: true });
    const call = peer.call(remotePeerId, stream, { metadata: { withVideo } });
    attachCallHandlers(call);
    appendSystemNote(withVideo ? "Video qo‘ng‘iroq yuborildi..." : "Ovozli qo‘ng‘iroq yuborildi...");
  } catch (err) {
    appendSystemNote(`Kamera/mikrofon ishga tushmadi: ${err.message}`);
  }
}

startVideoCallBtn.addEventListener("click", () => initiateCall(true));
startAudioCallBtn.addEventListener("click", () => initiateCall(false));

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

endCallBtn.addEventListener("click", () => {
  endActiveCall();
  appendSystemNote("Qo‘ng‘iroq yakunlandi.");
});

messageForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const text = messageInput.value.trim();
  if (!text || !currentUser) return;

  const sender = `${currentUser.firstName} ${currentUser.lastName}`;
  const time = nowTime();

  appendMessage({ sender, text, time, isMe: true });

  if (dataConn && dataConn.open) {
    dataConn.send({ type: "chat", sender, text, time });
  } else {
    appendSystemNote("Xabar ekranda ko‘rindi, lekin suhbatdosh hali ulanmagan.");
  }

  messageInput.value = "";
});

const savedRaw = localStorage.getItem(STORAGE_KEY);
if (savedRaw) {
  try {
    const parsed = JSON.parse(savedRaw);
    if (parsed && parsed.firstName && parsed.lastName) {
      firstNameInput.value = parsed.firstName;
      lastNameInput.value = parsed.lastName;
      if (parsed.roomCode) roomCodeInput.value = parsed.roomCode;
      showAppForUser(parsed);
    }
  } catch {
    localStorage.removeItem(STORAGE_KEY);
  }
}
