import { MathMessage } from '../components/MathMessage';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as Clipboard from 'expo-clipboard';
import * as DocumentPicker from 'expo-document-picker';
import { ActivityIndicator, Alert, Dimensions, Image, Linking, Modal, Platform, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { AppButton } from '../components/AppButton';
import { AppTextInput } from '../components/AppTextInput';
import { InfoCard } from '../components/InfoCard';
import { ScreenShell } from '../components/ScreenShell';
import { colors, radii, spacing } from '../constants/theme';
import {
  createIntervention,
  createSubject,
  deleteIntervention,
  deleteSubject,
  getInterventions,
  getSubjects,
  updateIntervention,
  updateSubject,
  setInterventionOwner,
} from '../services/interventionService';
import {
  createStudentRecord,
  deleteClassRecord,
  deleteStudentRecord,
  getAdminLearningAnalytics,
  getClassDetailAnalytics,
  getAdminProfile,
  getClassLearningResults,
  getClassRecords,
  getSchoolYear,
  getStudentRecords,
  saveAdminProfile,
  saveClassRecord,
  saveSchoolYear,
  setAdminDataOwner,
} from '../services/adminDataService';
import { AdminSession } from '../types/auth';
import { Intervention, InterventionInput, Subject, VideoSourceType } from '../types/intervention';
import { downloadClassResultDocx } from '../utils/classResultDocx';
import { normalizeText } from '../utils/validation';

const MAX_VIDEO_BYTES = 1024 * 1024 * 1024;

type AdminHomeScreenProps = {
  session: AdminSession;
  onLogout: () => void;
};

type AdminPage =
  | 'dashboard'
  | 'createIntervention'
  | 'yourInterventions'
  | 'analytics'
  | 'interventionViewer'
  | 'classes'
  | 'myClasses'
  | 'myStudents'
  | 'addClass'
  | 'classDetails'
  | 'classDownload'
  | 'settings'
  | 'profile';

type AdminProfile = {
  displayName: string;
  school: string;
  roleTitle: string;
  department: string;
  profileImageUri?: string;
};

type SchoolYear = {
  beginningYear: number;
  endingYear: number;
};

type StudentRecord = {
  id: string;
  studentCode?: string;
  email?: string;
  fullName: string;
  section?: string;
  createdAt: string;
  updatedAt: string;
};

type ClassRecord = {
  id: string;
  schoolYearKey: string;
  section: string;
  interventionId: string;
  interventionTopic: string;
  joinToken: string;
  studentIds: string[];
  createdAt: string;
  updatedAt: string;
};

type ClassInput = {
  section: string;
  interventionId: string;
  studentIds: string[];
};

type InterventionFormState = {
  subjectId: string;
  topic: string;
  competency: string;
  description: string;
  videoSourceType: VideoSourceType;
  videoUri: string;
  videoName: string;
  videoSizeBytes?: number;
};

const emptyFormState: InterventionFormState = {
  subjectId: '',
  topic: '',
  competency: '',
  description: '',
  videoSourceType: 'file',
  videoUri: '',
  videoName: '',
  videoSizeBytes: undefined,
};

const menuItems: Array<{ icon: string; label: string; page: Exclude<AdminPage, 'dashboard' | 'createIntervention' | 'yourInterventions' | 'analytics' | 'interventionViewer'> }> = [
  { icon: '👤', label: 'Profile', page: 'profile' },
  { icon: '🏫', label: 'Classes', page: 'classes' },
  { icon: '⚙️', label: 'Settings', page: 'settings' },
];

function getDefaultProfile(session: AdminSession): AdminProfile {
  return {
    displayName: session.displayName,
    school: 'Editable soon',
    roleTitle: 'Admin / Teacher',
    department: 'Editable soon',
  };
}

function getDefaultSchoolYear(): SchoolYear {
  const currentYear = new Date().getFullYear();
  return {
    beginningYear: currentYear,
    endingYear: currentYear + 1,
  };
}


function makeSchoolYearKey(schoolYear: SchoolYear) {
  return `${schoolYear.beginningYear}-${schoolYear.endingYear}`;
}

function formatSchoolYear(schoolYear: SchoolYear) {
  return `SY: ${schoolYear.beginningYear} to ${schoolYear.endingYear}`;
}

function getClassIntervention(classRecord: ClassRecord, interventions: Intervention[]) {
  return interventions.find((intervention) => intervention.id === classRecord.interventionId) ?? null;
}

export function AdminHomeScreen({ session, onLogout }: AdminHomeScreenProps) {
  const [activePage, setActivePage] = useState<AdminPage>('dashboard');
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [interventions, setInterventions] = useState<Intervention[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [selectedInterventionId, setSelectedInterventionId] = useState<string | null>(null);
  const [editingIntervention, setEditingIntervention] = useState<Intervention | null>(null);
  const [profile, setProfile] = useState<AdminProfile>(() => getDefaultProfile(session));
  const [schoolYear, setSchoolYear] = useState<SchoolYear>(() => getDefaultSchoolYear());
  const [classRecords, setClassRecords] = useState<ClassRecord[]>([]);
  const [studentRecords, setStudentRecords] = useState<StudentRecord[]>([]);
  const [selectedClassId, setSelectedClassId] = useState<string | null>(null);
  const [editingClass, setEditingClass] = useState<ClassRecord | null>(null);

  const selectedIntervention = useMemo(
    () => interventions.find((intervention) => intervention.id === selectedInterventionId) ?? null,
    [interventions, selectedInterventionId],
  );

  const selectedClassRecord = useMemo(
    () => classRecords.find((classRecord) => classRecord.id === selectedClassId) ?? null,
    [classRecords, selectedClassId],
  );

  async function refreshInterventions() {
    const storedInterventions = await getInterventions();
    setInterventions(storedInterventions);
  }

  async function refreshSubjects() {
    const storedSubjects = await getSubjects();
    setSubjects(storedSubjects);
  }

  async function refreshProfile() {
    const storedProfile = await getAdminProfile(session.displayName);
    setProfile({ ...getDefaultProfile(session), ...storedProfile });
  }

  async function refreshClassRecords() {
    const storedRecords = await getClassRecords();
    setClassRecords(storedRecords);
  }

  async function refreshStudentRecords() {
    const storedRecords = await getStudentRecords();
    setStudentRecords(storedRecords);
  }

  async function refreshSchoolYear() {
    const storedSchoolYear = await getSchoolYear(getDefaultSchoolYear());
    setSchoolYear(storedSchoolYear);
  }

  async function handleSchoolYearChange(nextSchoolYear: SchoolYear) {
    setSchoolYear(nextSchoolYear);
    await saveSchoolYear(nextSchoolYear);
  }

  async function handleCreateSubject(name: string) {
    await createSubject(name);
    await refreshSubjects();
  }

  async function handleUpdateSubject(id: string, name: string) {
    await updateSubject(id, name);
    await refreshSubjects();
    await refreshInterventions();
  }

  async function handleDeleteSubject(subject: Subject) {
    await deleteSubject(subject.id);
    await refreshSubjects();
    await refreshInterventions();
  }

  async function handleSaveProfile(nextProfile: AdminProfile) {
    const cleanedProfile = {
      displayName: normalizeText(nextProfile.displayName) || session.displayName,
      school: normalizeText(nextProfile.school) || 'Editable soon',
      roleTitle: normalizeText(nextProfile.roleTitle) || 'Admin / Teacher',
      department: normalizeText(nextProfile.department) || 'Editable soon',
      profileImageUri: nextProfile.profileImageUri,
    };
    const savedProfile = await saveAdminProfile(cleanedProfile);
    setProfile(savedProfile);
    Alert.alert('Profile updated', 'Your profile details were saved to Supabase.');
  }

  useEffect(() => {
    setInterventionOwner(session.profileId);
    setAdminDataOwner(session.profileId);
    void refreshInterventions();
    void refreshSubjects();
    void refreshProfile();
    void refreshSchoolYear();
    void refreshClassRecords();
    void refreshStudentRecords();
  }, []);

  function openPage(page: AdminPage) {
    setActivePage(page);
    setIsMenuOpen(false);
  }

  function openCreateIntervention() {
    setEditingIntervention(null);
    openPage('createIntervention');
  }

  function openEditIntervention(intervention: Intervention) {
    setEditingIntervention(intervention);
    openPage('createIntervention');
  }

  function openInterventionViewer(intervention: Intervention) {
    setSelectedInterventionId(intervention.id);
    openPage('interventionViewer');
  }

  async function handleSaveIntervention(input: InterventionInput) {
    if (editingIntervention) {
      await updateIntervention(editingIntervention.id, input);
      await refreshInterventions();
      setEditingIntervention(null);
      Alert.alert('Intervention updated', 'Your intervention has been updated successfully.');
      openPage('yourInterventions');
      return;
    }

    await createIntervention(input);
    await refreshInterventions();
    Alert.alert('Intervention created', 'The intervention was created successfully.');
    openPage('yourInterventions');
  }

  async function handleDeleteIntervention(intervention: Intervention) {
    await deleteIntervention(intervention.id);
    await refreshInterventions();
  }


  function openAddClass() {
    setEditingClass(null);
    setSelectedClassId(null);
    openPage('addClass');
  }

  function openEditClass(classRecord: ClassRecord) {
    setEditingClass(classRecord);
    setSelectedClassId(classRecord.id);
    openPage('addClass');
  }

  function openClassDetails(classRecord: ClassRecord) {
    setSelectedClassId(classRecord.id);
    openPage('classDetails');
  }

  function openClassDownload(classRecord: ClassRecord) {
    setSelectedClassId(classRecord.id);
    openPage('classDownload');
  }

  async function handleSaveClass(input: ClassInput) {
    const selectedInterventionForClass = interventions.find((intervention) => intervention.id === input.interventionId);
    if (!selectedInterventionForClass) {
      Alert.alert('Missing intervention', 'Please choose an intervention for this class.');
      return;
    }

    const savedClass = await saveClassRecord({
      id: editingClass?.id,
      schoolYearKey: makeSchoolYearKey(schoolYear),
      section: input.section,
      interventionId: input.interventionId,
      interventionTopic: selectedInterventionForClass.topic,
      studentIds: input.studentIds,
    });

    await refreshClassRecords();
    setSelectedClassId(savedClass.id);
    setEditingClass(null);
    openPage('myClasses');
  }

  async function handleDeleteClass(classRecord: ClassRecord) {
    await deleteClassRecord(classRecord.id);
    await refreshClassRecords();
    if (selectedClassId === classRecord.id) {
      setSelectedClassId(null);
    }
  }

  async function handleCreateStudent(input: Omit<StudentRecord, 'id' | 'createdAt' | 'updatedAt'>) {
    await createStudentRecord(input);
    await refreshStudentRecords();
  }

  async function handleDeleteStudent(student: StudentRecord) {
    await deleteStudentRecord(student.id);
    await refreshStudentRecords();
    await refreshClassRecords();
  }

  return (
    <ScreenShell>
      <View style={styles.topBar}>
        <View>
          <Pressable
            accessibilityLabel="Open admin menu"
            accessibilityRole="button"
            onPress={() => setIsMenuOpen((currentValue) => !currentValue)}
            style={({ pressed }) => [styles.menuButton, pressed && styles.pressed]}
          >
            <View style={styles.menuLine} />
            <View style={styles.menuLine} />
            <View style={styles.menuLine} />
          </Pressable>

          {isMenuOpen ? (
            <View style={styles.dropdownPanel}>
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
            </View>
          ) : null}
        </View>

        <View style={styles.profileCorner}>
          <ProfileAvatar profile={profile} />
        </View>
      </View>

      {activePage === 'dashboard' ? (
        <AdminDashboard
          interventions={interventions}
          profile={profile}
          session={session}
          subjects={subjects}
          onCreateIntervention={openCreateIntervention}
          onOpenInterventions={() => openPage('yourInterventions')}
        />
      ) : activePage === 'createIntervention' ? (
        <CreateInterventionScreen
          editingIntervention={editingIntervention}
          subjects={subjects}
          onBackToDashboard={() => openPage('dashboard')}
          onCancelEdit={() => {
            setEditingIntervention(null);
            openPage('yourInterventions');
          }}
          onSave={handleSaveIntervention}
        />
      ) : activePage === 'yourInterventions' ? (
        <YourInterventionsScreen
          interventions={interventions}
          subjects={subjects}
          onBackToDashboard={() => openPage('dashboard')}
          onCreate={openCreateIntervention}
          onCreateSubject={handleCreateSubject}
          onDelete={handleDeleteIntervention}
          onDeleteSubject={handleDeleteSubject}
          onEdit={openEditIntervention}
          onOpenViewer={openInterventionViewer}
          onUpdateSubject={handleUpdateSubject}
        />
      ) : activePage === 'analytics' ? (
        <AnalyticsScreen interventions={interventions} subjects={subjects} onBackToDashboard={() => openPage('dashboard')} />
      ) : activePage === 'interventionViewer' && selectedIntervention ? (
        <InterventionViewerScreen intervention={selectedIntervention} onBack={() => openPage('yourInterventions')} onBackToDashboard={() => openPage('dashboard')} />
      ) : activePage === 'profile' ? (
        <ProfileScreen profile={profile} session={session} onBackToDashboard={() => openPage('dashboard')} onSave={handleSaveProfile} />
      ) : activePage === 'classes' ? (
        <ClassesScreen
          schoolYear={schoolYear}
          onBackToDashboard={() => openPage('dashboard')}
          onOpenMyClasses={() => openPage('myClasses')}
          onOpenMyStudents={() => openPage('myStudents')}
          onSchoolYearChange={handleSchoolYearChange}
        />
      ) : activePage === 'myClasses' ? (
        <MyClassesScreen
          classRecords={classRecords}
          onBackToDashboard={() => openPage('dashboard')}
          interventions={interventions}
          schoolYear={schoolYear}
          onAddClass={openAddClass}
          onBack={() => openPage('classes')}
          onDeleteClass={handleDeleteClass}
          onDownloadClass={openClassDownload}
          onEditClass={openEditClass}
          onOpenClass={openClassDetails}
        />
      ) : activePage === 'addClass' ? (
        <AddClassScreen
          editingClass={editingClass}
          onBackToDashboard={() => openPage('dashboard')}
          interventions={interventions}
          schoolYear={schoolYear}
          students={studentRecords}
          onBack={() => {
            setEditingClass(null);
            openPage('myClasses');
          }}
          onSave={handleSaveClass}
        />
      ) : activePage === 'classDetails' && selectedClassRecord ? (
        <ClassDetailsScreen
          classRecord={selectedClassRecord}
          onBackToDashboard={() => openPage('dashboard')}
          interventions={interventions}
          onBack={() => openPage('myClasses')}
        />
      ) : activePage === 'classDownload' && selectedClassRecord ? (
        <ClassDownloadScreen
          classRecord={selectedClassRecord}
          onBackToDashboard={() => openPage('dashboard')}
          interventions={interventions}
          schoolYear={schoolYear}
          students={studentRecords}
          onBack={() => openPage('myClasses')}
        />
      ) : activePage === 'myStudents' ? (
        <MyStudentsScreen
          schoolYear={schoolYear}
          classRecords={classRecords}
          onBackToDashboard={() => openPage('dashboard')}
          students={studentRecords}
          onCreateStudent={handleCreateStudent}
          onDeleteStudent={handleDeleteStudent}
          onBack={() => openPage('classes')}
        />
      ) : (
        <AdminMenuPage page={activePage as 'settings'} onBackToDashboard={() => openPage('dashboard')} />
      )}
    </ScreenShell>
  );
}

type ProfileAvatarProps = {
  profile: AdminProfile;
};

function ProfileAvatar({ profile }: ProfileAvatarProps) {
  if (profile.profileImageUri) {
    return <Image source={{ uri: profile.profileImageUri }} style={styles.profileImage} />;
  }

  return (
    <View style={styles.profileInitialsCircle}>
      <Text style={styles.profileInitials}>{getInitials(profile.displayName)}</Text>
    </View>
  );
}

function getInitials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return 'AI';
  }
  return words.slice(0, 2).map((word) => word[0]?.toUpperCase()).join('');
}

