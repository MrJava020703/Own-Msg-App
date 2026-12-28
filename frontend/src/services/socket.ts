import { io } from 'socket.io-client';

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL ?? 'http://localhost:5000';

export const socket = io(SOCKET_URL, {
  autoConnect: false,
  auth: (callback) => callback({ visible: document.visibilityState === 'visible' && document.hasFocus() && navigator.onLine }),
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 1000,
  reconnectionDelayMax: 8000,
  withCredentials: true,
  transports: ['websocket', 'polling'],
});
