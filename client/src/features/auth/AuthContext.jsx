import { useCallback, useEffect, useState } from "react";

import * as authService from "../../services/authService.js";
import AuthContext from "./auth-context.js";

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [initializationError, setInitializationError] = useState("");

  useEffect(() => {
    function clearUser() {
      setUser(null);
    }

    window.addEventListener("auth:unauthorized", clearUser);
    return () => window.removeEventListener("auth:unauthorized", clearUser);
  }, []);

  useEffect(() => {
    let isMounted = true;

    async function restoreUser() {
      try {
        const currentUser = await authService.getCurrentUser();
        if (isMounted) {
          setUser(currentUser);
        }
      } catch (error) {
        if (isMounted && error.status !== 401) {
          setInitializationError(error.message);
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    restoreUser();

    return () => {
      isMounted = false;
    };
  }, []);

  async function login(credentials) {
    setInitializationError("");
    const result = await authService.login(credentials);
    if (!result.otpRequired) {
      setUser(result);
    }
    return result;
  }

  async function requestMagicLink(email) {
    return authService.requestMagicLink(email);
  }

  const authenticateWithMagicLink = useCallback(async (token) => {
    const authenticatedUser = await authService.consumeMagicLink(token);
    setUser(authenticatedUser);
    return authenticatedUser;
  }, []);

  async function register(credentials) {
    setInitializationError("");
    const registeredUser = await authService.register(credentials);
    setUser(registeredUser);
    return registeredUser;
  }

  async function verifyLoginOtp(challengeId, otp) {
    const authenticatedUser = await authService.verifyLoginOtp(
      challengeId,
      otp,
    );
    setUser(authenticatedUser);
    return authenticatedUser;
  }

  async function logout() {
    setInitializationError("");
    await authService.logout();
    setUser(null);
  }

  function updateUser(updatedUser) {
    setUser(updatedUser);
  }

  const value = {
    user,
    isLoading,
    initializationError,
    login,
    requestMagicLink,
    authenticateWithMagicLink,
    register,
    verifyLoginOtp,
    logout,
    updateUser,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
