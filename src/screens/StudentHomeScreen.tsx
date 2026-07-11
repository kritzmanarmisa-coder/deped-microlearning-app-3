import { useEffect, useMemo, useState } from 'react';
import * as DocumentPicker from 'expo-document-picker';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { AppButton } from '../components/AppButton';
import { AppTextInput } from '../components/AppTextInput';
import { InfoCard } from '../components/InfoCard';
import { colors, radii, spacing } from '../constants/theme';
import {
  AssignedIntervention,
  getAssignedInterventions,
  getStudentProfile,
  logStudentPortalEvent,
  saveStudentProfile,
  StudentProfile,
} from '../services/studentPortalService';
import { StudentSession } from '../types/auth';

type StudentHomeScreenProps = {
  session: StudentSession;
  onLogout: () => void;
};

type StudentPage = 'dashboard' | 'profile' | 'myBuluhaton' | 'settings' | 'interventionViewer';

const studentSteps = [
  {
    title: 'Check the inbox in “My Buluhaton”',
    description: 'Open your assigned-learning inbox to see interventions sent to your Google account by your teacher.',
  },
  {
    title: 'Select an intervention',
    description: 'Choose the assigned topic you need to complete and review its competency and instructions.',
  },
  {
    title: 'Watch a short video',
    description: 'View the bite-sized lesson video carefully before moving to the guided learning activities.',
  },
  {
    title: 'Chat with an AI assistant for questions',
    description: 'Ask the AI tutor for explanations, examples, or clarification about the intervention topic.',
  },
  {
    title: 'Complete the assessment',
    description: 'Answer the assessment after the lesson and AI-supported review to demonstrate your understanding.',
  },
];

const menuItems: Array<{ icon: string; label: string; page: Exclude<StudentPage, 'dashboard' | 'interventionViewer'> }> = [
  { icon: '👤', label: 'Profile', page: 'profile' },
  { icon: '📥', label: 'My Buluhaton', page: 'myBuluhaton' },
  { icon: '⚙️', label: 'Settings', page: 'settings' },
];

function defaultProfile(session: StudentSession): StudentProfile {
  return {
    profileId: session.profileId || '',
    email: session.email,
    displayName: session.displayName,
    school: '',
    studentCode: session.studentCode || '',
    section: session.section || '',
  };
}

