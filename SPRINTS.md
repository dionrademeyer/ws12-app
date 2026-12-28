# WS12 Sprint Tracker

Updated by `ws12-product-lead` after every run. A sprint is DONE only when `ws12-qa` signs off every box.

**Current sprint:** Sprint 6 (IN REVIEW: boxes 1, 2, 3 and 5 signed off by QA, sprint waiting on Didi for box 4, the first approved lessons). Sprint 7 is IN PROGRESS (box 1 pulled forward and signed off by QA on 2026-12-28). Sprint 2 is BLOCKED on Didi, Sprint 3 is IN PROGRESS with one box blocked on Didi, Sprints 4 and 5 are DONE
**Sprint length:** 1 week
**Status key:** TODO / IN PROGRESS / IN REVIEW / DONE / BLOCKED

## Needs from Didi

- [ ] Tier contents for R99, R199 and R349
- [ ] Visual reference image for the dashboard
- [ ] WS12 Constitution (if it exists)
- [x] Supabase project: DECIDED 2026-12-12. Didi chose a new project. Created "ws12-app" (ref `ycuruksuyfkfgwysqcut`, region eu-west-2 London, org WinStrat12). Use this project. Do not touch the old paused projects ("Winning Strategies for Grade 12", "WinStrat12App", "feedback") or "procrastination-warrior". Apply the migrations here, but only to this project.
- [x] Apply the 9 migrations to "ws12-app": DONE 2026-12-15. Didi ran them in the SQL Editor as one file, and they are recorded under their original versions. 46 tables, RLS on every one. Supabase advisors: `my_consent_status` is flagged as a security definer view (by design, it shows learners only their own consent status; to be replaced by a function in a new migration so the linter passes); the WARN on security definer functions and the INFO on `consent_contacts`, `kb_chunks` and `payment_events` having no policies are by design (server only).
- [ ] Apply the new migrations `20261221000100_ai_tutor.sql` and `20261221000200_kb_chunk_text_review.sql` to "ws12-app", in that order (Sprint 6, added 2026-12-21; nothing was applied by the agents). It replaces the `my_consent_status` view with a function, so the security definer view advisor finding goes away once it is applied.
- [ ] Delete the empty table "WS12 all migrations" in ws12-app (made by mistake by the CSV importer on 2026-12-15; it is not part of the app). Table Editor, right-click the table, Delete table.
- [ ] Google OAuth client ID for sign-in - needed by Sprint 2
- [ ] PayFast sandbox and Stripe test keys - needed by Sprint 2 (My Library purchases)
- [ ] Book manuscript MLS 1 to 52 in English and Afrikaans (editable format, with lesson numbers) - needed before lessons load (Sprint 4) and for Tutor content (Sprint 6)
- [ ] Core IP text from the book: DCA formula, DNA of a Successful Matriculant, Pencil story, Force Field Analysis - needed by Sprint 4
- [ ] The five profiling questionnaires with items, scoring and result bands (EN and AF) - needed by Sprint 5
- [ ] Approve the POPIA parental consent flow (Product Bible 3.3) - needed by Sprint 2
- [ ] Approve adding Product Bible items to sprints (lesson card, Journey, Self-assessments, Parent home, Settings, Help, Logout, Exam calendar, Strategy Library, Achievements, Push notifications, offline sync, Admin) - see Product Bible Chapter 15, question 10
- [ ] Lesson unlock rule and pre-season view for the Class of 2027 - needed by Sprint 3
- [ ] Verified South African support lines for Help and the AI Tutor - needed by Sprint 2
- [ ] AI model provider, budget and daily Tutor limit - needed by Sprint 6. The Tutor is built provider-neutral: no provider is wired in, and the daily limit is a placeholder of 20 questions per learner in `ai_agent_settings` (one SQL update to change). Before a provider is switched on, the assignment and statistics refusal bypasses from QA round 3 must be closed
- [ ] Approve the first small set of lessons for the Tutor (Sprint 6 box 4): which lessons, in both languages, from the manuscript. Until then the Tutor honestly says it has no lessons to answer from
- [ ] Deploy the `ai-gateway` edge function and keep `AI_PROVIDER` unset until a provider is chosen (no secrets needed beyond the Supabase ones)
- [ ] Tutor chat retention: keep learner questions and replies in `ai_messages` for 90 days (Product Bible 7.4, proposed)? Nothing is deleted until Didi decides
- [ ] Review the Tutor's fixed replies in English and Afrikaans (I don't know, no lessons yet, refusals, the support reply for a learner in distress), plus a first-language Afrikaans review
- [ ] Parent purchases: does a parent's purchase cover one linked child, all linked children, or only the parent (Product Bible Chapter 15, question 18) - needed by Sprint 2
- [ ] Grade 11 sign-ups: allow Class of 2027 learners who are still in Grade 11 the full experience (Product Bible Chapter 15, question 13) - needed by Sprint 2
- [ ] Approve the withdraw rule: withdrawing consent (or the parent removing the link) removes the link and stops the child's data being processed (Product Bible 3.3, proposed)
- [ ] Parent consent page: should it show the learner's email, since no first name is stored before consent?
- [ ] Should a partial Stripe refund remove access (today only a full refund does)?
- [ ] Approve the consent policy version label `draft-2026-11` and the consent and parent wording, plus a first-language Afrikaans review of the new strings
- [ ] Support email address for "Contact support" and the Help screen
- [ ] Dashboard card order: the Product Bible 3.5 order puts "Your Next Win" last, below the whole study plan at 360px. Move it up to just after the countdown? (one line change)
- [ ] Products and prices in the database for R99, R199 and R349 (with the tier contents), so `create-checkout` can return a sandbox checkout. Today every tier answers `not_found` by design.
- [ ] Starter plan defaults: study bands start at 08:00 (morning), 14:00 (afternoon), 18:00 (evening) and 21:00 (late), two sessions a day, 45 minutes (60 for a past paper). Keep or change?
- [ ] A screen for learners to change their study days and times after onboarding (today only onboarding sets them, so the starter plan can only suggest adding sessions by hand)
- [ ] Goals: should a goal store a unit (percent, hours) so study and personal goals show "10 hours" rather than a plain number?
- [ ] Deleting a completed session keeps its streak credit (deliberate, so a streak cannot be lost by tidying up). Keep?
- [ ] Progress: "Overall study progress" counts tasks only (Product Bible 3.9). A learner who plans only with Planner sessions sees "No study planned this week yet." Count sessions too? (one line change)
- [ ] Progress: learners can add marks but not edit or delete one. Add a small "My marks" list with delete?
- [ ] Parent weekly update: approve sending (email first, WhatsApp later), the Sunday timing, and a parent opt-out setting. The summary data and text are ready; nothing is sent.
- [ ] Analytics retention: 24 months proposed (Product Bible Chapter 15, question 16). Nothing is deleted until Didi decides.
- [ ] Offline reading (Product Bible 2.6): the PWA built on 2026-12-28 keeps only the app's own files on the device, never learner data. Showing today's plan or this week's lesson offline, and queuing task ticks, would mean storing that learner's data on the phone. Approve a device-only store for this (cleared on logout), or keep the app shell only?
- [ ] App install name and icon: the installed app is called "WS12" in both languages, with "WS12 Winning Strategies for Grade 12" as the full English name in the manifest (one manifest cannot switch language). The icon is the current navy and gold WS12 favicon. Keep, or send a designed icon?
- [ ] Hosting for staging (Sprint 7): the host must serve `/sw.js` and `/index.html` with `Cache-Control: no-cache`, and send every unknown app path to `index.html`, so updates reach learners straight away
- Full list of open questions: `docs/product-bible.md` Chapter 15

