import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { AppButton } from '../components/AppButton';
import { ScreenShell } from '../components/ScreenShell';
import { colors, radii, spacing } from '../constants/theme';
import { isSupabaseConfigured } from '../lib/supabase';
import { signInWithGoogle } from '../services/authService';
import { AdminSession, StudentSession, UserRole } from '../types/auth';

const BULUHATON_LOGO = require('../../assets/buluhaton-logo.png');

type LoginScreenProps = {
  onStudentLogin: (session: StudentSession) => void;
  onAdminLogin: (session: AdminSession) => void;
  forcedRole?: UserRole;
  joiningClass?: boolean;
};

export function LoginScreen({ onStudentLogin, onAdminLogin, forcedRole, joiningClass = false }: LoginScreenProps) {
  const [role, setRole] = useState<UserRole>(forcedRole ?? 'student');
  const [formMessage, setFormMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (forcedRole) {
      setRole(forcedRole);
    }
  }, [forcedRole]);

  const helperText = useMemo(() => {
    if (joiningClass) {
      return 'Sign in with the Gmail account you will use as a learner. After Google login, Buluhaton AI will complete your class enrollment.';
    }

    if (role === 'student') {
      return 'Students sign in with Google. The teacher may manually add student Gmail accounts later or students may enter through a class QR link.';
    }

    return 'Admins sign in with Google through Supabase Authentication. Make sure Google OAuth is enabled in your Supabase project.';
  }, [joiningClass, role]);

  function switchRole(nextRole: UserRole) {
    setRole(nextRole);
    setFormMessage('');
  }

  async function continueWithGoogle() {
    setFormMessage('');
    try {
      setIsSubmitting(true);
      const session = await signInWithGoogle(role);
      if (session.role === 'student') {
        onStudentLogin(session);
      } else {
        onAdminLogin(session);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Google sign-in failed.';
      if (!message.includes('Redirecting')) {
        setFormMessage(message);
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <ScreenShell>
      <View style={styles.brandBlock}>
        <Image accessibilityLabel="Buluhaton logo" source={BULUHATON_LOGO} style={styles.brandLogo} />
        <Text style={styles.appName}>Buluhaton AI</Text>
        <Text style={styles.subtitle}>QR-based classroom intervention starter app</Text>
      </View>

      <View style={styles.card}>
        {forcedRole ? (
          <View style={styles.joiningBadge}>
            <Text style={styles.joiningBadgeText}>{joiningClass ? 'Joining a class as Student' : `Continue as ${forcedRole}`}</Text>
          </View>
        ) : (
          <View style={styles.roleTabs}>
            <RoleTab active={role === 'student'} label="Student" onPress={() => switchRole('student')} />
            <RoleTab active={role === 'admin'} label="Admin" onPress={() => switchRole('admin')} />
          </View>
        )}

        <Text style={styles.helperText}>{helperText}</Text>

        {!isSupabaseConfigured ? (
          <Text style={styles.formError}>Supabase is required for Google sign-in. Add your Supabase URL and publishable key to the .env file first.</Text>
        ) : null}

        {Boolean(formMessage) && <Text style={styles.formError}>{formMessage}</Text>}

        <AppButton
          disabled={isSubmitting || !isSupabaseConfigured}
          title={isSubmitting ? 'Opening Google...' : `Continue with Google as ${role === 'student' ? 'Student' : 'Admin'}`}
          onPress={continueWithGoogle}
          variant={role === 'admin' ? 'secondary' : 'primary'}
        />

        {isSubmitting && (
          <View style={styles.loadingRow}>
            <ActivityIndicator />
            <Text style={styles.loadingText}>Connecting to Google...</Text>
          </View>
        )}
      </View>

      <Text style={styles.footerNote}>
        Buluhaton AI now uses Supabase Auth and Google login. All app records are saved to Supabase instead of local prototype storage.
      </Text>
    </ScreenShell>
  );
}

type RoleTabProps = {
  active: boolean;
  label: string;
  onPress: () => void;
};

function RoleTab({ active, label, onPress }: RoleTabProps) {
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[styles.roleTab, active && styles.roleTabActive]}
    >
      <Text style={[styles.roleTabText, active && styles.roleTabTextActive]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  brandBlock: {
    alignItems: 'center',
    marginBottom: spacing.xl,
  },
  brandLogo: {
    height: 92,
    marginBottom: spacing.md,
    resizeMode: 'contain',
    width: 92,
  },
  appName: {
    color: colors.text,
    fontSize: 28,
    fontWeight: '900',
    textAlign: 'center',
  },
  subtitle: {
    color: colors.muted,
    fontSize: 15,
    marginTop: spacing.sm,
    textAlign: 'center',
  },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: radii.lg,
    borderWidth: 1,
    padding: spacing.xl,
  },
  joiningBadge: {
    alignItems: 'center',
    backgroundColor: colors.primaryDark,
    borderRadius: radii.pill,
    marginBottom: spacing.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
  joiningBadgeText: {
    color: colors.surface,
    fontSize: 14,
    fontWeight: '900',
  },
  roleTabs: {
    backgroundColor: colors.surfaceSoft,
    borderRadius: radii.pill,
    flexDirection: 'row',
    marginBottom: spacing.lg,
    padding: spacing.xs,
  },
  roleTab: {
    alignItems: 'center',
    borderRadius: radii.pill,
    flex: 1,
    paddingVertical: spacing.md,
  },
  roleTabActive: {
    backgroundColor: colors.primary,
  },
  roleTabText: {
    color: colors.muted,
    fontSize: 15,
    fontWeight: '800',
  },
  roleTabTextActive: {
    color: colors.surface,
  },
  helperText: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
    marginBottom: spacing.xl,
    textAlign: 'center',
  },
  formError: {
    backgroundColor: '#fee2e2',
    borderRadius: radii.md,
    color: '#991b1b',
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 19,
    marginBottom: spacing.lg,
    padding: spacing.md,
  },
  loadingRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: spacing.lg,
  },
  loadingText: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '700',
    marginLeft: spacing.sm,
  },
  footerNote: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 19,
    marginTop: spacing.xl,
    textAlign: 'center',
  },
});
