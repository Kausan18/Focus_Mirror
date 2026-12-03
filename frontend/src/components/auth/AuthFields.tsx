import { useId } from "react";

type TextFieldProps = {
  label: string;
  type?: "text" | "email" | "password";
  value: string;
  placeholder?: string;
  autoComplete?: string;
  onChange: (value: string) => void;
  error?: string;
};

export function TextField({
  label,
  type = "text",
  value,
  placeholder,
  autoComplete,
  onChange,
  error,
}: TextFieldProps) {
  const id = useId();
  const errorId = `${id}-error`;

  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-slate-200">
        {label}
      </label>
      <input
        id={id}
        type={type}
        value={value}
        placeholder={placeholder}
        autoComplete={autoComplete}
        onChange={(event) => onChange(event.target.value)}
        className={`w-full rounded-xl border bg-background/90 px-3.5 py-2.5 text-sm text-white outline-none transition placeholder:text-slate-500 focus:ring-2 ${
          error
            ? "border-rose-400/60 focus:border-rose-400 focus:ring-rose-400/20"
            : "border-white/[0.1] hover:border-white/[0.16] focus:border-sky-400/70 focus:ring-sky-400/20"
        }`}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? errorId : undefined}
      />
      {error ? (
        <p id={errorId} className="text-xs text-rose-300">
          {error}
        </p>
      ) : null}
    </div>
  );
}

type PasswordFieldProps = {
  label: string;
  value: string;
  placeholder?: string;
  autoComplete?: string;
  onChange: (value: string) => void;
  error?: string;
  visible: boolean;
  onToggleVisibility: () => void;
};

export function PasswordField({
  label,
  value,
  placeholder,
  autoComplete,
  onChange,
  error,
  visible,
  onToggleVisibility,
}: PasswordFieldProps) {
  const id = useId();
  const errorId = `${id}-error`;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <label htmlFor={id} className="text-sm font-medium text-slate-200">
          {label}
        </label>
        <button
          type="button"
          onClick={onToggleVisibility}
          className="text-xs font-medium text-slate-400 transition hover:text-slate-200"
        >
          {visible ? "Hide" : "Show"}
        </button>
      </div>
      <input
        id={id}
        type={visible ? "text" : "password"}
        value={value}
        placeholder={placeholder}
        autoComplete={autoComplete}
        onChange={(event) => onChange(event.target.value)}
        className={`w-full rounded-xl border bg-background/90 px-3.5 py-2.5 text-sm text-white outline-none transition placeholder:text-slate-500 focus:ring-2 ${
          error
            ? "border-rose-400/60 focus:border-rose-400 focus:ring-rose-400/20"
            : "border-white/[0.1] hover:border-white/[0.16] focus:border-sky-400/70 focus:ring-sky-400/20"
        }`}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? errorId : undefined}
      />
      {error ? (
        <p id={errorId} className="text-xs text-rose-300">
          {error}
        </p>
      ) : null}
    </div>
  );
}