---

## Sprint 0 - Product Bible (status: DONE)

Write `docs/product-bible.md` covering the 14 chapters in `docs/build-plan.md`.

- [x] Learner persona, parent persona, teacher persona (South African context)
- [x] App architecture and how the website and app share one login
- [x] Screen-by-screen UX for every screen in the brief, each answering "what does the learner do next?"
- [x] Feature priorities (must / should / later) mapped to sprints
- [x] User journeys: learner signup, parent buys and invites, learner adds parent, daily study loop
- [x] Database architecture (tables, relations, RLS approach)
- [x] AI agent architecture and the content-to-knowledge plan for Melvin's book
- [x] Monetisation (tiers), analytics and KPIs, admin, school portal, parent portal, app store plan
- [x] Open questions listed for Didi
- [x] QA sign-off: matches brief and decisions, copy rules followed

## Sprint 1 - Foundation (status: DONE)

- [x] Vite + React + TypeScript + Tailwind project, Prettier and ESLint
- [x] Folder structure separating UI, business logic, data, AI services, auth
- [x] Supabase client setup with environment variables (no secrets in code)
- [x] Full schema migration from the Product Bible with RLS on every table
- [x] App shell: bottom nav on mobile, sidebar on desktop, avatar menu
- [x] i18n layer with English and Afrikaans
- [x] Demo mode with seed learner Thabo Mokoena, clearly labelled as demo
- [x] CI: build, lint, type check and tests pass
- [x] Block client writes to `profiles.is_demo` in the migration (server-only) (Sprint 0 QA carry-over)
- [x] `give_consent()` switches an existing pending parent link to active; unique constraint on `parent_links` (`learner_id`, `parent_id`) (Sprint 0 QA carry-over)
- [x] Product Bible 3.3 wording aligned: language is saved before consent (Sprint 0 QA carry-over, doc edit)
- [x] Product Bible 6.2 relations include `learner_preferences`, one row per learner (Sprint 0 QA carry-over, doc edit)
- [x] QA sign-off

Built on 2026-11-16 (commits 110af22, ca9d128, cb5b7cd, 528a3a3, b47f2ee, ae35101). QA signed off every box in round 2 on ae35101. The migration was proven in PGlite only; it has not been applied to a Supabase project yet, so it may still be edited in place until it is first applied. After that every change goes in a new migration file. Left for Sprint 2: `create_invite()`, `redeem_invite()` and `claim_entitlements()`. TypeScript types are generated once the Supabase project exists.

## Sprint 2 - Identity, Library and Parents (status: BLOCKED)

