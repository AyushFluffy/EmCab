import { useEffect, useState } from 'react';
import { themeSystemBars } from './native';

// Light or dark. Follows the device until the person picks one with the button in the top bar.
// index.html sets data-theme before the first paint, with the same rules, so the page never flashes.
const KEY = 'emcab_theme';
const device = window.matchMedia('(prefers-color-scheme: dark)');

function saved() {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}
const current = () => saved() || (device.matches ? 'dark' : 'light');

export function useTheme() {
  const [theme, setTheme] = useState(current);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    themeSystemBars(theme);
  }, [theme]);
  useEffect(() => {
    const follow = () => setTheme(current());
    device.addEventListener('change', follow);
    window.addEventListener('storage', follow); // changed in another tab
    return () => {
      device.removeEventListener('change', follow);
      window.removeEventListener('storage', follow);
    };
  }, []);
  const toggle = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    try {
      localStorage.setItem(KEY, next);
    } catch { /* private mode: lasts until the page is closed */ }
    setTheme(next);
  };
  return [theme, toggle];
}
