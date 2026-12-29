# Buluhaton AI | Assessment recovery

Source: deped-microlearning-app-3(3).zip. Only assessment preparation, recovery, the associated tests and these notes have changed. Existing attempts and scores are retained. The chat remains non-streaming.

## What changed

New assessments use three batches of five, with at most two batches in flight per quiz. An independent review checks the proposed answers. The app recovers only complete question objects from malformed responses and checks their syntax, options, math and keys. It requests replacements for missing or rejected items up to two more times, subject to the time budget. A new server-only checkpoint retains approved items if a later round fails. A retry can resume the same draft until the lesson or language changes. A failure before a checkpoint may require new questions. Never use the service role key in your frontend.

The 2–5 second goal applies to opening a prepared quiz. Generating a fresh set, especially with retries, can take longer and use more billed requests. The number of simultaneous reservations remains limited to 24. If the draft is unfinished, students see the preparation notice. If preparation fails, Try Again uses their existing session. No additional video viewing is required.

## Update an existing classroom installation

1. Back up your current app and database. Use test accounts first. Extract the ZIP and open the folder containing package.json. Restore the .env file from your original project. Check that its Supabase URL points to the intended project. Run npm ci.
2. For the previous assessment release with its database update installed, open Supabase → SQL Editor and run supabase/assessment_recovery.sql once. If the classroom migration was never installed, or you still use the older classroom version without key_order, run the included supabase/classroom.sql first. Do not rerun schema.sql on an existing project. The recovery migration is safe to repeat. Without it, recovery is limited to the current request.
3. In the same project folder sign in, link to the matching Supabase project and publish the function.

       npx supabase login
       npx supabase link --project-ref YOUR_PROJECT_REF
       npx supabase functions deploy ai-tutor

4. Restart with npx expo start --clear and press W for a web test. Publish a new web export or mobile build using your usual process. The updated frontend is needed to improve the appearance of stored formulas. A fresh quiz needs both the SQL and the Edge Function.
5. With test accounts, open two new quizzes and one reassessment. Check the displayed fractions, exponents and radicals on the smallest device you use. Verify a hint, the selected answer contrast, post-quiz explanations and the teacher conversation preview. An already started assessment deliberately retains its original question order and key.

## What the checks cover

- The generator asks for options with parallel grammar, similar lengths, comparable units and mathematical complexity. It asks for plausible errors in sign, substitution, calculation, formula choice, property identification and conceptual understanding. Words and symbols need not match exactly.
- The app checks option lengths, duplication, simple fraction and decimal equivalence, missing fields, answer labels, KaTeX syntax and some incomplete expressions. A second model call solves the shuffled questions without seeing the proposed key. It checks for ambiguity, implausible distractors and more complicated equivalence. It cannot guarantee that every explanation, question or key is mathematically correct. Review sample sets before using them with students.
- Rejected questions can be replaced in two additional rounds, subject to the time budget. The app will not publish a partial assessment. Additional calls can increase API cost and preparation time. The prior timing estimates do not cover the new review stage.
- Each new 15-item key uses three letters four times each and one randomly selected letter three times. The generator rejects three identical answers in succession, repeating blocks and alphabetic runs. A unique database index prevents identical keys among new drafts and attempts for the same intervention. Older attempts are not backfilled. Individual questions can still overlap.
- The same KaTeX component displays tutor and assessment math. The app can also recognize conventional dollar delimiters and common standalone plain-text formulas. Stored malformed prose may still need correction. Word exports retain their existing format.
- Run npm test for answer-pattern, targeted repair, math, tutoring and recovery checks. Run npm run test:classroom for local database simulation. These tests use simulated AI responses. No OpenAI account is required for them.

The notes below cover first-time configuration and the inherited classroom features.

# Buluhaton AI | Classroom update

This source package is based on deped-microlearning-app-3(1).zip. The existing model settings, lesson instructions, math display, teacher reports and 13/15 mastery threshold remain in place. Changes take effect only after the database, Edge Function and app are updated.

## 1. Check the code without using API credits

Keep your original project. Extract this ZIP into a new folder. Open the folder containing package.json in VS Code. Use Node 22 or 24 and run these commands from Terminal → New Terminal.

    npm ci
    npm run typecheck
    npm test
    npm run test:classroom

The tests use synthetic records and a disposable, local PostgreSQL engine. They do not contact your school database or OpenAI. See CLASSROOM_TESTS.md for results and limits.

## 2. Prepare a private test project

