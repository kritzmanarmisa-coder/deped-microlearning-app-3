import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AppButton } from '../components/AppButton';
import { InfoCard } from '../components/InfoCard';
import { ScreenShell } from '../components/ScreenShell';
import { colors, radii, spacing } from '../constants/theme';
import { AdminSession } from '../types/auth';

type AdminHomeScreenProps = {
  session: AdminSession;
  onLogout: () => void;
};

type AdminPage = 'dashboard' | 'classes' | 'settings' | 'display' | 'profile';

const adminModules = [
  {
    title: 'Create Interventions',
    description: 'Design QR-linked microlearning interventions with videos, objectives, lesson notes, and assessment plans.',
  },
  {
    title: 'Your Interventions',
    description: 'Review and manage the interventions you have prepared for your classes and learners.',
  },
  {
    title: 'Analytics',
    description: 'Monitor student progress, completion data, scores, and engagement insights for intervention planning.',
  },
];

const menuItems: Array<{ label: string; page: AdminPage }> = [
  { label: 'Classes', page: 'classes' },
  { label: 'Settings', page: 'settings' },
  { label: 'Display', page: 'display' },
  { label: 'Profile', page: 'profile' },
];

export function AdminHomeScreen({ session, onLogout }: AdminHomeScreenProps) {
  const [activePage, setActivePage] = useState<AdminPage>('dashboard');
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  function openPage(page: AdminPage) {
    setActivePage(page);
    setIsMenuOpen(false);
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
                  <Text style={[styles.dropdownText, activePage === item.page && styles.dropdownTextActive]}>{item.label}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>
      </View>

      {activePage === 'dashboard' ? (
        <AdminDashboard session={session} onLogout={onLogout} />
      ) : (
        <AdminMenuPage page={activePage} session={session} onBack={() => openPage('dashboard')} onLogout={onLogout} />
      )}
    </ScreenShell>
  );
}

type AdminDashboardProps = {
  session: AdminSession;
  onLogout: () => void;
};

function AdminDashboard({ session, onLogout }: AdminDashboardProps) {
  return (
    <>
      <View style={styles.header}>
        <Text style={styles.eyebrow}>Admin Portal</Text>
        <Text style={styles.title}>Welcome, {session.displayName}</Text>
        <Text style={styles.subtitle}>This dashboard is prepared for intervention setup, QR generation, analytics, and learner monitoring.</Text>
      </View>

      <InfoCard title="Admin Session" description="This version supports local demo mode and Supabase authentication when your .env and SQL schema are configured." badge="Demo">
        <InfoRow label="Email" value={session.email} />
        <InfoRow label="Signed In" value={new Date(session.loggedInAt).toLocaleString()} />
        <InfoRow label="Data Source" value={session.source === 'supabase' ? 'Supabase Auth + Database' : 'Local Demo'} />
        {session.profileId ? <InfoRow label="Profile ID" value={session.profileId} /> : null}
      </InfoCard>

      <InfoCard title="Prepared Admin Modules" description="These cards show the main admin areas for managing classroom interventions.">
        <View style={styles.moduleList}>
          {adminModules.map((module) => (
            <Pressable accessibilityRole="button" key={module.title} style={({ pressed }) => [styles.moduleCard, pressed && styles.pressed]}>
              <Text style={styles.moduleTitle}>{module.title}</Text>
              <Text style={styles.moduleDescription}>{module.description}</Text>
              <Text style={styles.moduleStatus}>Planned</Text>
            </Pressable>
          ))}
        </View>
      </InfoCard>

      <AppButton title="Log Out" onPress={onLogout} variant="ghost" />
    </>
  );
}

type AdminMenuPageProps = {
  page: Exclude<AdminPage, 'dashboard'>;
  session: AdminSession;
  onBack: () => void;
  onLogout: () => void;
};

function AdminMenuPage({ page, session, onBack, onLogout }: AdminMenuPageProps) {
  const pageContent = getMenuPageContent(page, session);

  return (
    <>
      <View style={styles.header}>
        <Text style={styles.eyebrow}>Admin Menu</Text>
        <Text style={styles.title}>{pageContent.title}</Text>
        <Text style={styles.subtitle}>{pageContent.subtitle}</Text>
      </View>

      <InfoCard title={pageContent.cardTitle} description={pageContent.cardDescription} badge="Prepared">
        {pageContent.rows.map((row) => (
          <InfoRow key={row.label} label={row.label} value={row.value} />
        ))}
      </InfoCard>

      <View style={styles.pageButtonRow}>
        <AppButton title="Back to Dashboard" onPress={onBack} variant="outline" style={styles.pageButton} />
        <AppButton title="Log Out" onPress={onLogout} variant="ghost" style={styles.pageButton} />
      </View>
    </>
  );
}

function getMenuPageContent(page: Exclude<AdminPage, 'dashboard'>, session: AdminSession) {
  switch (page) {
    case 'classes':
      return {
        title: 'Classes',
        subtitle: 'Prepare and organize the learner groups that will receive your microlearning interventions.',
        cardTitle: 'Class Management',
        cardDescription: 'This page is prepared for adding sections, assigning learners, and connecting interventions to specific classes.',
        rows: [
          { label: 'Current Status', value: 'Prepared screen' },
          { label: 'Next Build', value: 'Class list and section setup' },
        ],
      };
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
    case 'display':
      return {
        title: 'Display',
        subtitle: 'Adjust how the app appears for classroom, projection, and mobile use.',
        cardTitle: 'Display Preferences',
        cardDescription: 'This page is prepared for future display options such as theme, text size, and dashboard layout preferences.',
        rows: [
          { label: 'Theme', value: 'Current visual style' },
          { label: 'Layout', value: 'Mobile-first' },
        ],
      };
    case 'profile':
      return {
        title: 'Profile',
        subtitle: 'Review your admin information and account details.',
        cardTitle: 'Admin Profile',
        cardDescription: 'This page shows the current signed-in admin profile and is ready for future profile editing features.',
        rows: [
          { label: 'Display Name', value: session.displayName },
          { label: 'Email', value: session.email },
          { label: 'Data Source', value: session.source === 'supabase' ? 'Supabase Auth + Database' : 'Local Demo' },
        ],
      };
  }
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
  topBar: {
    alignItems: 'flex-start',
    marginBottom: spacing.lg,
    zIndex: 20,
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
    left: 0,
    minWidth: 210,
    padding: spacing.sm,
    position: 'absolute',
    top: 54,
    zIndex: 30,
  },
  dropdownItem: {
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
  dropdownItemActive: {
    backgroundColor: colors.surfaceSoft,
  },
  dropdownItemPressed: {
    opacity: 0.82,
  },
  dropdownText: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
  },
  dropdownTextActive: {
    color: colors.primary,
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
  },
  infoValue: {
    color: colors.text,
    flex: 1.4,
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'right',
  },
  moduleList: {
    gap: spacing.md,
  },
  moduleCard: {
    backgroundColor: colors.surfaceSoft,
    borderRadius: radii.md,
    padding: spacing.lg,
    width: '100%',
  },
  moduleTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '900',
    marginBottom: spacing.xs,
  },
  moduleDescription: {
    color: colors.muted,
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
  pageButtonRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  pageButton: {
    flex: 1,
  },
  pressed: {
    opacity: 0.9,
    transform: [{ scale: 0.99 }],
  },
});
