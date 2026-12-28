import { io } from 'socket.io-client';

const BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8086';

function getJwt() {
  return localStorage.getItem('wpp_jwt') || '';
}

const roomRefs = new Map();
const ackCallbacks = new Map();
let authBlocked = false;

const socket = io(BASE_URL, {
  transports: ['websocket', 'polling'],
  auth: (cb) => cb({ token: getJwt() }),
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 500,
  reconnectionDelayMax: 5000,
  timeout: 10000,
  autoConnect: Boolean(getJwt()),
});

function emitJoin(token) {
  if (!token || !socket.connected) return;
  socket.emit('join:device', token, (ack) => {
    const callbacks = ackCallbacks.get(token);
    if (callbacks) {
      for (const cb of callbacks) {
        try { cb(ack); } catch (_) {}
      }
    }
  });
}

export function subscribeDevice(token, onAck) {
  if (!token) return () => {};
  const count = roomRefs.get(token) || 0;
  roomRefs.set(token, count + 1);

  if (typeof onAck === 'function') {
    if (!ackCallbacks.has(token)) ackCallbacks.set(token, new Set());
    ackCallbacks.get(token).add(onAck);
  }

  connectSocket();
  if (count === 0 && socket.connected) {
    emitJoin(token);
  }

  return () => {
    if (typeof onAck === 'function') {
      const callbacks = ackCallbacks.get(token);
      if (callbacks) {
        callbacks.delete(onAck);
        if (callbacks.size === 0) ackCallbacks.delete(token);
      }
    }
    const next = (roomRefs.get(token) || 1) - 1;
    if (next <= 0) {
      roomRefs.delete(token);
      if (socket.connected) {
        socket.emit('leave:device', token);
      }
    } else {
      roomRefs.set(token, next);
    }
  };
}

export function connectSocket(forceReconnect = false) {
  if (!getJwt()) return;
  if (forceReconnect) {
    authBlocked = false;
    if (socket.connected) socket.disconnect();
    socket.io.opts.reconnection = true;
    socket.connect();
    return;
  }
  if (authBlocked) return;
  if (!socket.connected) {
    socket.io.opts.reconnection = true;
    socket.connect();
  }
}

export function disconnectSocket() {
  authBlocked = false;
  roomRefs.clear();
  ackCallbacks.clear();
  if (socket.connected || socket.active) {
    socket.disconnect();
  }
}

socket.on('connect', () => {
  authBlocked = false;
  for (const token of roomRefs.keys()) {
    emitJoin(token);
  }
});

socket.on('connect_error', (err) => {
  if (err?.message === 'Unauthorized') {
    authBlocked = true;
    socket.io.opts.reconnection = false;
  }
});

export default socket;
