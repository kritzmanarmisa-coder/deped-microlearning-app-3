# DepEd Microlearning AI

Expo SDK 54 starter project for a QR-based AI microlearning classroom intervention.

This version includes the first database integration step using Supabase:

- Student login screen
- Admin login screen
- Local demo mode when Supabase is not configured
- Supabase student learner-code login through a secure RPC function
- Supabase admin email/password login through Supabase Auth
- Login activity logging in `activity_logs`
- Student home screen placeholder
- Admin dashboard placeholder
- Expo SDK 54 configuration
- EAS Build configuration
- Android, iOS, and web run scripts

---

## Tech Stack

- Expo SDK 54
- React 19.1
- React Native 0.81
- TypeScript
- Supabase JavaScript client
- Supabase PostgreSQL database
- Supabase Auth for admin login
- EAS Build config through `eas.json`
- Expo web support through `react-native-web`

---

## Project Structure

```text
.
├── App.tsx
├── app.json
├── eas.json
├── index.ts
├── package.json
├── supabase
│   └── schema.sql
├── src
│   ├── components
│   ├── constants
│   ├── data
│   ├── lib
│   │   └── supabase.ts
│   ├── screens
│   ├── services
│   │   └── authService.ts
│   ├── types
│   └── utils
└── tsconfig.json
```

---

## Important: Free Supabase Setup

You can start with Supabase Free Plan for classroom pilot testing.

For this first stage, use Supabase to store:

- student profile records
- admin profile records
- login activity logs

For now, host large videos outside Supabase, such as YouTube unlisted, Google Drive, or another video host. This keeps your Supabase free storage and bandwidth usage low.

---

## Supabase Setup Steps

### 1. Create a Supabase project

Go to Supabase and create a new project.

Save these values:

```text
Project URL
Publishable key
```

Use the publishable key in the Expo app. Do not use the secret/service-role key inside the app.

---

### 2. Run the database SQL

Open your Supabase project dashboard.

Go to:

```text
SQL Editor -> New query
```

Copy everything from:

```text
supabase/schema.sql
```

Paste it into the SQL Editor and click Run.

This creates:

```text
profiles
activity_logs
student_login RPC function
basic Row Level Security policies
```

---

### 3. Create your admin account

In Supabase Dashboard, go to:

```text
Authentication -> Users -> Add user
```

Create your admin email and password.

Example:

```text
Email: your-email@example.com
Password: your-secure-password
```

After creating the user, go back to SQL Editor and run this, replacing the placeholders:

```sql
insert into public.profiles (auth_user_id, role, display_name)
select id, 'admin', 'YOUR_ADMIN_NAME'
from auth.users
where email = 'YOUR_ADMIN_EMAIL'
on conflict (auth_user_id)
do update set
  role = 'admin',
  display_name = excluded.display_name,
  updated_at = now();
```

Example:

```sql
insert into public.profiles (auth_user_id, role, display_name)
select id, 'admin', 'Teacher Admin'
from auth.users
where email = 'teacher@example.com'
on conflict (auth_user_id)
do update set
  role = 'admin',
  display_name = excluded.display_name,
  updated_at = now();
```

---

### 4. Add your Supabase keys to Expo

Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

Edit `.env`:

```text
EXPO_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-publishable-key
```

Expo requires public client-side environment variables to start with `EXPO_PUBLIC_`.

---

### 5. Run the app

Install dependencies:

```bash
npm install
```

Start Expo:

```bash
npm start
```

Run on web:

```bash
npm run web
```

Run on Android:

```bash
npm run android
```

Run on iOS:

```bash
npm run ios
```

Type-check:

```bash
npm run typecheck
```

---

## How login works

### Student login

Student login uses:

```text
learner code + display name + section
```

When Supabase is configured, the app calls:

```text
student_login
```

This Supabase RPC function:

1. creates or updates the student profile,
2. writes a `student_login` event to `activity_logs`,
3. returns the student session to the app.

### Admin login

Admin login uses Supabase Auth email/password.

The admin must also have a matching row in:

```text
profiles
```

with:

```text
role = admin
```

---

## Local demo mode

The app still works without Supabase.

If `.env` is not configured, the app shows:

```text
Local demo mode
```

Student demo:

```text
Learner Code: SHS-001
Display Name: Juan Learner
Section: Grade 11 STEM A
```

Admin demo:

```text
Email: admin@deped.local
Password: Admin@123
```

Once your `.env` file is configured, the app switches to Supabase mode automatically.

---

## EAS Build Commands

Before using EAS, log in to your Expo account:

```bash
npx eas-cli login
```

Configure or link the project:

```bash
npm run eas:configure
```

Create an Android preview APK:

```bash
npm run eas:preview:android
```

Create an Android development build:

```bash
npm run eas:development:android
```

Create production builds for Android and iOS:

```bash
npm run eas:production:all
```

The included `eas.json` contains these profiles:

- `development` for internal development builds with `expo-dev-client`
- `preview` for internal Android APK testing
- `production` for store-ready builds

---

## Important Security Notes

### Supabase keys

Use only the Supabase publishable key in this Expo app.

Never put these in the Expo app:

```text
service_role key
secret key
OpenAI API key
```

### OpenAI API keys

Do not put your OpenAI API key inside this Expo app.

Use this structure later:

```text
Expo app -> Supabase Edge Function or backend API -> OpenAI API
```

---

## Suggested Next Development Parts

1. Add lesson table and lesson list
2. Generate QR links for lessons
3. Add video player and video progress logs
4. Add AI Q&A through a Supabase Edge Function or backend API
5. Add mock exam tables and scoring
6. Add teacher dashboard analytics
7. Add CSV/Excel export for intervention records

---

## Validation Performed Before Packaging

The updated project was checked with:

```bash
npm run typecheck
```

The TypeScript check completed successfully.
