# Buluhaton AI • Math update

Use this copy in a new folder. Keep your original ZIP as a backup. This update does not require any database migration. Do not rerun schema.sql against an existing project.

## 1. Set up the app

Extract the ZIP, open the folder containing package.json in VS Code and select Terminal → New Terminal. Use Node.js 22 LTS or 24 LTS. Copy the original project's .env file into this folder alongside package.json. It should contain only EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY. If needed, fill in .env.example and save it as .env. Never put your OpenAI key in the frontend.

Run these commands in order.

    npm ci
    npm run typecheck
    node scripts/check-tutor.cjs
    npx expo start --clear

Press W for web. The local app still uses the deployed Supabase function. Stop Expo with Ctrl+C before continuing in the same terminal.

## 2. Update your Supabase tutor

Check that the OpenAI API project can access gpt-5.4-mini. In Supabase, select the intended project and go to Edge Functions → Secrets. Keep the existing OPENAI_API_KEY and OPENAI_IMAGE_MODEL. Record the previous model names for rollback. Set these two values without quotation marks.

    OPENAI_MODEL=gpt-5.4-mini
    OPENAI_FALLBACK_MODEL=gpt-4.1-mini

A saved model secret overrides the source default immediately. The backup is used for temporary server or network failures in chat. An access or billing error requires fixing the API configuration.

Publish the frontend with math support before deploying the new prompt so old clients do not show raw LaTeX. Test in a separate project first if available. In the VS Code terminal, replace YOUR_PROJECT_REF with the project reference from the Supabase project URL.

    npx supabase login
    npx supabase link --project-ref YOUR_PROJECT_REF
    npx supabase functions deploy ai-tutor

The new function uses 1,200 output tokens for primary chat and 800 for backup chat. It retains a 200-word learner limit and removes a trailing unfinished formula. The model is instructed to verify calculations. This is not a symbolic correctness checker. Review generated assessments before research use.

## 3. Publish the frontend and verify

For local testing run npx expo start --clear and press W. For web hosting run the following and publish the contents of dist through your existing host. Keep your existing Google sign-in redirect configuration.

    npx expo export --platform web

For installed apps, rebuild and distribute through your usual Expo process. Test on the actual phones before class. The source ZIP excludes dependencies, local settings, build output and Git history. The lockfile restores dependencies. KaTeX fonts are bundled locally. If you update KaTeX, run node scripts/math-css.cjs to refresh them.

Use test accounts with fictitious data. The inherited prototype database schema disables row-level security and grants broad access. Have your database access policies reviewed before using real student records. This update leaves those policies unchanged.

1. Start a new ellipse conversation. Ask for a horizontal ellipse centered at (2, −1) with semi-axes 5 and 3. Expect squared (x−2) over 25 plus squared (y+1) over 9, equal to 1.
2. Ask in Hiligaynon for the focal distance. Expect the square root of 25 minus 9 under the radical, giving 4.
3. Check the question, choices, selected answer contrast, hints, missed-item review, feedback and teacher conversation preview. Check that answers can be tapped. The passing score remains 13/15.
4. Confirm usage in the OpenAI project dashboard. Model changes may affect charges.
5. Previously stored formulas display when surrounded by supported delimiters, including backslash-parentheses, backslash-brackets or paired double dollars. Unmarked text stays unchanged. Word transcript exports retain source notation.

To roll back, restore your previous model secrets, deploy ai-tutor from your original project and republish its frontend. No records need to be deleted.
