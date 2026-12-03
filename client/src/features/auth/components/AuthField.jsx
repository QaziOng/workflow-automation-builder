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
    <div className="grid gap-[7px]">
      <label className="text-[13px] font-semibold text-[#34445a]" htmlFor={id}>
        {label}
      </label>
      <input
        autoComplete={autoComplete}
        aria-describedby={error ? errorId : undefined}
        aria-invalid={Boolean(error)}
        className={`w-full rounded-lg border bg-white px-[13px] py-[11px] text-sm text-[#17283f] outline-none transition-[border-color,box-shadow] duration-[120ms] placeholder:text-[#9aa8b8] hover:border-[#b7c6d8] focus:border-[#356fe0] focus:shadow-[0_0_0_3px_rgba(53,111,224,0.13)] disabled:cursor-not-allowed disabled:bg-[#f4f7fa] disabled:text-[#78889a] motion-reduce:transition-none ${
          error
            ? "border-[#d84b55] focus:border-[#d84b55] focus:shadow-[0_0_0_3px_rgba(216,75,85,0.12)]"
            : "border-[#d5dfeb]"
        }`}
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
        <p className="m-0 text-xs leading-[1.45] text-[#b42332]" id={errorId}>
          {error}
        </p>
      )}
    </div>
  );
}

export default AuthField;
