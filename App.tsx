import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Linking from 'expo-linking';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, Platform, View } from 'react-native';
import { PrivacyConsentModal } from './src/components/PrivacyConsentModal';
import { AdminHomeScreen } from './src/screens/AdminHomeScreen';
import { LoginScreen } from './src/screens/LoginScreen';
import { StudentHomeScreen } from './src/screens/StudentHomeScreen';
import {
  completeOAuthSessionFromUrl,
  getCurrentSupabaseSession,
  onSupabaseAuthSessionChange,
  signOutCurrentUser,
} from './src/services/authService';
import { recordPrivacyConsentOnce } from './src/services/privacyConsentService';
import { Session } from './src/types/auth';

const PENDING_CLASS_JOIN_TOKEN_KEY = 'buluhaton-ai-pending-class-join-token';

function getCurrentWebUrl() {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    return window.location.href;
  }

  return null;
}

function hasOAuthCallbackParams(url: string | null) {
  return Boolean(url && (url.includes('code=') || url.includes('access_token=') || url.includes('error_description=')));
}

function extractClassJoinToken(url: string | null) {
  if (!url) {
    return null;
  }

  const match = url.match(/join-class\/([^?/#]+)/i);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [isRestoringSession, setIsRestoringSession] = useState(true);
  const [pendingClassJoinToken, setPendingClassJoinToken] = useState<string | null>(null);
  const [privacyAcceptedForSession, setPrivacyAcceptedForSession] = useState(false);

  useEffect(() => {
    let isMounted = true;

    async function rememberJoinToken(token: string | null) {
      if (!token) {
        return;
      }
      await AsyncStorage.setItem(PENDING_CLASS_JOIN_TOKEN_KEY, token);
      if (isMounted) {
        setPendingClassJoinToken(token);
      }
    }

    async function restoreSession() {
      try {
        const savedJoinToken = await AsyncStorage.getItem(PENDING_CLASS_JOIN_TOKEN_KEY);
        if (savedJoinToken && isMounted) {
          setPendingClassJoinToken(savedJoinToken);
        }

        const webUrl = getCurrentWebUrl();
        const initialUrl = webUrl || (await Linking.getInitialURL());
        await rememberJoinToken(extractClassJoinToken(initialUrl));

        if (hasOAuthCallbackParams(initialUrl)) {
          const oauthSession = await completeOAuthSessionFromUrl(initialUrl!);
          if (isMounted && oauthSession) {
            setSession(oauthSession);
            return;
          }
        }

        const savedSession = await getCurrentSupabaseSession();
        if (isMounted && savedSession) {
          setSession(savedSession);
        }
      } finally {
        if (isMounted) {
          setIsRestoringSession(false);
        }
      }
    }

    void restoreSession();

    const linkingSubscription = Linking.addEventListener('url', ({ url }) => {
      const joinToken = extractClassJoinToken(url);
      if (joinToken) {
        void rememberJoinToken(joinToken);
      }

      if (!hasOAuthCallbackParams(url)) {
        return;
      }

      void completeOAuthSessionFromUrl(url).then((oauthSession) => {
        if (oauthSession) {
          setSession(oauthSession);
        }
      });
    });

    const authSubscription = onSupabaseAuthSessionChange((nextSession) => {
      setSession(nextSession);
    });

    return () => {
      isMounted = false;
      linkingSubscription.remove();
      authSubscription.unsubscribe();
    };
  }, []);

  function handleLogout() {
    setPrivacyAcceptedForSession(false);
    void signOutCurrentUser().finally(() => setSession(null));
  }

  async function handlePrivacyAgree() {
    if (!session) return;
    await recordPrivacyConsentOnce(session);
    setPrivacyAcceptedForSession(true);
  }

  async function handleClassJoinHandled() {
    await AsyncStorage.removeItem(PENDING_CLASS_JOIN_TOKEN_KEY);
    setPendingClassJoinToken(null);
  }

  if (isRestoringSession) {
    return (
      <View style={{ alignItems: 'center', flex: 1, justifyContent: 'center' }}>
        <StatusBar style="dark" />
        <ActivityIndicator />
      </View>
    );
  }

  return (
    <>
      <StatusBar style="dark" />
      {!session ? (
        <LoginScreen
          forcedRole={pendingClassJoinToken ? 'student' : undefined}
          joiningClass={Boolean(pendingClassJoinToken)}
          onStudentLogin={(nextSession) => { setPrivacyAcceptedForSession(false); setSession(nextSession); }}
          onAdminLogin={(nextSession) => { setPrivacyAcceptedForSession(false); setSession(nextSession); }}
        />
      ) : session.role === 'student' ? (
        <StudentHomeScreen
          initialClassJoinToken={pendingClassJoinToken}
          onClassJoinHandled={() => void handleClassJoinHandled()}
          session={session}
          onLogout={handleLogout}
        />
      ) : (
        <AdminHomeScreen session={session} onLogout={handleLogout} />
      )}

      {session && !privacyAcceptedForSession ? (
        <PrivacyConsentModal
          session={session}
          onAgree={handlePrivacyAgree}
          onDecline={handleLogout}
        />
      ) : null}
    </>
  );
}
