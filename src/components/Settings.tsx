import { useEffect, useState, type FormEvent } from 'react';
import { LockKeyhole, ShieldCheck, Trash2 } from 'lucide-react';
import type { User } from '../../shared/contracts';
import { api, messageOf } from '../lib/api';
import { Button, ErrorNotice, PageTitle } from './ui';

export function Settings({ user, onDeleted }: { user: User; onDeleted: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [days, setDays] = useState<number | null>(null);
  useEffect(() => {
    void api<{ retentionDays: number }>('/config')
      .then((config) => setDays(config.retentionDays))
      .catch((failure: unknown) => setError(messageOf(failure)));
  }, []);
  async function remove(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const password = new FormData(event.currentTarget).get('password');
    try {
      await api('/account', { method: 'DELETE', body: JSON.stringify({ password }) });
      onDeleted();
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageTitle eyebrow="Your Account, Your Control" title="Account Settings">
        Manage your account and understand how your data is handled.
      </PageTitle>
      <div className="settings-grid">
        <section className="card settings-card">
          <LockKeyhole size={23} />
          <h2 className="text-title">Your Profile</h2>
          <dl>
            <div>
              <dt className="text-label text-ink-subtle">Name</dt>
              <dd className="text-body">{user.name}</dd>
            </div>
            <div>
              <dt className="text-label text-ink-subtle">Email Address</dt>
              <dd className="text-body">{user.email}</dd>
            </div>
          </dl>
        </section>
        <section className="card settings-card">
          <ShieldCheck size={23} />
          <h2 className="text-title">Privacy And Retention</h2>
          <p className="text-body text-ink-subtle">
            Your videos are private. Playback requires your signed-in account and a short-lived
            access link.
          </p>
          {days !== null && (
            <p className="text-body text-ink-subtle">
              Videos expire after {days} days. Measurements stay in your history until you delete
              the shot or your account. You can delete individual shots from their analysis pages.
            </p>
          )}
          <p className="text-body text-ink-subtle">
            Uploaded videos are not used for training. Any future training program requires separate
            consent and dataset controls.
          </p>
        </section>
        <section className="card settings-card danger-zone">
          <Trash2 size={23} />
          <h2 className="text-title">Delete Your Account</h2>
          <p className="text-body text-ink-subtle">
            Permanently delete your profile, sessions, shots, results, and stored videos. This
            cannot be undone.
          </p>
          {!confirm && (
            <Button tone="danger" onClick={() => setConfirm(true)}>
              Delete Account
            </Button>
          )}
          {confirm && (
            <form
              onSubmit={(event) => {
                void remove(event);
              }}
            >
              <label className="field text-label">
                Confirm Your Password
                <input
                  type="password"
                  name="password"
                  autoComplete="current-password"
                  required
                  maxLength={128}
                  className="control-lg"
                />
              </label>
              <div className="form-actions">
                <Button type="submit" tone="danger" disabled={busy}>
                  Delete Permanently
                </Button>
                <Button tone="secondary" onClick={() => setConfirm(false)}>
                  Cancel
                </Button>
              </div>
            </form>
          )}
          {error && <ErrorNotice message={error} />}
        </section>
      </div>
    </>
  );
}