type AdminDashboardProps = {
  interventions: Intervention[];
  profile: AdminProfile;
  session: AdminSession;
  subjects: Subject[];
  onCreateIntervention: () => void;
  onOpenInterventions: () => void;
};

function AdminDashboard({ interventions, profile, subjects, onCreateIntervention, onOpenInterventions }: AdminDashboardProps) {
  const adminModules = [
    {
      title: 'Create Interventions',
      description: 'Upload a video or attach a video link, then add the topic, competency, and description for learners.',
      badge: 'Create',
      onPress: onCreateIntervention,
    },
    {
      title: 'Your Interventions',
      description: 'Review, edit, delete, and open the interventions you have created.',
      badge: `${subjects.length} subjects · ${interventions.length} saved`,
      onPress: onOpenInterventions,
    },
  ];

  return (
    <>
      <View style={styles.header}>
        <Text style={styles.eyebrow}>Admin Portal</Text>
        <Text style={styles.title}>Welcome to Buluhaton AI, {profile.displayName}!</Text>
        <Text style={styles.subtitle}>
          This is an AI-powered microlearning platform that provides personalized intervention through short, bite-sized, focused learning activities and an intelligent tutor that guides learners step by step.
        </Text>
      </View>

      <InfoCard title="Intervention Section" description="Create, manage, and monitor your student's progress using these tools...">
        <View style={styles.moduleList}>
          {adminModules.map((module) => (
            <Pressable
              accessibilityRole="button"
              key={module.title}
              onPress={module.onPress}
              style={({ pressed }) => [styles.moduleCard, pressed && styles.pressed]}
            >
              <Text style={styles.moduleTitle}>{module.title}</Text>
              <Text style={styles.moduleDescription}>{module.description}</Text>
              <Text style={styles.moduleStatus}>{module.badge}</Text>
            </Pressable>
          ))}
        </View>
      </InfoCard>
    </>
  );
}


type PageHeaderProps = {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  onBackToDashboard: () => void;
};

