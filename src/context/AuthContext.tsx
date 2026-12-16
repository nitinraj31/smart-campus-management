import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, logOut, signInWithGoogle } from '../lib/firebase.ts';
import { apiFetch, getDemoToken, setDemoToken } from '../services/api.ts';
import type { RoleCode } from '../domain/types.ts';

export interface SessionUser {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  designation: string;
  roleCode: RoleCode;
  roleName: string;
  hierarchyLevel: number;
  departmentId: number | null;
  departmentCode: string | null;
  departmentName: string | null;
  facultyId: number | null;
  studentId: number | null;
  studentSectionId: number | null;
  isDemo: boolean;
}

export interface SessionData {
  user: SessionUser;
  institution: { id: number; name: string; code: string; address: string; workingDays: string[]; academicPolicyNotes: string } | null;
  activeAcademicYear: { id: number; name: string; term: string; startDate: string; endDate: string } | null;
  unreadNotifications: number;
}

interface AuthContextValue {
  session: SessionData | null;
  loading: boolean;
  error: string | null;
  signInDemo: (uid: string) => Promise<void>;
  signInGoogleAccount: () => Promise<void>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<SessionData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refreshSession = useCallback(async () => {
    try {
      const data = await apiFetch<SessionData>('/api/auth/me');
      setSession(data);
      setError(null);
    } catch {
      setSession(null);
    }
  }, []);

  const signInDemo = useCallback(async (uid: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/demo-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uid }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Institutional sign-in failed.');
      }
      setDemoToken(data.token);
      await refreshSession();
    } catch (err) {
      setDemoToken(null);
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setLoading(false);
    }
  }, [refreshSession]);

  const signInGoogleAccount = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setDemoToken(null);
      await signInWithGoogle();
      await refreshSession();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Sign-In failed.');
    } finally {
      setLoading(false);
    }
  }, [refreshSession]);

  const logout = useCallback(async () => {
    setDemoToken(null);
    if (auth.currentUser) {
      await logOut();
    }
    setSession(null);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const autostart = params.get('autostart') === '1';
    const requestedUid = params.get('demoUid') || 'demo-dept-cse';

    if (autostart && !getDemoToken()) {
      void signInDemo(requestedUid);
      return;
    }

    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (getDemoToken()) {
        await refreshSession();
        setLoading(false);
        return;
      }
      if (fbUser) {
        await refreshSession();
      } else {
        setSession(null);
      }
      setLoading(false);
    });

    return () => unsub();
  }, [refreshSession, signInDemo]);

  return (
    <AuthContext.Provider
      value={{
        session,
        loading,
        error,
        signInDemo,
        signInGoogleAccount,
        logout,
        refreshSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
