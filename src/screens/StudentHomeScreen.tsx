import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';
import { MathMessage } from '../components/MathMessage';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as DocumentPicker from 'expo-document-picker';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { AppButton } from '../components/AppButton';
import { AppTextInput } from '../components/AppTextInput';
import { InfoCard } from '../components/InfoCard';
import { TrackedVideoPlayer, VideoProgressSnapshot } from '../components/TrackedVideoPlayer';
import { colors, radii, spacing } from '../constants/theme';
import {
  AssignedIntervention,
  ClassJoinPreview,
  getAssignedInterventions,
  getClassJoinPreview,
  getStudentProfile,
  joinClassFromQr,
  logStudentPortalEvent,
  saveStudentProfile,
  StudentProfile,
} from '../services/studentPortalService';
import {
  AssessmentAttempt,
  AssessmentChoiceLabel,
  AssessmentResult,
  requestFeedback, warmQuiz,
  ensureTutorGreeting,
  getAssessmentHint,
  getStudentLearningState,
  InterventionProgress,
  syncAnswers, queueAnswers, recoverAnswers,
  saveStudentVideoProgress,
  sendMessageToTutor,
  setTutorLanguage,
  startAssessment,
  TutorLanguage,
  TutorMessage,
  TutorSessionState,
} from '../services/studentChatService';
import { StudentSession } from '../types/auth';

