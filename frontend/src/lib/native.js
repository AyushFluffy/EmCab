import { Capacitor, SystemBars } from '@capacitor/core';
import { App as PhoneApp } from '@capacitor/app';
import { Share } from '@capacitor/share';
import { SplashScreen } from '@capacitor/splash-screen';

/** True inside the Android or iPhone app, false in a web browser. */
export const isApp = Capacitor.isNativePlatform();

const SERVER_KEY = 'emcab_server';
export const savedServer = () => localStorage.getItem(SERVER_KEY) || '';

/** "192.168.1.5" -> "http://192.168.1.5:4000"; full addresses are kept as they are. */
export function serverUrl(text) {
  const t = text.trim();
  const local = /^(localhost|[\w-]+\.local|\d+\.\d+\.\d+\.\d+)(:\d+)?$/i.test(t);
  const url = new URL(/^https?:\/\//i.test(t) ? t : `${local ? 'http' : 'https'}://${t}${local && !/:\d+$/.test(t) ? ':4000' : ''}`);
  return url.origin;
}

/** Check that an EmCab server answers there, then restart the app on it. */
export async function connectServer(text) {
  let url;
  try {
    url = serverUrl(text);
  } catch {
    throw new Error('That address doesn’t look right.');
  }
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 8000);
  try {
    const r = await fetch(`${url}/api/categories`, { signal: abort.signal });
    if (!Array.isArray((await r.json()).categories)) throw new Error();
  } catch {
    throw new Error(`No EmCab server answered at ${url}. Check that it is running and that this phone is on the same Wi-Fi.`);
  } finally {
    clearTimeout(timer);
  }
  if (savedServer() !== url) localStorage.removeItem('emcab_token'); // a login belongs to one server
  localStorage.setItem(SERVER_KEY, url);
  window.location.replace('/');
}

export function forgetServer() {
  localStorage.removeItem(SERVER_KEY);
  localStorage.removeItem('emcab_token');
  window.location.replace('/');
}

// Android system WebViews before version 140 can't draw behind the system bars, so the app's dark window shows there.
const oldWebView = Number(/Chrome\/(\d+)/.exec(navigator.userAgent)?.[1]) < 140;

/** The status bar sits on the dark top bar; the navigation bar follows the theme. */
export function themeSystemBars(theme) {
  if (!isApp) return;
  SystemBars.setStyle({ style: 'DARK', bar: 'StatusBar' }).catch(() => {});
  if (Capacitor.getPlatform() === 'android') {
    SystemBars.setStyle({ style: theme === 'dark' || oldWebView ? 'DARK' : 'LIGHT', bar: 'NavigationBar' }).catch(() => {});
  }
}

export const shareText = (title, text) => Share.share({ title, text }).catch(() => {}); // closing the share sheet is not an error

/** The opening screen stays until the app has drawn itself, so there is no white flash. */
export const hideOpeningScreen = () => requestAnimationFrame(() => requestAnimationFrame(() => SplashScreen.hide()));

const HOME = ['/', '/book', '/driver', '/admin'];

/** Android's Back button: go back a page, or leave the app from a home page. */
export function handleBackButton() {
  if (Capacitor.getPlatform() !== 'android') return;
  PhoneApp.addListener('backButton', () => {
    // idx is React Router's own page count, so 0 means there is no earlier page in the app
    if (window.history.state?.idx > 0 && !HOME.includes(window.location.pathname)) window.history.back();
    else PhoneApp.minimizeApp();
  });
}