Use fictitious students for the initial trial. Your supplied schema disables row-level security and grants broad access to existing tables, including assessment items and student records. The update checks ownership in new learner RPCs and keeps drafts private. It leaves the existing permissions unchanged. Before real students use it, restrict direct table access, test row-level policies across learner and teacher accounts, and protect answer keys and student data. Enabling RLS alone without policies can break the app.

Copy the original .env into the extracted folder only if it points to the project you intend to use. Otherwise copy .env.example to .env and set the Supabase URL and publishable key. No OpenAI key or service role key belongs in this file.

## 3. Install in order

1. Back up your database and old app. For an existing installation open Supabase → SQL Editor → New query. Paste the entire contents of supabase/classroom.sql and click Run. The migration adds private drafts, indexes, RPCs and a trigger to preserve completed video progress. It can be run again. Do not rerun schema.sql on your existing database. For a brand-new isolated test project, first install the base schema and configure Google sign-in as described in README.md.
2. In Supabase → Edge Functions → Secrets keep OPENAI_API_KEY, OPENAI_MODEL, OPENAI_FALLBACK_MODEL and OPENAI_IMAGE_MODEL. The supplied defaults are gpt-5.4-mini and gpt-4.1-mini for chat. The new function also reads the Supabase-provided server variables SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY. Never paste server keys into frontend code.
3. Run the commands below. Replace YOUR_PROJECT_REF with the intended Supabase reference. Check that the frontend points to the same project.

    npx supabase login
    npx supabase link --project-ref YOUR_PROJECT_REF
    npx supabase functions deploy ai-tutor
    npx expo start --clear

4. Press W for web. Test the complete flow in CLASSROOM_TESTS.md. For a website run npx expo export --platform web and deploy the contents of dist to your chosen web host. Register its URL in the existing sign-in redirect settings. Rebuild installed mobile clients through your usual Expo process. Update all student devices before class.
5. To roll back, restore the previous frontend and deploy the original ai-tutor from the backup. Leave the additive tables and records in place. The new progress trigger preserves the highest position and video completion on updates. If you use a manual progress-reset process, review that trigger first.

## What students will see

- Use Upload for Supabase videos or Attach Link for an embeddable YouTube video. Direct videos retain progressive playback. New uploads use a one-day cache setting. This does not transcode an MP4 or create adaptive quality levels. For a Free project use small, web-ready MP4s under your actual bucket and project limits. Try a 720p export with readable equations and an MP4 optimized for fast start. Test unlisted YouTube links on school Wi-Fi before class.
- Progress saves roughly every 15 seconds during viewing and also on pause, leaving the lesson and completion. Page closure can interrupt a final write. The latest locally stored progress is checked when reopening the same lesson. The tutor unlock threshold is still 95%.
- After video completion and language selection, the app starts preparing a private 15-question draft while the student chats. It prepares another for remediation. This may incur API charges even if a student never starts the assessment. Each draft uses a new variation, and previous questions and skill gaps guide retakes. An unused draft is not a graded attempt. Identical normalized question sets for the same intervention are rejected, including reordered sets generated by this version. Some individual items and equivalent mathematical ideas may overlap.
- Preparation allows up to 24 active reservations across this database. This is an initial setting for testing. A full class may need several waves. If the quiz is still being generated, Start waits for preparation. Failed preparations can be retried. A reservation expires after 155 seconds if the function stops unexpectedly. If usage limits are tight, lower the 24 in class_plan and rerun the migration. Longer queues can increase waits.
- Chat shows “Buluhaton AI is thinking...” until the full reply arrives. Recent history is capped at ten messages for each request. Stored history is retained. Chat limits are per worker, with 16 active replies plus a bounded waiting list. The app guards repeated taps and coalesces identical simultaneous requests on the same worker. A separate relevance check is required for explicit picture requests. Image failure leaves the text reply available.
- Save and Continue stores the answer on this device first. If connectivity drops, finish the loaded quiz on that device. A banner appears when offline or a sync fails. Reconnect and stay signed in until the server confirms the result. Reopening the same account on the same device retries pending saves. Do not clear browser storage, use private browsing, switch devices or uninstall while answers are pending. Unconfirmed selections are not saved. Fresh loads, video, tutor and hints require a connection.
- The database grades the 15 answers together. The score and item review appear before AI feedback. A placeholder is updated in the conversation and the teacher report runs separately. The original return to the dashboard after passing remains. If a student closes the app during feedback generation, reopen that intervention online to resume pending feedback.
