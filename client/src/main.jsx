import { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import { AppProvider } from './store.jsx';
import App from './App.jsx';
import Login, { Splash } from './pages/Login.jsx';
import Helper from './pages/Helper.jsx';
import { API_BASE, api, probeHelper } from './lib.js';
import './styles.css';

/** Nothing of the app loads until the server confirms a Cursor sign-in. */
function Root() {
  const [auth, setAuth] = useState(undefined);

  const load = useCallback(() => {
    api.get('/api/auth/session').then(setAuth).catch(async () => {
      // A website hosted elsewhere shows the "start Stratos on this computer" page when Stratos cannot be reached.
      if (API_BASE && !(await probeHelper()).allowed) setAuth({ helper: true });
      else setAuth({ signedIn: false });
    });
  }, []);

  useEffect(() => {
    load();
    const out = () => setAuth((a) => ({ ...(a || {}), signedIn: false, user: null }));
    window.addEventListener('hub:signedout', out);
    return () => window.removeEventListener('hub:signedout', out);
  }, [load]);

  const signedIn = useCallback((a) => setAuth(a), []);

  if (auth === undefined) return <Splash />;
  if (auth.helper) return <Helper onReady={load} />;
  if (!auth.signedIn) return <Login info={auth} onSignedIn={signedIn} />;
  return (
    <AppProvider auth={auth} key={auth.user.id}>
      <App />
    </AppProvider>
  );
}

createRoot(document.getElementById('root')).render(<Root />);