export function StudentHomeScreen({ session, onLogout }: StudentHomeScreenProps) {
  const [activePage, setActivePage] = useState<StudentPage>('dashboard');
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [profile, setProfile] = useState<StudentProfile>(() => defaultProfile(session));
  const [assignments, setAssignments] = useState<AssignedIntervention[]>([]);
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const selectedAssignment = useMemo(
    () => assignments.find((assignment) => assignment.assignmentId === selectedAssignmentId) ?? null,
    [assignments, selectedAssignmentId],
  );

  async function refreshStudentData(showAlert = false) {
    setLoadError('');
    try {
      const [nextProfile, nextAssignments] = await Promise.all([
        getStudentProfile(session),
        getAssignedInterventions(session),
      ]);
      setProfile(nextProfile);
      setAssignments(nextAssignments);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to load the Student Portal.';
      setLoadError(message);
      if (showAlert) {
        Alert.alert('Unable to refresh', message);
      }
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    void refreshStudentData();
    void logStudentPortalEvent(session, 'student_portal_opened', 'dashboard').catch(() => undefined);
  }, []);

  function openPage(page: StudentPage) {
    setActivePage(page);
    setIsMenuOpen(false);
    void logStudentPortalEvent(session, 'student_page_opened', page).catch(() => undefined);
  }

  function openAssignment(assignment: AssignedIntervention) {
    setSelectedAssignmentId(assignment.assignmentId);
    setActivePage('interventionViewer');
    setIsMenuOpen(false);
    void logStudentPortalEvent(session, 'assigned_intervention_opened', assignment.interventionId, {
      class_id: assignment.classId,
      topic: assignment.topic,
    }).catch(() => undefined);
  }

  async function handleSaveProfile(nextProfile: Omit<StudentProfile, 'profileId' | 'email'>) {
    const savedProfile = await saveStudentProfile(session, nextProfile);
    setProfile(savedProfile);
    Alert.alert('Profile updated', 'Your student profile was saved to Supabase.');
  }

  const content = (() => {
    if (isLoading) {
      return (
        <View style={styles.loadingState}>
          <ActivityIndicator size="large" />
          <Text style={styles.loadingText}>Loading your Student Portal...</Text>
        </View>
      );
    }

    if (activePage === 'dashboard') {
      return (
        <StudentDashboard
          assignments={assignments}
          loadError={loadError}
          profile={profile}
          onOpenMyBuluhaton={() => openPage('myBuluhaton')}
          onRefresh={() => void refreshStudentData(true)}
        />
      );
    }

    if (activePage === 'profile') {
      return (
        <StudentProfileScreen
          profile={profile}
          session={session}
          onSave={handleSaveProfile}
        />
      );
    }

    if (activePage === 'myBuluhaton') {
      return (
        <MyBuluhatonScreen
          assignments={assignments}
          loadError={loadError}
          onOpenAssignment={openAssignment}
          onRefresh={() => void refreshStudentData(true)}
        />
      );
    }

    if (activePage === 'settings') {
      return <StudentSettingsScreen />;
    }

    if (activePage === 'interventionViewer' && selectedAssignment) {
      return (
        <StudentInterventionScreen
          assignment={selectedAssignment}
          onBackToInbox={() => openPage('myBuluhaton')}
          session={session}
        />
      );
    }

    return (
      <MyBuluhatonScreen
        assignments={assignments}
        loadError={loadError}
        onOpenAssignment={openAssignment}
        onRefresh={() => void refreshStudentData(true)}
      />
    );
  })();

  const pageHeader = !isLoading && activePage !== 'dashboard' ? (
    activePage === 'profile' ? (
      <StudentPageHeader
        eyebrow="Profile"
        onBackToDashboard={() => openPage('dashboard')}
        title="Student Profile"
        subtitle="Update your profile picture and basic learner information. Your Gmail address remains linked through Google login."
      />
    ) : activePage === 'myBuluhaton' ? (
      <StudentPageHeader
        eyebrow="My Buluhaton"
        onBackToDashboard={() => openPage('dashboard')}
        title="Assigned Intervention Inbox"
        subtitle="These interventions were assigned to your Google account through a class created by your teacher."
      />
    ) : activePage === 'settings' ? (
      <StudentPageHeader
        eyebrow="Settings"
        onBackToDashboard={() => openPage('dashboard')}
        title="Student Settings"
        subtitle="Review the current application preferences prepared for your learning experience."
      />
    ) : selectedAssignment ? (
      <StudentPageHeader
        eyebrow="Intervention"
        onBackToDashboard={() => openPage('dashboard')}
        title={selectedAssignment.topic}
        subtitle="Review the intervention details, watch the short lesson video, and continue through the learning flow."
      />
    ) : null
  ) : null;

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.keyboardView}>
        <View style={styles.fixedTopBarWrap}>
          <View style={styles.topBar}>
            <Pressable
              accessibilityLabel="Open student menu"
              accessibilityRole="button"
              onPress={() => setIsMenuOpen(true)}
              style={({ pressed }) => [styles.menuButton, pressed && styles.pressed]}
            >
              <View style={styles.menuLine} />
              <View style={styles.menuLine} />
              <View style={styles.menuLine} />
            </Pressable>
            <StudentAvatar profile={profile} />
          </View>
        </View>

        {pageHeader ? <View style={styles.fixedPageHeaderWrap}>{pageHeader}</View> : null}

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          {content}
        </ScrollView>

        {isMenuOpen ? (
          <Modal animationType="fade" transparent visible onRequestClose={() => setIsMenuOpen(false)}>
            <Pressable accessibilityRole="button" onPress={() => setIsMenuOpen(false)} style={styles.menuOverlay}>
              <Pressable onPress={(event) => event.stopPropagation()} style={styles.dropdownPanel}>
                {menuItems.map((item) => (
                  <Pressable
                    accessibilityRole="button"
                    key={item.page}
                    onPress={() => openPage(item.page)}
                    style={({ pressed }) => [
                      styles.dropdownItem,
                      activePage === item.page && styles.dropdownItemActive,
                      pressed && styles.dropdownItemPressed,
                    ]}
                  >
                    <Text style={styles.dropdownIcon}>{item.icon}</Text>
                    <Text style={[styles.dropdownText, activePage === item.page && styles.dropdownTextActive]}>{item.label}</Text>
                  </Pressable>
                ))}
                <View style={styles.dropdownSeparator} />
                <Pressable
                  accessibilityRole="button"
                  onPress={onLogout}
                  style={({ pressed }) => [styles.dropdownItem, pressed && styles.dropdownItemPressed]}
                >
                  <Text style={styles.dropdownIcon}>🚪</Text>
                  <Text style={styles.dropdownText}>Log out</Text>
                </Pressable>
              </Pressable>
            </Pressable>
          </Modal>
        ) : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

type StudentDashboardProps = {
  assignments: AssignedIntervention[];
  loadError: string;
  profile: StudentProfile;
  onOpenMyBuluhaton: () => void;
  onRefresh: () => void;
};

function StudentDashboard({ assignments, loadError, profile, onOpenMyBuluhaton, onRefresh }: StudentDashboardProps) {
  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.eyebrow}>Student Portal</Text>
        <Text style={styles.title}>Welcome to Buluhaton AI, {profile.displayName}!</Text>
        <Text style={styles.subtitle}>
          Follow your assigned intervention, ask questions when you need support, and complete the assessment at your own pace.
        </Text>
      </View>

      {loadError ? (
        <InfoCard title="Connection notice" description={loadError} badge="Supabase">
          <AppButton title="Try Again" onPress={onRefresh} variant="outline" />
        </InfoCard>
      ) : null}

      <Pressable accessibilityRole="button" onPress={onOpenMyBuluhaton} style={({ pressed }) => [styles.inboxCard, pressed && styles.pressed]}>
        <View style={styles.inboxHeaderRow}>
          <View>
            <Text style={styles.inboxEyebrow}>My Buluhaton</Text>
            <Text style={styles.inboxTitle}>Assigned Interventions</Text>
          </View>
          <View style={styles.assignmentCountCircle}>
            <Text style={styles.assignmentCountText}>{assignments.length}</Text>
          </View>
        </View>
        <Text style={styles.inboxDescription}>
          Open your inbox to view the interventions assigned through your Google account and class membership.
        </Text>
        <Text style={styles.openInboxText}>Open My Buluhaton →</Text>
      </Pressable>

      <InfoCard
        title="Learning Flow Overview"
        description="Complete the steps below for every intervention assigned by your teacher."
        badge="5 Steps"
      >
        {studentSteps.map((step, index) => (
          <View key={step.title} style={[styles.stepRow, index === studentSteps.length - 1 && styles.lastStepRow]}>
            <View style={styles.stepNumber}>
              <Text style={styles.stepNumberText}>{index + 1}</Text>
            </View>
            <View style={styles.stepContent}>
              <Text style={styles.stepTitle}>{step.title}</Text>
              <Text style={styles.stepDescription}>{step.description}</Text>
            </View>
          </View>
        ))}
      </InfoCard>
    </View>
  );
}

