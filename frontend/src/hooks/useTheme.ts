import { useSyncExternalStore } from 'react';
import { getTheme, THEME_EVENT } from '../utils/theme';

const subscribe = (onChange: () => void) => {
  window.addEventListener(THEME_EVENT, onChange);
  return () => window.removeEventListener(THEME_EVENT, onChange);
};

/** Tema en uso; se entera del cambio lo haga quien lo haga. */
export const useTheme = () => useSyncExternalStore(subscribe, getTheme);
