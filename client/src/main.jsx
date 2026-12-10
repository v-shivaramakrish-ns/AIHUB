import { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import './styles.css';
import './shell.css';
import { AppProvider } from './store.jsx';
import App from './App.jsx';
import Landing from './pages/Landing.jsx';
import { Splash } from './components/Brand.jsx';
import { Motion } from './components/Motion.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import { API_BASE, api, probeHelper } from './lib.js';
import './polish.css'; // last, so it wins over the page stylesheets

/** Nothing of the app loads until the server confirms a Cursor sign-in. */
function Root() {
  const [auth, setAuth] = useState(undefined);

  const load = useCallback(() => {
    api.get('/api/auth/session').then(setAuth).catch(async () => {
      // A website hosted elsewhere still shows the home page when Stratos cannot be reached; its popup says what is missing.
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
  // Before sign-in everyone sees the home page. Its Sign in popup checks this computer, including whether a hosted page
  // can reach Stratos, so a missing or refusing Stratos is explained there and not on a separate screen.
  if (auth.helper || !auth.signedIn) return <Landing info={auth} onSignedIn={signedIn} onReady={load} />;
  return (
    <AppProvider auth={auth} key={auth.user.id}>
      <Motion>
        <App />
      </Motion>
    </AppProvider>
  );
}

createRoot(document.getElementById('root')).render(<ErrorBoundary><Root /></ErrorBoundary>);
