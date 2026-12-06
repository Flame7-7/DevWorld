import { useState } from 'react';
import { Moon, Sun } from 'lucide-react';

const themeKey = 'devworld.theme';

export function readPreference(key: string) {
  try { return localStorage.getItem(key); }
  catch { return null; }
}

export function savePreference(key: string, value: string) {
  try { localStorage.setItem(key, value); }
  catch { /* The control still works when browser storage is unavailable. */ }
}

export function restoreTheme() {
  document.documentElement.dataset.theme = readPreference(themeKey) === 'light' ? 'light' : 'dark';
}

export function ThemeToggle() {
  const [isLight, setIsLight] = useState(() => document.documentElement.dataset.theme === 'light');
  const label = isLight ? 'Switch to dark mode' : 'Switch to light mode';
  function toggle() {
    const next = isLight ? 'dark' : 'light';
    document.documentElement.dataset.theme = next;
    savePreference(themeKey, next);
    setIsLight(!isLight);
  }
  return <button type="button" className="icon-button theme-toggle" aria-label={label} title={label} onClick={toggle}>
    {isLight ? <Moon size={18} /> : <Sun size={18} />}
  </button>;
}