function PageHeader({ eyebrow, title, subtitle, onBackToDashboard }: PageHeaderProps) {
  return (
    <View style={styles.pageHeaderSticky}>
      <View style={styles.pageTitleRow}>
        <View style={styles.pageTitleTextBlock}>
          {eyebrow ? <Text style={styles.eyebrow}>{eyebrow}</Text> : null}
          <Text numberOfLines={2} style={styles.title}>{title}</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={onBackToDashboard}
          style={({ pressed }) => [styles.backTopButton, styles.pageHeaderBackButton, pressed && styles.pressed]}
        >
          <Text style={styles.backTopText}>🏠 Back to Dashboard</Text>
        </Pressable>
      </View>
      {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
    </View>
  );
}

type CreateInterventionScreenProps = {
  editingIntervention: Intervention | null;
  subjects: Subject[];
  onBackToDashboard: () => void;
  onCancelEdit: () => void;
  onSave: (input: InterventionInput) => Promise<void>;
};

function CreateInterventionScreen({ editingIntervention, subjects, onBackToDashboard, onCancelEdit, onSave }: CreateInterventionScreenProps) {
  const [form, setForm] = useState<InterventionFormState>(() =>
    editingIntervention
      ? {
          subjectId: editingIntervention.subjectId,
          topic: editingIntervention.topic,
          competency: editingIntervention.competency,
          description: editingIntervention.description,
          videoSourceType: editingIntervention.videoSourceType,
          videoUri: editingIntervention.videoUri,
          videoName: editingIntervention.videoName ?? '',
          videoSizeBytes: editingIntervention.videoSizeBytes,
        }
      : emptyFormState,
  );
  const [errorMessage, setErrorMessage] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  function updateForm<K extends keyof InterventionFormState>(key: K, value: InterventionFormState[K]) {
    setForm((currentForm) => ({ ...currentForm, [key]: value }));
    setErrorMessage('');
  }

  async function pickVideoFile() {
    const result = await DocumentPicker.getDocumentAsync({
      copyToCacheDirectory: true,
      multiple: false,
      type: 'video/*',
    });

    if (result.canceled) {
      return;
    }

    const asset = result.assets[0];

    if (asset.size && asset.size > MAX_VIDEO_BYTES) {
      setErrorMessage('The selected video is larger than 1 GB. Please choose a smaller file or attach a link instead.');
      return;
    }

    setForm((currentForm) => ({
      ...currentForm,
      videoSourceType: 'file',
      videoUri: asset.uri,
      videoName: asset.name ?? 'Selected video file',
      videoSizeBytes: asset.size,
    }));
    setErrorMessage('');
  }

  async function handleSubmit() {
    const topic = normalizeText(form.topic);
    const competency = normalizeText(form.competency);
    const description = normalizeText(form.description);
    const videoUri = normalizeText(form.videoUri);
    const selectedSubject = subjects.find((subject) => subject.id === form.subjectId);

    if (!selectedSubject) {
      setErrorMessage('Please select a subject before creating the intervention. You can create subjects from Your Interventions.');
      return;
    }

    if (!topic || !competency || !description) {
      setErrorMessage('Please complete the topic, competency, and description.');
      return;
    }

    if (!videoUri) {
      setErrorMessage('Please upload a video file or attach a video link.');
      return;
    }

    if (form.videoSourceType === 'link' && !/^https?:\/\//i.test(videoUri)) {
      setErrorMessage('Please enter a valid video link that starts with http:// or https://.');
      return;
    }

    if (form.videoSizeBytes && form.videoSizeBytes > MAX_VIDEO_BYTES) {
      setErrorMessage('The selected video is larger than 1 GB.');
      return;
    }

    setIsSaving(true);
    try {
      await onSave({
        subjectId: selectedSubject.id,
        subjectName: selectedSubject.name,
        topic,
        competency,
        description,
        videoSourceType: form.videoSourceType,
        videoUri,
        videoName: form.videoSourceType === 'file' ? form.videoName || 'Selected video file' : undefined,
        videoSizeBytes: form.videoSourceType === 'file' ? form.videoSizeBytes : undefined,
      });
      setForm(emptyFormState);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to save intervention.';
      setErrorMessage(message);
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <>
      <PageHeader
        onBackToDashboard={onBackToDashboard}
        title={editingIntervention ? 'Update Intervention' : 'Create a New Intervention'}
        subtitle="Upload a video file up to 1 GB or attach a video link, then describe the learning purpose."
      />

      <InfoCard title="Subject" description="Choose the subject where this intervention will be grouped. Subjects are created from Your Interventions.">
        {subjects.length === 0 ? (
          <Text style={styles.emptyText}>No subjects yet. Go to Your Interventions and create a subject first.</Text>
        ) : (
          <View style={styles.subjectPicker}>
            {subjects.map((subject) => (
              <Pressable
                accessibilityRole="button"
                key={subject.id}
                onPress={() => updateForm('subjectId', subject.id)}
                style={({ pressed }) => [
                  styles.subjectChip,
                  form.subjectId === subject.id && styles.subjectChipActive,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={[styles.subjectChipText, form.subjectId === subject.id && styles.subjectChipTextActive]}>
                  {subject.name}
                </Text>
              </Pressable>
            ))}
          </View>
        )}
      </InfoCard>

      <InfoCard title="Video Source" description="Choose whether this intervention uses an uploaded video file or an online video link.">
        <View style={styles.segmentedControl}>
          <Pressable
            accessibilityRole="button"
            onPress={() => updateForm('videoSourceType', 'file')}
            style={[styles.segmentButton, form.videoSourceType === 'file' && styles.segmentButtonActive]}
          >
            <Text style={[styles.segmentText, form.videoSourceType === 'file' && styles.segmentTextActive]}>Upload Video</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => updateForm('videoSourceType', 'link')}
            style={[styles.segmentButton, form.videoSourceType === 'link' && styles.segmentButtonActive]}
          >
            <Text style={[styles.segmentText, form.videoSourceType === 'link' && styles.segmentTextActive]}>Attach Link</Text>
          </Pressable>
        </View>

        {form.videoSourceType === 'file' ? (
          <View>
            <AppButton title="Choose Video File" onPress={pickVideoFile} variant="outline" />
            {form.videoUri ? (
              <View style={styles.selectedFileBox}>
                <Text style={styles.selectedFileTitle}>{form.videoName || 'Selected video file'}</Text>
                <Text style={styles.selectedFileMeta}>{formatBytes(form.videoSizeBytes)} selected</Text>
              </View>
            ) : null}
          </View>
        ) : (
          <AppTextInput
            autoCapitalize="none"
            keyboardType="url"
            label="Video Link"
            onChangeText={(value) => updateForm('videoUri', value)}
            placeholder="https://example.com/video"
            value={form.videoUri}
          />
        )}
      </InfoCard>

      <InfoCard title="Intervention Details" description="These details will appear in Your Interventions and in the student viewer screen.">
        <AppTextInput label="Topic" onChangeText={(value) => updateForm('topic', value)} placeholder="Type the topic here..." value={form.topic} />
        <AppTextInput label="Competency" onChangeText={(value) => updateForm('competency', value)} placeholder="Indicate the learning objectives here..." value={form.competency} />
        <AppTextInput
          label="Description"
          multiline
          numberOfLines={5}
          onChangeText={(value) => updateForm('description', value)}
          placeholder="Briefly describe what students should learn from the video."
          style={styles.textArea}
          textAlignVertical="top"
          value={form.description}
        />
      </InfoCard>

      {errorMessage ? <Text style={styles.errorBanner}>{errorMessage}</Text> : null}

      <View style={styles.bottomActionBar}>
        <View style={styles.bottomActionButtonRow}>
          {editingIntervention ? <AppButton title="← Back" onPress={onCancelEdit} variant="outline" style={styles.bottomActionButton} /> : null}
          <AppButton
            disabled={isSaving}
            title={editingIntervention ? 'Save Changes' : 'Create Intervention'}
            onPress={handleSubmit}
            style={styles.bottomActionButton}
          />
        </View>
      </View>
      <View style={styles.bottomActionSpacer} />
    </>
  );
}

type YourInterventionsScreenProps = {
  interventions: Intervention[];
  subjects: Subject[];
  onBackToDashboard: () => void;
  onCreate: () => void;
  onCreateSubject: (name: string) => Promise<void>;
  onDelete: (intervention: Intervention) => Promise<void>;
  onDeleteSubject: (subject: Subject) => Promise<void>;
  onEdit: (intervention: Intervention) => void;
  onOpenViewer: (intervention: Intervention) => void;
  onUpdateSubject: (id: string, name: string) => Promise<void>;
};

function YourInterventionsScreen({
  interventions,
  subjects,
  onBackToDashboard,
  onCreate,
  onCreateSubject,
  onDelete,
  onDeleteSubject,
  onEdit,
  onOpenViewer,
  onUpdateSubject,
}: YourInterventionsScreenProps) {
  const [deleteInterventionTarget, setDeleteInterventionTarget] = useState<Intervention | null>(null);
  const [deleteSubjectTarget, setDeleteSubjectTarget] = useState<Subject | null>(null);
  const [editingSubject, setEditingSubject] = useState<Subject | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [subjectName, setSubjectName] = useState('');
  const [editSubjectName, setEditSubjectName] = useState('');
  const [subjectError, setSubjectError] = useState('');
  const [isCreatingSubject, setIsCreatingSubject] = useState(false);

  const groupedInterventions = useMemo(() => {
    return subjects.map((subject) => ({
      subject,
      interventions: interventions.filter((intervention) => intervention.subjectId === subject.id),
    }));
  }, [interventions, subjects]);

  async function handleCreateSubject() {
    const trimmedName = normalizeText(subjectName);

    if (!trimmedName) {
      setSubjectError('Please enter a subject name.');
      return;
    }

    setIsCreatingSubject(true);
    setSubjectError('');

    try {
      await onCreateSubject(trimmedName);
      setSubjectName('');
      Alert.alert('Subject created', `${trimmedName} is now available for your interventions.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to create subject.';
      setSubjectError(message);
    } finally {
      setIsCreatingSubject(false);
    }
  }

  function beginEditSubject(subject: Subject) {
    setEditingSubject(subject);
    setEditSubjectName(subject.name);
    setSubjectError('');
  }

  async function saveSubjectEdit() {
    if (!editingSubject) {
      return;
    }

    const trimmedName = normalizeText(editSubjectName);
    if (!trimmedName) {
      setSubjectError('Please enter a subject name.');
      return;
    }

    try {
      await onUpdateSubject(editingSubject.id, trimmedName);
      setEditingSubject(null);
      setEditSubjectName('');
      Alert.alert('Subject updated', 'The subject name has been updated.');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to update subject.';
      setSubjectError(message);
    }
  }

  async function confirmDeleteIntervention() {
    if (!deleteInterventionTarget) {
      return;
    }

    setIsDeleting(true);
    try {
      await onDelete(deleteInterventionTarget);
      setDeleteInterventionTarget(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to delete intervention.';
      Alert.alert('Delete failed', message);
    } finally {
      setIsDeleting(false);
    }
  }

  async function confirmDeleteSubject() {
    if (!deleteSubjectTarget) {
      return;
    }

    setIsDeleting(true);
    try {
      await onDeleteSubject(deleteSubjectTarget);
      setDeleteSubjectTarget(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to delete subject.';
      Alert.alert('Delete failed', message);
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <>
      <PageHeader
        onBackToDashboard={onBackToDashboard}
        title="Manage Interventions"
        subtitle="Create subjects, group interventions under each subject, then edit, delete, and preview your prepared interventions."
      />

      <InfoCard title="Subjects" description="Create a subject first, then assign each intervention to a subject for proper consolidation.">
        {editingSubject ? (
          <View style={styles.subjectEditPanel}>
            <AppTextInput label="Edit Subject Name" onChangeText={setEditSubjectName} value={editSubjectName} />
            <View style={styles.pageButtonRow}>
              <AppButton title="Cancel" onPress={() => setEditingSubject(null)} variant="outline" style={styles.pageButton} />
              <AppButton title="Save Subject" onPress={saveSubjectEdit} style={styles.pageButton} />
            </View>
          </View>
        ) : (
          <>
            <AppTextInput
              label="Subject Name"
              onChangeText={(value) => {
                setSubjectName(value);
                setSubjectError('');
              }}
              placeholder="Example: General Mathematics"
              value={subjectName}
            />
            <AppButton disabled={isCreatingSubject} title="Create Subject" onPress={handleCreateSubject} />
          </>
        )}

        {subjectError ? <Text style={styles.errorBanner}>{subjectError}</Text> : null}

        {subjects.length > 0 ? (
          <View style={styles.subjectSummaryList}>
            {subjects.map((subject) => {
              const interventionCount = interventions.filter((intervention) => intervention.subjectId === subject.id).length;
              return (
                <View key={subject.id} style={styles.subjectManageRow}>
                  <View style={styles.subjectManageTextBlock}>
                    <Text style={styles.subjectSummaryText}>{subject.name}</Text>
                    <Text style={styles.subjectManageMeta}>{interventionCount} intervention{interventionCount === 1 ? '' : 's'}</Text>
                  </View>
                  <View style={styles.subjectManageActions}>
                    <IconActionButton icon="✎" label="Edit Subject" onPress={() => beginEditSubject(subject)} />
                    <IconActionButton danger icon="🗑" label="Delete Subject" onPress={() => setDeleteSubjectTarget(subject)} />
                  </View>
                </View>
              );
            })}
          </View>
        ) : null}
      </InfoCard>

      {interventions.length === 0 ? (
        <InfoCard title="No interventions yet" description="Use the Create New button at the bottom center to upload a video or attach a video link." />
      ) : (
        <View style={styles.interventionList}>
          {groupedInterventions.map(({ subject, interventions: subjectInterventions }) => (
            <View key={subject.id} style={styles.subjectGroup}>
              <View style={styles.subjectGroupHeader}>
                <Text style={styles.subjectGroupTitle}>{subject.name}</Text>
                <Text style={styles.subjectGroupCount}>{subjectInterventions.length} intervention{subjectInterventions.length === 1 ? '' : 's'}</Text>
              </View>

              {subjectInterventions.length === 0 ? (
                <View style={styles.emptySubjectBox}>
                  <Text style={styles.emptyText}>No interventions assigned to this subject yet.</Text>
                </View>
              ) : (
                subjectInterventions.map((intervention) => (
                  <View key={intervention.id} style={styles.interventionCard}>
                    <View style={styles.cardActionRow}>
                      <IconActionButton icon="▶" label="Open" onPress={() => onOpenViewer(intervention)} />
                      <IconActionButton icon="✎" label="Edit" onPress={() => onEdit(intervention)} />
                      <IconActionButton danger icon="🗑" label="Delete" onPress={() => setDeleteInterventionTarget(intervention)} />
                    </View>

                    <Text style={styles.interventionTitle}>{intervention.topic}</Text>
                    <Text style={styles.interventionMeta}>{intervention.competency}</Text>
                    <Text style={styles.interventionDescription}>{intervention.description}</Text>
                    <InfoRow inverse label="Video Source" value={intervention.videoSourceType === 'file' ? intervention.videoName || 'Uploaded file' : 'Attached link'} />
                    <InfoRow inverse label="Created" value={new Date(intervention.createdAt).toLocaleString()} />
                    <InfoRow inverse label="Updated" value={new Date(intervention.updatedAt).toLocaleString()} />
                  </View>
                ))
              )}
            </View>
          ))}
        </View>
      )}

      <View style={styles.bottomActionBar}>
        <AppButton title="Create New" onPress={onCreate} style={styles.bottomActionButton} />
      </View>
      <View style={styles.bottomActionSpacer} />

      {deleteInterventionTarget ? (
        <DeleteConfirmationPanel
          description={`This will permanently remove "${deleteInterventionTarget.topic}" from your Supabase records. This action cannot be undone.`}
          isDeleting={isDeleting}
          onCancel={() => setDeleteInterventionTarget(null)}
          onConfirm={confirmDeleteIntervention}
          title="Delete intervention?"
        />
      ) : null}

      {deleteSubjectTarget ? (
        <DeleteConfirmationPanel
          description={`This will permanently remove the subject "${deleteSubjectTarget.name}" and all interventions under it. This action cannot be undone.`}
          isDeleting={isDeleting}
          onCancel={() => setDeleteSubjectTarget(null)}
          onConfirm={confirmDeleteSubject}
          title="Delete subject?"
        />
      ) : null}

    </>
  );
}

type IconActionButtonProps = {
  danger?: boolean;
  icon: string;
  label: string;
  onPress: () => void;
};

function IconActionButton({ danger = false, icon, label, onPress }: IconActionButtonProps) {
  const [isHovered, setIsHovered] = useState(false);

  return (
    <View style={styles.iconActionWrapper}>
      {isHovered ? <Text style={styles.iconTooltip}>{label}</Text> : null}
      <Pressable
        accessibilityLabel={label}
        accessibilityRole="button"
        onHoverIn={() => setIsHovered(true)}
        onHoverOut={() => setIsHovered(false)}
        onPress={(event) => {
          event.stopPropagation();
          onPress();
        }}
        style={({ pressed }) => [
          styles.iconActionButton,
          danger && styles.iconActionButtonDanger,
          pressed && styles.pressed,
        ]}
      >
        <Text style={[styles.iconActionText, danger && styles.iconActionTextDanger]}>{icon}</Text>
      </Pressable>
    </View>
  );
}

type InterventionViewerScreenProps = {
  intervention: Intervention;
  onBack: () => void;
  onBackToDashboard: () => void;
};

function InterventionViewerScreen({ intervention, onBack, onBackToDashboard }: InterventionViewerScreenProps) {
  async function openVideo() {
    const canOpen = await Linking.canOpenURL(intervention.videoUri);

    if (!canOpen) {
      Alert.alert('Unable to open video', 'The selected file or link cannot be opened on this device.');
      return;
    }

    await Linking.openURL(intervention.videoUri);
  }

  return (
    <>
      <PageHeader
        eyebrow="Intervention Viewer"
        onBackToDashboard={onBackToDashboard}
        title={intervention.topic}
        subtitle="Preview the intervention details and open the learning video."
      />

      <InfoCard title="Learning Details" description={intervention.description} badge={intervention.videoSourceType === 'file' ? 'File' : 'Link'}>
        <InfoRow label="Subject" value={intervention.subjectName} />
        <InfoRow label="Competency" value={intervention.competency} />
        <InfoRow label="Created" value={new Date(intervention.createdAt).toLocaleString()} />
      </InfoCard>

      <InfoCard title="Video" description="Open the attached intervention video or link for review.">
        <AppButton title="Open Video" onPress={openVideo} />
      </InfoCard>

      <View style={styles.bottomActionBar}>
        <View style={styles.bottomActionButtonRow}>
          <AppButton title="← Back" onPress={onBack} variant="outline" style={styles.bottomActionButton} />
        </View>
      </View>
      <View style={styles.bottomActionSpacer} />
    </>
  );
}

type DeleteConfirmationPanelProps = {
  description: string;
  isDeleting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  title: string;
};

function DeleteConfirmationPanel({ description, isDeleting, onCancel, onConfirm, title }: DeleteConfirmationPanelProps) {
  return (
    <Modal animationType="fade" transparent visible onRequestClose={() => undefined}>
      <View style={styles.confirmOverlay}>
        <View accessibilityRole="alert" style={styles.confirmModal}>
          <Text style={styles.confirmTitle}>{title}</Text>
          <Text style={styles.confirmSubtitle}>{description}</Text>
          <View style={styles.pageButtonRow}>
            <AppButton disabled={isDeleting} title="Cancel" onPress={onCancel} variant="outline" style={styles.pageButton} />
            <AppButton disabled={isDeleting} title={isDeleting ? 'Deleting...' : 'Delete'} onPress={onConfirm} style={styles.pageButton} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

type ClassQrPanelProps = {
  classRecord: ClassRecord;
  intervention: Intervention | null;
  onClose: () => void;
};

function ClassQrPanel({ classRecord, intervention, onClose }: ClassQrPanelProps) {
  const deepLink = makeClassJoinDeepLink(classRecord.joinToken);
  const qrImageUrl = `https://api.qrserver.com/v1/create-qr-code/?size=320x320&data=${encodeURIComponent(deepLink)}`;
  const topic = intervention?.topic ?? classRecord.interventionTopic;

  async function shareQrCode() {
    try {
      await Share.share({
        title: `Join ${classRecord.section} in Buluhaton AI`,
        message: `Buluhaton AI Class: ${classRecord.section}
Intervention: ${topic}
Join link: ${deepLink}
QR code image: ${qrImageUrl}`,
        url: qrImageUrl,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to open share options.';
      Alert.alert('Share failed', message);
    }
  }

  async function copyJoinLink() {
    await Clipboard.setStringAsync(deepLink);
    Alert.alert('Link copied', 'The class join link was copied to your clipboard.');
  }

  return (
    <Modal animationType="fade" transparent visible onRequestClose={onClose}>
      <View style={styles.qrOverlay}>
        <View style={styles.qrModal}>
          <Text style={styles.qrTitle}>Class QR Code</Text>
          <Text style={styles.qrSubtitle}>
            Students who scan this code will sign in with Google, confirm their full name, and automatically join this class.
          </Text>
          <InfoRow label="Section" value={classRecord.section} />
          <InfoRow label="Intervention" value={topic} />
          <Text style={styles.qrLink}>{deepLink}</Text>
          <Image accessibilityLabel="Generated class QR code" source={{ uri: qrImageUrl }} style={styles.qrImage} />
          <View style={styles.qrButtonGrid}>
            <AppButton title="Close" onPress={onClose} variant="outline" style={styles.pageButton} />
            <AppButton title="Copy Link" onPress={copyJoinLink} variant="outline" style={styles.pageButton} />
            <AppButton title="Share" onPress={shareQrCode} style={styles.pageButton} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

type AnalyticsScreenProps = {
  interventions: Intervention[];
  subjects: Subject[];
  onBackToDashboard: () => void;
};

function AnalyticsScreen({ interventions, subjects, onBackToDashboard }: AnalyticsScreenProps) {
  const fileCount = interventions.filter((intervention) => intervention.videoSourceType === 'file').length;
  const linkCount = interventions.filter((intervention) => intervention.videoSourceType === 'link').length;
  const [learningAnalytics, setLearningAnalytics] = useState({
    totalAttempts: 0,
    completedLearners: 0,
    inProgressLearners: 0,
    averagePercentage: 0,
  });
  const [isLoadingAnalytics, setIsLoadingAnalytics] = useState(true);
  const [analyticsError, setAnalyticsError] = useState('');

  useEffect(() => {
    let active = true;
    setIsLoadingAnalytics(true);
    getAdminLearningAnalytics()
      .then((data) => {
        if (active) setLearningAnalytics(data);
      })
      .catch((error) => {
        if (active) setAnalyticsError(error instanceof Error ? error.message : 'Unable to load learning analytics.');
      })
      .finally(() => {
        if (active) setIsLoadingAnalytics(false);
      });
    return () => { active = false; };
  }, []);

  return (
    <>
      <PageHeader
        eyebrow="Analytics"
        onBackToDashboard={onBackToDashboard}
        title="Intervention Summary"
        subtitle="Review current intervention records and live mastery-assessment results saved in Supabase."
      />

      <InfoCard title="Intervention Records" description="These counts come from interventions saved in Supabase." badge="Live">
        <InfoRow label="Total Interventions" value={String(interventions.length)} />
        <InfoRow label="Uploaded Video Files" value={String(fileCount)} />
        <InfoRow label="Attached Video Links" value={String(linkCount)} />
        <InfoRow label="Subjects" value={String(subjects.length)} />
      </InfoCard>

      <InfoCard title="Learner Mastery" description="These values use actual AI-tutor assessment attempts and completion records." badge="Supabase">
        {isLoadingAnalytics ? <ActivityIndicator size="small" /> : null}
        {analyticsError ? <Text style={styles.emptyText}>{analyticsError}</Text> : null}
        {!isLoadingAnalytics && !analyticsError ? (
          <>
            <InfoRow label="Assessment Attempts" value={String(learningAnalytics.totalAttempts)} />
            <InfoRow label="Completed Learners" value={String(learningAnalytics.completedLearners)} />
            <InfoRow label="In-progress Learners" value={String(learningAnalytics.inProgressLearners)} />
            <InfoRow label="Average Assessment Rating" value={`${learningAnalytics.averagePercentage}%`} />
          </>
        ) : null}
      </InfoCard>
    </>
  );
}

type ProfileScreenProps = {
  profile: AdminProfile;
  session: AdminSession;
  onBackToDashboard: () => void;
  onSave: (profile: AdminProfile) => Promise<void>;
};

function ProfileScreen({ profile, session, onBackToDashboard, onSave }: ProfileScreenProps) {
  const [form, setForm] = useState(profile);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    setForm(profile);
  }, [profile]);

  function updateForm<K extends keyof AdminProfile>(key: K, value: AdminProfile[K]) {
    setForm((currentForm) => ({ ...currentForm, [key]: value }));
  }

  async function pickProfileImage() {
    const result = await DocumentPicker.getDocumentAsync({
      copyToCacheDirectory: true,
      multiple: false,
      type: 'image/*',
    });

    if (result.canceled) {
      return;
    }

    updateForm('profileImageUri', result.assets[0].uri);
  }

  async function saveProfile() {
    setIsSaving(true);
    try {
      await onSave(form);
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="Profile"
        onBackToDashboard={onBackToDashboard}
        title="Admin Profile"
        subtitle="Update your profile picture and prepare your editable school profile details."
      />

      <InfoCard title="Profile Picture" description="Select an image from your device to display on the admin dashboard.">
        <View style={styles.profileEditorRow}>
          <ProfileAvatar profile={form} />
          <View style={styles.profileEditorButtonWrap}>
            <AppButton title="Choose Profile Picture" onPress={pickProfileImage} variant="outline" />
          </View>
        </View>
      </InfoCard>

      <InfoCard title="Editable Profile Details" description="These details are saved to Supabase and shown in your admin dashboard.">
        <AppTextInput label="Name" onChangeText={(value) => updateForm('displayName', value)} value={form.displayName} />
        <AppTextInput label="School" onChangeText={(value) => updateForm('school', value)} value={form.school} />
        <AppTextInput label="Role" onChangeText={(value) => updateForm('roleTitle', value)} value={form.roleTitle} />
        <AppTextInput label="Department" onChangeText={(value) => updateForm('department', value)} value={form.department} />
        <AppButton disabled={isSaving} title={isSaving ? 'Saving...' : 'Save Profile'} onPress={saveProfile} />
      </InfoCard>

      <InfoCard title="Admin Session" description="This version saves profile details, interventions, classes, students, and logs to Supabase." badge="Supabase">
        <InfoRow label="Email" value={session.email} />
        <InfoRow label="Signed In" value={new Date(session.loggedInAt).toLocaleString()} />
        <InfoRow label="Data Source" value={session.source === 'supabase' ? 'Supabase Auth + Database' : 'Supabase'} />
        {session.profileId ? <InfoRow label="Profile ID" value={session.profileId} /> : null}
      </InfoCard>
    </>
  );
}

type ClassesScreenProps = {
  schoolYear: SchoolYear;
  onBackToDashboard: () => void;
  onOpenMyClasses: () => void;
  onOpenMyStudents: () => void;
  onSchoolYearChange: (schoolYear: SchoolYear) => Promise<void>;
};

function ClassesScreen({ schoolYear, onBackToDashboard, onOpenMyClasses, onOpenMyStudents, onSchoolYearChange }: ClassesScreenProps) {
  return (
    <>
      <PageHeader
        onBackToDashboard={onBackToDashboard}
        title="Class Management"
        subtitle="Set the school year, then manage your class sections and student lists."
      />

      <InfoCard title="School Year" description="Choose the beginning and ending year for your classroom records.">
        <View style={styles.schoolYearPanel}>
          <Text style={styles.schoolYearLabel}>SY: {schoolYear.beginningYear} to {schoolYear.endingYear}</Text>
          <View style={styles.yearDropdownRow}>
            <YearDropdown
              label="Beginning Year"
              selectedYear={schoolYear.beginningYear}
              onSelect={(year) => onSchoolYearChange({ ...schoolYear, beginningYear: year })}
            />
            <YearDropdown
              label="Ending Year"
              selectedYear={schoolYear.endingYear}
              onSelect={(year) => onSchoolYearChange({ ...schoolYear, endingYear: year })}
            />
          </View>
        </View>

        <View style={styles.classMenuButtonRow}>
          <AppButton title="My Classes" onPress={onOpenMyClasses} style={styles.classMenuButton} />
          <AppButton title="My Students" onPress={onOpenMyStudents} style={styles.classMenuButton} />
        </View>
      </InfoCard>
    </>
  );
}

type YearDropdownProps = {
  label: string;
  selectedYear: number;
  onSelect: (year: number) => void;
};

function YearDropdown({ label, selectedYear, onSelect }: YearDropdownProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [anchorRect, setAnchorRect] = useState<{ height: number; width: number; x: number; y: number } | null>(null);
  const buttonRef = useRef<View>(null);
  const scrollRef = useRef<ScrollView>(null);
  const currentYear = new Date().getFullYear();
  const years = useMemo(() => {
    const startYear = currentYear - 75;
    const endYear = currentYear + 75;
    return Array.from({ length: endYear - startYear + 1 }, (_, index) => startYear + index);
  }, [currentYear]);
  const selectedIndex = Math.max(0, years.indexOf(selectedYear));

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const timer = setTimeout(() => {
      scrollRef.current?.scrollTo({ animated: false, y: Math.max(0, selectedIndex * 42 - 84) });
    }, 50);

    return () => clearTimeout(timer);
  }, [isOpen, selectedIndex]);

  function openDropdown() {
    if (isOpen) {
      setIsOpen(false);
      return;
    }

    buttonRef.current?.measureInWindow((x, y, width, height) => {
      setAnchorRect({ height, width, x, y });
      setIsOpen(true);
    });
  }

  const windowWidth = Dimensions.get('window').width;
  const dropdownWidth = Math.max(anchorRect?.width ?? 180, 160);
  const dropdownLeft = Math.min(Math.max(anchorRect?.x ?? 24, 12), windowWidth - dropdownWidth - 12);
  const dropdownTop = (anchorRect?.y ?? 120) + (anchorRect?.height ?? 48) + 6;

  return (
    <View style={styles.yearDropdownWrapper}>
      <Text style={styles.yearDropdownLabel}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        onPress={openDropdown}
        ref={buttonRef}
        style={({ pressed }) => [styles.yearDropdownButton, pressed && styles.pressed]}
      >
        <Text style={styles.yearDropdownButtonText}>{selectedYear}</Text>
        <Text style={styles.yearDropdownChevron}>{isOpen ? '⌃' : '⌄'}</Text>
      </Pressable>

      <Modal animationType="fade" transparent visible={isOpen} onRequestClose={() => setIsOpen(false)}>
        <View style={styles.yearDropdownModalRoot}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close year dropdown" onPress={() => setIsOpen(false)} style={StyleSheet.absoluteFill} />
          <View style={[styles.yearDropdownModalList, { left: dropdownLeft, top: dropdownTop, width: dropdownWidth }]}>
            <ScrollView ref={scrollRef} nestedScrollEnabled style={styles.yearDropdownScroll}>
              {years.map((year) => (
                <Pressable
                  accessibilityRole="button"
                  key={year}
                  onPress={() => {
                    onSelect(year);
                    setIsOpen(false);
                  }}
                  style={({ pressed }) => [
                    styles.yearOption,
                    selectedYear === year && styles.yearOptionActive,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={[styles.yearOptionText, selectedYear === year && styles.yearOptionTextActive]}>{year}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}


type SchoolYearPageProps = {
  schoolYear: SchoolYear;
  onBackToDashboard: () => void;
};

type MyClassesScreenProps = SchoolYearPageProps & {
  classRecords: ClassRecord[];
  onBack: () => void;
  interventions: Intervention[];
  onAddClass: () => void;
  onDeleteClass: (classRecord: ClassRecord) => Promise<void>;
  onDownloadClass: (classRecord: ClassRecord) => void;
  onEditClass: (classRecord: ClassRecord) => void;
  onOpenClass: (classRecord: ClassRecord) => void;
};

function MyClassesScreen({
  classRecords,
  interventions,
  schoolYear,
  onBackToDashboard,
  onAddClass,
  onDeleteClass,
  onDownloadClass,
  onEditClass,
  onOpenClass,
  onBack,
}: MyClassesScreenProps) {
  const [deleteClassTarget, setDeleteClassTarget] = useState<ClassRecord | null>(null);
  const [qrClassTarget, setQrClassTarget] = useState<ClassRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const schoolYearKey = makeSchoolYearKey(schoolYear);
  const visibleClasses = classRecords.filter((classRecord) => classRecord.schoolYearKey === schoolYearKey);


  async function confirmDeleteClass() {
    if (!deleteClassTarget) {
      return;
    }

    setIsDeleting(true);
    try {
      await onDeleteClass(deleteClassTarget);
      setDeleteClassTarget(null);
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <>
      <PageHeader
        onBackToDashboard={onBackToDashboard}
        title="My Classes"
        subtitle="These records are defined under the currently selected school year. Click a class to view its details."
      />

      <InfoCard
        title="Class Dashboard"
        description="These records are defined under the currently selected school year. Click a class to view its details."
        badge={formatSchoolYear(schoolYear)}
      >
        {visibleClasses.length === 0 ? (
          <View style={styles.emptyStateBox}>
            <Text style={styles.emptyStateTitle}>No classes yet</Text>
            <Text style={styles.emptyText}>Click Add Class to create a class section and assign one of your prepared interventions.</Text>
          </View>
        ) : (
          <View style={styles.classCardList}>
            {visibleClasses.map((classRecord) => {
              const intervention = getClassIntervention(classRecord, interventions);
              return (
                <Pressable
                  accessibilityRole="button"
                  key={classRecord.id}
                  onPress={() => onOpenClass(classRecord)}
                  style={({ pressed }) => [styles.classCard, pressed && styles.pressed]}
                >
                  <View style={styles.cardActionRow}>
                    <IconActionButton
                      icon="▦"
                      label="Class QR"
                      onPress={() => setQrClassTarget(classRecord)}
                    />
                    <IconActionButton
                      icon="✎"
                      label="Edit"
                      onPress={() => onEditClass(classRecord)}
                    />
                    <IconActionButton
                      danger
                      icon="🗑"
                      label="Delete"
                      onPress={() => setDeleteClassTarget(classRecord)}
                    />
                    <IconActionButton
                      icon="⬇"
                      label="Download"
                      onPress={() => onDownloadClass(classRecord)}
                    />
                  </View>
                  <Text style={styles.classSectionTitle}>{classRecord.section}</Text>
                  <Text style={styles.classTopicText}>{intervention?.topic ?? classRecord.interventionTopic}</Text>
                  <Text style={styles.classDateText}>Created: {new Date(classRecord.createdAt).toLocaleString()}</Text>
                </Pressable>
              );
            })}
          </View>
        )}
      </InfoCard>

      <View style={styles.bottomActionBar}>
        <View style={styles.bottomActionButtonRow}>
          <AppButton title="← Back" onPress={onBack} variant="outline" style={styles.bottomActionButton} />
          <AppButton title="+ Add Class" onPress={onAddClass} style={styles.bottomActionButton} />
        </View>
      </View>
      <View style={styles.bottomActionSpacer} />

      {qrClassTarget ? (
        <ClassQrPanel
          classRecord={qrClassTarget}
          intervention={getClassIntervention(qrClassTarget, interventions)}
          onClose={() => setQrClassTarget(null)}
        />
      ) : null}

      {deleteClassTarget ? (
        <DeleteConfirmationPanel
          description={`This will permanently remove the class "${deleteClassTarget.section}". This action cannot be undone.`}
          isDeleting={isDeleting}
          onCancel={() => setDeleteClassTarget(null)}
          onConfirm={confirmDeleteClass}
          title="Delete class?"
        />
      ) : null}
    </>
  );
}

type AddClassScreenProps = SchoolYearPageProps & {
  editingClass: ClassRecord | null;
  interventions: Intervention[];
  students: StudentRecord[];
  onBack: () => void;
  onSave: (input: ClassInput) => Promise<void>;
};

function AddClassScreen({ editingClass, interventions, schoolYear, onBackToDashboard, students, onBack, onSave }: AddClassScreenProps) {
  const [section, setSection] = useState(editingClass?.section ?? '');
  const [interventionId, setInterventionId] = useState(editingClass?.interventionId ?? '');
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>(editingClass?.studentIds ?? []);
  const [isStudentPickerOpen, setIsStudentPickerOpen] = useState(false);
  const [isInterventionPickerOpen, setIsInterventionPickerOpen] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const selectedIntervention = interventions.find((intervention) => intervention.id === interventionId) ?? null;

  function toggleStudent(studentId: string) {
    setSelectedStudentIds((currentIds) =>
      currentIds.includes(studentId) ? currentIds.filter((id) => id !== studentId) : [...currentIds, studentId],
    );
  }

  async function handleSubmit() {
    const cleanedSection = normalizeText(section);

    if (!cleanedSection) {
      setErrorMessage('Please enter a section.');
      return;
    }

    if (!selectedIntervention) {
      setErrorMessage('Please select an intervention created beforehand.');
      return;
    }

    await onSave({ section: cleanedSection, interventionId: selectedIntervention.id, studentIds: selectedStudentIds });
  }

  return (
    <>
      <PageHeader
        onBackToDashboard={onBackToDashboard}
        title={editingClass ? 'Update Class' : 'Create a Class'}
        subtitle={`Assign a section to one prepared intervention for ${formatSchoolYear(schoolYear)}.`}
      />

      <InfoCard title="Class Information" description="Type the section and choose the intervention to assign.">
        <AppTextInput label="Section" onChangeText={setSection} placeholder="Example: HUMSS 12 - PLATO" value={section} />
        <Text style={styles.fieldLabel}>Intervention</Text>
        {interventions.length === 0 ? (
          <Text style={styles.emptyText}>No interventions yet. Create an intervention first from the dashboard.</Text>
        ) : (
          <View>
            {selectedIntervention ? (
              <View style={styles.selectedInterventionBox}>
                <Text style={styles.selectedInterventionTitle}>{selectedIntervention.topic}</Text>
                <Text style={styles.selectedInterventionMeta}>{selectedIntervention.competency}</Text>
              </View>
            ) : (
              <Text style={styles.emptyText}>No intervention selected yet.</Text>
            )}
            <AppButton title="Choose Intervention" onPress={() => setIsInterventionPickerOpen(true)} variant="outline" />
          </View>
        )}
      </InfoCard>

      <InfoCard title="Students" description="Select students from the list you manually added in My Students.">
        <InfoRow label="Selected Students" value={`${selectedStudentIds.length} selected`} />
        <AppButton title="Choose Students" onPress={() => setIsStudentPickerOpen(true)} variant="outline" />
      </InfoCard>

      {errorMessage ? <Text style={styles.errorBanner}>{errorMessage}</Text> : null}

      <View style={styles.bottomActionBar}>
        <View style={styles.bottomActionButtonRow}>
          <AppButton title="← Back" onPress={onBack} variant="outline" style={styles.bottomActionButton} />
          <AppButton title={editingClass ? 'Save Class' : 'Create Class'} onPress={handleSubmit} style={styles.bottomActionButton} />
        </View>
      </View>
      <View style={styles.bottomActionSpacer} />

      <InterventionPickerModal
        interventions={interventions}
        selectedInterventionId={interventionId}
        visible={isInterventionPickerOpen}
        onClose={() => setIsInterventionPickerOpen(false)}
        onSelect={(nextInterventionId) => {
          setInterventionId(nextInterventionId);
          setErrorMessage('');
          setIsInterventionPickerOpen(false);
        }}
      />

      <StudentPickerModal
        selectedStudentIds={selectedStudentIds}
        students={students}
        visible={isStudentPickerOpen}
        onClose={() => setIsStudentPickerOpen(false)}
        onToggleStudent={toggleStudent}
      />
    </>
  );
}

type InterventionPickerModalProps = {
  interventions: Intervention[];
  selectedInterventionId: string;
  visible: boolean;
  onClose: () => void;
  onSelect: (interventionId: string) => void;
};

function InterventionPickerModal({ interventions, selectedInterventionId, visible, onClose, onSelect }: InterventionPickerModalProps) {
  const [searchText, setSearchText] = useState('');
  const filteredInterventions = interventions.filter((intervention) => {
    const query = searchText.toLowerCase();
    return (
      intervention.topic.toLowerCase().includes(query) ||
      intervention.competency.toLowerCase().includes(query) ||
      intervention.description.toLowerCase().includes(query)
    );
  });

  useEffect(() => {
    if (!visible) {
      setSearchText('');
    }
  }, [visible]);

  return (
    <Modal animationType="fade" transparent visible={visible} onRequestClose={onClose}>
      <View style={styles.pickerOverlay}>
        <View style={styles.pickerModal}>
          <Text style={styles.pickerTitle}>Choose Intervention</Text>
          <Text style={styles.pickerSubtitle}>Select one intervention created beforehand. Topic, competency, and description are shown for review.</Text>
          <AppTextInput label="Search Intervention" onChangeText={setSearchText} placeholder="Search topic, competency, or description" value={searchText} />
          <ScrollView style={styles.studentPickerList}>
            {filteredInterventions.length === 0 ? (
              <Text style={styles.emptyText}>No interventions found.</Text>
            ) : (
              filteredInterventions.map((intervention) => {
                const isSelected = selectedInterventionId === intervention.id;
                return (
                  <Pressable
                    accessibilityRole="button"
                    key={intervention.id}
                    onPress={() => onSelect(intervention.id)}
                    style={({ pressed }) => [styles.interventionPickerRow, isSelected && styles.interventionPickerRowActive, pressed && styles.pressed]}
                  >
                    <Text style={[styles.interventionPickerTitle, isSelected && styles.interventionPickerTextActive]}>{intervention.topic}</Text>
                    <Text style={[styles.interventionPickerMeta, isSelected && styles.interventionPickerTextActive]}>{intervention.competency}</Text>
                    <Text style={[styles.interventionPickerDescription, isSelected && styles.interventionPickerTextActive]}>{intervention.description}</Text>
                  </Pressable>
                );
              })
            )}
          </ScrollView>
          <View style={styles.pageButtonRow}>
            <AppButton title="Cancel" onPress={onClose} variant="outline" style={styles.pageButton} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

type StudentPickerModalProps = {
  selectedStudentIds: string[];
  students: StudentRecord[];
  visible: boolean;
  onClose: () => void;
  onToggleStudent: (studentId: string) => void;
};

function StudentPickerModal({ selectedStudentIds, students, visible, onClose, onToggleStudent }: StudentPickerModalProps) {
  const [searchText, setSearchText] = useState('');
  const filteredStudents = students.filter((student) => {
    const query = searchText.toLowerCase();
    return (
      student.fullName.toLowerCase().includes(query) ||
      (student.section ?? '').toLowerCase().includes(query)
    );
  });

  useEffect(() => {
    if (!visible) {
      setSearchText('');
    }
  }, [visible]);

  return (
    <Modal animationType="fade" transparent visible={visible} onRequestClose={onClose}>
      <View style={styles.pickerOverlay}>
        <View style={styles.pickerModal}>
          <Text style={styles.pickerTitle}>Select Students</Text>
          <Text style={styles.pickerSubtitle}>Search and check students manually added in My Students.</Text>
          <AppTextInput label="Search Student" onChangeText={setSearchText} placeholder="Search name, Gmail, or section" value={searchText} />
          <ScrollView style={styles.studentPickerList}>
            {filteredStudents.length === 0 ? (
              <Text style={styles.emptyText}>No students found. Add students first from My Students.</Text>
            ) : (
              filteredStudents.map((student) => {
                const isSelected = selectedStudentIds.includes(student.id);
                return (
                  <Pressable
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: isSelected }}
                    key={student.id}
                    onPress={() => onToggleStudent(student.id)}
                    style={({ pressed }) => [styles.studentPickerRow, isSelected && styles.studentPickerRowActive, pressed && styles.pressed]}
                  >
                    <Text style={[styles.checkmarkBox, isSelected && styles.checkmarkBoxActive]}>{isSelected ? '✓' : ''}</Text>
                    <View style={styles.studentPickerTextBlock}>
                      <Text style={styles.studentPickerName}>{student.fullName}</Text>
                      <Text style={styles.studentPickerMeta}>{student.email || 'No Gmail'}{student.section ? ` · ${student.section}` : ''}</Text>
                    </View>
                  </Pressable>
                );
              })
            )}
          </ScrollView>
          <View style={styles.pageButtonRow}>
            <AppButton title="Cancel" onPress={onClose} variant="outline" style={styles.pageButton} />
            <AppButton title="Done" onPress={onClose} style={styles.pageButton} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

type ClassDetailsScreenProps = {
  classRecord: ClassRecord;
  interventions: Intervention[];
  onBack: () => void;
  onBackToDashboard: () => void;
};

function ClassDetailsScreen({ classRecord, interventions, onBack, onBackToDashboard }: ClassDetailsScreenProps) {
  const intervention = getClassIntervention(classRecord, interventions);
  const [analytics, setAnalytics] = useState<Awaited<ReturnType<typeof getClassDetailAnalytics>> | null>(null);
  const [isLoadingAnalytics, setIsLoadingAnalytics] = useState(true);
  const [analyticsError, setAnalyticsError] = useState('');

  useEffect(() => {
    let active = true;
    setIsLoadingAnalytics(true);
    setAnalyticsError('');
    getClassDetailAnalytics(classRecord.id)
      .then((data) => {
        if (active) setAnalytics(data);
      })
      .catch((error) => {
        if (active) setAnalyticsError(error instanceof Error ? error.message : 'Unable to load class analytics.');
      })
      .finally(() => {
        if (active) setIsLoadingAnalytics(false);
      });
    return () => { active = false; };
  }, [classRecord.id]);

  const distributionTotal = analytics
    ? Object.values(analytics.masteryDistribution).reduce((sum, value) => sum + value, 0)
    : 0;

  return (
    <>
      <PageHeader
        eyebrow="Class Details"
        onBackToDashboard={onBackToDashboard}
        title={classRecord.section}
        subtitle="Review the class information and live learner analytics for this intervention."
      />

      <InfoCard title="Class Details" description="Core class information for the currently selected school year.">
        <InfoRow label="Section" value={classRecord.section} />
        <InfoRow label="Topic" value={intervention?.topic ?? classRecord.interventionTopic} />
        <InfoRow label="Date Created" value={new Date(classRecord.createdAt).toLocaleString()} />
      </InfoCard>

      <InfoCard title="Intervention Analytics" description="These visuals use actual video, assessment, mastery, and AI-conversation records saved in Supabase.">
        {isLoadingAnalytics ? <ActivityIndicator size="small" /> : null}
        {analyticsError ? <Text style={styles.emptyText}>{analyticsError}</Text> : null}
        {!isLoadingAnalytics && !analyticsError && analytics ? (
          analytics.totalLearners === 0 || analytics.learnersWithActivity === 0 ? (
            <Text style={styles.emptyText}>No data available yet. Analytics will appear after assigned learners begin the intervention.</Text>
          ) : (
            <>
              <View style={styles.analyticsRingRow}>
                <AnalyticsRing label="Intervention Completion" value={analytics.completionRate} />
                <AnalyticsRing label="Video Completion" value={analytics.videoCompletionRate} />
                <AnalyticsRing label="Average Rating" value={analytics.averageAssessmentScore} />
              </View>

              <View style={styles.analyticsMetricGrid}>
                <AnalyticsMetricCard label="Assigned Learners" value={String(analytics.totalLearners)} />
                <AnalyticsMetricCard label="Learners with Activity" value={String(analytics.learnersWithActivity)} />
                <AnalyticsMetricCard label="Assessment Attempts" value={String(analytics.totalAssessmentAttempts)} />
                <AnalyticsMetricCard label="AI Questions Asked" value={String(analytics.totalAiQuestions)} />
              </View>

              <View style={styles.analyticsSection}>
                <Text style={styles.analyticsSectionTitle}>Mastery Distribution</Text>
                <AnalyticsBar label="Mastered" count={analytics.masteryDistribution.mastered} total={distributionTotal} />
                <AnalyticsBar label="Very Proficient" count={analytics.masteryDistribution.veryProficient} total={distributionTotal} />
                <AnalyticsBar label="Proficient" count={analytics.masteryDistribution.proficient} total={distributionTotal} />
                <AnalyticsBar label="In-progress" count={analytics.masteryDistribution.inProgress} total={distributionTotal} />
              </View>

              <View style={styles.analyticsSection}>
                <Text style={styles.analyticsSectionTitle}>Most Common Skills Needing Support</Text>
                {analytics.commonSkillGaps.length === 0 ? (
                  <Text style={styles.emptyText}>No skill gaps have been recorded yet.</Text>
                ) : analytics.commonSkillGaps.map((item) => (
                  <AnalyticsBar key={item.skill} label={item.skill} count={item.count} total={analytics.totalLearners} />
                ))}
              </View>
            </>
          )
        ) : null}
      </InfoCard>

      <View style={styles.bottomActionBar}>
        <View style={styles.bottomActionButtonRow}>
          <AppButton title="← Back" onPress={onBack} variant="outline" style={styles.bottomActionButton} />
        </View>
      </View>
      <View style={styles.bottomActionSpacer} />
    </>
  );
}

function AnalyticsRing({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.analyticsRingCard}>
      <View style={styles.analyticsRing}>
        <Text style={styles.analyticsRingValue}>{Math.max(0, Math.min(100, value))}%</Text>
      </View>
      <Text style={styles.analyticsRingLabel}>{label}</Text>
    </View>
  );
}

function AnalyticsMetricCard({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.analyticsMetricCard}>
      <Text style={styles.analyticsMetricValue}>{value}</Text>
      <Text style={styles.analyticsMetricLabel}>{label}</Text>
    </View>
  );
}

function AnalyticsBar({ label, count, total }: { label: string; count: number; total: number }) {
  const percentage = total > 0 ? Math.round((count / total) * 100) : 0;
  return (
    <View style={styles.analyticsBarBlock}>
      <View style={styles.analyticsBarLabelRow}>
        <Text style={styles.analyticsBarLabel}>{label}</Text>
        <Text style={styles.analyticsBarCount}>{count} · {percentage}%</Text>
      </View>
      <View style={styles.analyticsBarTrack}>
        <View style={[styles.analyticsBarFill, { width: `${Math.max(3, percentage)}%` }]} />
      </View>
    </View>
  );
}

type LearnerSummaryRow = {
  conversation: Array<{ speaker: string; text: string; createdAt: string; messageType: string }>;
  email?: string;
  lrn: string;
  learnerName: string;
  numberOfTakes: number;
  percentage?: number;
  rating: string;
  remarks: 'Completed' | 'In-progress';
  performanceFeedback?: {
    overallPerformance: string;
    demonstratedStrengths: string[];
    skillsNeedingImprovement: string[];
    commonMisconceptions: string[];
    recommendedEnrichment: string[];
    suggestedTeacherIntervention: string;
    createdAt?: string;
  };
};

type ClassDownloadScreenProps = SchoolYearPageProps & {
  classRecord: ClassRecord;
  interventions: Intervention[];
  students: StudentRecord[];
  onBack: () => void;
};

function ClassDownloadScreen({ classRecord, interventions, schoolYear, onBackToDashboard, students: _students, onBack }: ClassDownloadScreenProps) {
  const intervention = getClassIntervention(classRecord, interventions);
  const [summaryRows, setSummaryRows] = useState<LearnerSummaryRow[]>([]);
  const [isLoadingResults, setIsLoadingResults] = useState(true);
  const [resultsError, setResultsError] = useState('');
  const [conversationPreview, setConversationPreview] = useState<LearnerSummaryRow | null>(null);

  useEffect(() => {
    let active = true;
    setIsLoadingResults(true);
    setResultsError('');
    getClassLearningResults(classRecord.id)
      .then((rows) => {
        if (!active) return;
        setSummaryRows(rows.map((row) => ({
          conversation: row.conversation,
          email: row.email,
          lrn: row.lrn,
          learnerName: row.learnerName,
          numberOfTakes: row.numberOfTakes,
          percentage: row.percentage,
          rating: row.rating,
          remarks: row.remarks,
          performanceFeedback: row.performanceFeedback,
        })));
      })
      .catch((error) => {
        if (active) setResultsError(error instanceof Error ? error.message : 'Unable to load class results.');
      })
      .finally(() => {
        if (active) setIsLoadingResults(false);
      });
    return () => { active = false; };
  }, [classRecord.id]);

  async function handleDownloadResult() {
    const topic = intervention?.topic ?? classRecord.interventionTopic;

    if (Platform.OS === 'web') {
      try {
        await downloadClassResultDocx({
          section: classRecord.section,
          topic,
          schoolYear: formatSchoolYear(schoolYear),
          dateCreated: new Date(classRecord.createdAt).toLocaleString(),
          learners: summaryRows.map((row) => ({
            lrn: row.lrn,
            learnerName: row.learnerName,
            numberOfTakes: row.numberOfTakes,
            rating: row.rating,
            remarks: row.remarks,
            hasConversation: row.conversation.length > 0,
            performanceFeedback: row.performanceFeedback,
          })),
        }, `${classRecord.section.replace(/[^a-z0-9]+/gi, '-')}-results.docx`);
      } catch (error) {
        Alert.alert('Download failed', error instanceof Error ? error.message : 'Unable to generate the DOCX result.');
      }
      return;
    }

    await Share.share({
      title: `${classRecord.section} Results`,
      message: buildClassResultPlainText({ classRecord, schoolYear, topic, rows: summaryRows }),
    });
  }

  const topic = intervention?.topic ?? classRecord.interventionTopic;

  return (
    <>
      <PageHeader
        eyebrow="Download"
        onBackToDashboard={onBackToDashboard}
        title="Class Results"
        subtitle="Review learner progress, preview or download AI tutor conversations, and download the class result as a Word document."
      />

      <InfoCard title="Class Information" description="These details will appear at the top of the downloaded result document." badge={formatSchoolYear(schoolYear)}>
        <InfoRow label="School Year" value={formatSchoolYear(schoolYear)} />
        <InfoRow label="Section" value={classRecord.section} />
        <InfoRow label="Topic" value={topic} />
        <InfoRow label="Date Created" value={new Date(classRecord.createdAt).toLocaleString()} />
      </InfoCard>

      <InfoCard title="Learner Summary" description="The Word report includes this table followed by an Individual Performance Feedback page for every learner.">
        {isLoadingResults ? <ActivityIndicator size="small" /> : null}
        {resultsError ? <Text style={styles.emptyText}>{resultsError}</Text> : null}
        {!isLoadingResults && !resultsError && summaryRows.length === 0 ? (
          <Text style={styles.emptyText}>No students were selected for this class.</Text>
        ) : !isLoadingResults && !resultsError ? (
          <ScrollView horizontal showsHorizontalScrollIndicator>
            <View style={styles.resultTable}>
              <View style={[styles.resultTableRow, styles.resultTableHeaderRow]}>
                <Text style={[styles.resultTableHeaderCell, styles.resultTableCellLrn]}>LRN</Text>
                <Text style={[styles.resultTableHeaderCell, styles.resultTableCellName]}>Learners' Name</Text>
                <Text style={[styles.resultTableHeaderCell, styles.resultTableCellTakes]}>Number of Takes</Text>
                <Text style={[styles.resultTableHeaderCell, styles.resultTableCellRating]}>Rating</Text>
                <Text style={[styles.resultTableHeaderCell, styles.resultTableCellRemarks]}>Remarks</Text>
                <Text style={[styles.resultTableHeaderCell, styles.resultTableCellIcon]}>Convo</Text>
              </View>
              {summaryRows.map((row) => (
                <View key={`${row.lrn}-${row.learnerName}`} style={styles.resultTableRow}>
                  <Text style={[styles.resultTableCell, styles.resultTableCellLrn]}>{row.lrn}</Text>
                  <Text style={[styles.resultTableCell, styles.resultTableCellName]}>{row.learnerName}</Text>
                  <Text style={[styles.resultTableCell, styles.resultTableCellTakes]}>{row.numberOfTakes}</Text>
                  <Text style={[styles.resultTableCell, styles.resultTableCellRating]}>{row.rating}</Text>
                  <Text style={[styles.resultTableCell, styles.resultTableCellRemarks]}>{row.remarks}</Text>
                  <View style={[styles.resultTableIconCell, styles.resultTableCellIcon]}>
                    <IconActionButton icon="⬇" label="Preview and Download Conversation" onPress={() => setConversationPreview(row)} />
                  </View>
                </View>
              ))}
            </View>
          </ScrollView>
        ) : null}
      </InfoCard>

      <View style={styles.bottomActionBar}>
        <View style={styles.bottomActionButtonRow}>
          <AppButton title="← Back" onPress={onBack} variant="outline" style={styles.bottomActionButton} />
          <AppButton title="Download Result" onPress={handleDownloadResult} style={styles.bottomActionButton} />
        </View>
      </View>
      <View style={styles.bottomActionSpacer} />

      {conversationPreview ? (
        <ConversationPreviewModal
          classRecord={classRecord}
          row={conversationPreview}
          schoolYear={schoolYear}
          topic={topic}
          onClose={() => setConversationPreview(null)}
        />
      ) : null}
    </>
  );
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function listHtml(values: string[], emptyText: string) {
  if (!values.length) return `<p>${escapeHtml(emptyText)}</p>`;
  return `<ul>${values.map((value) => `<li>${escapeHtml(value)}</li>`).join('')}</ul>`;
}

function buildClassResultWordDocument({ classRecord, schoolYear, topic, rows }: {
  classRecord: ClassRecord;
  schoolYear: SchoolYear;
  topic: string;
  rows: LearnerSummaryRow[];
}) {
  const tableRows = rows.map((row) => `
    <tr>
      <td>${escapeHtml(row.lrn)}</td>
      <td>${escapeHtml(row.learnerName)}</td>
      <td>${row.numberOfTakes}</td>
      <td>${escapeHtml(row.rating)}</td>
      <td>${escapeHtml(row.remarks)}</td>
      <td>${row.conversation.length ? 'Conversation available for separate download' : 'No conversation recorded'}</td>
    </tr>
  `).join('');

  const feedbackSections = rows.map((row, index) => {
    const feedback = row.performanceFeedback;
    return `
      <div class="learner-feedback">
        <div class="learner-heading">
          <span class="learner-number">Learner ${index + 1}</span>
          <span class="learner-name">${escapeHtml(row.learnerName)}</span>
        </div>
        <table class="feedback-table" role="presentation">
          <tbody>
            <tr>
              <th>Learner</th>
              <td>${escapeHtml(row.learnerName)}</td>
            </tr>
            <tr>
              <th>LRN/Gmail</th>
              <td>${escapeHtml(row.lrn)}</td>
            </tr>
            <tr>
              <th>Rating</th>
              <td>${escapeHtml(row.rating)}</td>
            </tr>
            <tr>
              <th>Remarks</th>
              <td>${escapeHtml(row.remarks)}</td>
            </tr>
            ${feedback ? `
              <tr>
                <th>Overall Performance</th>
                <td>${escapeHtml(feedback.overallPerformance)}</td>
              </tr>
              <tr>
                <th>Demonstrated Strengths</th>
                <td>${listHtml(feedback.demonstratedStrengths, 'No specific strengths recorded yet.')}</td>
              </tr>
              <tr>
                <th>Skills Needing Improvement</th>
                <td>${listHtml(feedback.skillsNeedingImprovement, 'No priority skill gaps recorded.')}</td>
              </tr>
              <tr>
                <th>Common Misconceptions</th>
                <td>${listHtml(feedback.commonMisconceptions, 'No misconception pattern recorded.')}</td>
              </tr>
              <tr>
                <th>Recommended Enrichment/Remediation</th>
                <td>${listHtml(feedback.recommendedEnrichment, 'Continue with teacher-guided practice aligned with the competency.')}</td>
              </tr>
              <tr>
                <th>Suggested Teacher Intervention</th>
                <td>${escapeHtml(feedback.suggestedTeacherIntervention)}</td>
              </tr>
            ` : `
              <tr>
                <th>Performance Feedback Status</th>
                <td>No AI-generated performance feedback is available yet. Feedback will be generated after the learner completes an assessment.</td>
              </tr>
            `}
          </tbody>
        </table>
      </div>`;
  }).join('');

  const pageField = `<!--[if supportFields]><span style="mso-element:field-begin"></span><span style="mso-spacerun:yes"> </span>PAGE<span style="mso-element:field-separator"></span><![endif]--><span class="page-number-fallback">1</span><!--[if supportFields]><span style="mso-element:field-end"></span><![endif]-->`;
  const totalPagesField = `<!--[if supportFields]><span style="mso-element:field-begin"></span><span style="mso-spacerun:yes"> </span>NUMPAGES<span style="mso-element:field-separator"></span><![endif]--><span class="page-number-fallback">1</span><!--[if supportFields]><span style="mso-element:field-end"></span><![endif]-->`;

  return `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word"
      xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(classRecord.section)} Results</title>
  <!--[if gte mso 9]><xml>
    <w:WordDocument>
      <w:View>Print</w:View>
      <w:Zoom>90</w:Zoom>
      <w:DoNotOptimizeForBrowser/>
    </w:WordDocument>
  </xml><![endif]-->
  <style>
    @page WordSection1 {
      size: 8.5in 11in;
      margin: 0.72in 0.65in 0.68in 0.65in;
      mso-header-margin: 0.28in;
      mso-footer-margin: 0.3in;
      mso-header: pageHeader;
    }
    body {
      font-family: Arial, sans-serif;
      color: #111827;
      line-height: 1.32;
      font-size: 10.5pt;
      margin: 0;
    }
    .WordSection1 { page: WordSection1; }
    .word-header {
      mso-element: header;
      text-align: right;
      font-size: 9pt;
      color: #4b5563;
    }
    .document-section-label {
      color: #166534;
      font-size: 9pt;
      font-weight: 700;
      letter-spacing: 0.7px;
      margin: 0 0 3px;
      text-transform: uppercase;
    }
    h1 {
      color: #0f2f79;
      font-size: 20pt;
      margin: 0 0 8px;
      text-align: center;
    }
    .section-intro {
      font-size: 10pt;
      margin: 0 0 12px;
      text-align: justify;
    }
    .class-information {
      border: 1px solid #9ca3af;
      background: #f8fafc;
      margin: 0 0 12px;
      padding: 8px 10px;
    }
    .class-information-title {
      color: #163fa8;
      font-size: 11pt;
      font-weight: 700;
      margin: 0 0 5px;
    }
    .meta { margin: 2px 0; font-size: 9.5pt; }
    .summary-table,
    .feedback-table {
      border-collapse: collapse;
      width: 100%;
    }
    .summary-table {
      margin-top: 8px;
      font-size: 8.5pt;
    }
    .summary-table th,
    .summary-table td {
      border: 1px solid #9ca3af;
      padding: 5px;
      text-align: left;
      vertical-align: top;
    }
    .summary-table th {
      background: #dbeafe;
      color: #102a68;
      font-weight: 700;
    }
    .feedback-page {
      page-break-before: always;
      padding-top: 0;
    }
    .learner-feedback {
      border: 1px solid #94a3b8;
      margin: 0 0 10px;
      page-break-inside: avoid;
    }
    .learner-heading {
      background: #dbeafe;
      border-bottom: 1px solid #94a3b8;
      color: #102a68;
      font-weight: 700;
      padding: 6px 8px;
    }
    .learner-number {
      display: inline-block;
      min-width: 70px;
    }
    .feedback-table {
      font-size: 8.8pt;
      margin: 0;
    }
    .feedback-table th,
    .feedback-table td {
      border-bottom: 1px solid #cbd5e1;
      padding: 5px 7px;
      text-align: left;
      vertical-align: top;
    }
    .feedback-table tr:last-child th,
    .feedback-table tr:last-child td { border-bottom: 0; }
    .feedback-table th {
      background: #f8fafc;
      color: #1e3a8a;
      font-weight: 700;
      width: 31%;
    }
    .feedback-table p { margin: 0; }
    .feedback-table ul {
      margin: 0;
      padding-left: 18px;
    }
    .feedback-table li { margin: 0 0 2px; }
    .page-number-fallback { mso-no-proof: yes; }
  </style>
</head>
<body>
  <div class="word-header" id="pageHeader">
    Page ${pageField} out of ${totalPagesField}
  </div>

  <div class="WordSection1">
    <div class="class-result-page">
      <p class="document-section-label">Class Summary Report</p>
      <h1>Buluhaton AI Class Result</h1>

      <div class="class-information">
        <p class="class-information-title">Class Information</p>
        <p class="meta"><strong>School Year:</strong> ${escapeHtml(formatSchoolYear(schoolYear))}</p>
        <p class="meta"><strong>Section:</strong> ${escapeHtml(classRecord.section)}</p>
        <p class="meta"><strong>Topic:</strong> ${escapeHtml(topic)}</p>
        <p class="meta"><strong>Date Created:</strong> ${escapeHtml(new Date(classRecord.createdAt).toLocaleString())}</p>
      </div>

      <p class="document-section-label">Learner Performance Summary</p>
      <table class="summary-table">
        <tbody>
          <tr class="summary-heading-row">
            <th>LRN</th>
            <th>Learners' Name</th>
            <th>Number of Takes</th>
            <th>Rating</th>
            <th>Remarks</th>
            <th>Conversation Record</th>
          </tr>
          ${tableRows || '<tr><td colspan="6">No learners assigned.</td></tr>'}
        </tbody>
      </table>
    </div>

    <div class="feedback-page">
      <p class="document-section-label">Teacher Support Report</p>
      <h1>Individual Performance Feedback</h1>
      <p class="section-intro">AI-generated instructional comments are based on each learner's completed assessment records and recorded skill gaps. The feedback is intended to help teachers plan appropriate enrichment, remediation, and follow-up support while applying professional judgment.</p>
      ${feedbackSections || '<p>No learner feedback is available yet.</p>'}
    </div>
  </div>
</body>
</html>`;
}

function buildClassResultPlainText({ classRecord, schoolYear, topic, rows }: {
  classRecord: ClassRecord;
  schoolYear: SchoolYear;
  topic: string;
  rows: LearnerSummaryRow[];
}) {
  const learnerLines = rows.map((row) => {
    const feedback = row.performanceFeedback;
    return `${row.lrn} | ${row.learnerName} | Takes: ${row.numberOfTakes} | ${row.rating} | ${row.remarks}
` +
      `Overall Performance: ${feedback?.overallPerformance || 'No AI feedback available yet.'}
` +
      `Skills Needing Improvement: ${feedback?.skillsNeedingImprovement.join('; ') || 'None recorded'}
` +
      `Teacher Intervention: ${feedback?.suggestedTeacherIntervention || 'Continue monitoring learner progress.'}`;
  }).join('\n\n');
  return `Buluhaton AI Class Result
School Year: ${formatSchoolYear(schoolYear)}
Section: ${classRecord.section}
Topic: ${topic}
Date Created: ${new Date(classRecord.createdAt).toLocaleString()}

Individual Performance Feedback

${learnerLines || 'No learners assigned.'}`;
}

function downloadWordHtml(htmlDocument: string, filename: string) {
  if (Platform.OS !== 'web') return;
  const blob = new Blob([htmlDocument], { type: 'application/msword;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function buildConversationWordDocument({ classRecord, schoolYear, topic, row }: {
  classRecord: ClassRecord;
  schoolYear: SchoolYear;
  topic: string;
  row: LearnerSummaryRow;
}) {
  const messages = row.conversation.map((message) => `
    <div class="message">
      <p class="speaker"><strong>${escapeHtml(message.speaker)}</strong></p>
      <p class="time">${escapeHtml(new Date(message.createdAt).toLocaleString())}</p>
      <p>${escapeHtml(message.text)}</p>
    </div>`).join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8" /><title>${escapeHtml(row.learnerName)} Conversation</title>
  <style>body{font-family:Arial,sans-serif;color:#111827;text-align:center;line-height:1.5}h1{font-size:20px}.meta{font-size:12px;margin:2px}.message{border:1px solid #cbd5e1;border-radius:10px;margin:12px auto;padding:10px;max-width:620px}.speaker{color:#163fa8;margin:0}.time{color:#6b7280;font-size:10px;margin:2px 0 8px}</style></head><body>
  <h1>Buluhaton AI Student–AI Tutor Conversation</h1>
  <p class="meta"><strong>Learner:</strong> ${escapeHtml(row.learnerName)}</p>
  <p class="meta"><strong>Gmail:</strong> ${escapeHtml(row.email || 'Not recorded')}</p>
  <p class="meta"><strong>School Year:</strong> ${escapeHtml(formatSchoolYear(schoolYear))}</p>
  <p class="meta"><strong>Section:</strong> ${escapeHtml(classRecord.section)}</p>
  <p class="meta"><strong>Topic:</strong> ${escapeHtml(topic)}</p>
  <p class="meta"><strong>Final Mastery Status:</strong> ${escapeHtml(`${row.rating} · ${row.remarks}`)}</p>
  <p><em>Assessment exchanges are excluded from this conversation record.</em></p>
  ${messages || '<p>No learning conversation is recorded.</p>'}
  </body></html>`;
}

type ConversationPreviewModalProps = {
  row: LearnerSummaryRow;
  classRecord: ClassRecord;
  schoolYear: SchoolYear;
  topic: string;
  onClose: () => void;
};

function ConversationPreviewModal({ row, classRecord, schoolYear, topic, onClose }: ConversationPreviewModalProps) {
  async function handleDownloadConversation() {
    const htmlDocument = buildConversationWordDocument({ classRecord, schoolYear, topic, row });
    if (Platform.OS === 'web') {
      downloadWordHtml(htmlDocument, `${row.learnerName.replace(/[^a-z0-9]+/gi, '-')}-ai-conversation.doc`);
      return;
    }
    const transcript = row.conversation.map((message) => `[${new Date(message.createdAt).toLocaleString()}] ${message.speaker}: ${message.text}`).join('\n\n');
    await Share.share({
      title: `${row.learnerName} AI Tutor Conversation`,
      message: `Learner: ${row.learnerName}
Gmail: ${row.email || 'Not recorded'}
Section: ${classRecord.section}
Topic: ${topic}
Final Mastery Status: ${row.rating} · ${row.remarks}

${transcript || 'No conversation recorded.'}`,
    });
  }

  return (
    <Modal animationType="fade" transparent visible onRequestClose={onClose}>
      <View style={styles.pickerOverlay}>
        <View style={styles.pickerModal}>
          <Text style={[styles.pickerTitle, styles.centeredText]}>AI Tutor Conversation</Text>
          <Text style={[styles.pickerSubtitle, styles.centeredText]}>{row.learnerName} · {row.rating} · {row.remarks}</Text>
          <Text style={[styles.conversationPrivacyNote, styles.centeredText]}>Assessment exchanges are excluded from this preview and download.</Text>
          <ScrollView style={styles.conversationList}>
            {row.conversation.length === 0 ? <Text style={styles.emptyText}>No learning conversation is recorded yet.</Text> : row.conversation.map((message, index) => (
              <View key={`${message.speaker}-${message.createdAt}-${index}`} style={styles.conversationBubble}>
                <Text style={[styles.conversationSpeaker, styles.centeredText]}>{message.speaker}</Text>
                <Text style={[styles.conversationTimestamp, styles.centeredText]}>{new Date(message.createdAt).toLocaleString()}</Text>
                <MathMessage style={[styles.conversationText, styles.centeredText]} content={message.text} />
              </View>
            ))}
          </ScrollView>
          <View style={styles.pageButtonRow}>
            <AppButton title="Download Conversation" onPress={() => void handleDownloadConversation()} style={styles.pageButton} />
            <AppButton title="Close" onPress={onClose} variant="outline" style={styles.pageButton} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

type MyStudentsScreenProps = SchoolYearPageProps & {
  students: StudentRecord[];
  classRecords: ClassRecord[];
  onBack: () => void;
  onCreateStudent: (input: Omit<StudentRecord, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onDeleteStudent: (student: StudentRecord) => Promise<void>;
};

function MyStudentsScreen({ schoolYear, onBackToDashboard, students, classRecords, onCreateStudent, onDeleteStudent, onBack }: MyStudentsScreenProps) {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [section, setSection] = useState('');
  const [deleteStudentTarget, setDeleteStudentTarget] = useState<StudentRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const visibleClasses = classRecords.filter((classRecord) => classRecord.schoolYearKey === makeSchoolYearKey(schoolYear));

  function getStudentClassLabels(studentId: string) {
    const labels = visibleClasses
      .filter((classRecord) => classRecord.studentIds.includes(studentId))
      .map((classRecord) => classRecord.section);
    return labels.length > 0 ? labels.join(', ') : 'Not assigned in the selected school year';
  }

  async function addStudent() {
    const cleanedName = normalizeText(fullName);
    const cleanedEmail = normalizeText(email).toLowerCase();
    const cleanedSection = normalizeText(section);

    if (!cleanedName || !cleanedEmail || !cleanedSection) {
      setErrorMessage('Please enter the full name, Gmail address, and section.');
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanedEmail)) {
      setErrorMessage('Please enter a valid Google email address.');
      return;
    }

    await onCreateStudent({ fullName: cleanedName, email: cleanedEmail, section: cleanedSection });
    setFullName('');
    setEmail('');
    setSection('');
    setErrorMessage('');
  }

  async function confirmDeleteStudent() {
    if (!deleteStudentTarget) {
      return;
    }

    setIsDeleting(true);
    try {
      await onDeleteStudent(deleteStudentTarget);
      setDeleteStudentTarget(null);
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <>
      <PageHeader
        onBackToDashboard={onBackToDashboard}
        title="My Students"
        subtitle={`Manually add students that can later be selected in Add Class for ${formatSchoolYear(schoolYear)}.`}
      />

      <InfoCard title="Add Student" description="Add the students who may be assigned to your classes.">
        <AppTextInput label="Full Name" onChangeText={setFullName} placeholder="Example: Juan Dela Cruz" value={fullName} />
        <AppTextInput label="Student Gmail" onChangeText={setEmail} placeholder="Example: juan@gmail.com" value={email} />
        <AppTextInput label="Section" onChangeText={setSection} placeholder="Type the learner's section here..." value={section} />
        {errorMessage ? <Text style={styles.errorBanner}>{errorMessage}</Text> : null}
        <AppButton title="Add Student" onPress={addStudent} />
      </InfoCard>

      <InfoCard title="Student List" description="These student records are saved to Supabase for your classes.">
        {students.length === 0 ? (
          <Text style={styles.emptyText}>No students yet.</Text>
        ) : (
          <View style={styles.studentList}>
            {students.map((student) => (
              <View key={student.id} style={styles.studentListRow}>
                <View style={styles.studentListTextBlock}>
                  <Text style={styles.studentListName}>{student.fullName}</Text>
                  <Text style={styles.studentListMeta}>{student.email || 'No Gmail'}{student.section ? ` · ${student.section}` : ''}</Text>
                  <Text style={styles.studentClassMeta}>Classes: {getStudentClassLabels(student.id)}</Text>
                </View>
                <IconActionButton danger icon="🗑" label="Delete Student" onPress={() => setDeleteStudentTarget(student)} />
              </View>
            ))}
          </View>
        )}
      </InfoCard>

      <View style={styles.bottomActionBar}>
        <View style={styles.bottomActionButtonRow}>
          <AppButton title="← Back" onPress={onBack} variant="outline" style={styles.bottomActionButton} />
        </View>
      </View>
      <View style={styles.bottomActionSpacer} />

      {deleteStudentTarget ? (
        <DeleteConfirmationPanel
          description={`This will permanently remove "${deleteStudentTarget.fullName}" from the Supabase student list and from any class selections.`}
          isDeleting={isDeleting}
          onCancel={() => setDeleteStudentTarget(null)}
          onConfirm={confirmDeleteStudent}
          title="Delete student?"
        />
      ) : null}
    </>
  );
}

type AdminMenuPageProps = {
  page: 'settings';
  onBackToDashboard: () => void;
};

function AdminMenuPage({ page, onBackToDashboard }: AdminMenuPageProps) {
  const pageContent = getMenuPageContent(page);

  return (
    <>
      <PageHeader
        eyebrow="Admin Menu"
        onBackToDashboard={onBackToDashboard}
        title={pageContent.title}
        subtitle={pageContent.subtitle}
      />

      <InfoCard title={pageContent.cardTitle} description={pageContent.cardDescription} badge="Prepared">
        {pageContent.rows.map((row) => (
          <InfoRow key={row.label} label={row.label} value={row.value} />
        ))}
      </InfoCard>
    </>
  );
}

function getMenuPageContent(page: 'settings') {
  switch (page) {
    case 'settings':
      return {
        title: 'Settings',
        subtitle: 'Manage intervention defaults, logging behavior, and application preferences for your classroom workflow.',
        cardTitle: 'Application Settings',
        cardDescription: 'This page is prepared for future controls such as completion rules, quiz defaults, and data logging settings.',
        rows: [
          { label: 'Video Completion Rule', value: 'Planned' },
          { label: 'Default Mastery Level', value: 'Planned' },
        ],
      };
  }
}

type InfoRowProps = {
  label: string;
  value: string;
  inverse?: boolean;
};

function InfoRow({ label, value, inverse = false }: InfoRowProps) {
  return (
    <View style={styles.infoRow}>
      <Text style={[styles.infoLabel, inverse && styles.infoLabelInverse]}>{label}</Text>
      <Text style={[styles.infoValue, inverse && styles.infoValueInverse]}>{value}</Text>
    </View>
  );
}

function makeClassJoinDeepLink(joinToken: string) {
  return `buluhaton-ai://join-class/${encodeURIComponent(joinToken)}`;
}

function formatBytes(bytes?: number) {
  if (!bytes) {
    return 'File size not available';
  }

  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) {
    return `${gb.toFixed(2)} GB`;
  }

  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(2)} MB`;
}

const styles = StyleSheet.create({
  topBar: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: spacing.lg,
    zIndex: 1000,
    elevation: 1000,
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
  dropdownPanel: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: radii.lg,
    borderWidth: 1,
    elevation: 1001,
    left: 0,
    minWidth: 225,
    padding: spacing.sm,
    position: 'absolute',
    shadowColor: '#000000',
    shadowOffset: { height: 8, width: 0 },
    shadowOpacity: 0.16,
    shadowRadius: 18,
    top: 54,
    zIndex: 1001,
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
  profileCorner: {
    alignItems: 'flex-end',
    gap: spacing.sm,
  },
  profileImage: {
    borderColor: colors.border,
    borderRadius: radii.pill,
    borderWidth: 1,
    height: 58,
    width: 58,
  },
  profileInitialsCircle: {
    alignItems: 'center',
    backgroundColor: colors.primary,
    borderRadius: radii.pill,
    height: 58,
    justifyContent: 'center',
    width: 58,
  },
  profileInitials: {
    color: colors.surface,
    fontSize: 18,
    fontWeight: '900',
  },
  backTopButton: {
    backgroundColor: colors.surface,
    borderColor: colors.primary,
    borderRadius: radii.pill,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  backTopText: {
    color: colors.primary,
    fontSize: 12,
    fontWeight: '900',
  },
  pageHeaderSticky: {
    backgroundColor: colors.background,
    marginBottom: spacing.xl,
    paddingBottom: spacing.md,
    position: 'sticky' as never,
    top: 0,
    zIndex: 60,
  },
  pageTitleRow: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: spacing.md,
    justifyContent: 'space-between',
    width: '100%',
  },
  pageTitleTextBlock: {
    flex: 1,
    minWidth: 0,
    paddingRight: spacing.sm,
  },
  pageHeaderBackButton: {
    flexShrink: 0,
    marginTop: spacing.xs,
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
    paddingRight: spacing.md,
  },
  infoValue: {
    color: colors.text,
    flex: 1.4,
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'right',
  },
  infoLabelInverse: {
    color: '#bfdbfe',
  },
  infoValueInverse: {
    color: colors.surface,
  },
  moduleList: {
    gap: spacing.md,
  },
  moduleCard: {
    backgroundColor: colors.primaryDark,
    borderColor: '#0f2f66',
    borderRadius: radii.md,
    borderWidth: 1,
    padding: spacing.lg,
    width: '100%',
  },
  moduleTitle: {
    color: colors.surface,
    fontSize: 16,
    fontWeight: '900',
    marginBottom: spacing.xs,
  },
  moduleDescription: {
    color: '#dbeafe',
    fontSize: 13,
    lineHeight: 19,
  },
  moduleStatus: {
    alignSelf: 'flex-start',
    backgroundColor: colors.surface,
    borderRadius: radii.pill,
    color: colors.primary,
    fontSize: 11,
    fontWeight: '900',
    marginTop: spacing.md,
    overflow: 'hidden',
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    textTransform: 'uppercase',
  },
  segmentedControl: {
    backgroundColor: colors.surfaceSoft,
    borderRadius: radii.pill,
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: spacing.lg,
    padding: spacing.xs,
  },
  segmentButton: {
    alignItems: 'center',
    borderRadius: radii.pill,
    flex: 1,
    paddingVertical: spacing.md,
  },
  segmentButtonActive: {
    backgroundColor: colors.primary,
  },
  segmentText: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: '900',
  },
  segmentTextActive: {
    color: colors.surface,
  },
  selectedFileBox: {
    backgroundColor: colors.surfaceSoft,
    borderRadius: radii.md,
    marginTop: spacing.md,
    padding: spacing.md,
  },
  selectedFileTitle: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '900',
  },
  selectedFileMeta: {
    color: colors.muted,
    fontSize: 13,
    marginTop: spacing.xs,
  },
  textArea: {
    minHeight: 120,
    paddingTop: spacing.md,
  },
  errorBanner: {
    backgroundColor: '#fee2e2',
    borderRadius: radii.md,
    color: colors.danger,
    fontSize: 14,
    fontWeight: '800',
    marginBottom: spacing.lg,
    marginTop: spacing.md,
    padding: spacing.md,
  },
  interventionList: {
    gap: spacing.md,
    marginBottom: spacing.lg,
  },
  interventionCard: {
    backgroundColor: colors.primaryDark,
    borderColor: '#0f2f66',
    borderRadius: radii.lg,
    borderWidth: 1,
    padding: spacing.lg,
  },
  interventionTitle: {
    color: colors.surface,
    fontSize: 20,
    fontWeight: '900',
  },
  interventionMeta: {
    color: '#bfdbfe',
    fontSize: 14,
    fontWeight: '800',
    marginTop: spacing.xs,
  },
  interventionDescription: {
    color: '#e5efff',
    fontSize: 14,
    lineHeight: 20,
    marginBottom: spacing.md,
    marginTop: spacing.sm,
  },
  subjectPicker: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  subjectChip: {
    backgroundColor: colors.primaryDark,
    borderColor: '#0f2f66',
    borderRadius: radii.pill,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  subjectChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  subjectChipText: {
    color: colors.surface,
    fontSize: 13,
    fontWeight: '900',
  },
  subjectChipTextActive: {
    color: colors.surface,
  },
  subjectSummaryList: {
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  subjectManageRow: {
    alignItems: 'center',
    backgroundColor: colors.primaryDark,
    borderRadius: radii.md,
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: spacing.md,
  },
  subjectManageTextBlock: {
    flex: 1,
    paddingRight: spacing.md,
  },
  subjectSummaryText: {
    color: colors.surface,
    fontSize: 14,
    fontWeight: '900',
  },
  subjectManageMeta: {
    color: '#bfdbfe',
    fontSize: 12,
    fontWeight: '800',
    marginTop: spacing.xs,
  },
  subjectManageActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  subjectEditPanel: {
    gap: spacing.md,
  },
  subjectGroup: {
    gap: spacing.md,
  },
  subjectGroupHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: spacing.xs,
    marginTop: spacing.md,
  },
  subjectGroupTitle: {
    color: colors.secondary,
    fontSize: 16,
    fontWeight: '900',
    textTransform: 'uppercase',
  },
  subjectGroupCount: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '800',
  },
  emptySubjectBox: {
    backgroundColor: colors.surfaceSoft,
    borderRadius: radii.md,
    padding: spacing.md,
  },
  emptyText: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 20,
  },
  cardActionRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    justifyContent: 'flex-end',
    marginBottom: spacing.md,
  },
  iconActionWrapper: {
    alignItems: 'center',
    position: 'relative',
  },
  iconActionButton: {
    alignItems: 'center',
    backgroundColor: colors.surfaceSoft,
    borderColor: colors.border,
    borderRadius: radii.pill,
    borderWidth: 1,
    height: 38,
    justifyContent: 'center',
    width: 38,
  },
  iconActionButtonDanger: {
    backgroundColor: '#fee2e2',
    borderColor: '#fecaca',
  },
  iconActionText: {
    color: colors.primary,
    fontSize: 17,
    fontWeight: '900',
  },
  iconActionTextDanger: {
    color: colors.danger,
  },
  iconTooltip: {
    backgroundColor: colors.text,
    borderRadius: radii.sm,
    color: colors.surface,
    fontSize: 11,
    fontWeight: '900',
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    position: 'absolute',
    right: 0,
    top: -30,
    zIndex: 50,
  },
  confirmOverlay: {
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    flex: 1,
    justifyContent: 'center',
    padding: spacing.xl,
  },
  confirmModal: {
    backgroundColor: colors.surface,
    borderColor: '#fecaca',
    borderRadius: radii.lg,
    borderWidth: 1,
    maxWidth: 520,
    padding: spacing.lg,
    width: '100%',
  },
  confirmTitle: {
    color: colors.danger,
    fontSize: 18,
    fontWeight: '900',
    marginBottom: spacing.xs,
  },
  confirmSubtitle: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
    marginBottom: spacing.lg,
  },
  qrOverlay: {
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    flex: 1,
    justifyContent: 'center',
    padding: spacing.xl,
  },
  qrModal: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: radii.lg,
    borderWidth: 1,
    maxWidth: 520,
    padding: spacing.lg,
    width: '100%',
  },
  qrTitle: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '900',
    marginBottom: spacing.xs,
  },
  qrSubtitle: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
  },
  qrLink: {
    color: colors.primary,
    fontSize: 12,
    fontWeight: '800',
    marginTop: spacing.sm,
  },
  qrImage: {
    alignSelf: 'center',
    height: 220,
    marginVertical: spacing.lg,
    width: 220,
  },
  qrButtonGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  profileEditorRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.lg,
  },
  profileEditorButtonWrap: {
    flex: 1,
  },
  schoolYearPanel: {
    alignItems: 'center',
    backgroundColor: colors.surfaceSoft,
    borderRadius: radii.lg,
    padding: spacing.lg,
  },
  schoolYearLabel: {
    color: colors.text,
    fontSize: 22,
    fontWeight: '900',
    marginBottom: spacing.lg,
    textAlign: 'center',
  },
  yearDropdownRow: {
    flexDirection: 'row',
    gap: spacing.md,
    width: '100%',
    zIndex: 15,
  },
  yearDropdownWrapper: {
    flex: 1,
    position: 'relative',
    zIndex: 20,
  },
  yearDropdownLabel: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '800',
    marginBottom: spacing.xs,
  },
  yearDropdownButton: {
    alignItems: 'center',
    backgroundColor: colors.primaryDark,
    borderColor: '#0f2f66',
    borderRadius: radii.md,
    borderWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
  yearDropdownButtonText: {
    color: colors.surface,
    fontSize: 15,
    fontWeight: '900',
  },
  yearDropdownChevron: {
    color: '#bfdbfe',
    fontSize: 16,
    fontWeight: '900',
  },
  yearDropdownModalRoot: {
    flex: 1,
  },
  yearDropdownModalList: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: radii.md,
    borderWidth: 1,
    elevation: 12,
    maxHeight: 240,
    overflow: 'hidden',
    position: 'absolute',
    shadowColor: '#000000',
    shadowOffset: { height: 8, width: 0 },
    shadowOpacity: 0.15,
    shadowRadius: 18,
    zIndex: 999,
  },
  yearDropdownScroll: {
    maxHeight: 220,
  },
  yearOption: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  yearOptionActive: {
    backgroundColor: colors.primary,
  },
  yearOptionText: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '800',
  },
  yearOptionTextActive: {
    color: colors.surface,
    fontWeight: '900',
  },
  classMenuButtonRow: {
    flexDirection: 'row',
    gap: spacing.md,
    marginTop: spacing.lg,
  },
  classMenuButton: {
    flex: 1,
  },
  headerWithActionColumn: {
    backgroundColor: colors.background,
    gap: spacing.md,
    marginBottom: spacing.xl,
    paddingBottom: spacing.md,
    position: 'sticky' as never,
    top: 0,
    zIndex: 35,
  },
  headerActionTopRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.md,
    justifyContent: 'flex-end',
    width: '100%',
  },
  headerActionButton: {
    minWidth: 150,
  },
  headerWithAction: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: spacing.md,
    justifyContent: 'space-between',
    marginBottom: spacing.xl,
    paddingBottom: spacing.md,
    position: 'sticky' as never,
    top: 0,
    zIndex: 35,
    backgroundColor: colors.background,
  },
  headerTextBlock: {
    flex: 1,
    paddingRight: spacing.md,
  },
  addClassButton: {
    backgroundColor: colors.primary,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  addClassButtonText: {
    color: colors.surface,
    fontSize: 13,
    fontWeight: '900',
  },
  backFrameButton: {
    backgroundColor: colors.surface,
    borderColor: colors.primary,
    borderRadius: radii.pill,
    borderWidth: 1,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  backFrameButtonText: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '900',
  },
  emptyStateBox: {
    alignItems: 'center',
    backgroundColor: colors.surfaceSoft,
    borderRadius: radii.md,
    padding: spacing.lg,
  },
  emptyStateTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '900',
    marginBottom: spacing.xs,
  },
  classCardList: {
    gap: spacing.md,
  },
  classCard: {
    backgroundColor: colors.primaryDark,
    borderColor: '#0f2f66',
    borderRadius: radii.lg,
    borderWidth: 1,
    padding: spacing.lg,
  },
  classSectionTitle: {
    color: colors.surface,
    fontSize: 20,
    fontWeight: '900',
  },
  classTopicText: {
    color: '#bfdbfe',
    fontSize: 14,
    fontWeight: '900',
    marginTop: spacing.xs,
  },
  classDateText: {
    color: '#dbeafe',
    fontSize: 13,
    fontWeight: '700',
    marginTop: spacing.sm,
  },
  bottomActionBar: {
    alignItems: 'center',
    backgroundColor: 'rgba(244, 247, 251, 0.98)',
    borderTopColor: colors.border,
    borderTopWidth: 1,
    bottom: 0,
    left: 0,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    position: 'sticky' as never,
    right: 0,
    zIndex: 45,
  },
  bottomActionButtonRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.md,
    justifyContent: 'center',
    width: '100%',
  },
  bottomActionButton: {
    minWidth: 190,
  },
  bottomActionSpacer: {
    height: 16,
  },
  fixedSaveBar: {
    alignItems: 'flex-end',
    backgroundColor: 'rgba(244, 247, 251, 0.96)',
    bottom: 0,
    left: 0,
    paddingTop: spacing.md,
    position: 'sticky' as never,
    right: 0,
    zIndex: 40,
  },
  fixedSaveButton: {
    minWidth: 160,
  },
  selectedInterventionBox: {
    backgroundColor: colors.primaryDark,
    borderColor: '#0f2f66',
    borderRadius: radii.md,
    borderWidth: 1,
    marginBottom: spacing.md,
    padding: spacing.md,
  },
  selectedInterventionTitle: {
    color: colors.surface,
    fontSize: 15,
    fontWeight: '900',
  },
  selectedInterventionMeta: {
    color: '#bfdbfe',
    fontSize: 13,
    fontWeight: '700',
    marginTop: spacing.xs,
  },
  interventionPickerRow: {
    backgroundColor: colors.primaryDark,
    borderColor: '#0f2f66',
    borderRadius: radii.md,
    borderWidth: 1,
    marginBottom: spacing.sm,
    padding: spacing.md,
  },
  interventionPickerRowActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  interventionPickerTitle: {
    color: colors.surface,
    fontSize: 15,
    fontWeight: '900',
  },
  interventionPickerMeta: {
    color: '#bfdbfe',
    fontSize: 13,
    fontWeight: '800',
    marginTop: spacing.xs,
  },
  interventionPickerDescription: {
    color: '#e5efff',
    fontSize: 12,
    lineHeight: 18,
    marginTop: spacing.xs,
  },
  interventionPickerTextActive: {
    color: colors.surface,
  },
  fieldLabel: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '900',
    marginBottom: spacing.sm,
    marginTop: spacing.sm,
  },
  interventionChoiceList: {
    gap: spacing.sm,
  },
  interventionChoice: {
    backgroundColor: colors.surfaceSoft,
    borderColor: colors.border,
    borderRadius: radii.md,
    borderWidth: 1,
    padding: spacing.md,
  },
  interventionChoiceActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  interventionChoiceTitle: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '900',
  },
  interventionChoiceMeta: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: '800',
    marginTop: spacing.xs,
  },
  interventionChoiceTextActive: {
    color: colors.surface,
  },
  pickerOverlay: {
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    flex: 1,
    justifyContent: 'center',
    padding: spacing.xl,
  },
  pickerModal: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: radii.lg,
    borderWidth: 1,
    maxHeight: '86%',
    maxWidth: 560,
    padding: spacing.lg,
    width: '100%',
  },
  pickerTitle: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '900',
  },
  pickerSubtitle: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
    marginBottom: spacing.md,
    marginTop: spacing.xs,
  },
  studentPickerList: {
    marginBottom: spacing.md,
    maxHeight: 300,
  },
  studentPickerRow: {
    alignItems: 'center',
    backgroundColor: colors.primaryDark,
    borderRadius: radii.md,
    flexDirection: 'row',
    gap: spacing.md,
    marginBottom: spacing.sm,
    padding: spacing.md,
  },
  studentPickerRowActive: {
    backgroundColor: colors.primary,
  },
  checkmarkBox: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: radii.sm,
    borderWidth: 1,
    color: colors.surface,
    fontSize: 14,
    fontWeight: '900',
    height: 26,
    lineHeight: 24,
    textAlign: 'center',
    width: 26,
  },
  checkmarkBoxActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
    color: colors.surface,
  },
  studentPickerTextBlock: {
    flex: 1,
  },
  studentPickerName: {
    color: colors.surface,
    fontSize: 14,
    fontWeight: '900',
  },
  studentPickerMeta: {
    color: '#bfdbfe',
    fontSize: 12,
    fontWeight: '800',
    marginTop: spacing.xs,
  },
  studentList: {
    gap: spacing.sm,
  },
  studentListRow: {
    alignItems: 'center',
    backgroundColor: colors.primaryDark,
    borderRadius: radii.md,
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: spacing.md,
  },
  studentListTextBlock: {
    flex: 1,
    paddingRight: spacing.md,
  },
  studentListName: {
    color: colors.surface,
    fontSize: 14,
    fontWeight: '900',
  },
  studentListMeta: {
    color: '#bfdbfe',
    fontSize: 12,
    fontWeight: '800',
    marginTop: spacing.xs,
  },
  studentClassMeta: {
    color: '#e5efff',
    fontSize: 12,
    fontWeight: '700',
    marginTop: spacing.xs,
  },
  pageButtonRow: {
    backgroundColor: colors.background,
    bottom: 0,
    flexDirection: 'row',
    gap: spacing.md,
    paddingTop: spacing.md,
    position: 'sticky' as never,
    zIndex: 35,
  },
  pageButton: {
    flex: 1,
  },

  resultTable: {
    borderColor: colors.border,
    borderLeftWidth: 1,
    borderTopWidth: 1,
    minWidth: 920,
  },
  resultTableRow: {
    alignItems: 'stretch',
    backgroundColor: colors.surface,
    flexDirection: 'row',
  },
  resultTableHeaderRow: {
    backgroundColor: '#dbeafe',
  },
  resultTableHeaderCell: {
    borderBottomColor: colors.border,
    borderBottomWidth: 1,
    borderRightColor: colors.border,
    borderRightWidth: 1,
    color: colors.text,
    fontSize: 12,
    fontWeight: '900',
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.md,
  },
  resultTableCell: {
    borderBottomColor: colors.border,
    borderBottomWidth: 1,
    borderRightColor: colors.border,
    borderRightWidth: 1,
    color: colors.text,
    fontSize: 12,
    fontWeight: '700',
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.md,
  },
  resultTableIconCell: {
    alignItems: 'center',
    borderBottomColor: colors.border,
    borderBottomWidth: 1,
    borderRightColor: colors.border,
    borderRightWidth: 1,
    justifyContent: 'center',
    paddingVertical: spacing.xs,
  },
  resultTableCellLrn: {
    width: 130,
  },
  resultTableCellName: {
    width: 220,
  },
  resultTableCellTakes: {
    width: 140,
  },
  resultTableCellRating: {
    width: 170,
  },
  resultTableCellRemarks: {
    width: 140,
  },
  resultTableCellIcon: {
    width: 120,
  },
  conversationList: {
    marginBottom: spacing.md,
    maxHeight: 360,
  },
  conversationBubble: {
    backgroundColor: colors.surfaceSoft,
    borderColor: colors.border,
    borderRadius: radii.md,
    borderWidth: 1,
    marginBottom: spacing.sm,
    padding: spacing.md,
  },
  conversationSpeaker: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '900',
    marginBottom: spacing.xs,
  },
  conversationText: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 20,
  },
  conversationTimestamp: {
    color: colors.muted,
    fontSize: 10,
    fontWeight: '700',
    marginBottom: spacing.xs,
  },
  conversationPrivacyNote: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 18,
    marginBottom: spacing.md,
  },
  centeredText: {
    textAlign: 'center',
  },
  analyticsRingRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
    justifyContent: 'center',
    marginBottom: spacing.lg,
  },
  analyticsRingCard: {
    alignItems: 'center',
    minWidth: 150,
  },
  analyticsRing: {
    alignItems: 'center',
    backgroundColor: '#dbeafe',
    borderColor: colors.primaryDark,
    borderRadius: 999,
    borderWidth: 9,
    height: 112,
    justifyContent: 'center',
    width: 112,
  },
  analyticsRingValue: {
    color: colors.primaryDark,
    fontSize: 24,
    fontWeight: '900',
  },
  analyticsRingLabel: {
    color: colors.text,
    fontSize: 12,
    fontWeight: '800',
    marginTop: spacing.sm,
    textAlign: 'center',
  },
  analyticsMetricGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  analyticsMetricCard: {
    backgroundColor: colors.primaryDark,
    borderRadius: radii.md,
    flexGrow: 1,
    minWidth: 140,
    padding: spacing.md,
  },
  analyticsMetricValue: {
    color: colors.surface,
    fontSize: 22,
    fontWeight: '900',
  },
  analyticsMetricLabel: {
    color: '#dbeafe',
    fontSize: 12,
    fontWeight: '800',
    marginTop: spacing.xs,
  },
  analyticsSection: {
    backgroundColor: colors.surfaceSoft,
    borderColor: colors.border,
    borderRadius: radii.md,
    borderWidth: 1,
    marginTop: spacing.md,
    padding: spacing.md,
  },
  analyticsSectionTitle: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '900',
    marginBottom: spacing.md,
  },
  analyticsBarBlock: {
    marginBottom: spacing.md,
  },
  analyticsBarLabelRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    justifyContent: 'space-between',
    marginBottom: spacing.xs,
  },
  analyticsBarLabel: {
    color: colors.text,
    flex: 1,
    fontSize: 12,
    fontWeight: '800',
  },
  analyticsBarCount: {
    color: colors.primaryDark,
    fontSize: 12,
    fontWeight: '900',
  },
  analyticsBarTrack: {
    backgroundColor: '#cbd5e1',
    borderRadius: radii.pill,
    height: 10,
    overflow: 'hidden',
  },
  analyticsBarFill: {
    backgroundColor: colors.primaryDark,
    borderRadius: radii.pill,
    height: 10,
  },
  pressed: {
    opacity: 0.9,
    transform: [{ scale: 0.99 }],
  },
});
