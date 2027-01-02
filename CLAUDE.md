# Project Overview

moneylogs (Firebase project ID: moneylogs-89ebf) is a web-based expense tracking app for group log sessions. The app is in active development following a successful first closed beta with a small group of friends, which yielded positive feedback and drove improvements to performance and UX. The core use case involves groups collaboratively logging spending across multiple currencies, with analytics surfaced after group sessions are archived.

Key architectural values: single source of truth, cost-effectiveness at current scale, and polished UX (e.g., progress indicators for async operations). The stack is Firebase-centric (Firestore, Firebase Storage, Cloud Functions v2, Firebase Hosting), with a React/TypeScript frontend using dayjs for date handling and custom hooks for Firestore mutations/queries. Backend errors are monitored via Sentry.

## Stack

| Layer           | Technology                                              |
| --------------- | ------------------------------------------------------- |
| Framework       | React 18 + TypeScript 5.6                               |
| Build / tooling | Vite+ (`vp`) — Rolldown, Vitest, Oxlint, Oxfmt          |
| Routing         | react-router-dom 7                                      |
| Backend         | Firebase (Auth, Firestore, Storage, Cloud Functions v2) |
| Styling         | Sass (`.scss`), co-located with components              |
| Editor          | `@uiw/react-md-editor` (markdown log posts)             |
| Drag & drop     | `@dnd-kit`                                              |
| Dates / places  | dayjs + bundled GeoNames city search (`PlacePicker`)    |
| Monitoring      | Sentry (`@sentry/react`, with session replay)           |
| Hosting / CI    | Firebase Hosting via GitHub Actions                     |
| Mobile apps     | Capacitor 8 (iOS + Android shells, `app.moneylogs`)     |

Node >= 24, npm >= 11. Path alias `@` → `./src`.

## Top-level layout

```
moneylogs/
├── src/                    # React application
├── functions/              # Firebase Cloud Functions (separate package)
├── ios/, android/          # Capacitor native projects (see docs/mobile.md)
├── assets/                 # Store-listing icons + splash art (scripts/generate-native-icons.mjs)
├── docs/mobile.md          # Mobile dev, release and store checklist
├── capacitor.config.ts     # Native app config
├── public/                 # Static assets, custom SVG icon set
├── scripts/                # Emulator seeding, CORS setup, version stamping
├── .github/workflows/      # Firebase Hosting deploy (merge + PR preview)
├── firebase.json           # Hosting, Firestore, Storage, Functions, emulator ports
├── firestore.rules         # Firestore security rules
├── firestore.indexes.json  # Composite index definitions
├── storage.rules           # Cloud Storage security rules
├── vite.config.ts          # Build, lint, format, staged-file hooks
└── vitest.config.ts        # Test config (jsdom)
```

## `src/` — application code

Organized as a **feature-sliced** structure: cross-cutting primitives at the top level, domain code under
`features/`, and thin route entry points under `pages/`.