type StudentHomeScreenProps = {
  session: StudentSession;
  onLogout: () => void;
  initialClassJoinToken?: string | null;
  onClassJoinHandled?: () => void;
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

export function StudentHomeScreen({ session, onLogout, initialClassJoinToken, onClassJoinHandled }: StudentHomeScreenProps) {
  const [activePage, setActivePage] = useState<StudentPage>('dashboard');
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [profile, setProfile] = useState<StudentProfile>(() => defaultProfile(session));
  const [assignments, setAssignments] = useState<AssignedIntervention[]>([]);
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [classJoinPreview, setClassJoinPreview] = useState<ClassJoinPreview | null>(null);
  const [classJoinName, setClassJoinName] = useState(session.displayName);
  const [classJoinError, setClassJoinError] = useState('');
  const [isCheckingClassJoin, setIsCheckingClassJoin] = useState(false);
  const [isJoiningClass, setIsJoiningClass] = useState(false);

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


  useEffect(()=>{
    if(activePage==='interventionViewer' || !assignments.length) return;
    let active=true;
    let retry:ReturnType<typeof setTimeout>;
    function sync(){
      void recoverAnswers(session,assignments).then(changed=>{
        if(changed && active) void refreshStudentData();
      }).catch(()=>{if(active) retry=setTimeout(sync,12000);});
    }
    sync();
    return ()=>{active=false;clearTimeout(retry);};
  },[assignments,activePage,session.profileId]);

  useEffect(() => {
    if (!initialClassJoinToken) {
      return;
    }

    let active = true;
    setIsCheckingClassJoin(true);
    setClassJoinError('');

    void getClassJoinPreview(session, initialClassJoinToken)
      .then(async (preview) => {
        if (!active) return;
        if (preview.alreadyEnrolled) {
          await refreshStudentData();
          if (!active) return;
          setActivePage('myBuluhaton');
          onClassJoinHandled?.();
          return;
        }

        setClassJoinPreview(preview);
        setClassJoinName(profile.displayName || session.displayName);
      })
      .catch((error) => {
        if (!active) return;
        const message = error instanceof Error ? error.message : 'Unable to open the class QR link.';
        Alert.alert('Class QR link', message);
        onClassJoinHandled?.();
      })
      .finally(() => {
        if (active) setIsCheckingClassJoin(false);
      });

    return () => {
      active = false;
    };
  }, [initialClassJoinToken]);

  async function handleJoinClass() {
    if (!initialClassJoinToken || !classJoinPreview) {
      return;
    }

    const cleanedName = classJoinName.trim();
    if (!cleanedName) {
      setClassJoinError('Please enter your full name.');
      return;
    }

    setIsJoiningClass(true);
    setClassJoinError('');
    try {
      await joinClassFromQr(session, initialClassJoinToken, cleanedName);
      const joinedSection = classJoinPreview.classSection;
      setClassJoinPreview(null);
      await refreshStudentData();
      setActivePage('myBuluhaton');
      onClassJoinHandled?.();
      Alert.alert('Class joined', `${cleanedName} is now enrolled in ${joinedSection}.`);
    } catch (error) {
      setClassJoinError(error instanceof Error ? error.message : 'Unable to join the class.');
    } finally {
      setIsJoiningClass(false);
    }
  }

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
          onLearningCompleted={() => {
            void refreshStudentData().finally(() => openPage('myBuluhaton'));
          }}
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

        {activePage === 'interventionViewer' && !isLoading ? (
          <View style={styles.interventionPageWrap}>{content}</View>
        ) : (
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
          >
            {content}
          </ScrollView>
        )}

        {classJoinPreview ? (
          <ClassJoinModal
            errorMessage={classJoinError}
            fullName={classJoinName}
            isJoining={isJoiningClass}
            preview={classJoinPreview}
            onChangeName={(value) => {
              setClassJoinName(value);
              setClassJoinError('');
            }}
            onJoin={() => void handleJoinClass()}
          />
        ) : null}

        {isCheckingClassJoin ? (
          <View style={styles.joinCheckingBanner}>
            <ActivityIndicator size="small" color={colors.surface} />
            <Text style={styles.joinCheckingText}>Checking your class QR invitation...</Text>
          </View>
        ) : null}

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

type ClassJoinModalProps = {
  preview: ClassJoinPreview;
  fullName: string;
  errorMessage: string;
  isJoining: boolean;
  onChangeName: (value: string) => void;
  onJoin: () => void;
};

function ClassJoinModal({ preview, fullName, errorMessage, isJoining, onChangeName, onJoin }: ClassJoinModalProps) {
  return (
    <Modal animationType="fade" transparent visible onRequestClose={() => undefined}>
      <View style={styles.classJoinOverlay}>
        <View style={styles.classJoinModal}>
          <Text style={styles.classJoinTitle}>Join {preview.classSection}</Text>
          <Text style={styles.classJoinSubtitle}>
            This class includes the intervention “{preview.interventionTopic}”. Confirm your full name to complete enrollment for SY {preview.schoolYearKey.replace('-', ' to ')}.
          </Text>
          <AppTextInput
            autoCapitalize="words"
            label="Full Name"
            onChangeText={onChangeName}
            placeholder="Type your full name here..."
            value={fullName}
          />
          {errorMessage ? <Text style={styles.classJoinError}>{errorMessage}</Text> : null}
          <AppButton disabled={isJoining} title={isJoining ? 'Joining Class...' : 'Join Class'} onPress={onJoin} />
        </View>
      </View>
    </Modal>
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
                <Text style={[styles.assignedBadge, assignment.learningCompleted && styles.completedBadge]}>
                  {assignment.learningCompleted ? 'Completed' : 'Assigned'}
                </Text>
              </View>
              <Text style={styles.assignmentCompetency}>{assignment.competency}</Text>
              <View style={styles.assignmentMetaRow}>
                <Text style={styles.assignmentMeta}>Section: {assignment.classSection}</Text>
                <Text style={styles.assignmentMeta}>SY: {formatSchoolYearKey(assignment.schoolYearKey)}</Text>
              </View>
              <Text style={styles.assignmentOpenText}>
                {assignment.learningCompleted ? `Review completed intervention${assignment.masteryScore ? ` · ${assignment.masteryScore}/15` : ''} →` : 'Select intervention →'}
              </Text>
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
  onLearningCompleted: () => void;
  session: StudentSession;
};

const initialTutorSession: TutorSessionState = {
  stage: 'language_selection',
  completed: false,
  skillGaps: [],
  attemptCount: 0,
};

function StudentInterventionScreen({ assignment, onBackToInbox, onLearningCompleted, session }: StudentInterventionScreenProps) {
  const [progress, setProgress] = useState<InterventionProgress>({
    highestWatchedSeconds: 0,
    durationSeconds: 0,
    progressPercent: 0,
    videoCompleted: false,
  });
  const [initialVideoState, setInitialVideoState] = useState({ highestWatchedSeconds: 0 });
  const [messages, setMessages] = useState<TutorMessage[]>([]);
  const [tutorSession, setTutorSession] = useState<TutorSessionState>(initialTutorSession);
  const [activeAssessment, setActiveAssessment] = useState<AssessmentAttempt | undefined>();
  const [assessmentStarted, setAssessmentStarted] = useState(false);
  const [currentItemIndex, setCurrentItemIndex] = useState(0);
  const [selectedAnswer, setSelectedAnswer] = useState<AssessmentChoiceLabel | undefined>();
  const [assessmentHint, setAssessmentHint] = useState('');
  const [assessmentResult, setAssessmentResult] = useState<AssessmentResult | undefined>();
  const [messageText, setMessageText] = useState('');
  const [isLoadingChat, setIsLoadingChat] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [isAssessmentLoading, setIsAssessmentLoading] = useState(false);
  const [chatError, setChatError] = useState('');
  const lastProgressSaveRef = useRef(0);
  const completionHandledRef = useRef(false);
  const completionRedirectRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chatScrollRef = useRef<ScrollView | null>(null);

  const [syncNote,setSyncNote]=useState('');
  const [videoNote,setVideoNote]=useState('');
  const [offline,setOffline]=useState(false);
  const [quizReady,setQuizReady]=useState(false);
  const [quizFailed,setQuizFailed]=useState(false);
  const preparingLabel='Buluhaton AI is preparing your personalized assessment. Please wait...';
  const retryLabel='Your assessment is taking longer than expected. Please try again. Your learning progress has been saved.';
  const [finishing,setFinishing]=useState(false);
  const [retryLoad,setRetryLoad]=useState(0);
  const failedLoad=useRef(false);
  const sending=useRef(false);
  const starting=useRef(false);
  const saving=useRef(false);
  const lastGraded=useRef('');
  const videoPending=useRef<VideoProgressSnapshot | null>(null);
  const lastVideo=useRef<VideoProgressSnapshot | null>(null);
  const videoKey='buluhaton:video:'+session.profileId+':'+assignment.assignmentId;

  const mounted=useRef(true);
  useEffect(()=>{
    mounted.current=true;
    return ()=>{mounted.current=false;};
  },[]);
  useEffect(()=>{
    let active=true;
    setQuizReady(false);
    setQuizFailed(false);
    if (!progress.videoCompleted || !tutorSession.languagePreference || tutorSession.completed || activeAssessment || isLoadingChat) return;
    const timer=setTimeout(()=>{
      void warmQuiz(assignment,tutorSession).then(()=>{if(active)setQuizReady(true);}).catch(()=>{ /* retry on Start */ });
    },500+Math.random()*5000);
    return ()=>{active=false;clearTimeout(timer);};
  },[assignment.assignmentId,tutorSession.id,tutorSession.attemptCount,tutorSession.languagePreference,progress.videoCompleted,activeAssessment?.id,isLoadingChat,tutorSession.completed]);

  const pendingFeedback=messages.find(m=>m.pendingAttempt)?.pendingAttempt;
  useEffect(()=>{
    if(!pendingFeedback) return;
    let stopped=false;
    let timer:ReturnType<typeof setTimeout>;
    let retries=0;
    function run(){
      void requestFeedback(session,assignment,pendingFeedback!).then(m=>{
        if(!stopped) setMessages(list=>list.map(old=>old.id===m.id?m:old));
      }).catch(()=>{if(!stopped && retries++<2) timer=setTimeout(run,12000*retries);});
    }
    run();
    return ()=>{stopped=true;clearTimeout(timer);};
  },[pendingFeedback]);

  async function synchronize(id:string) {
    try {
      const graded=await syncAnswers(session,id);
      if(!mounted.current) return;
      setSyncNote('');
      if(!graded || lastGraded.current===id) return;
      lastGraded.current=id;
      const {result}=graded;
      setFinishing(false);
      setTutorSession(graded.tutorSession);
      setAssessmentResult(result);
      setMessages(list=>[...list.filter(m=>m.id!==result.feedbackMessage.id),result.feedbackMessage]);
      setActiveAssessment(undefined);
      setAssessmentStarted(false);
      setSelectedAnswer(undefined);
      void requestFeedback(session,assignment,id,graded).catch(()=>undefined);
      void logStudentPortalEvent(session,'assessment_completed',assignment.interventionId,{
        class_id:assignment.classId,attempt_number:result.attemptNumber,score:result.score,
        percentage:result.percentage,passed:result.passed,skill_gaps:result.skillGaps,
      }).catch(()=>undefined);
      if(result.passed) completionRedirectRef.current=setTimeout(onLearningCompleted,3500);
    } catch {
      setSyncNote('Saved on this device. Waiting for the server. Keep this lesson open to sync automatically.');
    }
  }
  useEffect(() => {
    let active = true;
    setIsLoadingChat(true);
    setChatError('');
    setInitialVideoState({ highestWatchedSeconds: 0 });
    completionHandledRef.current = false;
    setAssessmentResult(undefined);

    void getStudentLearningState(session, assignment)
      .then(async (state) => {
        if (!active) return;
        const raw=await AsyncStorage.getItem(videoKey).catch(()=>null);
        if(!active) return;
        if(raw && !state.progress.videoCompleted) {
          const v:VideoProgressSnapshot=JSON.parse(raw);
          if(v.highestWatched>state.progress.highestWatchedSeconds) {
            state.progress.highestWatchedSeconds=v.highestWatched;
            state.progress.progressPercent=v.percentage;
            videoPending.current=v;
            void flushVideo(v);
          }
        }
        failedLoad.current=false;
        if(state.progress.videoCompleted && raw) void AsyncStorage.removeItem(videoKey).catch(()=>undefined);
        setInitialVideoState({ highestWatchedSeconds: state.progress.highestWatchedSeconds });
        setProgress(state.progress);
        setTutorSession(state.tutorSession);

        if (state.activeAssessment) {
          const nextIndex = state.activeAssessment.items.findIndex((item) => !item.studentAnswer);
          setFinishing(nextIndex<0);
          setCurrentItemIndex(nextIndex < 0 ? state.activeAssessment.items.length - 1 : nextIndex);
          setAssessmentStarted(state.activeAssessment.items.some((item) => Boolean(item.studentAnswer)));
          if(nextIndex<0) await queueAnswers(session,state.activeAssessment,true);
          setSelectedAnswer(state.activeAssessment.items[nextIndex < 0 ? state.activeAssessment.items.length - 1 : nextIndex]?.studentAnswer);
        }
        setActiveAssessment(state.activeAssessment);
        if (state.progress.videoCompleted) {
          completionHandledRef.current = true;
          if (state.messages.length > 0) {
            setMessages(state.messages);
          } else {
            const started = await ensureTutorGreeting(session, assignment);
            if (active) {
              setMessages(started.messages);
              setTutorSession(started.tutorSession);
            }
          }
        } else {
          setMessages(state.messages);
        }
      })
      .catch((error) => {
        failedLoad.current=true;
        if (active) setChatError('Lesson unavailable. Reconnecting automatically…');
      })
      .finally(() => {
        if (active) setIsLoadingChat(false);
      });

    return () => {
      active = false;
      if (completionRedirectRef.current) clearTimeout(completionRedirectRef.current);
    };
  }, [assignment.assignmentId, assignment.classId, assignment.interventionId, session.profileId,retryLoad]);

  useEffect(() => {
    if (!progress.videoCompleted) return;
    const timer = setTimeout(() => chatScrollRef.current?.scrollToEnd({ animated: true }), 120);
    return () => clearTimeout(timer);
  }, [messages.length, progress.videoCompleted, activeAssessment?.id, assessmentResult?.attemptId]);

  const updateLocalVideo = useCallback((snapshot: VideoProgressSnapshot) => {
    setProgress((current) => {
      const nextHighest = Math.max(current.highestWatchedSeconds, snapshot.highestWatched);
      const nextDuration = Math.max(current.durationSeconds, snapshot.duration);
      const nextPercent = Math.max(current.progressPercent, snapshot.percentage);
      const meaningfulChange = nextHighest - current.highestWatchedSeconds >= 0.75 || nextDuration !== current.durationSeconds || nextPercent - current.progressPercent >= 0.5;
      if (!meaningfulChange) return current;
      return { ...current, highestWatchedSeconds: nextHighest, durationSeconds: nextDuration, progressPercent: nextPercent };
    });

  }, []);

  const handleVideoCompleted = useCallback(async (snapshot: VideoProgressSnapshot) => {
    if (completionHandledRef.current) return;
    completionHandledRef.current = true;
    setChatError('');
    try {
      const savedProgress = await saveStudentVideoProgress(session, assignment, {
        highestWatchedSeconds: snapshot.highestWatched,
        durationSeconds: snapshot.duration,
        progressPercent: Math.max(95, snapshot.percentage),
        videoCompleted: true,
      });
      const started = await ensureTutorGreeting(session, assignment);
      setProgress(savedProgress);
      setMessages(started.messages);
      setTutorSession(started.tutorSession);
      void logStudentPortalEvent(session, 'intervention_video_completed', assignment.interventionId, {
        class_id: assignment.classId,
        progress_percent: savedProgress.progressPercent,
        highest_watched_seconds: savedProgress.highestWatchedSeconds,
      }).catch(() => undefined);
    } catch (error) {
      completionHandledRef.current = false;
      setChatError(error instanceof Error ? error.message : 'Unable to unlock the AI tutor.');
    }
  }, [assignment, session]);

  const flushVideo=useCallback(async(snapshot:VideoProgressSnapshot)=>{
    if (!snapshot.duration || !snapshot.highestWatched || completionHandledRef.current) return;
    videoPending.current=snapshot;
    try {
      await AsyncStorage.setItem(videoKey,JSON.stringify(snapshot));
    } catch { setVideoNote('Local storage unavailable. Keep this lesson open.'); }
    if(snapshot.percentage>=95) {
      await handleVideoCompleted(snapshot);
      if(!completionHandledRef.current) return;
    } else {
      try {
        await saveStudentVideoProgress(session,assignment,{highestWatchedSeconds:snapshot.highestWatched,durationSeconds:snapshot.duration,progressPercent:snapshot.percentage});
      } catch { setVideoNote('Video progress pending. Retrying automatically.'); return; }
    }
    if(videoPending.current===snapshot){
      videoPending.current=null;
      setVideoNote('');
      void AsyncStorage.removeItem(videoKey).catch(()=>undefined);
    }
  },[videoKey,handleVideoCompleted,assignment,session]);

  const handleVideoProgress=useCallback((snapshot:VideoProgressSnapshot)=>{
    const previous=lastVideo.current;
    lastVideo.current=snapshot;
    updateLocalVideo(snapshot);
    if(snapshot.percentage>=95 || completionHandledRef.current) return;
    if(!snapshot.paused && (previous?.highestWatched===snapshot.highestWatched || Date.now()-lastProgressSaveRef.current<15000)) return;
    lastProgressSaveRef.current=Date.now();
    void flushVideo(snapshot);
  },[flushVideo,updateLocalVideo]);

  useEffect(()=>{
    const id=activeAssessment?.id;
    function retry(){
      const disconnected=Platform.OS==='web' && navigator.onLine===false;
      setOffline(disconnected);
      if(disconnected) return;
      if(failedLoad.current){failedLoad.current=false;setRetryLoad(v=>v+1);}
      if(id) void synchronize(id);
      if(videoPending.current && !completionHandledRef.current) void flushVideo(videoPending.current);
    }
    retry();
    const timer=setInterval(retry,8000);
    if(Platform.OS==='web'){
      window.addEventListener('online',retry);
      window.addEventListener('offline',retry);
    }
    return ()=>{
      clearInterval(timer);
      if(Platform.OS==='web'){
        window.removeEventListener('online',retry);
        window.removeEventListener('offline',retry);
      }
    };
  },[activeAssessment?.id,flushVideo]);
  useEffect(()=>{
    function leave(){
      const v=lastVideo.current;
      if(v && v.percentage<95 && !completionHandledRef.current) void flushVideo(v);
    }
    const listener=AppState.addEventListener('change',state=>{if(state!=='active')leave();});
    if(Platform.OS==='web') window.addEventListener('pagehide',leave);
    return ()=>{
      listener.remove();
      if(Platform.OS==='web') window.removeEventListener('pagehide',leave);
      leave();
    };
  },[flushVideo]);

  async function chooseLanguage(language: TutorLanguage) {
    if (isSending || tutorSession.completed || sending.current) return;
    sending.current=true;
    setIsSending(true);
    setChatError('');
    try {
      const result = await setTutorLanguage(session, assignment, language);
      setMessages((current) => [...current, ...result.messages]);
      setTutorSession(result.tutorSession);
    } catch (error) {
      setChatError(error instanceof Error ? error.message : 'Unable to save the language preference.');
    } finally {
      sending.current=false;
      setIsSending(false);
    }
  }

  async function sendMessage() {
    const trimmed = messageText.trim();
    if (!trimmed || !progress.videoCompleted || isSending || tutorSession.completed || !tutorSession.languagePreference || activeAssessment) return;
    if(sending.current || starting.current) return;
    sending.current=true;
    const optimisticMessage: TutorMessage = {
      id: `pending-${Date.now()}`,
      role: 'student',
      content: trimmed,
      createdAt: new Date().toISOString(),
    };
    setMessageText('');
    setChatError('');
    setIsSending(true);
    setMessages((current) => [...current, optimisticMessage]);

    try {
      const result = await sendMessageToTutor(session, assignment, trimmed, messages, tutorSession);
      setMessages((current) => [
        ...current.filter((message) => message.id !== optimisticMessage.id),
        result.studentMessage,
        result.assistantMessage,
      ]);
      void logStudentPortalEvent(session, 'ai_tutor_question_asked', assignment.interventionId, {
        class_id: assignment.classId,
        question: trimmed,
      }).catch(() => undefined);
      const readyForAssessment = /^(no|none|no questions?|wala|wala na|ready|i am ready|start assessment|begin assessment)[.! ]*$/i.test(trimmed);
      if (readyForAssessment) {
        setTimeout(() => void prepareAssessment(), 250);
      }
    } catch (error) {
      setMessages((current) => current.filter((message) => message.id !== optimisticMessage.id));
      setMessageText(trimmed);
      setChatError(error instanceof Error ? error.message : 'The AI tutor could not answer right now.');
    } finally {
      sending.current=false;
      setIsSending(false);
    }
  }

  async function prepareAssessment() {
    if (isAssessmentLoading || tutorSession.completed || starting.current || sending.current || activeAssessment) return;
    starting.current=true;
    setIsAssessmentLoading(true);
    setChatError('');
    setQuizFailed(false);
    setAssessmentHint('');
    try {
      const result = await startAssessment(session, assignment, tutorSession);
      setAssessmentResult(undefined);
      setTutorSession(result.tutorSession);
      setActiveAssessment(result.assessment);
      const index=result.assessment.items.findIndex(i=>!i.studentAnswer);
      setFinishing(index<0);
      setAssessmentStarted(index!==0);
      setCurrentItemIndex(index<0?14:index);
      setSelectedAnswer(result.assessment.items[index<0?14:index]?.studentAnswer);
    } catch {
      setQuizReady(false);
      setQuizFailed(true);
    } finally {
      starting.current=false;
      setIsAssessmentLoading(false);
    }
  }

  async function requestHint() {
    if (!activeAssessment || isAssessmentLoading) return;
    const item = activeAssessment.items[currentItemIndex];
    if (!item) return;
    setIsAssessmentLoading(true);
    setAssessmentHint('');
    try {
      const hint = await getAssessmentHint(assignment, tutorSession, item);
      setAssessmentHint(hint);
    } catch (error) {
      setChatError(error instanceof Error ? error.message : 'Unable to prepare a hint.');
    } finally {
      setIsAssessmentLoading(false);
    }
  }

  async function submitCurrentAnswer() {
    if(!activeAssessment || !selectedAnswer || saving.current || finishing || isAssessmentLoading) return;
    saving.current=true;
    setChatError('');
    try {
      const items=activeAssessment.items.map((item,i)=>i===currentItemIndex?{...item,studentAnswer:selectedAnswer}:item);
      const updated={...activeAssessment,items};
      const final=currentItemIndex===items.length-1;
      await queueAnswers(session,updated,final);
      setActiveAssessment(updated);
      setAssessmentHint('');
      if(final) setFinishing(true);
      else {
        setCurrentItemIndex(currentItemIndex+1);
        setSelectedAnswer(items[currentItemIndex+1]?.studentAnswer);
      }
      void synchronize(updated.id);
    } catch {
      setChatError('Unable to save on this device. Free up storage and try again.');
    } finally { saving.current=false; }
  }

  if (isLoadingChat) {
    return (
      <View style={styles.chatLoadingState}>
        <ActivityIndicator size="large" />
        <Text style={styles.loadingText}>Preparing your intervention...</Text>
      </View>
    );
  }

  const roundedPercent = Math.min(100, Math.max(0, Math.round(progress.progressPercent)));
  const currentAssessmentItem = activeAssessment?.items[currentItemIndex];
  const readOnly = tutorSession.completed;

  return (
    <View style={styles.chatScreen}>
      {offline || syncNote || videoNote ? <Text accessibilityLiveRegion="polite" style={styles.assessmentInstruction}>{syncNote || videoNote || 'Offline. Saved quiz answers will sync when your connection returns.'}</Text> : null}
      <ScrollView contentContainerStyle={styles.chatMessagesContent} keyboardShouldPersistTaps="handled" ref={chatScrollRef}>
        <View style={styles.assistantVideoBubble}>
          <View style={styles.messageRoleRow}>
            <View style={styles.aiAvatar}><Text style={styles.aiAvatarText}>AI</Text></View>
            <View style={styles.messageRoleTextBlock}>
              <Text style={styles.messageRole}>Buluhaton AI</Text>
              <Text style={styles.messageTime}>First learning message</Text>
            </View>
          </View>
          <Text style={styles.videoMessageTitle}>{progress.videoCompleted ? 'Review the intervention video' : 'Watch the short intervention video'}</Text>
          <Text style={styles.videoMessageDescription}>
            {progress.videoCompleted
              ? 'You have completed the required viewing. The video remains available whenever you need to review the lesson.'
              : 'Watch carefully. The AI tutor will unlock after at least 95% of the video is viewed.'}
          </Text>
          <Text style={styles.videoTopicLabel}>{assignment.topic}</Text>
          <Text style={styles.videoDescription}>{assignment.description}</Text>
          <TrackedVideoPlayer
            alreadyCompleted={progress.videoCompleted}
            initialHighestWatched={initialVideoState.highestWatchedSeconds}
            onCompleted={flushVideo}
            onProgress={handleVideoProgress}
            uri={assignment.videoUri}
          />
          <View style={styles.progressHeaderRow}>
            <Text style={styles.progressLabel}>Video progress</Text>
            <Text style={styles.progressValue}>{progress.videoCompleted ? `${roundedPercent}% completed` : `${roundedPercent}% / 95% required`}</Text>
          </View>
          <View style={styles.progressTrack}><View style={[styles.progressFill, { width: `${Math.min(100, roundedPercent)}%` }]} /></View>
          <View style={styles.linearNotice}>
            <Text style={styles.linearNoticeIcon}>{progress.videoCompleted ? '🔓' : '🔒'}</Text>
            <Text style={styles.linearNoticeText}>
              {progress.videoCompleted ? 'Replay and seeking are available for lesson review.' : 'Skipping ahead is disabled during the first viewing.'}
            </Text>
          </View>
        </View>

        {progress.videoCompleted ? (
          <>
            <View style={styles.videoCompletedBanner}>
              <Text style={styles.videoCompletedIcon}>{readOnly ? '🏆' : '✓'}</Text>
              <View style={styles.videoCompletedTextBlock}>
                <Text style={styles.videoCompletedTitle}>{readOnly ? 'Buluhaton completed' : 'Video completed — AI tutor unlocked'}</Text>
                <Text style={styles.videoCompletedText}>
                  {readOnly ? `${tutorSession.masterySummary || 'You achieved the mastery requirement.'} This learning record is now read-only.` : `Ask questions about ${assignment.topic}, then take the mastery assessment.`}
                </Text>
              </View>
            </View>

            {messages.map((message) => (
              <View key={message.id} style={message.role === 'student' ? styles.studentMessageRow : styles.assistantMessageRow}>
                {message.role === 'assistant' ? <View style={styles.aiAvatarSmall}><Text style={styles.aiAvatarSmallText}>AI</Text></View> : null}
                <View style={message.role === 'student' ? styles.studentBubble : styles.assistantBubble}>
                  <MathMessage style={message.role === 'student' ? styles.studentMessageText : styles.assistantMessageText} content={message.content} />
                  {message.imageUrl ? <Image accessibilityLabel="AI tutor visualization" resizeMode="contain" source={{ uri: message.imageUrl }} style={styles.tutorVisualization} /> : null}
                  <Text style={message.role === 'student' ? styles.studentMessageTime : styles.assistantMessageTime}>
                    {new Date(message.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </Text>
                </View>
              </View>
            ))}

            {!tutorSession.languagePreference && !readOnly ? (
              <View style={styles.languageChoiceCard}>
                <Text style={styles.languageChoiceTitle}>Choose your preferred language</Text>
                <Text style={styles.languageChoiceText}>Your choice will be remembered for this intervention. Academic terms remain in English.</Text>
                <View style={styles.languageChoiceRow}>
                  <AppButton disabled={isSending} title="English" onPress={() => void chooseLanguage('english')} style={styles.languageButton} />
                  <AppButton disabled={isSending} title="Hiligaynon" onPress={() => void chooseLanguage('hiligaynon')} variant="outline" style={styles.languageButton} />
                  <AppButton disabled={isSending} title="Mixed" onPress={() => void chooseLanguage('mixed')} variant="outline" style={styles.languageButton} />
                </View>
              </View>
            ) : null}

            {activeAssessment ? (
              <View style={styles.assessmentCard}>
                {!assessmentStarted ? (
                  <>
                    <Text style={styles.assessmentTitle}>15-Item Mastery Assessment</Text>
                    <Text style={styles.assessmentInstruction}>
                      Answer one situational multiple-choice item at a time. Your answer is saved after each item. Correctness and score will only be revealed after all 15 items are completed. You may request a general hint, but the tutor will not reveal the correct choice.
                    </Text>
                    <Text style={styles.assessmentAttemptLabel}>Attempt {activeAssessment.attemptNumber}</Text>
                    <AppButton title="Begin Assessment" onPress={() => setAssessmentStarted(true)} />
                  </>
                ) : currentAssessmentItem ? (
                  <>
                    <View style={styles.assessmentProgressRow}>
                      <Text style={styles.assessmentAttemptLabel}>Attempt {activeAssessment.attemptNumber}</Text>
                      <Text style={styles.assessmentCounter}>Question {currentItemIndex + 1} of 15</Text>
                    </View>
                    <MathMessage style={styles.assessmentQuestion} content={currentAssessmentItem.question} />
                    {(['A', 'B', 'C', 'D'] as AssessmentChoiceLabel[]).map((label) => (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={label + ". " + currentAssessmentItem.choices[label]}
                        key={label}
                        disabled={finishing} onPress={() => setSelectedAnswer(label)}
                        style={({ pressed }) => [
                          styles.assessmentChoice,
                          selectedAnswer === label && styles.assessmentChoiceSelected,
                          pressed && styles.pressed,
                        ]}
                      >
                        <Text style={[styles.assessmentChoiceLabel, selectedAnswer === label && styles.assessmentChoiceLabelSelected]}>{label}</Text>
                        <MathMessage style={[styles.assessmentChoiceText, selectedAnswer === label && styles.assessmentChoiceTextSelected]} content={currentAssessmentItem.choices[label]} choice />
                      </Pressable>
                    ))}
                    {assessmentHint ? <View style={styles.hintBox}><Text style={styles.hintTitle}>Tutor hint</Text><MathMessage style={styles.hintText} content={assessmentHint} /></View> : null}
                    <View style={styles.assessmentActionRow}>
                      <AppButton disabled={isAssessmentLoading} title={isAssessmentLoading ? 'Preparing...' : 'Need a Hint'} onPress={() => void requestHint()} variant="outline" style={styles.assessmentActionButton} />
                      <AppButton disabled={finishing || !selectedAnswer || isAssessmentLoading} title={finishing ? 'Syncing submission…' : currentItemIndex === 14 ? 'Submit Assessment' : 'Save and Continue'} onPress={() => void submitCurrentAnswer()} style={styles.assessmentActionButton} />
                    </View>
                  </>
                ) : null}
              </View>
            ) : null}

            {assessmentResult ? (
              <View style={[styles.assessmentResultCard, assessmentResult.passed && styles.assessmentResultPassed]}>
                <Text style={styles.assessmentResultTitle}>{assessmentResult.passed ? 'Mastery Achieved' : 'Guided Review Needed'}</Text>
                <Text style={styles.assessmentScore}>{assessmentResult.score}/15 ({assessmentResult.percentage}%)</Text>
                {assessmentResult.incorrectItems.length > 0 ? (
                  <>
                    <Text style={styles.reviewHeading}>Items to review</Text>
                    {assessmentResult.incorrectItems.map((item) => (
                      <View key={item.itemNumber} style={styles.reviewItem}>
                        <MathMessage style={styles.reviewItemTitle} content={`Item ${item.itemNumber} · ${item.skill}`} />
                        <Text style={styles.reviewItemText}>Your answer: {item.selectedAnswer}</Text>
                        <MathMessage style={styles.reviewItemText} content={`Correct answer: ${item.correctAnswer} — ${item.correctAnswerText}`} />
                        <MathMessage style={styles.reviewExplanation} content={item.explanation} />
                      </View>
                    ))}
                  </>
                ) : <Text style={styles.reviewExplanation}>You answered all items correctly.</Text>}
                {!assessmentResult.passed && (quizFailed || isAssessmentLoading) ? (
                  <Text accessibilityLiveRegion="polite" style={styles.assessmentPromptText}>{quizFailed ? retryLabel : preparingLabel}</Text>
                ) : null}
                {!assessmentResult.passed ? (
                  <View style={styles.assessmentActionRow}>
                    <AppButton disabled={isAssessmentLoading} title="Review with Tutor" onPress={() => setAssessmentResult(undefined)} variant="outline" style={styles.assessmentActionButton} />
                    <AppButton disabled={isAssessmentLoading} title={quizFailed ? 'Try Again' : 'Take Another Assessment'} onPress={() => void prepareAssessment()} style={styles.assessmentActionButton} />
                  </View>
                ) : <Text style={styles.redirectText}>Congratulations. Returning to My Buluhaton, where this intervention will be marked Completed...</Text>}
              </View>
            ) : null}

            {tutorSession.languagePreference && !activeAssessment && !assessmentResult && !readOnly ? (
              <View style={styles.assessmentPromptCard}>
                <Text style={styles.assessmentPromptTitle}>{quizReady && !quizFailed ? 'Your assessment is ready.' : 'Ready to check your mastery?'}</Text>
                <Text accessibilityLiveRegion="polite" style={styles.assessmentPromptText}>
                  {isAssessmentLoading ? preparingLabel : quizFailed ? retryLabel : 'Continue asking questions, or begin a new 15-item assessment when you are ready.'}
                </Text>
                <AppButton disabled={isAssessmentLoading} title={quizFailed ? 'Try Again' : 'Start 15-Item Assessment'} onPress={() => void prepareAssessment()} />
              </View>
            ) : null}

            {isSending ? (
              <View style={styles.assistantMessageRow}>
                <View style={styles.aiAvatarSmall}><Text style={styles.aiAvatarSmallText}>AI</Text></View>
                <View style={styles.typingBubble}><ActivityIndicator size="small" /><Text style={styles.typingText}>Buluhaton AI is thinking...</Text></View>
              </View>
            ) : null}
          </>
        ) : null}
        {chatError ? <Text style={styles.chatErrorText}>{chatError}</Text> : null}
      </ScrollView>

      <View style={styles.chatComposerWrap}>
        {!progress.videoCompleted ? (
          <View style={styles.lockedComposerNotice}><Text style={styles.lockedComposerText}>🔒 Finish watching at least 95% of the video to unlock the AI tutor.</Text></View>
        ) : !tutorSession.languagePreference && !readOnly ? (
          <View style={styles.lockedComposerNotice}><Text style={styles.lockedComposerText}>Choose your preferred language before sending a message.</Text></View>
        ) : activeAssessment ? (
          <View style={styles.lockedComposerNotice}><Text style={styles.lockedComposerText}>Assessment mode is active. Answer the current item or request a general hint.</Text></View>
        ) : readOnly ? (
          <View style={styles.lockedComposerNotice}><Text style={styles.lockedComposerText}>🏆 This completed intervention is read-only. You may still review the video and conversation.</Text></View>
        ) : null}
        <View style={styles.chatComposerRow}>
          <TextInput
            accessibilityLabel="Message Buluhaton AI"
            editable={progress.videoCompleted && Boolean(tutorSession.languagePreference) && !isSending && !activeAssessment && !readOnly}
            multiline
            onChangeText={setMessageText}
            onSubmitEditing={() => void sendMessage()}
            placeholder={readOnly ? 'Intervention completed' : progress.videoCompleted ? 'Ask Buluhaton AI about this lesson...' : 'Chat is locked until the video is completed'}
            placeholderTextColor={colors.muted}
            style={[styles.chatInput, (!progress.videoCompleted || activeAssessment || readOnly) && styles.chatInputLocked]}
            value={messageText}
          />
          <Pressable
            accessibilityLabel="Send message"
            accessibilityRole="button"
            disabled={!progress.videoCompleted || !tutorSession.languagePreference || !messageText.trim() || isSending || Boolean(activeAssessment) || readOnly}
            onPress={() => void sendMessage()}
            style={({ pressed }) => [
              styles.sendButton,
              (!progress.videoCompleted || !tutorSession.languagePreference || !messageText.trim() || isSending || activeAssessment || readOnly) && styles.sendButtonDisabled,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.sendButtonText}>➤</Text>
          </Pressable>
        </View>
        <Pressable accessibilityRole="button" onPress={onBackToInbox} style={({ pressed }) => [styles.backToInboxButton, pressed && styles.pressed]}>
          <Text style={styles.backToInboxText}>← Back to My Buluhaton</Text>
        </Pressable>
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
  interventionPageWrap: {
    alignSelf: 'center',
    flex: 1,
    maxWidth: 760,
    width: '100%',
  },
  chatScreen: {
    backgroundColor: colors.background,
    flex: 1,
    width: '100%',
  },
  chatLoadingState: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    minHeight: 360,
  },
  chatMessagesContent: {
    paddingBottom: spacing.xl,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.lg,
  },
  assistantVideoBubble: {
    alignSelf: 'stretch',
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: radii.lg,
    borderWidth: 1,
    padding: spacing.lg,
  },
  messageRoleRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
  },
  aiAvatar: {
    alignItems: 'center',
    backgroundColor: colors.primary,
    borderRadius: radii.pill,
    height: 38,
    justifyContent: 'center',
    width: 38,
  },
  aiAvatarText: {
    color: colors.surface,
    fontSize: 13,
    fontWeight: '900',
  },
  messageRoleTextBlock: {
    flex: 1,
  },
  messageRole: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '900',
  },
  messageTime: {
    color: colors.muted,
    fontSize: 11,
    marginTop: 2,
  },
  videoMessageTitle: {
    color: colors.text,
    fontSize: 21,
    fontWeight: '900',
    marginTop: spacing.lg,
  },
  videoMessageDescription: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 21,
    marginTop: spacing.sm,
  },
  videoTopicLabel: {
    color: colors.primary,
    fontSize: 16,
    fontWeight: '900',
    marginTop: spacing.lg,
  },
  videoDescription: {
    color: colors.text,
    fontSize: 14,
    lineHeight: 21,
    marginBottom: spacing.md,
    marginTop: spacing.xs,
  },
  progressHeaderRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: spacing.lg,
  },
  progressLabel: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '800',
  },
  progressValue: {
    color: colors.primary,
    fontSize: 12,
    fontWeight: '900',
  },
  progressTrack: {
    backgroundColor: colors.surfaceSoft,
    borderRadius: radii.pill,
    height: 10,
    marginTop: spacing.sm,
    overflow: 'hidden',
  },
  progressFill: {
    backgroundColor: colors.primary,
    borderRadius: radii.pill,
    height: '100%',
  },
  linearNotice: {
    alignItems: 'flex-start',
    backgroundColor: '#fff7ed',
    borderColor: '#fed7aa',
    borderRadius: radii.md,
    borderWidth: 1,
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
    padding: spacing.md,
  },
  linearNoticeIcon: {
    fontSize: 15,
  },
  linearNoticeText: {
    color: '#9a3412',
    flex: 1,
    fontSize: 12,
    lineHeight: 18,
  },
  videoCompletedBanner: {
    alignItems: 'center',
    backgroundColor: '#ecfdf5',
    borderColor: '#a7f3d0',
    borderRadius: radii.lg,
    borderWidth: 1,
    flexDirection: 'row',
    gap: spacing.md,
    marginBottom: spacing.xl,
    padding: spacing.md,
  },
  videoCompletedIcon: {
    alignItems: 'center',
    backgroundColor: colors.success,
    borderRadius: radii.pill,
    color: colors.surface,
    fontSize: 16,
    fontWeight: '900',
    overflow: 'hidden',
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  videoCompletedTextBlock: {
    flex: 1,
  },
  videoCompletedTitle: {
    color: '#065f46',
    fontSize: 14,
    fontWeight: '900',
  },
  videoCompletedText: {
    color: '#047857',
    fontSize: 12,
    marginTop: 3,
  },
  assistantMessageRow: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: spacing.md,
    maxWidth: '92%',
  },
  studentMessageRow: {
    alignSelf: 'flex-end',
    marginBottom: spacing.md,
    maxWidth: '84%',
  },
  aiAvatarSmall: {
    alignItems: 'center',
    backgroundColor: colors.primary,
    borderRadius: radii.pill,
    height: 30,
    justifyContent: 'center',
    width: 30,
  },
  aiAvatarSmallText: {
    color: colors.surface,
    fontSize: 10,
    fontWeight: '900',
  },
  assistantBubble: {
    minWidth: 0,
    flexGrow: 1,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: radii.lg,
    borderTopLeftRadius: 4,
    borderWidth: 1,
    flexShrink: 1,
    padding: spacing.md,
  },
  studentBubble: {
    backgroundColor: colors.primary,
    borderRadius: radii.lg,
    borderBottomRightRadius: 4,
    padding: spacing.md,
  },
  assistantMessageText: {
    color: colors.text,
    fontSize: 14,
    lineHeight: 21,
  },
  studentMessageText: {
    color: colors.surface,
    fontSize: 14,
    lineHeight: 21,
  },
  assistantMessageTime: {
    color: colors.muted,
    fontSize: 10,
    marginTop: spacing.xs,
  },
  studentMessageTime: {
    color: '#dbeafe',
    fontSize: 10,
    marginTop: spacing.xs,
    textAlign: 'right',
  },
  typingBubble: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: radii.lg,
    borderTopLeftRadius: 4,
    borderWidth: 1,
    flexDirection: 'row',
    gap: spacing.sm,
    padding: spacing.md,
  },
  typingText: {
    color: colors.muted,
    fontSize: 13,
  },
  chatErrorText: {
    backgroundColor: '#fee2e2',
    borderRadius: radii.md,
    color: '#b91c1c',
    fontSize: 13,
    lineHeight: 19,
    marginTop: spacing.sm,
    padding: spacing.md,
  },
  chatComposerWrap: {
    backgroundColor: colors.surface,
    borderTopColor: colors.border,
    borderTopWidth: 1,
    paddingBottom: Platform.OS === 'ios' ? spacing.lg : spacing.md,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
  },
  lockedComposerNotice: {
    backgroundColor: colors.surfaceSoft,
    borderRadius: radii.md,
    marginBottom: spacing.sm,
    padding: spacing.sm,
  },
  lockedComposerText: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center',
  },
  chatComposerRow: {
    alignItems: 'flex-end',
    flexDirection: 'row',
    gap: spacing.sm,
  },
  chatInput: {
    backgroundColor: colors.background,
    borderColor: colors.border,
    borderRadius: radii.lg,
    borderWidth: 1,
    color: colors.text,
    flex: 1,
    fontSize: 14,
    maxHeight: 120,
    minHeight: 48,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  chatInputLocked: {
    backgroundColor: colors.surfaceSoft,
    color: colors.muted,
  },
  sendButton: {
    alignItems: 'center',
    backgroundColor: colors.primary,
    borderRadius: radii.pill,
    height: 48,
    justifyContent: 'center',
    width: 48,
  },
  sendButtonDisabled: {
    backgroundColor: '#bfdbfe',
  },
  sendButtonText: {
    color: colors.surface,
    fontSize: 19,
    fontWeight: '900',
  },
  backToInboxButton: {
    alignItems: 'center',
    marginTop: spacing.sm,
    paddingVertical: spacing.xs,
  },
  backToInboxText: {
    color: colors.primary,
    fontSize: 12,
    fontWeight: '900',
  },
  classJoinOverlay: {
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.58)',
    flex: 1,
    justifyContent: 'center',
    padding: spacing.xl,
  },
  classJoinModal: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: radii.lg,
    borderWidth: 1,
    maxWidth: 520,
    padding: spacing.xl,
    width: '100%',
  },
  classJoinTitle: {
    color: colors.text,
    fontSize: 22,
    fontWeight: '900',
  },
  classJoinSubtitle: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 21,
    marginBottom: spacing.lg,
    marginTop: spacing.sm,
  },
  classJoinError: {
    backgroundColor: '#fee2e2',
    borderRadius: radii.md,
    color: colors.danger,
    fontSize: 13,
    fontWeight: '800',
    marginBottom: spacing.md,
    padding: spacing.md,
  },
  joinCheckingBanner: {
    alignItems: 'center',
    alignSelf: 'center',
    backgroundColor: colors.primaryDark,
    borderRadius: radii.pill,
    bottom: spacing.xl,
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    position: 'absolute',
    zIndex: 500,
  },
  joinCheckingText: {
    color: colors.surface,
    fontSize: 13,
    fontWeight: '900',
  },
  tutorVisualization: {
    borderRadius: radii.md,
    height: 280,
    marginTop: spacing.md,
    width: '100%',
  },
  languageChoiceCard: {
    backgroundColor: '#eff6ff',
    borderColor: '#93c5fd',
    borderRadius: radii.lg,
    borderWidth: 1,
    marginVertical: spacing.md,
    padding: spacing.lg,
  },
  languageChoiceTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '900',
  },
  languageChoiceText: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 19,
    marginTop: spacing.xs,
  },
  languageChoiceRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  languageButton: {
    flexGrow: 1,
    minWidth: 110,
  },
  assessmentCard: {
    backgroundColor: colors.surface,
    borderColor: '#60a5fa',
    borderRadius: radii.lg,
    borderWidth: 2,
    marginVertical: spacing.md,
    padding: spacing.lg,
  },
  assessmentTitle: {
    color: colors.primaryDark,
    fontSize: 20,
    fontWeight: '900',
  },
  assessmentInstruction: {
    color: colors.text,
    fontSize: 14,
    lineHeight: 21,
    marginVertical: spacing.md,
  },
  assessmentAttemptLabel: {
    color: colors.primaryDark,
    fontSize: 13,
    fontWeight: '900',
    marginBottom: spacing.md,
  },
  assessmentProgressRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  assessmentCounter: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '800',
  },
  assessmentQuestion: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '800',
    lineHeight: 25,
    marginBottom: spacing.md,
  },
  assessmentChoice: {
    alignItems: 'flex-start',
    backgroundColor: '#f8fafc',
    borderColor: colors.border,
    borderRadius: radii.md,
    borderWidth: 1,
    flexDirection: 'row',
    gap: spacing.md,
    marginBottom: spacing.sm,
    padding: spacing.md,
  },
  assessmentChoiceSelected: {
    backgroundColor: colors.primaryDark,
    borderColor: colors.primaryDark,
  },
  assessmentChoiceLabel: {
    color: colors.primaryDark,
    fontSize: 14,
    fontWeight: '900',
  },
  assessmentChoiceLabelSelected: {
    color: colors.surface,
  },
  assessmentChoiceText: {
    color: colors.text,
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
  },
  assessmentChoiceTextSelected: {
    color: colors.surface,
  },
  hintBox: {
    backgroundColor: '#fffbeb',
    borderColor: '#fbbf24',
    borderRadius: radii.md,
    borderWidth: 1,
    marginVertical: spacing.md,
    padding: spacing.md,
  },
  hintTitle: {
    color: '#92400e',
    fontSize: 13,
    fontWeight: '900',
  },
  hintText: {
    color: '#78350f',
    fontSize: 13,
    lineHeight: 20,
    marginTop: spacing.xs,
  },
  assessmentActionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  assessmentActionButton: {
    flexGrow: 1,
    minWidth: 150,
  },
  assessmentResultCard: {
    backgroundColor: '#fff7ed',
    borderColor: '#fb923c',
    borderRadius: radii.lg,
    borderWidth: 2,
    marginVertical: spacing.md,
    padding: spacing.lg,
  },
  assessmentResultPassed: {
    backgroundColor: '#ecfdf5',
    borderColor: '#10b981',
  },
  assessmentResultTitle: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '900',
  },
  assessmentScore: {
    color: colors.primaryDark,
    fontSize: 24,
    fontWeight: '900',
    marginVertical: spacing.sm,
  },
  reviewHeading: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '900',
    marginBottom: spacing.sm,
    marginTop: spacing.md,
  },
  reviewItem: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: radii.md,
    borderWidth: 1,
    marginBottom: spacing.sm,
    padding: spacing.md,
  },
  reviewItemTitle: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '900',
  },
  reviewItemText: {
    color: colors.muted,
    fontSize: 12,
    marginTop: 4,
  },
  reviewExplanation: {
    color: colors.text,
    fontSize: 13,
    lineHeight: 19,
    marginTop: spacing.sm,
  },
  redirectText: {
    color: '#047857',
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 19,
    marginTop: spacing.md,
  },
  assessmentPromptCard: {
    backgroundColor: '#eef2ff',
    borderColor: '#818cf8',
    borderRadius: radii.lg,
    borderWidth: 1,
    marginVertical: spacing.md,
    padding: spacing.lg,
  },
  assessmentPromptTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '900',
  },
  assessmentPromptText: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 19,
    marginBottom: spacing.md,
    marginTop: spacing.xs,
  },
  completedBadge: {
    backgroundColor: '#047857',
  },
  pressed: {
    opacity: 0.86,
    transform: [{ scale: 0.99 }],
  },
});
