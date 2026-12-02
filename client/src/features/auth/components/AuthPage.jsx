import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { useAuth } from "../useAuth.js";
import AuthForm from "./AuthForm.jsx";
import "../auth.css";

function AuthPage({ mode }) {
  const isRegister = mode === "register";
  const navigate = useNavigate();
  const { login, register, initializationError } = useAuth();
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(credentials) {
    setIsSubmitting(true);
    try {
      if (isRegister) {
        const authenticatedUser = await register(credentials);
        navigate("/dashboard", {
          replace: true,
          state: { unverifiedReminder: !authenticatedUser.isEmailVerified },
        });
      } else {
        const result = await login(credentials);
        if (result.otpRequired) {
          navigate("/verify-login", {
            replace: true,
            state: {
              challengeId: result.challengeId,
              resendAvailableInSeconds: result.resendAvailableInSeconds,
            },
          });
          return;
        }
        navigate("/dashboard", {
          replace: true,
          state: { unverifiedReminder: !result.isEmailVerified },
        });
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="auth-page">
      <header className="auth-topbar">
        <Link
          className="auth-brand"
          to="/dashboard"
          aria-label="Workflow Builder"
        >
          <span className="auth-brand__mark" aria-hidden="true">
            W
          </span>
          <span>Workflow Builder</span>
        </Link>
        <span className="auth-topbar__label">AUTOMATION WORKSPACE</span>
      </header>

      <section className="auth-main" aria-labelledby="auth-title">
        <div className="auth-card">
          <div className="auth-card__intro">
            <p className="auth-eyebrow">
              {isRegister ? "GET STARTED" : "WELCOME BACK"}
            </p>
            <h1 id="auth-title">
              {isRegister ? "Create your account" : "Sign in to your workspace"}
            </h1>
            <p className="auth-subtitle">
              {isRegister
                ? "Set up your space to start building workflows."
                : "Enter your details to continue to your workflows."}
            </p>
          </div>

          <AuthForm
            errorMessage={initializationError}
            isLoading={isSubmitting}
            mode={mode}
            onSubmit={handleSubmit}
          />

          <p className="auth-switch">
            {isRegister
              ? "Already have an account?"
              : "New to Workflow Builder?"}{" "}
            <Link to={isRegister ? "/login" : "/register"}>
              {isRegister ? "Sign in" : "Create an account"}
            </Link>
          </p>
        </div>
      </section>

      <footer className="auth-footer">
        <span>Workflow Builder</span>
        <span>Build clear processes. Automate the repeatable.</span>
      </footer>
    </main>
  );
}

export default AuthPage;
