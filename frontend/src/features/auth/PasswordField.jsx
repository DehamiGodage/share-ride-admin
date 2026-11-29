
import { useState } from "react";
import { Eye, EyeOff, LockKeyhole } from "lucide-react";

export default function PasswordField({
  id,
  label,
  value,
  onChange,
  autoComplete = "new-password",
  autoFocus = false,
  describedBy,
  placeholder = "Enter password",
  disabled = false,
  invalid = false,
}) {
  const [showPassword, setShowPassword] = useState(false);

  return (
    <>
      <label htmlFor={id}>{label}</label>

      <div className="login__field">
        <LockKeyhole size={18} aria-hidden="true" />

        <input
          id={id}
          name={id}
          type={showPassword ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          aria-describedby={describedBy}
          aria-invalid={invalid}
          disabled={disabled}
          required
        />

        <button
          type="button"
          className="login__eye"
          onClick={() => setShowPassword((prev) => !prev)}
          aria-label={
            showPassword
              ? `Hide ${label.toLowerCase()}`
              : `Show ${label.toLowerCase()}`
          }
          disabled={disabled}
        >
          {showPassword ? (
            <EyeOff size={18} aria-hidden="true" />
          ) : (
            <Eye size={18} aria-hidden="true" />
          )}
        </button>
      </div>
    </>
  );
}