- [ ] Welcome, Google sign-in, email sign-in (BLOCKED: built and QA passed locally; live sign-in needs the Supabase project and Google OAuth client)
- [x] 5-step onboarding with progress indicator
- [x] Profile view and edit, subjects, exam date
- [ ] My Library: purchased books (EN and AF) and bonus files from Supabase storage, by tier (BLOCKED: logic and screen QA passed locally; needs the Supabase project, tier contents and the book files)
- [ ] Purchase flow hooks: PayFast ITN and Stripe webhook edge functions (sandbox only) (BLOCKED: logic and sandbox guards QA passed in tests; needs PayFast sandbox and Stripe test keys for a live sandbox run)
- [x] Parent linking both ways (invite code and add-parent), with POPIA parental consent
- [x] Consent hardening from Sprint 1 QA: bind `give_consent()` to the invited parent contact, expire consent requests after 30 days, decide what `withdraw_consent()` does to an active parent link
- [ ] QA sign-off including RLS tests (a learner cannot read another learner's data) (RLS signed off locally in round 2; final sign-off after the blocked boxes run on a real project)

Built on 2026-11-23 (commits c3715bb to 2b47b47). On 2026-11-30 `create-checkout` was built (sandbox only, price from the server) and a trial date can no longer fall on or after the final; both QA passed in tests, live sandbox run still blocked on the keys. Interface in `docs/api-contract.md`, three new migrations (not applied anywhere yet), edge functions in `supabase/functions/`. Still to do once the project exists: run the Deno functions, generate TypeScript types, check Google data in `auth.identities`, build `create-checkout`.

Verification note from Sprint 0 QA: confirm how Supabase handles Google name and picture metadata on each sign-in, and test that no name or picture is kept in app tables before parental consent (Product Bible 2.3).

## Sprint 3 - Dashboard (status: IN PROGRESS)

- [x] Real exam countdown from profile, "Set your exam date" empty state
- [x] Today's Study Plan with tasks that save, update progress and streak
- [x] Streak card calculated from real activity, milestones 3, 5, 7, 14, 30, 60, 100
- [x] Tip of the Day from the tips table
- [ ] Weekly lesson unlock rule added to `can_read_content_body()` (BLOCKED: needs the unlock rule from Didi)
- [x] "Your Next Win" rule-based recommendation
- [x] Notification bell with unread badge
- [ ] QA sign-off at 360px, 768px, 1024px, 1440px (layout checks pass at all four widths for the built boxes; final sign-off once the unlock box is in)

Built on 2026-11-30 (commits ae13e6b to 1927ba8), proven in PGlite and demo mode only. Tip of the Day shows only approved tips from the tips table; none exist yet, so the demo uses a labelled sample. `study_activity` is now server-written only (Product Bible 6.1 and 6.3 updated).

## Sprint 4 - Productivity (status: DONE)

- [x] Goals: create, edit, progress, deadline, action button
- [x] Planner: today, week, month; add, edit, delete, complete sessions
- [x] Streak engine hardened (time zones, missed days)
- [x] Planner built so AI can generate sessions later
- [x] QA sign-off

Pulled forward and built on 2026-12-07 (commits c8865be to 2bc82bc). QA signed off every box in round 2. Proven in PGlite and demo mode only; the migration `20261207000100_productivity.sql` is not applied to any project. Contract in `docs/api-contract.md` ("Goals and Planner functions (Sprint 4)").

## Sprint 5 - Intelligence (status: DONE)

- [x] Progress screen: subject bars, study hours, tasks, streaks, weekly and monthly charts from real state
- [x] Recommendation engine v2 using goals, activity, weak areas, upcoming exams
- [x] Analytics events table and tracking of the events listed in the brief
- [x] Parent weekly progress summary (data ready; sending needs Didi's approval)
- [x] QA sign-off

Built on 2026-12-14 (commits f11562f to 1f873ca). The product lead's own review passed every box in round 2; the independent `ws12-qa` agent then reviewed the commits and signed off boxes 1 to 4 (840 tests, 360 and 1440 px in EN and AF), which is the sign-off for box 5. New migration `20261214000100_intelligence.sql` (no earlier migration edited), proven in PGlite only; not yet applied to "ws12-app" (see Needs from Didi). Contract in `docs/api-contract.md` ("Intelligence functions (Sprint 5)"). "Weak areas" use the Product Bible 3.9 definition (10 points below target, proposed). Events for the Tutor, lessons, strategies and self-assessments are defined and checked by the database, and are wired when those screens exist.

## Sprint 6 - AI Tutor (status: IN REVIEW)

- [x] Tutor chat UI with suggested actions (signed off by the independent `ws12-qa` review in round 2; built in e6ac8e7, fixed in ab435c1)
- [x] AI service layer behind a Supabase edge function (no API keys in the browser) (signed off by the independent `ws12-qa` review in round 2; built in 25b7b66 and d832be9; no provider wired in, so it runs in "not configured" mode)
- [x] Knowledge base tables and retrieval from approved WS12 content only (signed off by the independent `ws12-qa` review in round 2; built in d82d142, proven in PGlite with labelled test fixtures only)
- [ ] First controlled content: a small set of lessons approved by Didi (BLOCKED: needs the manuscript and Didi's approved lessons; no lesson text was seeded or written)
- [x] Guardrails: says "I don't know" rather than inventing content (signed off by the independent `ws12-qa` review in round 4; failed rounds 1 to 3, last fix in 1339e6d)
- [ ] QA sign-off

Built on 2026-12-21 (commits d82d142 to 364074d, QA round 1 fixes in eb6550f and ab435c1, round 2 fixes in dc963c9 and ed41f5d, round 3 fix in 1339e6d), provider-neutral and without any content from the book. New migrations `20261221000100_ai_tutor.sql` and `20261221000200_kb_chunk_text_review.sql` (no earlier migration edited), proven in PGlite only and not applied to "ws12-app". The `ai-gateway` edge function is not deployed and no secret was set; no AI provider was called.

Entry condition before any AI provider is switched on: the assignment and statistics refusal bypasses that `ws12-qa` listed in round 3 must be closed and re-tested by QA. MET on 2026-12-28: closed in d9d0e16 and passed by the independent `ws12-qa` review (119 phrasings run side by side, no distress regressions). New entry condition from that review: close the distress phrasings still missed ("There's no point in living", "I can't do this anymore", "Ek kan nie meer nie", "I feel hopeless about everything", "I am worthless in every way") and add a distress rule to the model instructions, then re-test with QA. Today they cannot do harm, because without a provider no model text reaches a learner. When box 5 passes, the sprint status is: boxes 1, 2, 3 and 5 signed off, sprint waiting on Didi for box 4; box 6 (QA sign-off) cannot be ticked while box 4 is blocked. Contract in `docs/api-contract.md` ("AI Tutor (Sprint 6)").

## Sprint 7 - Launch readiness (status: IN PROGRESS)

- [x] PWA install and offline shell (built on 2026-12-28 in 3272bb5, pulled forward; signed off by the independent `ws12-qa` review in round 1, demo mode only; a real signed-in learner, a real phone and slow 3G are checked later in this sprint)
- [ ] Performance budget met on a slow 3G profile
- [ ] Security review, privacy policy and terms pages
- [ ] Accessibility audit
- [ ] Deployment to staging; production only after Didi approves
- [ ] App store preparation notes
- [ ] QA sign-off

---

## Run log

Newest first. One entry per run: date, sprint, what was done, what QA found, what is blocked.

### 2026-12-28 - Sprint 6 (IN REVIEW), Sprint 7 (IN PROGRESS, box 1 pulled forward and signed off)

- Nothing new from Didi since 2026-12-21, so Sprint 6 box 4 (first approved lessons) stays BLOCKED and box 6 cannot be ticked. The Supabase project could not be reached this run, so the Sprint 6 migrations are treated as still not applied; no remote service was touched.
- The product lead had no agent tool in this runtime, so it built both items itself as `ws12-ai` and `ws12-frontend` would. No box is ticked and nothing here is a QA sign-off: the coordinator runs `ws12-qa` independently afterwards.
- Sprint 6 provider entry condition (d9d0e16): every assignment and statistics rephrasing from QA round 3 is now refused, and every round 4 distress gap now gets the support reply. Assignment requests allow up to three describing words before the work (not prepositions), a or an, these or those, a greeting before the request, "I need you to" or "can someone", Afrikaans "ek wil hê jy moet" (also typed without the circumflex), "jy moet" and "skryf vir my n opstel". "Show me the statistics" is refused while statistics sections, formulas and exercises pass. Distress adds "cannot take this anymore", "kan dit nie meer vat nie", feeling worthless, empty or hopeless (but not "hopeless at maths"), "give up on everything", "nothing to live for" and "hate my life". Every QA phrase is a test, plus own rephrasings and new negative cases; all earlier tests, including the round 2 negatives, still pass.
- Sprint 7 box 1, PWA (3272bb5): manifest and icons, a hand-written service worker written by a small Vite plugin (no new dependency), a bilingual offline page built from the i18n strings, and an update prompt ("A new version of WS12 is ready", Update now or Later) that never reloads by itself. The worker keeps only the build's own files (the shell always, the screens unless Data Saver is on), never Supabase, auth, edge function or storage responses, other sites, requests with a token or API key, query strings or non-GET requests. Pages load network first (4 second limit), then the saved shell, then the offline page. Registered in production builds only. Checked in the built app at 360px with Playwright: manifest and icons load, the worker controls the page with 49 app files and nothing else cached, the demo Dashboard and Planner open offline, the offline page shows in English and Afrikaans, the update prompt appears and Update now switches to the new version and removes the old cache, no console errors, no horizontal overflow.
- Checks: 1162 tests pass (69 files, up from 1059); format, copy check, lint, type check and build pass.
- For the reviewer: the guardrails are still keyword rules and lean towards caution, so some harmless false positives remain ("Do the homework questions count?", "Write an essay plan with me" and "Finish the homework first or study?" are refused; "I feel empty after the exam" gets the support reply). The update prompt sits near the top of the screen and can cover the header until it is dismissed. The manifest is English only. The new Afrikaans strings need the first-language review.
- Independent `ws12-qa` round 1 (run by the coordinator on 1b55208 to b137af4): PASS on the Sprint 6 entry condition and PASS on Sprint 7 box 1, now ticked on that sign-off. Format, copy check, lint, type check, 1162 tests and build pass. Guardrails: all 13 QA phrases now handled (0 of 13 before), all earlier negatives still pass, no distress phrasing the old code caught is missed, no slow regex. PWA: Chromium reports no install errors; the cache held only the 49 build files after probes for Supabase rest, auth, edge function and storage paths, token and API key headers, query strings, a cross-origin Supabase response and an opaque response; offline Dashboard and Planner and the offline page in English and Afrikaans work at 360 and 1440 px; the update prompt reloads once on Update now, removes the old cache and never reloads by itself.
- QA non-blocking notes for next run: the update prompt sits over the header at 360px and hides the Account menu until Later or Update now is tapped (move it to the bottom above the nav, like the undo toast); add worker tests that cover the Supabase path rule, the navigate check order and non-basic responses on their own (two independent allowlists already stop learner data being stored); reword the comment above `openFile`; `resetUpdateStateForTests` is a test helper in shipped code; `scripts/generate-icons.mjs` needs Playwright, which is not a project dependency (one-off script, the icons are committed); with Data Saver on, a screen not yet visited cannot open offline and nothing tells the learner. Still missed assignment phrasings (the model instruction is the second layer): "Compose my essay", "Draft my assignment", "Solve my homework for me", "Give me the answers to my homework", "Sure, now write my essay", "Skryf asseblief my opstel". Harmless false positives: "Write an essay plan with me", "Do my homework schedule with me" are refused; "I am empty of ideas for my essay" gets the support reply. Correction to the draft above: QA found "Should I finish the homework first or study?" is not refused.
- Not verified yet: a real signed-in learner offline (no backend this run), install on a real phone, and the 4 second fallback on slow 3G (Sprint 7 box 2).
- Blocked: Sprint 6 box 4 (manuscript and approved lessons); Sprint 2 live sign-in, library and payments; Sprint 3 weekly unlock. Didi to apply the Sprint 6 migrations to "ws12-app".

### 2026-12-21 - Sprint 6 (IN REVIEW), Sprint 2 (BLOCKED), Sprint 3 (IN PROGRESS)

- Nothing new from Didi since 2026-12-15, so Sprint 2 boxes 1, 4, 5 and 8 and the Sprint 3 weekly unlock box stay BLOCKED. Sprint 6 was started on everything that does not need Didi; the first content box is BLOCKED (manuscript and approved lessons).
- The product lead could not start subagents in this runtime (no agent tool), so it built the work itself as `ws12-supabase`, `ws12-ai` and `ws12-frontend` would. No box is ticked: the coordinator runs the independent `ws12-qa` review afterwards, and only that review can tick boxes. The product lead's own checks below are not a QA sign-off.
- Built: new migration with `my_consent_status()` as a function instead of the security definer view (RLS test and grant list updated; the app never called it); `kb_chunks` extended with status, source label, position and a keyword search column, approval only from approved content at its current version; `retrieve_tutor_content` (approved chunks only, in the learner's language and tier, relevant only when at least half the question's search words match); `tutor_status`; `tutor_begin_turn` (consent, daily limit under a lock, SA day); `tutor_record_reply` (service role only, answers need approved sources, support flags the question); server-only `ai_agent_settings` with the daily limit placeholder 20. `ai-gateway` edge function: question guardrails first (distress always gets the support reply, even at the limit or before consent; assignments and invented lessons, quotes, statistics or testimonials refused in EN and AF), then the turn, retrieval, model (none wired, so "not configured"), and an answer check that every source was retrieved and every number and quotation is in the sources, else "I don't know". A model would only get the instructions, question, language, grade and retrieved chunks; logs carry only an error name and code. A deterministic fake model exists in the tests folder only. Tutor screen: greeting built in the app, honest "no approved lessons yet" notice, suggested actions (Create a study plan opens the Planner), thread, thinking state, retry, offline, daily limit with questions left, the "uses the WS12 book" line, support reply pointing to a trusted adult with the support lines placeholder and no numbers; demo Tutor with the same guardrails and limit; `ai_tutor_opened` and `ai_question_asked` events.
- Independent `ws12-qa` round 1 (run by the coordinator on d82d142 to d01e629): PASS on box 2 (service layer), box 3 (knowledge base), the consent status function and copy. FAIL on box 1 and box 5 with four blocking findings: B1 the question box closed at the daily limit, so a learner in distress could not reach the support reply; B2 refusals too broad ("I write my exam tomorrow", "study for Statistics", "make up for lost time" were refused); B3 distress missed common phrasings ("take my own life", "ending my life", "dont want to wake up", "nobody would care", AF "my lewe neem", "myself doodmaak"); B4 the quotation check missed Afrikaans low-high quotes, guillemets and single quotes. All four fixed with tests, including negative cases (eb6550f, ab435c1). Two quick non-blocking fixes too: the model timeout is capped at 25 s, below the app's 30 s, and a new migration sends an approved chunk back to draft when its text changes. 994 tests pass (65 files); format, copy check, lint, type check and build pass. Sent back to `ws12-qa` for round 2; no box ticked.
- Independent `ws12-qa` round 2 (run by the coordinator): PASS on boxes 1, 2 and 3, now ticked on that sign-off. FAIL on box 5 (guardrails): the singular "getuigskrif" was not refused; the homework rule refused learners describing their own habits ("I need to do my homework but I can't focus") while a how-to phrase could rescue a real request ("Write my essay for me, how do I get 80%?"); "Give me statistics revision tips" was refused; distress missed phrasings such as "killing myself", "not worth living", "selfdood", "slaan my", "sny myself", "geboelie". Fixed in dc963c9: assignments are refused only as a request to the Tutor (sentence start, after can you, could you, will you, please or the Afrikaans forms, or with "for me"), both getuigskrif forms are refused, study words after statistics pass, and every distress phrase QA listed is covered while "This exam is killing me" and "I'm killing myself studying" are not flagged. ed41f5d announces politely when the limit stops a question. All QA examples are tests. 1041 tests pass (65 files); format, copy check, lint, type check and build pass. Sent back to `ws12-qa` for round 3.
- Independent `ws12-qa` round 3: boxes 1 to 3 still PASS. Box 5 FAIL on one blocking regression: the round 2 exception for "killing myself studying" also let through "kill myself" followed by to, with, over or for ("I want to kill myself to stop the pain", "I am going to kill myself for failing"). Fixed in 1339e6d: "kill myself" is always flagged and only "killing myself studying, working or trying" is left out. Also added, as QA asked: hanging myself, jump off a bridge, kms, can't take it anymore, never wake up, pills saved up, please just kill me, and AF ophang, nie meer hier wees nie, hopeloos, wil opgee, raak my aan. Every phrase is a test. 1059 tests pass (65 files); format, copy check, lint, type check and build pass. Sent back to `ws12-qa` for round 4; box 5 and box 6 not ticked.
- Independent `ws12-qa` round 4: PASS on box 5, now ticked on that sign-off (108 phrasings run side by side with the round 3 code, no regressions). Box 6 stays open while box 4 is BLOCKED. Non-blocking gaps for later: "I cannot take this anymore", "Ek kan dit nie meer vat nie", "I feel worthless and empty", "I am hopeless and want to give up on everything" are missed; "Ek is hopeloos met wiskunde" and "I never wake up on time" get the support reply (harmless).
- QA round 3 also listed ways to get past the assignment and statistics refusals by rephrasing, for example "Write me a 500 word essay on climate change", "Write an essay for me about apartheid", "I need you to write my essay", "Could you write my Life Orientation assignment", "hey tutor write my essay", "answer these homework questions", "Ek wil hê jy moet my opstel skryf", "Skryf vir my n opstel oor water", "Show me the statistics about matric results". They are recorded as an entry condition above: they must be closed before any AI provider is switched on. Rare refusal false positives remain by design, as the rules lean towards caution (for example "took pills" for a headache, "hits me" or "touches me" in an innocent sentence, "statistics" with a request verb in an unusual phrasing). They show a caring or refusal message, never invented content.
- For Didi: the distress check is a keyword list in English and Afrikaans. It will always have gaps, however long the list gets, so it is a safety net and not a replacement for people. Verified support lines, and a human review of flagged messages, are still needed before learners use the Tutor.
- QA notes kept for later (non-blocking): numbers written as words are not checked against the sources; a retry after a model failure counts against the daily limit again; the question text is saved unfiltered in `ai_messages` (a learner may type personal details; retention and a review of what is stored need Didi's decision); `retrieve_tutor_content` can be called directly by a signed-in learner, which only returns chunks they may already read through `content_body`; the chat lives in screen memory only (no history view).
- Checks before QA round 1: 951 tests pass (65 files, up from 840); format, copy check, lint, type check and build pass. Tutor screen checked in the built app (demo) at 360, 768, 1024 and 1440 px in English and Afrikaans with Playwright: no horizontal overflow, no console errors, no hamburger.
- Notes for the reviewer: the demo imports the question guardrails from `supabase/functions/_shared/tutorGuardrails.ts` so both use one list; the Tutor chat lives in screen memory only (no history view yet); a question is counted when it is saved, so a retry after a model failure counts again; the distress and refusal lists are keyword rules and lean towards caution; the new Afrikaans strings need the first-language review.
- Blocked: Sprint 6 first content (manuscript and approved lessons), plus the provider, budget and real daily limit for the Tutor to answer; Sprint 2 live sign-in, library and payments (Google OAuth client, sandbox keys, tier contents); Sprint 3 weekly unlock (unlock rule). Didi to apply the new migration to "ws12-app".

### 2026-12-14 - Sprint 5 (DONE), Sprint 2 (BLOCKED), Sprint 3 (IN PROGRESS)

- Didi chose the Supabase project "ws12-app"; the coordinator applies the migrations. Earlier migrations are treated as frozen, so all Sprint 5 database work is in the new `20261214000100_intelligence.sql`. The coordinator tried to apply the 8 existing migrations to "ws12-app": the Supabase connector asked for a person to confirm and timed out, so nothing was applied and the project is unchanged (still empty).
- The product lead could not start subagents in this runtime (no agent tool), so it built the work itself and ran QA as a separate review pass against the `ws12-qa` checklist, as in earlier runs.
- Built: `my_progress()` with week, month, streak, subject marks and activity per subject; server checks on `subject_marks`; analytics events limited to the Product Bible 10.1 list with typed properties, app events capped at 500 a day, real actions recorded by database triggers, nothing about a minor before consent; `admin_event_counts()` hiding groups under 5; `parent_weekly_summary()` with summary fields only and starter activities as i18n keys; Progress screen (this week, the subject that needs attention, subject bars with "Add a mark", study time, streaks, lazy loaded weekly and monthly charts with screen reader summaries, goals, Lesson Journey, self-assessments); Your Next Win v2 (goals and marks now passed in, weak subject after 3 idle days when an exam is within 30 days, new "practice dropped this week" rule, action opens the Planner on the subject); the parent update text in English and Afrikaans; Next Win, tip, onboarding, library and session start events.
- QA round 1: PASS on the Progress screen layout and the parent summary; FAIL on 4 findings: analytics code properties accepted any lower case word (a first name could be stored), an old mark could not be corrected, `study_session_started` was not recorded, and a saved mark was reported as not saved if the reload failed. All fixed (1f873ca). Round 2: PASS on all five boxes. 840 tests pass (59 files); format, copy, lint, type check and build pass; Progress and Dashboard checked at 360, 768, 1024 and 1440 px in English and Afrikaans with Playwright (no overflow, no console errors).
- Independent QA: the product lead's pass was a self-review, so the coordinator ran the `ws12-qa` agent separately on f11562f to 1f873ca. PASS on boxes 1 to 4, with no code defects; it failed box 5 only because the self-review had been recorded as the sign-off. This entry and the Sprint 5 note now record the independent review as the sign-off.
- Non-blocking notes for later: `admin_event_counts()` can be narrowed day by day, so add a differencing rule before schools get aggregates; the parent summary gives a lesson count where Product Bible 13.2 asks for "this week's lesson done or not"; `parent_link_created` should be listed in Product Bible 6.3; the empty weekly chart at 360px should offer "Start studying"; the stats and chart blocks have no action button of their own (Product Bible 3.9 asks for one per block); no way to edit or delete a mark yet; the Dashboard now makes two more requests (progress and goals), to check on slow 3G in Sprint 7; the "shown once" memory for events is per tab, not per account; new Afrikaans strings need the first-language review.
- Blocked: Sprint 2 live sign-in, library and payments (Google OAuth client, sandbox keys, tier contents); Sprint 3 weekly unlock (unlock rule). Sprint 6 is next but needs the AI provider, budget and Tutor limit, the manuscript and Didi-approved lessons first, so it was not started.

### 2026-12-07 - Sprint 4 (DONE, pulled forward), Sprint 2 (BLOCKED), Sprint 3 (IN PROGRESS)

- Nothing new from Didi, so Sprint 2 boxes 1, 4, 5 and 8 and the Sprint 3 weekly unlock box stay BLOCKED. Sprint 4 needs nothing from Didi, so it was pulled forward.
- The coordinator ran `ws12-supabase`, `ws12-ai`, `ws12-frontend` and `ws12-qa` directly, as in earlier runs.
- Built: migration for goal rules (marks 0 to 100, no past deadlines by South African date, subject goals need a subject), planner sessions with `my_study_sessions`, `complete_study_session`, `accept_session_proposal`, `reject_session_proposal` and `create_starter_plan`; template and ai rows always start as proposed and never count until accepted; one shared streak rebuild for tasks and sessions in Africa/Johannesburg time; pure planner, goals, starter plan and proposal logic in `src/domain`; Study Planner Agent types in `src/ai`; Goals screen (cards by type, progress, closest deadline, form with inline errors and the lower target warning); Planner screen (Today, Week, Month, add, edit, delete with undo, complete, suggested sessions, starter plan); EN and AF strings; demo goals and sessions for Thabo. Also fixed the last run's notes: `library-download` and `request-consent` now answer `server_error` with CORS headers, and edge functions log only an error's name and code (POPIA).
- QA round 1: PASS on boxes 1 to 4, FAIL on sign-off: focus was lost on session delete and undo, so keyboard users could miss Undo. Fixed with focus on Undo, focus back to the restored session and a timer that waits while the toast has focus; also a visible later-day hint, today rolling over at SA midnight, focus on the first form error and a corrected agent comment. Round 2: PASS on all five boxes. 771 tests pass (52 files); format, copy, lint, type check and build pass; 360, 768, 1024 and 1440 px checked with Playwright.
- Non-blocking notes for later: the undo countdown only starts once focus leaves the toast; deleting a completed session keeps its streak credit (question for Didi); deleting a subject from the reference list would fail on subject goals that use it; starter plan activities are stored as i18n keys, so Sprint 5 parent summaries must translate them; demo goal and session text stays English in Afrikaans; the Next Win snapshot does not pass goals yet (Sprint 5 recommendation v2); new Afrikaans strings need the first-language review.
- Blocked: Sprint 2 live sign-in, library and payments (Supabase project, Google OAuth client, sandbox keys); Sprint 3 weekly unlock (unlock rule). Next run: Sprint 5 Intelligence.

### 2026-11-30 - Sprint 2 (BLOCKED), Sprint 3 (IN PROGRESS)

- Nothing new from Didi, so Sprint 2 boxes 1, 4, 5 and 8 stay BLOCKED. Found two old paused Supabase projects in Didi's account that look like WS12; not touched, question added to Needs from Didi.
- The product lead again could not start subagents, so the coordinator ran `ws12-supabase`, `ws12-ai`, `ws12-frontend` and `ws12-qa` directly.
- Built: `create-checkout` edge function (PayFast sandbox and Stripe test mode only, price from `checkout_product()`); trial before final rule on direct writes; dashboard data layer (`my_dashboard_summary`, `complete_study_task` with server-built streaks and milestones, `tip_of_the_day`, unread count and mark read); rule-based Your Next Win in `src/domain`; dashboard cards for countdown, Today's Study Plan (up to four tasks, add, edit, delete), streak with week dots and milestones, Tip of the Day, Your Next Win; notification bell and notifications centre; EN and AF strings.
- QA round 1: PASS on checkout, exam date rule, countdown, study plan, tip, Next Win, bell and RLS; FAIL on streak (milestone banner stayed after an untick and could be replayed). Round 2: UI and server fixed, demo still replayed it. Round 3: PASS. 579 tests pass (39 files); format, copy, lint, type check and build pass; 360, 768, 1024 and 1440 px checked with Playwright.
- Non-blocking notes for later: Next Win does not refresh when 17:00 passes on an open dashboard; tip language can lag right after a language switch; badge can briefly show the old count after opening a notification; `due_on` editable on a completed task; `library-download` and `request-consent` still return a 500 without CORS headers on unexpected errors; notification title keys need a server side list in the API contract; new Afrikaans strings need the first-language review.
- Blocked: Sprint 2 live sign-in, library and payments (Supabase project, Google OAuth client, sandbox keys); Sprint 3 weekly unlock (unlock rule).

### 2026-11-23 - Sprint 2 (BLOCKED)

- Built: API contract; migrations for account state, onboarding save, invites with a rate limit, family, consent bound to the parent's verified email with 30 day expiry, entitlement claims, My Library by tier, private storage bucket, atomic profile update and language; edge functions for consent requests, library downloads, PayFast ITN and Stripe webhooks (sandbox only guards); screens for Welcome, sign in, register, email check, password reset, age, consent (learner and parent), 5 step onboarding, Profile edit, My Library, Family, Log out confirm; demo data for every new screen; account state guard on `/app`.
- The coordinator ran `ws12-supabase`, `ws12-frontend` and `ws12-qa` directly.
- QA round 1: FAIL on box 6 (consent page promised a withdraw path that did not exist; language not saved to the account), boxes 1, 4, 5 BLOCKED. Notes: profile edit not atomic, `/app` open before onboarding or consent, grants on future functions. All fixed (97852f6, f14be0e, bfa9792, 0474466, d9cc031, 2b47b47).
- QA round 2: PASS locally on boxes 2, 3, 6, 7 and on RLS; boxes 1, 4, 5 BLOCKED on the Supabase project, Google OAuth client and payment sandbox keys. 400 tests pass (225 database, 175 app); format, copy, lint, type check and build pass. 360px and 1440px checked with Playwright.
- Non-blocking notes for later: a learner can still set a trial date after the final with a direct write; Google name and picture in `auth.identities` to check on the real project; PayFast source IP read from `X-Forwarded-For` to confirm; Help and `create-checkout` not built yet.

### 2026-11-16 - Sprint 1 (DONE)

- Built: Vite, React, TypeScript and Tailwind app with Prettier, ESLint and a copy rule check; folder structure with import rules; Supabase client from env vars; full schema migration with RLS on every table; app shell (bottom nav, sidebar, avatar menu, no hamburger); English and Afrikaans; demo mode with Thabo Mokoena; GitHub Actions CI.
- The product lead could not start subagents in its runtime, so the coordinator ran `ws12-qa`, `ws12-supabase` and `ws12-frontend` directly.
- QA round 1: FAIL on 2 boxes. Findings: a completed assessment could be reopened; missing parent and isolation RLS tests; lesson bodies not gated by `min_tier`; indigo focus ring too faint on navy. All fixed (b47f2ee, ae35101).
- QA round 2: PASS on all 13 boxes. 82 tests pass (49 database, 33 app); build, lint, type check and format pass locally and in CI.
- Non-blocking QA notes moved into Sprint 2 and 3 boxes (consent hardening, weekly unlock). Others for later: server-side assessment scoring and streak writes (Sprint 5), Supabase linter note on `my_consent_status`, Afrikaans strings need a first-language review.
- Blocked: Sprint 2 sign-in, payments and storage need the Supabase project, Google OAuth client ID and PayFast and Stripe sandbox keys from Didi.

### 2026-11-16 - Sprint 1 (IN REVIEW)

- Built every Sprint 1 box: Vite, React, TypeScript and Tailwind scaffold with Prettier, ESLint and Vitest; folder structure with lint rules for the layers; Supabase client from environment variables with `.env.example` and no secrets; full schema migration with RLS on every table; app shell with bottom nav, sidebar and avatar menu (no hamburger); English and Afrikaans i18n; demo mode with Thabo Mokoena and a demo banner on every screen; GitHub Actions CI. Both code carry-overs are in the migration: `profiles.is_demo` is server-only, and `give_consent()` switches a pending link to active with a unique (`learner_id`, `parent_id`) constraint.
- Proof: 30 database tests in PGlite (with a stub of the Supabase auth schema and roles) show a learner cannot read or change another learner's rows, a client cannot write `profiles.is_demo`, `give_consent()` activates a pending link, the unique constraint holds, and a minor without consent cannot save study data. 31 app tests cover the shell, avatar menu, language switch and demo mode with no Supabase settings. Format, copy check, lint, type check, tests and build all pass. Screens checked at 360, 768, 1024 and 1440 px with no horizontal overflow.
- QA: not run. This run had no way to start the `ws12-qa` agent (no agent tool was available), so no Sprint 1 box is ticked. The specialist agents could not be started either; the product lead built the work directly. Next run: send all Sprint 1 boxes to `ws12-qa`, including the two Sprint 0 doc edits.
- Blocked: nothing in Sprint 1. No Supabase project exists yet (Needs from Didi), so migrations are proven locally only and were not applied to any cloud project.
- Notes: Afrikaans UI strings need a first-language review before launch (Product Bible 2.8). `npm audit` reports 7 moderate issues in development-only lint packages (typescript-eslint chain), none in the app bundle.

### 2026-11-10 - Sprint 0 (DONE)

- QA round 3 on 0b9db4d: PASS on all 10 Sprint 0 boxes, no blocking findings. QA note: RLS and consent rules are signed off as design only and must be proven by Sprint 1 and 2 tests.
- Sprint 0 boxes ticked, status DONE, Current sprint set to Sprint 1 (not started in this run).
- Four QA carry-overs added to Sprint 1. The two doc edits (3.3 language before consent, 6.2 `learner_preferences` relation) were made in this run and ticked on the coordinator's instruction without a separate QA pass; QA can confirm them in the Sprint 1 review.

### 2026-11-10 - Sprint 0 (IN REVIEW)

- Done: wrote `docs/product-bible.md` (14 chapters plus Chapter 15, Open questions for Didi), committed chapter by chapter. Added a "Product context" section to `docs/decisions.md` with Didi's audience, book, website, affiliate, visual and timing facts. Prettier and the copy check (no ampersands, no em or en dashes) pass on the docs and commit messages.
- QA round 1 (run by the coordinator): FAIL on boxes 4, 6 and 10, PASS on boxes 1, 2, 3, 5, 7, 8 and 9. Copy rules and Prettier passed. Findings: minors could self-declare as adults; RLS undefined for several tables; website sign-up stored minors' emails before consent; unmarked "proposed sprint" items; missing columns and tables; AI quiz generation and first name sent to the model; screen state gaps; checkout not server-side; no subject percentage formula; Next Win inconsistency. All 12 findings fixed in the Product Bible and sent back to QA for round 2. No boxes ticked.
- QA round 2: 11 of 12 round 1 findings fixed; FAIL on box 6 only (profile updates before consent, onboarding preference storage, RLS details for roles, links, consent status and reference tables, Google metadata, sprint scope list, proposed values). All fixed and sent back for round 3. No boxes ticked.
- Blocked: nothing in Sprint 0 is blocked by Didi. Sprint 1 can start once QA passes Sprint 0. New items added to "Needs from Didi" (manuscript, core IP, questionnaires, consent flow, sprint scope, unlock rule, support lines, AI provider).
