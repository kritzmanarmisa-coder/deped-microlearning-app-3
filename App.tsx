import { useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { AdminHomeScreen } from './src/screens/AdminHomeScreen';
import { LoginScreen } from './src/screens/LoginScreen';
import { StudentHomeScreen } from './src/screens/StudentHomeScreen';
import { signOutCurrentUser } from './src/services/authService';
import { Session } from './src/types/auth';

export default function App() {
  const [session, setSession] = useState<Session | null>(null);

  function handleLogout() {
    void signOutCurrentUser().finally(() => setSession(null));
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
