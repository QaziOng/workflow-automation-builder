import { apiRequest } from "./apiClient.js";

export function register({ name, email, password }) {
  return apiRequest("/auth/register", {
    method: "POST",
    body: { name, email, password },
  });
}

export function login({ email, password }) {
  return apiRequest("/auth/login", {
    method: "POST",
    body: { email, password },
  });
}

export function verifyLoginOtp(challengeId, otp) {
  return apiRequest("/auth/verify-login-otp", {
    method: "POST",
    body: { challengeId, otp },
  });
}

export function resendLoginOtp(challengeId) {
  return apiRequest("/auth/verify-login-otp/resend", {
    method: "POST",
    body: { challengeId },
  });
}

export function logout() {
  return apiRequest("/auth/logout", { method: "POST" });
}

export function getCurrentUser() {
  return apiRequest("/auth/me");
}

export function requestEmailVerification(email) {
  return apiRequest("/auth/verify-email/request", {
    method: "POST",
    body: { email },
  });
}

export function confirmEmailVerification(code) {
  return apiRequest("/auth/verify-email/confirm", {
    method: "POST",
    body: { code },
  });
}

export function resendEmailVerification() {
  return apiRequest("/auth/verify-email/resend", { method: "POST" });
}
