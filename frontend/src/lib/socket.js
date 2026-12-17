import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { API_URL, getToken } from './api';

let socket = null;
let socketToken = null;

export function getSocket() {
  const token = getToken();
  if (!token) return null;
  if (socket && socketToken === token) return socket;
  if (socket) socket.close();
  socketToken = token;
  socket = io(API_URL || undefined, { auth: { token }, transports: ['websocket', 'polling'] });
  return socket;
}

/** Subscribe to a server event while the component is mounted. */
export function useSocketEvent(event, handler) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    const s = getSocket();
    if (!s) return undefined;
    const h = (payload) => ref.current(payload);
    s.on(event, h);
    return () => s.off(event, h);
  }, [event]);
}

/** Live connection state, for a small "Live" indicator. */
export function useSocketConnected() {
  const [connected, setConnected] = useState(() => !!getSocket()?.connected);
  useEffect(() => {
    const s = getSocket();
    if (!s) return undefined;
    const on = () => setConnected(true);
    const off = () => setConnected(false);
    s.on('connect', on);
    s.on('disconnect', off);
    setConnected(s.connected);
    return () => {
      s.off('connect', on);
      s.off('disconnect', off);
    };
  }, []);
  return connected;
}

export function closeSocket() {
  if (socket) socket.close();
  socket = null;
  socketToken = null;
}
