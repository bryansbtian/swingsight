import { lazy, Suspense, useEffect, useState } from 'react';
import {
  ArrowUpRight,
  ChartNoAxesCombined,
  ChevronRight,
  CircleHelp,
  History as HistoryIcon,
  LayoutDashboard,
  LogOut,
  Plus,
  Settings as SettingsIcon,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { User } from '../shared/contracts';
import { api, ApiError, getMe, messageOf } from './lib/api';
import { Landing } from './components/Landing';
import { Auth } from './components/Auth';
import { Button, ErrorNotice, Loading, Logo } from './components/ui';
import { cn } from './lib/utils';

const Dashboard = lazy(() =>
  import('./components/Dashboard').then((module) => ({ default: module.Dashboard })),
);
const Upload = lazy(() =>
  import('./components/Upload').then((module) => ({ default: module.Upload })),
);
const History = lazy(() =>
  import('./components/History').then((module) => ({ default: module.History })),
);
const Viewer = lazy(() =>
  import('./components/Viewer').then((module) => ({ default: module.Viewer })),
);
const Settings = lazy(() =>
  import('./components/Settings').then((module) => ({ default: module.Settings })),
);

const navigation = [
  { id: 'dashboard', label: 'Overview', icon: LayoutDashboard },
  { id: 'upload', label: 'New Analysis', icon: Plus },
  { id: 'history', label: 'Shot History', icon: HistoryIcon },
  { id: 'analytics', label: 'Performance', icon: ChartNoAxesCombined },
  { id: 'settings', label: 'Settings', icon: SettingsIcon },
];
function routeFromHash() {
  return window.location.hash.replace(/^#\//, '') || 'dashboard';
}
export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [auth, setAuth] = useState(false);
  const [error, setError] = useState('');
  const [route, setRoute] = useState(routeFromHash);
  const [help, setHelp] = useState(false);
  useEffect(() => {
    void getMe()
      .then((data) => setUser(data.user))
      .catch((failure: unknown) => {
        if (!(failure instanceof ApiError && failure.status === 401)) {
          setError(
            'SwingSight could not connect to its API. Check that the server and database are running.',
          );
        }
      })
      .finally(() => setLoading(false));
    const change = () => setRoute(routeFromHash());
    window.addEventListener('hashchange', change);
    return () => window.removeEventListener('hashchange', change);
  }, []);
  useEffect(() => {
    if (!auth && !help) {
      return;
    }
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setAuth(false);
        setHelp(false);
      }
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [auth, help]);
  function navigate(next: string) {
    window.location.hash = `/${next}`;
    setRoute(next);
    window.scrollTo({ top: 0 });
  }
  if (loading) {
    return <Loading />;
  }
  if (!user) {
    return (
      <>
        {error && (
          <div className="connection-banner">
            <ErrorNotice message={error} />
          </div>
        )}
        <Landing onStart={() => setAuth(true)} />
        {auth && (
          <Auth
            onClose={() => setAuth(false)}
            onUser={(next) => {
              setUser(next);
              setAuth(false);
              setError('');
              navigate('dashboard');
            }}
          />
        )}
      </>
    );
  }
  let current = navigation.find((item) => item.id === route)?.label ?? 'Swing Analysis';
  if (route.startsWith('shot/')) {
    current = 'Swing Analysis';
  }
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Logo />
        <p className="nav-caption text-caption">Your Practice Space</p>
        <nav aria-label="Main Navigation">
          {navigation.map((item) => (
            <button
              key={item.id}
              className={cn('nav-item text-label', { active: route === item.id })}
              onClick={() => navigate(item.id)}
            >
              <item.icon size={18} />
              <span>{item.label}</span>
              {route === item.id && <ChevronRight size={15} />}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-tip">
            <span className="text-caption">Your Swing. Our Vision.</span>
            <p className="text-body">
              Make Every
              <br />
              Practice Count.
            </p>
            <button className="text-link text-caption" onClick={() => navigate('upload')}>
              Capture A Swing
              <ArrowUpRight size={15} />
            </button>
          </div>
          <button className="nav-item text-label" onClick={() => setHelp(true)}>
            <CircleHelp size={18} />
            <span>Help And Guidance</span>
          </button>
          <div className="sidebar-status text-caption">
            <span className="status-dot" />
            Private Practice Space
          </div>
        </div>
      </aside>
      <div className="app-main">
        <header className="topbar">
          <div className="breadcrumb text-label text-ink-subtle">
            <span>SwingSight</span>
            <ChevronRight size={14} />
            <span className="text-ink">{current}</span>
          </div>
          <div className="topbar-right">
            <span className="private-label text-caption">
              <ShieldCheck size={14} />
              Private By Default
            </span>
            <span className="avatar text-label">{user.name.slice(0, 1).toUpperCase()}</span>
            <button
              className="icon-button control-md control-icon"
              aria-label="Sign Out"
              onClick={() => {
                void api('/auth/logout', { method: 'POST', body: '{}' })
                  .then(() => {
                    setUser(null);
                    navigate('dashboard');
                  })
                  .catch((failure: unknown) => setError(messageOf(failure)));
              }}
            >
              <LogOut size={16} />
            </button>
          </div>
        </header>
        <main className="workspace">
          {error && <ErrorNotice message={error} />}
          <Suspense fallback={<Loading />}>
            <div key={route}>
              {route === 'dashboard' && (
                <Dashboard
                  user={user}
                  onUpload={() => navigate('upload')}
                  onShot={(id) => navigate(`shot/${id}`)}
                  onHistory={() => navigate('history')}
                />
              )}
              {route === 'analytics' && (
                <Dashboard
                  analyticsOnly
                  user={user}
                  onUpload={() => navigate('upload')}
                  onShot={(id) => navigate(`shot/${id}`)}
                  onHistory={() => navigate('history')}
                />
              )}
              {route === 'upload' && <Upload onUploaded={(id) => navigate(`shot/${id}`)} />}
              {route === 'history' && (
                <History
                  onShot={(id) => navigate(`shot/${id}`)}
                  onUpload={() => navigate('upload')}
                />
              )}
              {route.startsWith('shot/') && (
                <Viewer
                  id={route.slice(5)}
                  onBack={() => navigate('history')}
                  onDeleted={() => navigate('history')}
                />
              )}
              {route === 'settings' && (
                <Settings
                  user={user}
                  onDeleted={() => {
                    setUser(null);
                    navigate('dashboard');
                  }}
                />
              )}
              {!navigation.some((item) => item.id === route) && !route.startsWith('shot/') && (
                <div className="empty-state">
                  <h1 className="text-title">Page Not Found</h1>
                  <Button onClick={() => navigate('dashboard')}>Back To Overview</Button>
                </div>
              )}
            </div>
          </Suspense>
          <footer className="workspace-footer text-caption">
            <span>Your Swing. Our Vision.</span>
            <span>Built For The Long Game.</span>
          </footer>
        </main>
      </div>
      {help && (
        <div className="modal-backdrop" onClick={() => setHelp(false)}>
          <section
            className="auth-card card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="help-title"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              className="icon-button control-md control-icon modal-close"
              aria-label="Close Guidance"
              onClick={() => setHelp(false)}
            >
              <X size={18} />
            </button>
            <h2 id="help-title" className="text-title">
              Make Your Next Clip Count
            </h2>
            <p className="text-body text-ink-subtle">
              Record one full swing, between 1 and 20 seconds. Keep the phone still, show your full
              body and ball, and use bright light. Higher frame rates help reveal fast movement.
            </p>
            <p className="text-body text-ink-subtle">
              Swing phases and body measurements are estimates from 2D footage. Ball tracking can
              fail. Carry is available only with sufficient features and an approved trained model.
              SwingSight does not measure spin or full 3D ball flight.
            </p>
            <Button
              onClick={() => {
                setHelp(false);
                navigate('upload');
              }}
            >
              Open Capture Guidance
            </Button>
          </section>
        </div>
      )}
    </div>
  );
}
