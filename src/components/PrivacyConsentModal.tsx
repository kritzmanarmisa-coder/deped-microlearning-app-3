import { useMemo, useState } from 'react';
import { ActivityIndicator, Modal, StyleSheet, Text, View } from 'react-native';
import { AppButton } from './AppButton';
import { colors, radii, spacing } from '../constants/theme';
import { Session } from '../types/auth';

type PrivacyConsentModalProps = {
  session: Session;
  onAgree: () => Promise<void>;
  onDecline: () => void;
};

export function PrivacyConsentModal({ session, onAgree, onDecline }: PrivacyConsentModalProps) {
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const roleNotice = useMemo(() => {
    if (session.role === 'admin') {
      return 'As a teacher or administrator, you agree that class, intervention, learner-progress, assessment, and AI-conversation records may be processed for instructional monitoring and approved research purposes. You are expected to handle learner records responsibly and preserve confidentiality.';
    }

    return 'As a learner, you agree that your intervention activity, video progress, assessment results, and learning conversations may be processed for instructional support and approved research purposes. Your records will be handled confidentially and reported without unnecessarily revealing your identity.';
  }, [session.role]);

  async function handleAgree() {
    try {
      setErrorMessage('');
      setIsSaving(true);
      await onAgree();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Unable to save your agreement.');
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Modal animationType="fade" transparent visible onRequestClose={() => undefined}>
      <View style={styles.overlay}>
        <View style={styles.card}>
          <Text style={styles.eyebrow}>Data Privacy and Research Notice</Text>
          <Text style={styles.title}>Your agreement is required to continue.</Text>
          <Text style={styles.body}>{roleNotice}</Text>
          <Text style={styles.body}>
            Buluhaton AI will use platform records only for legitimate educational, intervention-monitoring, and research purposes. User confidentiality will be respected, access will be limited to authorized persons, and records should not be disclosed beyond their approved purpose.
          </Text>
          <Text style={styles.confirmation}>
            By selecting “Agree and Continue,” you confirm that you understand and accept this notice.
          </Text>
          {errorMessage ? <Text style={styles.error}>{errorMessage}</Text> : null}
          {isSaving ? <ActivityIndicator style={styles.loading} /> : null}
          <View style={styles.buttonRow}>
            <AppButton disabled={isSaving} title="Decline and Log Out" onPress={onDecline} variant="outline" style={styles.button} />
            <AppButton disabled={isSaving} title="Agree and Continue" onPress={() => void handleAgree()} style={styles.button} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.68)',
    flex: 1,
    justifyContent: 'center',
    padding: spacing.xl,
  },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: radii.lg,
    borderWidth: 1,
    maxWidth: 620,
    padding: spacing.xl,
    width: '100%',
  },
  eyebrow: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '900',
    letterSpacing: 0.7,
    marginBottom: spacing.sm,
    textTransform: 'uppercase',
  },
  title: {
    color: colors.text,
    fontSize: 22,
    fontWeight: '900',
    marginBottom: spacing.md,
  },
  body: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 21,
    marginBottom: spacing.md,
  },
  confirmation: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '800',
    lineHeight: 21,
    marginBottom: spacing.md,
  },
  error: {
    color: colors.danger,
    fontSize: 13,
    fontWeight: '700',
    marginBottom: spacing.sm,
  },
  loading: {
    marginBottom: spacing.sm,
  },
  buttonRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  button: {
    flex: 1,
    minWidth: 180,
  },
});
