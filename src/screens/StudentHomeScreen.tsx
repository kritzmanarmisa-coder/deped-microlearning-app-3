import { StyleSheet, Text, View } from 'react-native';
import { AppButton } from '../components/AppButton';
import { InfoCard } from '../components/InfoCard';
import { ScreenShell } from '../components/ScreenShell';
import { colors, radii, spacing } from '../constants/theme';
import { StudentSession } from '../types/auth';

type StudentHomeScreenProps = {
  session: StudentSession;
  onLogout: () => void;
};

const studentSteps = [
  {
    title: 'Login Complete',
    description: 'Student identity has been captured for the current session.',
    status: 'Ready',
  },
  {
    title: 'Watch Microlearning Video',
    description: 'Next module: attach a lesson video and log viewing time.',
    status: 'Next',
  },
  {
    title: 'Ask AI Questions',
    description: 'Next module: connect the lesson assistant to the OpenAI API.',
    status: 'Planned',
  },
  {
    title: 'Take Mock Exam',
    description: 'Next module: answer generated or teacher-approved questions.',
    status: 'Planned',
  },
];

export function StudentHomeScreen({ session, onLogout }: StudentHomeScreenProps) {
  return (
    <ScreenShell>
      <View style={styles.header}>
        <Text style={styles.eyebrow}>Student Portal</Text>
        <Text style={styles.title}>Welcome, {session.displayName}</Text>
        <Text style={styles.subtitle}>You are now signed in to the microlearning intervention app.</Text>
      </View>

      <InfoCard title="Student Session" description="This information will later be saved with lesson progress, video events, AI questions, and scores." badge="Demo">
        <InfoRow label="Google Email" value={session.email} />
        <InfoRow label="Learner Code" value={session.studentCode || 'To be assigned'} />
        <InfoRow label="Section" value={session.section || 'To be assigned'} />
        <InfoRow label="Signed In" value={new Date(session.loggedInAt).toLocaleString()} />
        <InfoRow label="Data Source" value="Supabase Auth + Database" />
        {session.profileId ? <InfoRow label="Profile ID" value={session.profileId} /> : null}
      </InfoCard>

      <InfoCard title="Learning Flow" description="The login module is ready. The next modules can be added part by part.">
        {studentSteps.map((step, index) => (
          <View key={step.title} style={styles.stepRow}>
            <View style={[styles.stepNumber, index === 0 && styles.stepNumberActive]}>
              <Text style={[styles.stepNumberText, index === 0 && styles.stepNumberTextActive]}>{index + 1}</Text>
            </View>
            <View style={styles.stepContent}>
              <View style={styles.stepHeadingRow}>
                <Text style={styles.stepTitle}>{step.title}</Text>
                <Text style={[styles.stepBadge, index === 0 && styles.stepBadgeActive]}>{step.status}</Text>
              </View>
              <Text style={styles.stepDescription}>{step.description}</Text>
            </View>
          </View>
        ))}
      </InfoCard>

      <View style={styles.buttonRow}>
        <AppButton disabled title="Open Lesson Video" onPress={() => undefined} style={styles.button} />
        <AppButton disabled title="Take Mock Exam" onPress={() => undefined} variant="outline" style={styles.button} />
      </View>

      <AppButton title="Log Out" onPress={onLogout} variant="ghost" />
    </ScreenShell>
  );
}

type InfoRowProps = {
  label: string;
  value: string;
};

function InfoRow({ label, value }: InfoRowProps) {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    marginBottom: spacing.xl,
  },
  eyebrow: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '900',
    letterSpacing: 1,
    marginBottom: spacing.sm,
    textTransform: 'uppercase',
  },
  title: {
    color: colors.text,
    fontSize: 30,
    fontWeight: '900',
  },
  subtitle: {
    color: colors.muted,
    fontSize: 15,
    lineHeight: 22,
    marginTop: spacing.sm,
  },
  infoRow: {
    borderTopColor: colors.border,
    borderTopWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: spacing.md,
  },
  infoLabel: {
    color: colors.muted,
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
  },
  infoValue: {
    color: colors.text,
    flex: 1.4,
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'right',
  },
  stepRow: {
    flexDirection: 'row',
    marginBottom: spacing.lg,
  },
  stepNumber: {
    alignItems: 'center',
    backgroundColor: colors.surfaceSoft,
    borderRadius: radii.pill,
    height: 34,
    justifyContent: 'center',
    marginRight: spacing.md,
    width: 34,
  },
  stepNumberActive: {
    backgroundColor: colors.success,
  },
  stepNumberText: {
    color: colors.primary,
    fontSize: 14,
    fontWeight: '900',
  },
  stepNumberTextActive: {
    color: colors.surface,
  },
  stepContent: {
    flex: 1,
  },
  stepHeadingRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: spacing.xs,
  },
  stepTitle: {
    color: colors.text,
    flex: 1,
    fontSize: 15,
    fontWeight: '800',
  },
  stepBadge: {
    backgroundColor: colors.surfaceSoft,
    borderRadius: radii.pill,
    color: colors.primary,
    fontSize: 11,
    fontWeight: '900',
    overflow: 'hidden',
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    textTransform: 'uppercase',
  },
  stepBadgeActive: {
    backgroundColor: '#dcfce7',
    color: colors.success,
  },
  stepDescription: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
  },
  buttonRow: {
    flexDirection: 'row',
    marginBottom: spacing.lg,
  },
  button: {
    flex: 1,
    marginRight: spacing.md,
  },
});
