import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  EmailAuthProvider, GoogleAuthProvider, createUserWithEmailAndPassword, getAuth, linkWithCredential, onAuthStateChanged,
  reauthenticateWithCredential, sendEmailVerification, sendPasswordResetEmail, signInWithEmailAndPassword, signInWithPopup, signOut, updatePassword, updateProfile,
} from "firebase/auth";
import app from "../../firebase.config";
import { api, enc, setTokenGetter } from "../lib/api";

// Firebase handles sign-in; the Jatrify backend stores the profile (role, phone, location).
// `profile === null` with a signed-in user means they still need to pick a role (/welcome).
const auth = getAuth(app);
setTokenGetter((force) => (auth.currentUser ? auth.currentUser.getIdToken(!!force) : Promise.resolve(null)));
const AuthCtx = createContext(null);
export const useAuth = () => useContext(AuthCtx);

const friendly = (err) => {
  const code = err?.code || "";
  if (code.includes("invalid-credential") || code.includes("wrong-password") || code.includes("user-not-found"))
    return "That email and password don't match. If you signed up with Google, use Continue with Google. Otherwise tap 'Forgot password?'.";
  if (code.includes("email-already-in-use")) return "An account with this email already exists. Try logging in.";
  if (code.includes("weak-password")) return "Choose a stronger password (at least 6 characters).";
  if (code.includes("invalid-email")) return "Enter a valid email address.";
  if (code.includes("popup-closed")) return "Google sign-in was closed before finishing.";
  if (code.includes("unauthorized-domain")) return "This website isn't allowed in Firebase yet (Authorized domains).";
  if (code.includes("too-many-requests")) return "Too many attempts. Please wait a minute and try again.";
  if (code.includes("requires-recent-login")) return "For security, log out and log back in, then try again.";
  if (code.includes("missing-email")) return "Enter your email address first.";
  if (code.includes("provider-already-linked")) return "This account already has a password. Use Change password instead.";
  if (code.includes("credential-already-in-use") || code.includes("email-already-in-use")) return "That email already has a separate password account.";
  if (code.includes("network-request-failed")) return "Network problem. Check your connection and try again.";
  return err?.message || "Something went wrong. Please try again.";
};

export default function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [profileError, setProfileError] = useState("");
  const [authTick, setAuthTick] = useState(0); // bumps when sign-in methods change
  // While signing up, the sign-up flow itself saves and sets the profile,
  // so the auth listener must not race it with a "not found yet" lookup.
  const signingUp = useRef(false);

  const loadProfile = useCallback(async (u) => {
    if (!u) { setProfile(null); return null; }
    try {
      let p = await api(`/users/${enc(u.email)}`);
      if (!p.role && !p.isAdmin) p = null; // older account with no role yet: send to /welcome
      setProfile(p);
      setProfileError("");
      return p;
    } catch (err) {
      if (err.status === 404) { setProfile(null); setProfileError(""); return null; }
      setProfileError(err.message);
      throw err;
    }
  }, []);

  useEffect(() => onAuthStateChanged(auth, async (u) => {
    setUser(u);
    if (!signingUp.current) {
      try { await loadProfile(u); } catch { /* shown via profileError */ }
    }
    setLoading(false);
  }), [loadProfile]);

  const value = useMemo(() => ({
    user, profile, loading, profileError,
    role: profile ? (profile.isAdmin ? "admin" : profile.role) : null,
    async login(email, password) {
      try {
        const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
        setUser(cred.user);
        return await loadProfile(cred.user);
      } catch (err) { throw new Error(friendly(err)); }
    },
    async loginWithGoogle() {
      try {
        const cred = await signInWithPopup(auth, new GoogleAuthProvider());
        setUser(cred.user);
        return await loadProfile(cred.user);
      } catch (err) { throw new Error(friendly(err)); }
    },
    async signup({ name, email, password, role, phone, location, photo, referralCode }) {
      let cred;
      if (referralCode) await api(`/referrals/check?code=${encodeURIComponent(referralCode)}`);
      signingUp.current = true;
      try {
        cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        await updateProfile(cred.user, { displayName: name, photoURL: photo || null });
      } catch (err) { signingUp.current = false; throw new Error(friendly(err)); }
      setUser(cred.user);
      sendEmailVerification(cred.user, { url: `${window.location.origin}/dashboard` }).catch(() => {});
      try {
        const p = await api("/users", { method: "POST", body: { email: cred.user.email, name, role, phone, location, photo, referralCode: referralCode || undefined } });
        setProfile(p);
        return p;
      } finally {
        signingUp.current = false;
      }
    },
    async completeProfile({ name, role, phone, location, referralCode }) {
      const p = await api("/users", {
        method: "POST",
        body: { email: user.email, name: name || user.displayName || user.email.split("@")[0], role, phone, location, photo: user.photoURL || "", referralCode: referralCode || undefined },
      });
      setProfile(p);
      return p;
    },
    async updateSavedPlaces(places) {
      const p = await api(`/users/${enc(user.email)}/places`, { method: "PUT", body: { places } });
      setProfile(p);
      return p;
    },
    async updateMyProfile(changes) {
      const p = await api(`/users/${enc(user.email)}`, { method: "PATCH", body: changes });
      setProfile(p);
      return p;
    },
    refreshProfile: () => loadProfile(user),
    // Email accounts must confirm their address before booking, driving or listing vehicles.
    emailVerified: !!user && (auth.currentUser || user).emailVerified !== false,
    async resendVerification() {
      try { await sendEmailVerification(auth.currentUser, { url: `${window.location.origin}/dashboard` }); }
      catch (err) { throw new Error(friendly(err)); }
    },
    // After clicking the link in the email: reload the account and get a token that says "verified"
    async checkVerified() {
      await auth.currentUser.reload();
      await auth.currentUser.getIdToken(true);
      setAuthTick((t) => t + 1);
      return auth.currentUser.emailVerified;
    },
    // Which ways this account can sign in
    hasPassword: !!user && ((auth.currentUser || user).providerData || []).some((p) => p.providerId === "password"),
    usesGoogle: !!user && ((auth.currentUser || user).providerData || []).some((p) => p.providerId === "google.com"),
    // Firebase emails a reset link. For privacy it reports success even if no account uses that email.
    async resetPassword(email) {
      try {
        await sendPasswordResetEmail(auth, email.trim(), { url: `${window.location.origin}/login` });
      } catch (err) {
        if (String(err?.code).includes("user-not-found")) return;
        throw new Error(friendly(err));
      }
    },
    async changePassword(current, next) {
      try {
        await reauthenticateWithCredential(auth.currentUser, EmailAuthProvider.credential(auth.currentUser.email, current));
        await updatePassword(auth.currentUser, next);
      } catch (err) {
        if (String(err?.code).match(/invalid-credential|wrong-password/)) throw new Error("Your current password isn't right.");
        throw new Error(friendly(err));
      }
    },
    // Google accounts can add a password so they can also log in with email
    async addPassword(next) {
      try {
        await linkWithCredential(auth.currentUser, EmailAuthProvider.credential(auth.currentUser.email, next));
        await auth.currentUser.reload();
        setAuthTick((t) => t + 1);
      } catch (err) { throw new Error(friendly(err)); }
    },
    async logout() {
      await signOut(auth);
      setUser(null);
      setProfile(null);
    },
  }), [user, profile, loading, profileError, loadProfile, authTick]); // eslint-disable-line react-hooks/exhaustive-deps

  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}
