**Classroom update** — Follow [START_HERE.md](START_HERE.md) first. The sections below document the original project.

# Buluhaton AI

Expo SDK 54 project for a QR-based AI microlearning classroom intervention app.

This build changes the prototype from local storage to **Supabase-backed saving** and changes login to **Google-only login through Supabase Auth**.

## Main changes in this version

- Google-only login for Admin and Student portals
- Supabase Auth with Google OAuth
- All admin records saved to Supabase instead of local AsyncStorage:
  - profile details
  - school year
  - subjects
  - interventions
  - classes
  - manually added students
  - class-student selections
  - class QR join tokens
  - activity logs
- Supabase Storage support for uploaded intervention videos
- Video file selection still validates up to 1GB
- Full `supabase/schema.sql` included
- RLS disabled on app tables for prototype testing, as requested

## Required Supabase setup

### 1. Create or open your Supabase project

Copy these from Supabase Project Settings > API:

```text
Project URL
Publishable key
```

### 2. Enable Google OAuth in Supabase

In Supabase Dashboard:

```text
Authentication -> Providers -> Google
```

Enable Google, then add your Google OAuth Client ID and Client Secret.

In Google Cloud Console, add the Supabase callback URL shown in Supabase. It usually looks like:

```text
https://YOUR-PROJECT-REF.supabase.co/auth/v1/callback
```

Then open:

```text
Authentication -> URL Configuration
```

Add these Redirect URLs for local testing and app deep links:

```text
buluhaton-ai://auth/callback
http://localhost:8081
http://localhost:8081/**
```

Set the Site URL to your Expo web URL during local testing, usually:

```text
http://localhost:8081
```

This build now handles the OAuth callback automatically, exchanges the Google login code for a Supabase session, restores the profile, and routes the user into the selected Admin or Student portal.

### 3. Run the database SQL

In Supabase:

```text
SQL Editor -> New query
```

Paste and run:

```text
supabase/schema.sql
```

This creates app tables and public storage buckets:

- `profiles`
- `admin_settings`
- `subjects`
- `interventions`
- `student_records`
- `class_records`
- `class_students`
- `activity_logs`
- `student_intervention_progress`
- `ai_conversation_messages`
- `intervention-videos` storage bucket
- `profile-images` storage bucket

RLS is disabled for prototype testing. Re-enable and secure it before a production rollout.

### 4. Add your Supabase keys

Create `.env` in the project root:

```text
EXPO_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-publishable-key
```

Do not place service-role keys or OpenAI API keys inside the Expo app.

## Running the app

Install dependencies:

```bash
npm install
```

Start Expo:

