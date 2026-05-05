import { io } from 'socket.io-client';
import { BACKEND_URL } from '../constants';

// On static-only hosting (e.g. Netlify) there is no Socket.IO server at the
// frontend origin. Cap reconnection attempts and back off so the client does
// not flood the console with handshake errors. A live backend will still
// connect on the first try.
export const socket = io(BACKEND_URL, {
  autoConnect: true,
  reconnection: true,
  reconnectionAttempts: 5,
  reconnectionDelay: 2000,
  reconnectionDelayMax: 15000,
  timeout: 8000,
});
