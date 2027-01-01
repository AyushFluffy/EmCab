import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { get, post, getToken, setToken } from './api';
import { closeSocket } from './socket';

const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(!!getToken());

  const refresh = useCallback(async () => {
    if (!getToken()) {
      setUser(null);
      setLoading(false);
      return null;
    }
    try {
      const { user } = await get('/auth/me');
      setUser(user);
      return user;
    } catch {
      setUser(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    const onLogout = () => setUser(null);
    // Tabs share one login: if another tab logs in/out, reload who we are here too.
    const onStorage = (e) => {
      if (e.key === 'emcab_token') {
        closeSocket();
        refresh();
      }
    };
    window.addEventListener('emcab:logout', onLogout);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('emcab:logout', onLogout);
      window.removeEventListener('storage', onStorage);
    };
  }, [refresh]);

  const signIn = (token, user) => {
    setToken(token);
    setUser(user);
  };
  const signOut = () => {
    closeSocket();
    setToken(null);
    setUser(null);
  };
  const switchRole = async (role) => {
    const { user } = await post('/auth/switch-role', { role });
    setUser(user);
    return user;
  };

  return (
    <AuthCtx.Provider value={{ user, setUser, loading, refresh, signIn, signOut, switchRole }}>
      {children}
    </AuthCtx.Provider>
  );
}

export const useAuth = () => useContext(AuthCtx);

/** Where a user should land after login. */
export function homeFor(user) {
  if (!user) return '/';
  if (user.is_admin) return '/admin';
  if (user.pharmacy) return '/pharmacy';
  return user.active_role === 'driver' ? '/driver' : '/book';
}
