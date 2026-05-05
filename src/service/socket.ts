import { io } from 'socket.io-client';
import { BACKEND_URL } from '../constants';

export const socket = io(BACKEND_URL, {
  autoConnect: true,
  reconnection: true,
  reconnectionAttempts: 5,
  reconnectionDelay: 2000,
  reconnectionDelayMax: 15000,
  timeout: 8000,
  transports: ['websocket', 'polling']
});
