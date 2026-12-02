function AuthField({
  autoComplete,
  disabled = false,
  error,
  id,
  label,
  name,
  onChange,
  placeholder,
  type = "text",
  value,
}) {
  const errorId = `${id}-error`;

  return (
    <div className={`auth-field${error ? " auth-field--invalid" : ""}`}>
      <label className="auth-field__label" htmlFor={id}>
        {label}
      </label>
      <input
        autoComplete={autoComplete}
        aria-describedby={error ? errorId : undefined}
        aria-invalid={Boolean(error)}
        id={id}
        name={name}
        onChange={onChange}
        placeholder={placeholder}
        required
        type={type}
        value={value}
        disabled={disabled}
      />
      {error && (
        <p className="auth-field__error" id={errorId}>
          {error}
        </p>
      )}
    </div>
  );
}

export default AuthField;
