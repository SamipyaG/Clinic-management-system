import { io } from 'socket.io-client';
import { SERVER, getToken } from './api.js';

let socket;

/** One shared authenticated connection; pages subscribe with useRealtime. */
export const getSocket = () => {
  if (!socket) socket = io(SERVER || undefined, { auth: (cb) => cb({ token: getToken() }), transports: ['websocket', 'polling'] });
  return socket;
};

export const closeSocket = () => {
  socket?.close();
  socket = undefined;
};