```
src/
├── main.tsx                # Entry: Sentry init, context providers, root render
├── App.tsx                 # Router, route table, CheckAuth guard, ErrorBoundary
│
├── pages/                  # Route entry points (one dir per route)
│   ├── home/               # /        — authed dashboard
│   ├── auth/               # /login   — login + registration
│   ├── create/             # /create  — new log group
│   ├── group/              # /g/:groupId and /g/:groupId/invite
│   ├── me/                 # /me      — user settings
│   └── about/              # /about
│
├── features/               # Domain logic, grouped by feature
│   ├── auth/               # Login, registration, password validation,
│   │                       #   error mapping, post-auth redirect
│   ├── layout/             # Layout shell, MainNav, Footer, Loader, Modal
│   └── moneylog/           # Core domain
│       ├── ActiveLog, Group, GroupArchive, LogsMenu
│       ├── LogPosts/       # Post list, editor, comments, digest
│       └── LogsSummary/    # Spending chart + insights, hot posts,
│                           #   achievements banner, group analytics hook
│
├── components/             # Shared, domain-agnostic UI
│                           #   Button, Modal, Tabs, Icon, CustomDropdown,
│                           #   ControlledInput, ErrorBoundary, ToastContainer,
│                           #   TutorialTooltip, UpdateBanner
│
├── contexts/               # CurrentUserContext, ToastContext, TutorialContext
│
├── hooks/                  # ~20 shared hooks
│                           #   Firestore queries: useGetGroup, useGetGroupUsers,
│                           #     useGetLogPosts, useGetLogPostComments, useGetUserInfo,
│                           #     useGetCurrentGroups, useLogGroupQuery, useLogPostQuery
│                           #   Behavior: useAchievements, useReadTracking, useImageUpload,
│                           #     useAppVersionRefresh, useDragReorderEnabled, useToast
│
├── config/                 # firebase-config.ts (app init, emulator wiring), links.ts
├── platform/               # Browser/native seam: storage, clipboard, links, share,
│                           #   isNative(). Use it instead of localStorage/navigator.
├── utils/                  # helpers, auth, groupBoundaries, memberOrder, unread,
│                           #   errorHandler (global singleton), configuredDayjs
├── types/                  # Shared TypeScript types (user, error)
└── test/setup.ts           # Vitest setup (jest-dom matchers)
```

### Routes

| Path                 | Component      | Auth required           |
| -------------------- | -------------- | ----------------------- |
| `/`                  | redirect       | No (landing signed out) |
| `/dashboard`         | `Home`         | Yes                     |
| `/login`             | `Auth`         | No                      |
| `/about`             | `About`        | No                      |
| `/privacy`           | `Privacy`      | No                      |
| `/create`            | `CreateNewLog` | No                      |
| `/me`                | `UserSettings` | Yes                     |
| `/g/:groupId`        | `GroupPage`    | No (spectators allowed) |
| `/g/:groupId/invite` | `InvitePage`   | Yes                     |

Auth gating is handled by the `CheckAuth` wrapper in `App.tsx`, which redirects to `/login` and preserves
the intended destination in router state.

## `functions/` — Cloud Functions

A separate npm package with its own build and lint step, deployed via `firebase deploy`. Main functions (see `functions/src/index.ts` for the full list):

| Function                 | Trigger                                                | Purpose                                                                            |
| ------------------------ | ------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| `updatePostMetadata`     | `onDocumentCreated` on `log_posts/{postId}`            | Stamps server timestamps, denormalizes author name/timezone, updates user tracking |
| `updateCommentMetadata`  | `onDocumentCreated` on comments                        | Same treatment for comments                                                        |
| `processUploadedImage`   | `onObjectFinalized` (Storage)                          | Resizes and optimizes uploads with `sharp`                                         |
| `processGroupAnalytics`  | `onCall` (callable)                                    | Computes spending percentiles for a group                                          |
| `sendPushOnNotification` | `onDocumentCreated` on `users/{id}/notifications/{id}` | Pushes each inbox notification to the user's registered devices (FCM)              |

## Storage layout

Four prefixes, each with distinct rules (`storage.rules`):

- `inline/{groupId}/…` — images embedded directly in markdown. Public read, authed write, 10 MB image-only cap.
- `uploads/{groupId}/{postId}/…` — raw uploads awaiting Cloud Function processing. Authed read/write.
- `images/{groupId}/{postId}/…` — optimized output. Public read, backend-only write.
- `circles/{circleId}/{uid}/….jpg` — goal circle talk photos. Members read; the sender writes (into their own
  folder, no overwrites, 2 MB JPEG) and deletes; `circlePhotoLanded` caps 20 a day per person and 250 MB per
  circle. The app loads them with `getBlob` (rules-checked), never
  download links; leaving a circle revokes its photos' tokens. Deleted with the talk when it's cleared.

## Development

