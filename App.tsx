import { useEffect, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, View } from 'react-native';
import { AdminHomeScreen } from './src/screens/AdminHomeScreen';
import { LoginScreen } from './src/screens/LoginScreen';
import { StudentHomeScreen } from './src/screens/StudentHomeScreen';
import { getCurrentSupabaseSession, signOutCurrentUser } from './src/services/authService';
import { Session } from './src/types/auth';

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [isRestoringSession, setIsRestoringSession] = useState(true);

  useEffect(() => {
    let isMounted = true;
    void getCurrentSupabaseSession()
      .then((savedSession) => {
        if (isMounted && savedSession) {
          setSession(savedSession);
        }
      })
      .finally(() => {
        if (isMounted) {
          setIsRestoringSession(false);
        }
      });

    return () => {
      isMounted = false;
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
