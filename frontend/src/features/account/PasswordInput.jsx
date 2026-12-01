import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

export default function PasswordInput({
  id, label, value, onChange, autoComplete = 'new-password', describedBy, autoFocus = false, invalid = false, disabled = false,
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="acc-field">
      <label htmlFor={id}>{label}</label>
      <div className="acc-pw">
        <input id={id} type={show ? 'text' : 'password'} value={value} autoComplete={autoComplete}
          autoFocus={autoFocus} aria-describedby={describedBy} aria-invalid={invalid} disabled={disabled}
          onChange={(e) => onChange(e.target.value)} />
        <button type="button" className="acc-eye" aria-pressed={show} disabled={disabled}
          aria-label={show ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
          onClick={() => setShow((s) => !s)}>
          {show ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
        </button>
      </div>
    </div>
  );
}