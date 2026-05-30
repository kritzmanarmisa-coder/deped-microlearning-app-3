import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { AppButton } from '../components/AppButton';
import { AppTextInput } from '../components/AppTextInput';
import { ScreenShell } from '../components/ScreenShell';
import { colors, radii, spacing } from '../constants/theme';
import { demoAdmin, sampleStudent } from '../data/demoCredentials';
import { isSupabaseConfigured } from '../lib/supabase';
import { signInAdmin, signInStudent } from '../services/authService';
import { AdminSession, StudentSession, UserRole } from '../types/auth';
import { isValidEmail, normalizeText } from '../utils/validation';

type LoginScreenProps = {
  onStudentLogin: (session: StudentSession) => void;
  onAdminLogin: (session: AdminSession) => void;
};

type LoginErrors = Record<string, string>;

export function LoginScreen({ onStudentLogin, onAdminLogin }: LoginScreenProps) {
  const [role, setRole] = useState<UserRole>('student');
  const [studentCode, setStudentCode] = useState(sampleStudent.studentCode);
  const [displayName, setDisplayName] = useState(sampleStudent.displayName);
  const [section, setSection] = useState(sampleStudent.section);
  const [adminEmail, setAdminEmail] = useState(demoAdmin.email);
  const [adminPassword, setAdminPassword] = useState(demoAdmin.password);
  const [errors, setErrors] = useState<LoginErrors>({});
  const [formMessage, setFormMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const helperText = useMemo(() => {
    if (role === 'student') {
      return 'Students can sign in with a learner code before viewing lessons, videos, AI Q&A, and mock exams.';
    }

    return isSupabaseConfigured
      ? 'Admins sign in with the email/password account you created in Supabase Authentication.'
      : 'Admins can access the teacher dashboard with the local demo account until Supabase is configured.';
  }, [role]);

  function switchRole(nextRole: UserRole) {
    setRole(nextRole);
    setErrors({});
    setFormMessage('');
  }

  async function submitStudent() {
    const normalizedCode = normalizeText(studentCode).toUpperCase();
    const normalizedName = normalizeText(displayName);
    const normalizedSection = normalizeText(section);
    const nextErrors: LoginErrors = {};

    if (normalizedCode.length < 3) {
      nextErrors.studentCode = 'Enter a learner code with at least 3 characters.';
    }

    if (normalizedName.length < 2) {
      nextErrors.displayName = 'Enter the student display name.';
    }

    if (normalizedSection.length < 2) {
      nextErrors.section = 'Enter the grade and section.';
    }

    setErrors(nextErrors);
    setFormMessage('');

    if (Object.keys(nextErrors).length > 0) {
      return;
    }

    try {
      setIsSubmitting(true);
      const session = await signInStudent({
        studentCode: normalizedCode,
        displayName: normalizedName,
        section: normalizedSection,
      });
      onStudentLogin(session);
    } catch (error) {
      setFormMessage(error instanceof Error ? error.message : 'Student sign in failed.');
    } finally {
      setIsSubmitting(false);
    }
  }

  async function submitAdmin() {
    const normalizedEmail = normalizeText(adminEmail).toLowerCase();
    const nextErrors: LoginErrors = {};

    if (!isValidEmail(normalizedEmail)) {
      nextErrors.adminEmail = 'Enter a valid admin email address.';
    }

    if (!adminPassword) {
      nextErrors.adminPassword = 'Enter the admin password.';
    }

    setErrors(nextErrors);
    setFormMessage('');

    if (Object.keys(nextErrors).length > 0) {
      return;
    }

    try {
      setIsSubmitting(true);
      const session = await signInAdmin({
        email: normalizedEmail,
        password: adminPassword,
      });
      onAdminLogin(session);
    } catch (error) {
      setFormMessage(error instanceof Error ? error.message : 'Admin sign in failed.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <ScreenShell>
      <View style={styles.brandBlock}>
        <View style={styles.brandMark}>
          <Text style={styles.brandMarkText}>AI</Text>
        </View>
        <Text style={styles.appName}>DepEd Microlearning AI</Text>
        <Text style={styles.subtitle}>QR-based classroom intervention starter app</Text>
      </View>

      <View style={styles.statusBanner}>
        <Text style={styles.statusTitle}>{isSupabaseConfigured ? 'Supabase connected' : 'Local demo mode'}</Text>
        <Text style={styles.statusText}>
          {isSupabaseConfigured
            ? 'Login events will be sent to your Supabase project.'
            : 'Add your Supabase URL and publishable key in .env to enable database login.'}
        </Text>
      </View>

      <View style={styles.card}>
        <View style={styles.roleTabs}>
          <RoleTab active={role === 'student'} label="Student" onPress={() => switchRole('student')} />
          <RoleTab active={role === 'admin'} label="Admin" onPress={() => switchRole('admin')} />
        </View>

        <Text style={styles.helperText}>{helperText}</Text>

        {Boolean(formMessage) && <Text style={styles.formError}>{formMessage}</Text>}

        {role === 'student' ? (
          <View>
            <AppTextInput
              autoCapitalize="characters"
              error={errors.studentCode}
              label="Learner Code"
              onChangeText={setStudentCode}
              placeholder="Example: SHS-001"
              returnKeyType="next"
              value={studentCode}
            />
            <AppTextInput
              autoCapitalize="words"
              error={errors.displayName}
              label="Display Name"
              onChangeText={setDisplayName}
              placeholder="Example: Juan Learner"
              returnKeyType="next"
              value={displayName}
            />
            <AppTextInput
              autoCapitalize="words"
              error={errors.section}
              label="Grade and Section"
              onChangeText={setSection}
              placeholder="Example: Grade 11 STEM A"
              returnKeyType="done"
              value={section}
            />
            <AppButton
              disabled={isSubmitting}
              title={isSubmitting ? 'Signing in...' : 'Continue as Student'}
              onPress={submitStudent}
            />
          </View>
        ) : (
          <View>
            <AppTextInput
              autoComplete="email"
              error={errors.adminEmail}
              keyboardType="email-address"
              label="Admin Email"
              onChangeText={setAdminEmail}
              placeholder="admin@deped.local"
              returnKeyType="next"
              textContentType="emailAddress"
              value={adminEmail}
            />
            <AppTextInput
              error={errors.adminPassword}
              label="Password"
              onChangeText={setAdminPassword}
              placeholder="Enter password"
              returnKeyType="done"
              secureTextEntry
              textContentType="password"
              value={adminPassword}
            />
            <AppButton
              disabled={isSubmitting}
              title={isSubmitting ? 'Signing in...' : 'Sign in as Admin'}
              onPress={submitAdmin}
              variant="secondary"
            />
            {!isSupabaseConfigured && (
              <View style={styles.demoBox}>
                <Text style={styles.demoTitle}>Prototype admin account</Text>
                <Text style={styles.demoText}>Email: {demoAdmin.email}</Text>
                <Text style={styles.demoText}>Password: {demoAdmin.password}</Text>
              </View>
            )}
          </View>
        )}

        {isSubmitting && (
          <View style={styles.loadingRow}>
            <ActivityIndicator />
            <Text style={styles.loadingText}>Checking account...</Text>
          </View>
        )}
      </View>

      <Text style={styles.footerNote}>
        This build can run without Supabase for testing. When .env is configured and the SQL file is installed, student logins and admin authentication connect to Supabase.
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
  brandMark: {
    alignItems: 'center',
    backgroundColor: colors.primary,
    borderRadius: 28,
    height: 56,
    justifyContent: 'center',
    marginBottom: spacing.md,
    width: 56,
  },
  brandMarkText: {
    color: colors.surface,
    fontSize: 22,
    fontWeight: '900',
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
  statusBanner: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: radii.lg,
    borderWidth: 1,
    marginBottom: spacing.lg,
    padding: spacing.lg,
  },
  statusTitle: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '900',
    marginBottom: spacing.xs,
  },
  statusText: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 19,
  },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: radii.lg,
    borderWidth: 1,
    padding: spacing.xl,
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
  demoBox: {
    backgroundColor: colors.surfaceSoft,
    borderRadius: radii.md,
    marginTop: spacing.lg,
    padding: spacing.lg,
  },
  demoTitle: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '800',
    marginBottom: spacing.xs,
  },
  demoText: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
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