```bash
npx expo start -c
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

## Google login behavior

The login page lets the user choose either:

- Student
- Admin

Then the user clicks:

```text
Continue with Google
```

The selected role is saved in the user profile row in Supabase. For a prototype, this keeps login simple. Before production, restrict who can become Admin.

## Student workflow note

Students can sign in with Google. The teacher can manually add students in My Students using full name, Google email, and section. Each class also has a shareable QR code that can enroll a Google-signed-in learner into the class without creating duplicate membership records.

## Video upload note

The app still allows selecting videos up to 1GB. Uploaded video files are sent to the Supabase Storage bucket named:

```text
intervention-videos
```

Your actual free/pro plan storage and bandwidth limits still depend on your Supabase account.

## EAS Build Commands

```bash
npx eas-cli login
npm run eas:configure
npm run eas:preview:android
npm run eas:development:android
npm run eas:production:all
```

## Security reminder

This build is prototype-friendly. Before using it for a real student rollout, review:

- DepEd/school approval
- parent/guardian consent if needed
- privacy notice
- RLS policies
- role restrictions for Admin users
- retention policy for logs and student data

## Student Portal assignment flow

The Student Portal now reads assignments directly from Supabase.

A student will see an intervention in **My Buluhaton** only when:

1. The teacher may add the student's Google email in **Admin Portal -> Classes -> My Students** and select that learner while creating a class; or the teacher may share the class QR code.
2. A learner scanning the QR signs in with Google when needed, confirms their full name, and is enrolled automatically.
3. Existing learners and existing class memberships are reused instead of duplicated.
4. The assigned intervention then appears in **My Buluhaton**.

On first student login, the app links matching `student_records` rows to the student's `profiles.id`. The Student Portal then reads:

```text
student_records -> class_students -> class_records -> interventions
```

The student profile picture and editable basic information are saved in `profiles`, while portal navigation events are saved in `activity_logs`.

If you already ran an older version of `supabase/schema.sql`, run it again. The script is idempotent and adds the indexes used by the Student Portal assignment lookup.

## Student conversation intervention flow

This version changes an assigned intervention into a chat-style learning frame:

1. The intervention video appears as the first Buluhaton AI message together with the teacher's description.
2. The student must watch at least 95% of the video before the chat input unlocks.
3. During the first viewing, seeking ahead is blocked. After the 95% requirement is reached, replay seeking is allowed.
4. Uploaded/direct video files play inside the frame. YouTube and Vimeo links are embedded inside the frame rather than opening another page.
5. After completion, the video remains available at the top for replay and review while the AI tutor conversation appears below it.
6. Video progress, completion, student questions, AI responses, and timestamps are saved to Supabase and restored when the intervention is reopened.

Run `supabase/schema.sql` again. It adds:

- `student_intervention_progress`
- `ai_conversation_messages`

### Deploy the AI tutor Edge Function

The OpenAI API key must remain server-side. This project includes:

```text
supabase/functions/ai-tutor/index.ts
```

From the project folder:

```bash
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase secrets set OPENAI_API_KEY=YOUR_OPENAI_API_KEY
npx supabase secrets set OPENAI_MODEL=gpt-5.4-mini
npx supabase functions deploy ai-tutor
```

`OPENAI_MODEL` is optional. If omitted, the function uses `gpt-5.4-mini`. You may also set it to `gpt-5-mini` if your OpenAI API project has access.

Do not place `OPENAI_API_KEY` in `.env` or any `EXPO_PUBLIC_` variable. The Expo app calls the authenticated Supabase Edge Function, and the function calls the OpenAI Responses API.


## AI tutor and video stability repair

This build includes the following repairs:

- The app now validates and reads the actual Edge Function error response instead of showing only `Edge Function returned a non-2xx status code`.
- The missing AI response variable in `studentChatService.ts` was fixed.
- The student's message and the AI reply are saved together only after a successful AI response, preventing incomplete conversation rows.
- The Edge Function now returns useful status codes and messages for missing API keys, invalid models, quota problems, and OpenAI API failures.
- Direct web videos use a stable HTML5 video element rather than recreating the player during progress updates.
- Native direct videos use one persistent `expo-video` player instance.
- YouTube and Vimeo embeds retain a stable iframe/WebView source.
- Supabase progress writes remain throttled, so playback is not interrupted by database writes.
- The video remains visible after the 95% requirement is completed and can be replayed or seeked for review.

After replacing the project, deploy the repaired Edge Function again:

```bash
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase secrets set OPENAI_API_KEY=YOUR_OPENAI_API_KEY
npx supabase secrets set OPENAI_MODEL=gpt-5.4-mini
npx supabase functions deploy ai-tutor
```

Then restart Expo:

```bash
npx expo start -c
```

If the AI still fails, the app should now display the specific server error. You can also inspect it at:

```text
Supabase Dashboard -> Edge Functions -> ai-tutor -> Logs
```

For smoother uploaded-video playback, use MP4 files encoded with H.264 video and AAC audio. Large files still depend on the learner's connection and Supabase Storage bandwidth.


## Admin Portal class QR enrollment update

Run `supabase/schema.sql` again after replacing the project. The update adds:

- `class_records.join_token`
- `class_records.join_enabled`
- indexes used to locate classes and student Gmail records

The script fills join tokens for existing class records and reloads the Supabase schema cache.

### Class QR flow

1. Open **Classes -> My Classes**.
2. Click the QR icon on a class card.
3. Share the QR image or copy/share the class join link.
4. The learner scans the code.
5. When not signed in, the app opens Google sign-in as a Student.
6. The learner confirms their full name.
7. Buluhaton AI creates or reuses the teacher's student record, enrolls the learner in the class, applies the class section, and opens **My Buluhaton**.
8. When the learner is already enrolled and signed in, the app skips duplicate enrollment and opens the Student Portal directly.

Class QR links use the registered application scheme:

```text
buluhaton-ai://join-class/JOIN_TOKEN
```

For scanning outside Expo Go, install an EAS development/preview/production build so the `buluhaton-ai` scheme is registered on the device.

### Updated manual student form

The Admin Portal now asks only for:

- Full Name
- Google/Gmail Address
- Section

Student code is no longer required for manual enrollment.

### UI updates

- Clickable Admin Portal cards use a consistent darker blue style with white or light text for stronger contrast.
- Intervention QR generation was removed from **Your Interventions**.
- QR generation is now attached to each class in **My Classes**.
- **My Classes** and **My Students** include a Back button to return to the school-year selection screen.

## AI Tutor Mastery Workflow v2.0

This version restructures Buluhaton AI into a guided Senior High School tutor with:

- teacher-like, patient, professional, non-judgmental responses;
- direct responses limited to 200 words;
- competency-aligned scaffolding and feedback;
- English, Hiligaynon, or mixed-language preference per intervention;
- active-learning prompts, hints, skill-gap identification, and proactive next steps;
- optional AI-generated educational visuals when a learner explicitly asks for an image or diagram;
- automatic 15-item situational multiple-choice assessments;
- one item at a time with no correctness revealed until the attempt is finished;
- 13/15 mastery threshold;
- automatic remediation and fresh assessments until mastery is reached;
- read-only completed interventions;
- live Supabase results in Admin Analytics and Class Results.

### Required Supabase database update

Run the complete file below in **Supabase Dashboard -> SQL Editor**:

```text
supabase/schema.sql
```

It adds:

- `student_tutor_sessions`
- `assessment_attempts`
- `assessment_items`
- mastery fields on `student_intervention_progress`
- image/metadata fields on `ai_conversation_messages`
- the public `tutor-visuals` Storage bucket

### Redeploy the AI tutor Edge Function

```powershell
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase secrets set OPENAI_API_KEY="YOUR_OPENAI_API_KEY"
npx supabase secrets set OPENAI_MODEL="gpt-5.4-mini"
npx supabase secrets set OPENAI_IMAGE_MODEL="gpt-image-1"
npx supabase functions deploy ai-tutor
```

`OPENAI_IMAGE_MODEL` is optional. It is used only when a learner explicitly requests an actual image or diagram.

### Start the application

Restore your working `.env` file, then run:

```powershell
npm install
npx expo start -c
```

### Validation performed

- `npm run typecheck`
- Expo web export


## Hiligaynon AI tutor reliability update

The AI tutor Edge Function now normalizes Unicode input, accepts pure Hiligaynon/Ilonggo messages, retries temporary OpenAI processing errors with exponential backoff, and uses a compact multilingual fallback request when a normal chat request encounters a temporary server error.

After updating this project, redeploy the function:

```powershell
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase secrets set OPENAI_MODEL="gpt-5.4-mini"
npx supabase secrets set OPENAI_FALLBACK_MODEL="gpt-4.1-mini"
npx supabase functions deploy ai-tutor
```

Then restart Expo with `npx expo start -c`.

## Class analytics, performance feedback, conversation downloads, and privacy notice

Run `supabase/schema.sql` again after installing this version. It adds:

- `privacy_consents`
- `student_performance_feedback`
- indexes used by class analytics and reporting

The schema remains idempotent and keeps RLS disabled, matching the current prototype configuration.

### Data privacy agreement

A mandatory privacy and research notice is shown after every Google login for both teachers and learners. The wording is role-specific. Users must choose either:

- **Agree and Continue**
- **Decline and Log Out**

Only the first agreement for the current consent version is recorded in `privacy_consents`. The notice is still displayed on later login sessions, but duplicate agreement records are not created.

### AI-generated individual performance feedback

After every completed 15-item assessment, the Edge Function now generates and saves:

- overall performance
- demonstrated strengths
- skills needing improvement
- common misconceptions
- recommended enrichment or remediation activities
- suggested teacher intervention

The student-facing feedback remains concise. Teacher-facing feedback is stored permanently in `student_performance_feedback` and appears in the downloaded class result under a separate **Individual Performance Feedback** page.

Redeploy the Edge Function after applying this version:

```bash
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase functions deploy ai-tutor
```

### Class Details analytics

The Class Details frame now uses actual Supabase records to display:

- intervention completion rate
- video completion rate
- average assessment rating
- number of assigned and active learners
- assessment attempts
- AI questions asked
- mastery distribution
- most common recorded skill gaps

When no learner activity is available, the frame displays **No data available yet** instead of sample information.

### Downloadable reports

The class result Word-compatible file includes:

1. class information and the six-column learner summary table;
2. a page break;
3. an **Individual Performance Feedback** section for each learner.

From the conversation preview popup, the teacher can download one learner's Student–AI Tutor conversation with timestamps, class information, topic, Gmail, and final mastery status. Assessment exchanges are excluded from that conversation record.

## Class result Word export layout update

The class result download now starts **Buluhaton AI Class Result** and **Individual Performance Feedback** on separate pages. Individual learner feedback blocks flow continuously and move to another page only when space is insufficient. The export also includes upper-right `Page X out of Y` Word page fields and clearly labeled learner feedback sections.
