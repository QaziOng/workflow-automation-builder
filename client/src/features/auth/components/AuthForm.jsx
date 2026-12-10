import { useState } from "react";

import AuthField from "./AuthField.jsx";

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function AuthForm({
  mode,
  onSubmit,
  isLoading = false,
  errorMessage = "",
  passwordRequired = false,
}) {
  const isRegister = mode === "register";
  const hasPassword = isRegister || passwordRequired;
  const [values, setValues] = useState({
    name: "",
    email: "",
    password: "",
    confirmPassword: "",
  });
  const [errors, setErrors] = useState({});
  const [submissionError, setSubmissionError] = useState("");

  function handleChange(event) {
    const { name, value } = event.target;
    setValues((currentValues) => ({ ...currentValues, [name]: value }));
    setErrors((currentErrors) => ({ ...currentErrors, [name]: "" }));
    setSubmissionError("");
  }

  function validateForm() {
    const nextErrors = {};

    if (isRegister && !values.name.trim()) {
      nextErrors.name = "Enter your name.";
    } else if (isRegister && values.name.trim().length > 100) {
      nextErrors.name = "Name must be 100 characters or fewer.";
    }

    if (!emailPattern.test(values.email.trim())) {
      nextErrors.email = "Enter a valid email address.";
    } else if (values.email.trim().length > 254) {
      nextErrors.email = "Email must be 254 characters or fewer.";
    }

    if (hasPassword && values.password.length < 8) {
      nextErrors.password = "Password must be at least 8 characters.";
    } else if (
      hasPassword &&
      new TextEncoder().encode(values.password).length > 72
    ) {
      nextErrors.password = "Password must be no more than 72 bytes.";
    }

    if (isRegister && values.confirmPassword !== values.password) {
      nextErrors.confirmPassword = "Passwords do not match.";
    }

    return nextErrors;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmissionError("");

    const nextErrors = validateForm();
    setErrors(nextErrors);

    if (Object.keys(nextErrors).length > 0) {
      return;
    }

    const credentials = isRegister
      ? {
          name: values.name.trim(),
          email: values.email.trim(),
          password: values.password,
        }
      : hasPassword
        ? {
            email: values.email.trim(),
            password: values.password,
          }
        : { email: values.email.trim() };

    try {
      await onSubmit(credentials);
    } catch (error) {
      const allowedFields = isRegister
        ? ["name", "email", "password"]
        : hasPassword
          ? ["email", "password"]
          : ["email"];
      const fieldErrors = Object.fromEntries(
        (error.details || [])
          .filter(({ path }) => allowedFields.includes(path))
          .map(({ path, message }) => [path, message]),
      );

      if (Object.keys(fieldErrors).length > 0) {
        setErrors((currentErrors) => ({ ...currentErrors, ...fieldErrors }));
      } else {
        setSubmissionError(error.message || "Unable to complete the request.");
      }
    }
  }

  return (
    <form
      className="grid gap-[18px]"
      onSubmit={handleSubmit}
      noValidate
      aria-busy={isLoading}
    >
      {isRegister && (
        <AuthField
          autoComplete="name"
          disabled={isLoading}
          error={errors.name}
          id="name"
          label="Full name"
          name="name"
          onChange={handleChange}
          placeholder="Your name"
          value={values.name}
        />
      )}

      <AuthField
        autoComplete="email"
        disabled={isLoading}
        error={errors.email}
        id="email"
        label="Email address"
        name="email"
        onChange={handleChange}
        placeholder="you@example.com"
        type="email"
        value={values.email}
      />

      {hasPassword && (
        <AuthField
          autoComplete={isRegister ? "new-password" : "current-password"}
          disabled={isLoading}
          error={errors.password}
          id="password"
          label="Password"
          name="password"
          onChange={handleChange}
          placeholder={
            isRegister ? "At least 8 characters" : "Enter your password"
          }
          type="password"
          value={values.password}
        />
      )}

      {isRegister && (
        <AuthField
          autoComplete="new-password"
          disabled={isLoading}
          error={errors.confirmPassword}
          id="confirmPassword"
          label="Confirm password"
          name="confirmPassword"
          onChange={handleChange}
          placeholder="Re-enter your password"
          type="password"
          value={values.confirmPassword}
        />
      )}

      {(submissionError || errorMessage) && (
        <p
          className="m-0 rounded-[7px] border border-[#f4c9cc] bg-[#fff2f2] px-3 py-[11px] text-xs leading-[1.45] text-[#b42332]"
          role="alert"
        >
          {submissionError || errorMessage}
        </p>
      )}

      <button
        className="mt-[3px] inline-flex min-h-[47px] items-center justify-center gap-[9px] rounded-lg border-0 bg-[#356fe0] px-4 py-3 text-sm font-semibold text-white shadow-[0_5px_12px_rgba(53,111,224,0.18)] transition-[background-color,box-shadow] duration-[120ms] hover:bg-[#285dc4] hover:shadow-[0_7px_16px_rgba(53,111,224,0.23)] focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-[3px] focus-visible:outline-[rgba(53,111,224,0.35)] disabled:cursor-wait disabled:opacity-[0.76] motion-reduce:transition-none"
        type="submit"
        disabled={isLoading}
      >
        {isLoading && (
          <span
            className="size-[15px] animate-[spin_700ms_linear_infinite] rounded-full border-2 border-[rgba(255,255,255,0.45)] border-t-white motion-reduce:animate-none"
            aria-hidden="true"
          />
        )}
        {isLoading
          ? "Please wait..."
          : isRegister
            ? "Create account"
            : "Sign in"}
      </button>
    </form>
  );
}

export default AuthForm;
