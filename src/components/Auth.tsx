import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowRight, Eye, EyeOff, LockKeyhole, ShieldCheck, X } from 'lucide-react';
import { api, messageOf } from '../lib/api';
import type { User } from '../../shared/contracts';
import { Button, ErrorNotice } from './ui';

export function Auth({ onUser, onClose }: { onUser: (user: User) => void; onClose: () => void }) {
  const [register, setRegister] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement;
    dialog?.showModal();
    // Inputs mount while the dialog is hidden, so focus must follow showModal.
    dialog?.querySelector('input')?.focus();
    document.body.style.overflow = 'hidden';
    return () => {
      dialog?.close();
      document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus();
      }
    };
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const body: Record<string, string> = {
      email: String(data.get('email')),
      password: String(data.get('password')),
    };
    let endpoint = '/auth/login';
    if (register) {
      body.name = String(data.get('name'));
      endpoint = '/auth/register';
    }
    setBusy(true);
    setError('');
    try {
      onUser(
        (await api<{ user: User }>(endpoint, { method: 'POST', body: JSON.stringify(body) })).user,
      );
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  }
  let title = 'Welcome Back';
  let action = 'Sign In';
  let switchPrompt = 'New To SwingSight?';
  let switchAction = 'Create An Account';
  let autocomplete = 'current-password';
  let passwordType = 'password';
  let passwordLabel = 'Show Password';
  if (showPassword) {
    passwordType = 'text';
    passwordLabel = 'Hide Password';
  }
  if (register) {
    title = 'Create Your Account';
    action = 'Create Account';
    switchPrompt = 'Already A Member?';
    switchAction = 'Sign In';
    autocomplete = 'new-password';
  }
  return (
    <dialog
      ref={dialogRef}
      className="auth-card card"
      aria-labelledby="auth-title"
      aria-describedby="auth-description"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Tab') {
          return;
        }
        const controls = event.currentTarget.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled)',
        );
        const first = controls[0];
        const last = controls[controls.length - 1];
        // Native dialogs can send boundary tab presses to browser chrome instead of wrapping.
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) {
          return;
        }
        const bounds = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < bounds.left ||
          event.clientX > bounds.right ||
          event.clientY < bounds.top ||
          event.clientY > bounds.bottom
        ) {
          onClose();
        }
      }}
    >
      <button
        type="button"
        className="icon-button control-sm control-icon modal-close"
        aria-label="Close Sign In"
        onClick={onClose}
      >
        <X size={16} />
      </button>
      <header className="auth-heading">
        <span className="auth-icon" aria-hidden="true">
          <LockKeyhole size={20} />
        </span>
        <h2 id="auth-title" className="text-title">
          {title}
        </h2>
        <p id="auth-description" className="text-body text-ink-subtle">
          Your swings, insights, and progress in one private space.
        </p>
      </header>
      <form
        onSubmit={(event) => {
          void submit(event);
        }}
      >
        {register && (
          <label className="field text-label">
            Your Name
            <input
              name="name"
              autoComplete="name"
              required
              maxLength={80}
              className="control-md text-body"
              placeholder="Your Full Name"
            />
          </label>
        )}
        <label className="field text-label">
          Email Address
          <input
            name="email"
            autoComplete="email"
            type="email"
            required
            maxLength={254}
            className="control-md text-body"
            placeholder="you@example.com"
          />
        </label>
        <label className="field text-label">
          Password
          <span className="password-field">
            <input
              name="password"
              aria-label="Password"
              aria-describedby="password-hint"
              autoComplete={autocomplete}
              type={passwordType}
              required
              minLength={12}
              maxLength={128}
              className="control-md text-body"
            />
            <button
              type="button"
              className="password-toggle control-sm control-icon"
              aria-label={passwordLabel}
              aria-pressed={showPassword}
              onClick={() => setShowPassword(!showPassword)}
            >
              {showPassword && <EyeOff size={16} />}
              {!showPassword && <Eye size={16} />}
            </button>
          </span>
          <span id="password-hint" className="text-caption text-ink-subtle">
            Use at least 12 characters.
          </span>
        </label>
        {error && <ErrorNotice message={error} />}
        <Button type="submit" size="lg" disabled={busy} aria-busy={busy}>
          {busy && <span className="spinner" />}
          {action}
          <ArrowRight size={16} />
        </Button>
      </form>
      <div className="auth-switch text-label text-ink-subtle">
        <span>{switchPrompt}</span>
        <button
          type="button"
          className="text-link text-label"
          disabled={busy}
          onClick={() => {
            setRegister(!register);
            setShowPassword(false);
            setError('');
          }}
        >
          {switchAction}
        </button>
      </div>
      <p className="privacy-note text-caption">
        <ShieldCheck size={16} aria-hidden="true" />
        <span>Your videos stay private. They are never added to training data automatically.</span>
      </p>
    </dialog>
  );
}