type StudentPageHeaderProps = {
  eyebrow: string;
  title: string;
  subtitle: string;
  onBackToDashboard: () => void;
};

function StudentPageHeader({ eyebrow, title, subtitle, onBackToDashboard }: StudentPageHeaderProps) {
  return (
    <View style={styles.pageHeaderSticky}>
      <View style={styles.pageTitleRow}>
        <View style={styles.pageTitleTextBlock}>
          <Text style={styles.eyebrow}>{eyebrow}</Text>
          <Text numberOfLines={2} style={styles.pageTitle}>{title}</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={onBackToDashboard}
          style={({ pressed }) => [styles.backTopButton, pressed && styles.pressed]}
        >
          <Text style={styles.backTopText}>🏠 Back to Dashboard</Text>
        </Pressable>
      </View>
      <Text style={styles.subtitle}>{subtitle}</Text>
    </View>
  );
}

type MyBuluhatonScreenProps = {
  assignments: AssignedIntervention[];
  loadError: string;
  onOpenAssignment: (assignment: AssignedIntervention) => void;
  onRefresh: () => void;
};

function MyBuluhatonScreen({ assignments, loadError, onOpenAssignment, onRefresh }: MyBuluhatonScreenProps) {
  return (
      <View style={styles.container}>
        {loadError ? (
          <InfoCard title="Unable to load assignments" description={loadError} badge="Check">
            <AppButton title="Refresh Inbox" onPress={onRefresh} variant="outline" />
          </InfoCard>
        ) : assignments.length === 0 ? (
          <InfoCard
            title="Your inbox is empty"
            description="No intervention is assigned to this Google account yet. Ask your teacher to add your Gmail address to My Students and include you in a class."
            badge="0 Assigned"
          >
            <AppButton title="Refresh Inbox" onPress={onRefresh} variant="outline" />
          </InfoCard>
        ) : (
          assignments.map((assignment) => (
            <Pressable
              accessibilityRole="button"
              key={assignment.assignmentId}
              onPress={() => onOpenAssignment(assignment)}
              style={({ pressed }) => [styles.assignmentCard, pressed && styles.pressed]}
            >
              <View style={styles.assignmentHeaderRow}>
                <View style={styles.assignmentTextBlock}>
                  <Text style={styles.assignmentSubject}>{assignment.subjectName}</Text>
                  <Text style={styles.assignmentTopic}>{assignment.topic}</Text>
                </View>
                <Text style={styles.assignedBadge}>Assigned</Text>
              </View>
              <Text style={styles.assignmentCompetency}>{assignment.competency}</Text>
              <View style={styles.assignmentMetaRow}>
                <Text style={styles.assignmentMeta}>Section: {assignment.classSection}</Text>
                <Text style={styles.assignmentMeta}>SY: {formatSchoolYearKey(assignment.schoolYearKey)}</Text>
              </View>
              <Text style={styles.assignmentOpenText}>Select intervention →</Text>
            </Pressable>
          ))
        )}
      </View>
  );
}

