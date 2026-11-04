import { useState } from 'react';
import { api } from '../api.js';
import { useAction } from '../hooks.js';
import { ErrorMsg, Field, Modal, useFormState } from './ui.jsx';

export default function ChangePassword() {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  const [f, set, reset] = useFormState({ currentPassword: '', newPassword: '', confirm: '' });
  const mismatch = f.confirm && f.confirm !== f.newPassword;
  const save = useAction(async (e) => {
    e.preventDefault();
    await api('/auth/change-password', { method: 'POST', body: { currentPassword: f.currentPassword, newPassword: f.newPassword } });
    reset();
    setDone(true);
  });
  const close = () => { setOpen(false); setDone(false); reset(); };
  return (
    <>
      <button className="secondary" onClick={() => setOpen(true)}>Password</button>
      {open && (
        <Modal title="Change password" onClose={close}>
          {done ? (
            <>
              <p>Your password has been changed.</p>
              <button onClick={close}>Close</button>
            </>
          ) : (
            <form onSubmit={save.run}>
              <Field label="Current password"><input type="password" autoComplete="current-password" value={f.currentPassword} onChange={set('currentPassword')} required /></Field>
              <Field label="New password" hint="At least 8 characters"><input type="password" autoComplete="new-password" value={f.newPassword} onChange={set('newPassword')} minLength={8} required /></Field>
              <Field label="Repeat new password"><input type="password" autoComplete="new-password" value={f.confirm} onChange={set('confirm')} required /></Field>
              {mismatch && <p className="error" role="alert">Passwords do not match</p>}
              <ErrorMsg error={save.error} />
              <button disabled={save.busy || !f.newPassword || f.confirm !== f.newPassword}>Change password</button>
            </form>
          )}
        </Modal>
      )}
    </>
  );
}