```bash
vp install
firebase emulators:start   # Auth :9099, Firestore :8888, Storage :9199, UI :1331
vp dev                # Vite dev server on :5173
npm run seed-emulator      # Populate emulator with dummy data (not necessary most of the time)
```

The seed also creates new-user personas (`fresh@`, `empty@`, `lapsed@test.com`, password `test123`);
`npm run reset-persona -- <name|all>` puts one back at its starting stage, and `?fresh-device` (dev only)
clears the browser's stored `ML__` keys. `docs/user-states.md` lists the user states and the flows (F1…)
to walk as each persona; `npm run e2e` walks the automated ones and writes screenshots to
`e2e/.output/index.html`.

Emulator data is wiped each session. Local `.env` values are not committed.

| Script                            | Does                                                                                            |
| --------------------------------- | ----------------------------------------------------------------------------------------------- |
| `vp dev`                          | Dev server                                                                                      |
| `vp build`                        | Production build, then stamps `version.json`                                                    |
| `vp check`                        | Oxlint + TypeScript + React rules                                                               |
| `vp test`                         | Vitest (run once)                                                                               |
| `npm run seed-emulator`           | Seed local Firestore (needs the Functions emulator running its triggers)                        |
| `npm run reseed`                  | Clear Firestore + Auth in a running session, then seed                                          |
| `npm run e2e`                     | Playwright walkthroughs of docs/user-states.md flows (emulators up)                             |
| `npm run visual-gallery`          | Visual tests, then `.vitest/gallery/index.html`: each `v.sizes()` scene at every text × UI size |
| `npm run check-rules`             | Allow/deny cases for the social-log Firestore rules (emulators up)                              |
| `npm run reset-persona -- <name>` | Reset a new-user test persona (`fresh`, `empty`, `lapsed`, `all`)                               |
| `npm run cap:ios` / `cap:android` | Dev build → sync → run in a simulator/emulator/USB device                                       |
| `npm run android:forward`         | Re-forward emulator ports to a replugged Android device                                         |
| `npm run cap:sync`                | Production build → sync native projects                                                         |

Linting and formatting run automatically on staged files pre-commit.

## UI work

The November 2026 UI audit is being implemented from `docs/design/`.

- Read `docs/design/PLAN.md` to see the order of work and pick the next PR.
- Read `docs/design/design-system/README.md` before any UI change; use only its tokens.
- Each screen's spec is in `docs/design/screens/`; its "Decisions made in review" win over everything else.
- One PR per plan item. Add or refresh a visual test for anything you restyle.

## Coding and Agent Rules

- Run `vp check` against staged files only before a commit. (`staged: { "*": "vp check --fix" }`)
- Write accompanying unit tests to any new features that don't require extensive mocking.
- New user-facing actions worth counting get an event in `src/utils/analytics.ts` (`track`); aggregate only, never ids or user content. See `docs/analytics.md`.
- For any feature touching a flow in `docs/user-states.md`, state in the PR which user states it affects and how the empty / first-run case looks; keep that page current when adding user fields or `ML__` keys.

## Testing

Vitest + Testing Library + jsdom. Roughly 25 test files in `__tests__/` directories co-located with the
code they cover — concentrated in hooks, auth error handling, spending analytics, and pure utils.

## Deployment

Two GitHub Actions workflows deploy to Firebase Hosting: one on merge to the default branch, one that
builds preview channels for pull requests. Hosting is deployed only by CI (`npm run build` also writes
`version.json`); deploy rules, indexes and functions locally with `--only firestore:rules,firestore:indexes,functions`, never
`hosting`, or a stale local `dist/` replaces production. Every path is served `no-cache` by a catch-all
header rule (header rules match the requested path, so `/` and SPA routes rewritten to `index.html` need
it); later rules override it: hashed assets under `assets/` get a one-year immutable cache. `useAppVersionRefresh` reloads a tab that returns
after 3+ hours hidden; if a text field still has focus (possible unsaved input) it instead checks
`version.json` and shows an `UpdateBanner` when the build is stale.