type StudentProfileScreenProps = {
  profile: StudentProfile;
  session: StudentSession;
  onSave: (profile: Omit<StudentProfile, 'profileId' | 'email'>) => Promise<void>;
};

function StudentProfileScreen({ profile, session, onSave }: StudentProfileScreenProps) {
  const [form, setForm] = useState(profile);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    setForm(profile);
  }, [profile]);

  function updateForm<K extends keyof StudentProfile>(key: K, value: StudentProfile[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function pickProfileImage() {
    const result = await DocumentPicker.getDocumentAsync({
      copyToCacheDirectory: true,
      multiple: false,
      type: 'image/*',
    });

    if (!result.canceled) {
      updateForm('profileImageUri', result.assets[0].uri);
    }
  }

  async function saveProfile() {
    setIsSaving(true);
    try {
      await onSave({
        displayName: form.displayName,
        school: form.school,
        studentCode: form.studentCode,
        section: form.section,
        profileImageUri: form.profileImageUri,
      });
    } catch (error) {
      Alert.alert('Unable to save profile', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setIsSaving(false);
    }
  }

  return (
      <View style={styles.container}>
        <InfoCard title="Profile Picture" description="Choose an image from your device to use in the Student Portal.">
          <View style={styles.profileEditorRow}>
            <StudentAvatar profile={form} large />
            <View style={styles.profileEditorButtonWrap}>
              <AppButton title="Choose Profile Picture" onPress={pickProfileImage} variant="outline" />
            </View>
          </View>
        </InfoCard>

        <InfoCard title="Basic Information" description="These details are saved automatically to your Supabase student profile when you click Save Profile.">
          <AppTextInput autoCapitalize="words" label="Learner's Name" onChangeText={(value) => updateForm('displayName', value)} value={form.displayName} />
          <AppTextInput autoCapitalize="words" label="School" onChangeText={(value) => updateForm('school', value)} value={form.school} />
          <AppTextInput label="LRN / Student Code" onChangeText={(value) => updateForm('studentCode', value)} value={form.studentCode} />
          <AppTextInput autoCapitalize="words" label="Section" onChangeText={(value) => updateForm('section', value)} value={form.section} />
          <AppButton disabled={isSaving} title={isSaving ? 'Saving...' : 'Save Profile'} onPress={saveProfile} />
        </InfoCard>

        <InfoCard title="Google Account" description="This account is used to identify your assignments in My Buluhaton." badge="Supabase">
          <InfoRow label="Email" value={session.email} />
        </InfoCard>
      </View>
  );
}

function StudentSettingsScreen() {
  return (
      <View style={styles.container}>
        <InfoCard title="Learning Notifications" description="Notification controls will be connected when teacher-assignment alerts are added." badge="Prepared">
          <InfoRow label="Assignment reminders" value="Coming soon" />
          <InfoRow label="Assessment reminders" value="Coming soon" />
        </InfoCard>
        <InfoCard title="Appearance and Accessibility" description="The app currently follows its standard light interface for clear mobile and web viewing." badge="Default">
          <InfoRow label="Theme" value="Light" />
          <InfoRow label="Text layout" value="Responsive" />
        </InfoCard>
      </View>
  );
}

type StudentInterventionScreenProps = {
  assignment: AssignedIntervention;
  onBackToInbox: () => void;
  session: StudentSession;
};

function StudentInterventionScreen({ assignment, onBackToInbox, session }: StudentInterventionScreenProps) {
  async function openVideo() {
    const canOpen = await Linking.canOpenURL(assignment.videoUri);
    if (!canOpen) {
      Alert.alert('Unable to open video', 'The attached video address is not available on this device.');
      return;
    }

    await logStudentPortalEvent(session, 'intervention_video_opened', assignment.interventionId, {
      class_id: assignment.classId,
      topic: assignment.topic,
    }).catch(() => undefined);
    await Linking.openURL(assignment.videoUri);
  }

  return (
      <View style={styles.container}>
        <InfoCard title="Intervention Details" description={assignment.description} badge={assignment.subjectName}>
          <InfoRow label="Competency" value={assignment.competency} />
          <InfoRow label="Class / Section" value={assignment.classSection} />
          <InfoRow label="School Year" value={`SY: ${formatSchoolYearKey(assignment.schoolYearKey)}`} />
        </InfoCard>

        <InfoCard title="Step 1: Watch the Short Video" description="Open and finish the teacher-provided video before proceeding to the AI tutor and assessment.">
          <AppButton title="▶ Open Lesson Video" onPress={openVideo} />
        </InfoCard>

        <InfoCard title="Step 2: Ask the AI Assistant" description="The OpenAI-powered question assistant will be connected in the next development part." badge="Next Module">
          <AppButton disabled title="Chat with AI Assistant" onPress={() => undefined} variant="outline" />
        </InfoCard>

        <InfoCard title="Step 3: Complete the Assessment" description="The assessment will unlock after the lesson and AI-supported review flow is connected." badge="Next Module">
          <AppButton disabled title="Open Assessment" onPress={() => undefined} variant="outline" />
        </InfoCard>

        <View style={styles.bottomActionBar}>
          <AppButton title="← Back to My Buluhaton" onPress={onBackToInbox} variant="outline" />
        </View>
      </View>
  );
}

type StudentAvatarProps = {
  profile: Pick<StudentProfile, 'displayName' | 'profileImageUri'>;
  large?: boolean;
};

function StudentAvatar({ profile, large = false }: StudentAvatarProps) {
  const sizeStyle = large ? styles.profileImageLarge : styles.profileImage;
  if (profile.profileImageUri) {
    return <Image accessibilityLabel="Student profile picture" source={{ uri: profile.profileImageUri }} style={sizeStyle} />;
  }

  const initials = profile.displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((name) => name.charAt(0).toUpperCase())
    .join('') || 'ST';

  return (
    <View style={[styles.profileInitialsCircle, large && styles.profileInitialsCircleLarge]}>
      <Text style={[styles.profileInitials, large && styles.profileInitialsLarge]}>{initials}</Text>
    </View>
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
      <Text style={styles.infoValue}>{value || 'Not provided'}</Text>
    </View>
  );
}

function formatSchoolYearKey(value: string) {
  const [beginning, ending] = value.split('-');
  return beginning && ending ? `${beginning} to ${ending}` : value;
}

const styles = StyleSheet.create({
  safeArea: {
    backgroundColor: colors.background,
    flex: 1,
  },
  keyboardView: {
    flex: 1,
  },
  fixedTopBarWrap: {
    backgroundColor: colors.background,
    borderBottomColor: colors.border,
    borderBottomWidth: 1,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    zIndex: 100,
  },
  topBar: {
    alignItems: 'center',
    alignSelf: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    maxWidth: 680,
    width: '100%',
  },
  menuButton: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: radii.md,
    borderWidth: 1,
    height: 46,
    justifyContent: 'center',
    width: 50,
  },
  menuLine: {
    backgroundColor: colors.text,
    borderRadius: radii.pill,
    height: 3,
    marginVertical: 3,
    width: 22,
  },
  menuOverlay: {
    backgroundColor: 'rgba(15, 23, 42, 0.18)',
    flex: 1,
    paddingLeft: spacing.xl,
    paddingTop: Platform.OS === 'web' ? 76 : 88,
  },
  dropdownPanel: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: radii.lg,
    borderWidth: 1,
    elevation: 30,
    maxWidth: 245,
    minWidth: 225,
    padding: spacing.sm,
    shadowColor: '#000000',
    shadowOffset: { height: 8, width: 0 },
    shadowOpacity: 0.18,
    shadowRadius: 18,
  },
  dropdownItem: {
    alignItems: 'center',
    borderRadius: radii.md,
    flexDirection: 'row',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
  dropdownItemActive: {
    backgroundColor: colors.surfaceSoft,
  },
  dropdownItemPressed: {
    opacity: 0.82,
  },
  dropdownIcon: {
    fontSize: 16,
    width: 22,
  },
  dropdownText: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
  },
  dropdownTextActive: {
    color: colors.primary,
  },
  dropdownSeparator: {
    backgroundColor: colors.border,
    height: 1,
    marginVertical: spacing.xs,
  },
  fixedPageHeaderWrap: {
    backgroundColor: colors.background,
    borderBottomColor: colors.border,
    borderBottomWidth: 1,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    zIndex: 80,
  },
  scrollContent: {
    flexGrow: 1,
    paddingBottom: spacing.xxl,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xl,
  },
  container: {
    alignSelf: 'center',
    maxWidth: 680,
    width: '100%',
  },
  loadingState: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    minHeight: 420,
  },
  loadingText: {
    color: colors.muted,
    fontSize: 15,
    marginTop: spacing.md,
  },
  header: {
    marginBottom: spacing.xl,
  },
  eyebrow: {
    color: colors.secondary,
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
  pageTitle: {
    color: colors.text,
    fontSize: 28,
    fontWeight: '900',
  },
  subtitle: {
    color: colors.muted,
    fontSize: 15,
    lineHeight: 22,
    marginTop: spacing.sm,
  },
  pageHeaderSticky: {
    alignSelf: 'center',
    backgroundColor: colors.background,
    maxWidth: 680,
    paddingBottom: spacing.md,
    width: '100%',
    zIndex: 50,
  },
  pageTitleRow: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: spacing.sm,
    justifyContent: 'space-between',
    width: '100%',
  },
  pageTitleTextBlock: {
    flex: 1,
    minWidth: 0,
  },
  backTopButton: {
    backgroundColor: colors.surface,
    borderColor: colors.primary,
    borderRadius: radii.pill,
    borderWidth: 1,
    flexShrink: 0,
    marginTop: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  backTopText: {
    color: colors.primary,
    fontSize: 11,
    fontWeight: '900',
  },
  profileImage: {
    borderColor: colors.border,
    borderRadius: radii.pill,
    borderWidth: 1,
    height: 50,
    width: 50,
  },
  profileImageLarge: {
    borderColor: colors.border,
    borderRadius: radii.pill,
    borderWidth: 1,
    height: 86,
    width: 86,
  },
  profileInitialsCircle: {
    alignItems: 'center',
    backgroundColor: colors.primary,
    borderRadius: radii.pill,
    height: 50,
    justifyContent: 'center',
    width: 50,
  },
  profileInitialsCircleLarge: {
    height: 86,
    width: 86,
  },
  profileInitials: {
    color: colors.surface,
    fontSize: 16,
    fontWeight: '900',
  },
  profileInitialsLarge: {
    fontSize: 25,
  },
  profileEditorRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.lg,
  },
  profileEditorButtonWrap: {
    flex: 1,
  },
  inboxCard: {
    backgroundColor: colors.primary,
    borderRadius: radii.lg,
    marginBottom: spacing.lg,
    padding: spacing.lg,
  },
  inboxHeaderRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  inboxEyebrow: {
    color: '#dbeafe',
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  inboxTitle: {
    color: colors.surface,
    fontSize: 20,
    fontWeight: '900',
    marginTop: spacing.xs,
  },
  inboxDescription: {
    color: '#dbeafe',
    fontSize: 14,
    lineHeight: 21,
    marginTop: spacing.md,
  },
  openInboxText: {
    color: colors.surface,
    fontSize: 14,
    fontWeight: '900',
    marginTop: spacing.lg,
  },
  assignmentCountCircle: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radii.pill,
    height: 42,
    justifyContent: 'center',
    width: 42,
  },
  assignmentCountText: {
    color: colors.primary,
    fontSize: 17,
    fontWeight: '900',
  },
  stepRow: {
    borderBottomColor: colors.border,
    borderBottomWidth: 1,
    flexDirection: 'row',
    paddingVertical: spacing.md,
  },
  lastStepRow: {
    borderBottomWidth: 0,
  },
  stepNumber: {
    alignItems: 'center',
    backgroundColor: colors.surfaceSoft,
    borderRadius: radii.pill,
    height: 36,
    justifyContent: 'center',
    marginRight: spacing.md,
    width: 36,
  },
  stepNumberText: {
    color: colors.primary,
    fontSize: 14,
    fontWeight: '900',
  },
  stepContent: {
    flex: 1,
  },
  stepTitle: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
  },
  stepDescription: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
    marginTop: spacing.xs,
  },
  assignmentCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: radii.lg,
    borderWidth: 1,
    marginBottom: spacing.lg,
    padding: spacing.lg,
  },
  assignmentHeaderRow: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: spacing.md,
    justifyContent: 'space-between',
  },
  assignmentTextBlock: {
    flex: 1,
  },
  assignmentSubject: {
    color: colors.secondary,
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 0.7,
    textTransform: 'uppercase',
  },
  assignmentTopic: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '900',
    marginTop: spacing.xs,
  },
  assignedBadge: {
    backgroundColor: '#dcfce7',
    borderRadius: radii.pill,
    color: colors.success,
    fontSize: 11,
    fontWeight: '900',
    overflow: 'hidden',
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    textTransform: 'uppercase',
  },
  assignmentCompetency: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
    marginTop: spacing.md,
  },
  assignmentMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
    marginTop: spacing.md,
  },
  assignmentMeta: {
    color: colors.text,
    fontSize: 12,
    fontWeight: '700',
  },
  assignmentOpenText: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '900',
    marginTop: spacing.lg,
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
    flex: 1.5,
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'right',
  },
  bottomActionBar: {
    backgroundColor: colors.background,
    paddingBottom: spacing.sm,
    paddingTop: spacing.md,
  },
  pressed: {
    opacity: 0.86,
    transform: [{ scale: 0.99 }],
  },
});
