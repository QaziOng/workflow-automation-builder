import { useEffect, useState } from "react";

import * as authService from "../../services/authService.js";
import AuthContext from "./auth-context.js";

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [initializationError, setInitializationError] = useState("");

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
    const authenticatedUser = await authService.login(credentials);
    setUser(authenticatedUser);
    return authenticatedUser;
  }

  async function register(credentials) {
    setInitializationError("");
    return authService.register(credentials);
  }

  async function logout() {
    setInitializationError("");
    await authService.logout();
    setUser(null);
  }

  const value = {
    user,
    isLoading,
    initializationError,
    login,
    register,
    logout,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
