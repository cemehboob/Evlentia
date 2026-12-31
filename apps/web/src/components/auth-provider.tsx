'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  DEFAULT_DISPLAY_PREFERENCES,
  DEFAULT_UI_CONTROLS,
  type DisplayPreferences,
  type UiControls,
} from '@eventora/contracts';
import { apiFetch } from '@/lib/api';
import { applyDisplayPreferences } from './display-prefs';

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  mobile: string | null;
  status: string;
  platformRole: string;
  mfaEnabled: boolean;
  emailVerifiedAt: string | null;
  mobileVerifiedAt: string | null;
  displayPreferences?: DisplayPreferences | null;
}

export interface OrgMembership {
  id: string;
  role: 'OWNER' | 'ADMIN' | 'MANAGER' | 'PROMOTER';
  organization: {
    id: string;
    name: string;
    slug: string;
    country: string;
    currency: string;
    status: string;
    verificationStatus: string;
    logoKey?: string | null;
    logoUrl?: string | null;
  };
}

interface AuthState {
  user: UserProfile | null;
  memberships: OrgMembership[];
  displayPreferences: DisplayPreferences;
  uiControls: UiControls;
  loading: boolean;
  setDisplayPreferences: (prefs: DisplayPreferences) => void;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState>({
  user: null,
  memberships: [],
  displayPreferences: DEFAULT_DISPLAY_PREFERENCES,
  uiControls: DEFAULT_UI_CONTROLS,
  loading: true,
  setDisplayPreferences: () => {},
  refresh: async () => {},
  logout: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [memberships, setMemberships] = useState<OrgMembership[]>([]);
  const [uiControls, setUiControls] = useState<UiControls>(DEFAULT_UI_CONTROLS);
  const [displayPreferences, setDisplayPreferencesState] = useState<DisplayPreferences>(
    DEFAULT_DISPLAY_PREFERENCES,
  );
  const [loading, setLoading] = useState(true);

  const setDisplayPreferences = useCallback(
    (prefs: DisplayPreferences) => {
      setDisplayPreferencesState(prefs);
      applyDisplayPreferences(prefs, uiControls);
    },
    [uiControls],
  );

  const refresh = useCallback(async () => {
    try {
      const data = await apiFetch<{
        user: UserProfile;
        memberships: OrgMembership[];
        uiControls?: UiControls;
      }>('/auth/me');
      const controls = data.uiControls ?? DEFAULT_UI_CONTROLS;
      const prefs: DisplayPreferences = {
        ...DEFAULT_DISPLAY_PREFERENCES,
        ...(controls.defaults ?? {}),
        ...(data.user.displayPreferences ?? {}),
      };
      setUser(data.user);
      setMemberships(data.memberships);
      setUiControls(controls);
      setDisplayPreferencesState(prefs);
      applyDisplayPreferences(prefs, controls);
    } catch {
      setUser(null);
      setMemberships([]);
      const controls = await apiFetch<UiControls>('/auth/ui-controls').catch(
        () => DEFAULT_UI_CONTROLS,
      );
      setUiControls(controls);
      const defaults = { ...DEFAULT_DISPLAY_PREFERENCES, ...(controls.defaults ?? {}) };
      setDisplayPreferencesState(defaults);
      applyDisplayPreferences(defaults, controls);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }, [refresh]);

  const logout = useCallback(async () => {
    await apiFetch('/auth/logout', { method: 'POST' }).catch(() => {});
    setUser(null);
    setMemberships([]);
    const defaults = { ...DEFAULT_DISPLAY_PREFERENCES, ...(uiControls.defaults ?? {}) };
    setDisplayPreferencesState(defaults);
    applyDisplayPreferences(defaults, uiControls);
  }, [uiControls]);

  return (
    <AuthContext.Provider
      value={{
        user,
        memberships,
        displayPreferences,
        uiControls,
        loading,
        setDisplayPreferences,
        refresh,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
