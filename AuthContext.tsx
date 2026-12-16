import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { auth, authFetch, checkRedirectAuthResult, logOut, signInWithGoogle } from '../lib/firebase';
import type { PlanCapabilities, UserProfile } from '../types';

const DEFAULT_CAPABILITIES: PlanCapabilities = {
  plan: 'free',
  maxCameras: 4,
  maxRecordingSeconds: 600,
  facebookStreaming: false,
  maxFacebookLiveSeconds: 1800,
  trialActive: false,
  trialDaysRemaining: 0,
  trialEndsAt: null,
  advancedSettings: false,
  priceKes: 0,
};

interface AuthContextValue {
  firebaseUser: FirebaseUser | null;
  profile: UserProfile | null;
  capabilities: PlanCapabilities;
  loading: boolean;
  authError: string | null;
  siteSettings: Record<string, string>;
  refreshProfile: () => Promise<void>;
  refreshSiteSettings: () => Promise<void>;
  login: () => Promise<void>;
  logout: () => Promise<void>;
  getIdToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [capabilities, setCapabilities] = useState<PlanCapabilities>(DEFAULT_CAPABILITIES);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [siteSettings, setSiteSettings] = useState<Record<string, string>>({});

  const refreshSiteSettings = useCallback(async () => {
    try {
      const res = await fetch('/api/site-settings');
      if (res.ok) {
        const data = (await res.json()) as { settings?: Record<string, string> };
        if (data.settings) setSiteSettings(data.settings);
      }
    } catch {
      // Non-blocking
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    const current = auth.currentUser;
    if (!current) {
      setProfile(null);
      setCapabilities(DEFAULT_CAPABILITIES);
      return;
    }
    try {
      const res = await authFetch('/api/auth/me');
      if (res.ok) {
        const data = (await res.json()) as {
          user: UserProfile;
          capabilities: PlanCapabilities;
        };
        setProfile(data.user);
        setCapabilities(data.capabilities);
        setAuthError(null);
      } else {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        setAuthError(err.error || 'Failed to sync user account.');
      }
    } catch (error) {
      console.error('Failed to refresh user profile:', error);
    }
  }, []);

  useEffect(() => {
    void refreshSiteSettings();
    void checkRedirectAuthResult();
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        await refreshProfile();
      } else {
        setProfile(null);
        setCapabilities(DEFAULT_CAPABILITIES);
      }
      setLoading(false);
    });
    return () => unsub();
  }, [refreshProfile, refreshSiteSettings]);

  const login = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithGoogle();
      await refreshProfile();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Sign-in cancelled or failed.';
      setAuthError(msg);
    }
  }, [refreshProfile]);

  const logout = useCallback(async () => {
    await logOut();
    setProfile(null);
    setCapabilities(DEFAULT_CAPABILITIES);
  }, []);

  const getIdToken = useCallback(async () => {
    if (!auth.currentUser) return null;
    return await auth.currentUser.getIdToken();
  }, []);

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        capabilities,
        loading,
        authError,
        siteSettings,
        refreshProfile,
        refreshSiteSettings,
        login,
        logout,
        getIdToken,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
