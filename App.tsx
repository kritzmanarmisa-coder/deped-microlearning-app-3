import { useEffect, useState } from 'react';
import * as Linking from 'expo-linking';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, Platform, View } from 'react-native';
import { AdminHomeScreen } from './src/screens/AdminHomeScreen';
import { LoginScreen } from './src/screens/LoginScreen';
import { StudentHomeScreen } from './src/screens/StudentHomeScreen';
import {
  completeOAuthSessionFromUrl,
  getCurrentSupabaseSession,
  onSupabaseAuthSessionChange,
  signOutCurrentUser,
} from './src/services/authService';
import { Session } from './src/types/auth';

function getCurrentWebUrl() {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    return window.location.href;
  }

  return null;
}

function hasOAuthCallbackParams(url: string | null) {
  return Boolean(url && (url.includes('code=') || url.includes('access_token=') || url.includes('error_description=')));
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [isRestoringSession, setIsRestoringSession] = useState(true);

  useEffect(() => {
    let isMounted = true;

    async function restoreSession() {
      try {
        const webUrl = getCurrentWebUrl();
        const initialUrl = webUrl || (await Linking.getInitialURL());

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
    void signOutCurrentUser().finally(() => setSession(null));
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
        <LoginScreen onStudentLogin={setSession} onAdminLogin={setSession} />
      ) : session.role === 'student' ? (
        <StudentHomeScreen session={session} onLogout={handleLogout} />
      ) : (
        <AdminHomeScreen session={session} onLogout={handleLogout} />
      )}
    </>
  );
}
