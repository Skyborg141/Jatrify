import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  GoogleAuthProvider, createUserWithEmailAndPassword, getAuth, onAuthStateChanged,
  signInWithEmailAndPassword, signInWithPopup, signOut, updateProfile,
} from "firebase/auth";
import app from "../../firebase.config";
import { api, enc } from "../lib/api";

// Firebase handles sign-in; the Jatrify backend stores the profile (role, phone, location).
// `profile === null` with a signed-in user means they still need to pick a role (/welcome).
const auth = getAuth(app);
const AuthCtx = createContext(null);
export const useAuth = () => useContext(AuthCtx);

const friendly = (err) => {
  const code = err?.code || "";
  if (code.includes("invalid-credential") || code.includes("wrong-password") || code.includes("user-not-found"))
    return "That email and password don't match. Try again or sign up.";
  if (code.includes("email-already-in-use")) return "An account with this email already exists. Try logging in.";
  if (code.includes("weak-password")) return "Choose a stronger password (at least 6 characters).";
  if (code.includes("invalid-email")) return "Enter a valid email address.";
  if (code.includes("popup-closed")) return "Google sign-in was closed before finishing.";
  if (code.includes("unauthorized-domain")) return "This website isn't allowed in Firebase yet (Authorized domains).";
  if (code.includes("too-many-requests")) return "Too many attempts. Please wait a minute and try again.";
  return err?.message || "Something went wrong. Please try again.";
};

export default function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [profileError, setProfileError] = useState("");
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
    async signup({ name, email, password, role, phone, location, photo }) {
      let cred;
      signingUp.current = true;
      try {
        cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        await updateProfile(cred.user, { displayName: name, photoURL: photo || null });
      } catch (err) { signingUp.current = false; throw new Error(friendly(err)); }
      setUser(cred.user);
      try {
        const p = await api("/users", { method: "POST", body: { email: cred.user.email, name, role, phone, location, photo } });
        setProfile(p);
        return p;
      } finally {
        signingUp.current = false;
      }
    },
    async completeProfile({ name, role, phone, location }) {
      const p = await api("/users", {
        method: "POST",
        body: { email: user.email, name: name || user.displayName || user.email.split("@")[0], role, phone, location, photo: user.photoURL || "" },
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
    async logout() {
      await signOut(auth);
      setUser(null);
      setProfile(null);
    },
  }), [user, profile, loading, profileError, loadProfile]);

  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}
