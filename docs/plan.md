# Spec and build

## Configuration
- **Artifacts Path**: {@artifacts_path} → `.zenflow/tasks/{task_id}`

---

## Agent Instructions

Ask the user questions when anything is unclear or needs their input. This includes:
- Ambiguous or incomplete requirements
- Technical decisions that affect architecture or user experience
- Trade-offs that require business context

Do not make assumptions on important decisions — get clarification first.

---

## Workflow Steps

### [x] Step: Technical Specification
<!-- chat-id: 9bea9c81-5233-4ee1-9a31-8b0a0f17552c -->

Assess the task's difficulty, as underestimating it leads to poor outcomes.
- easy: Straightforward implementation, trivial bug fix or feature
- medium: Moderate complexity, some edge cases or caveats to consider
- hard: Complex logic, many caveats, architectural considerations, or high-risk changes

Create a technical specification for the task that is appropriate for the complexity level:
- Review the existing codebase architecture and identify reusable components.
- Define the implementation approach based on established patterns in the project.
- Identify all source code files that will be created or modified.
- Define any necessary data model, API, or interface changes.
- Describe verification steps using the project's test and lint commands.

Save the output to `{@artifacts_path}/spec.md` with:
- Technical context (language, dependencies)
- Implementation approach
- Source code structure changes
- Data model / API / interface changes
- Verification approach

If the task is complex enough, create a detailed implementation plan based on `{@artifacts_path}/spec.md`:
- Break down the work into concrete tasks (incrementable, testable milestones)
- Each task should reference relevant contracts and include verification steps
- Replace the Implementation step below with the planned tasks

Rule of thumb for step size: each step should represent a coherent unit of work (e.g., implement a component, add an API endpoint, write tests for a module). Avoid steps that are too granular (single function).

Important: unit tests must be part of each implementation task, not separate tasks. Each task should implement the code and its tests together, if relevant.

Save to `{@artifacts_path}/plan.md`. If the feature is trivial and doesn't warrant this breakdown, keep the Implementation step below as is.

---

### [x] Step: Critical Security Fixes (Backend)
<!-- chat-id: c5a41ae6-557d-462b-8fa8-6b0d445c0458 -->

Fix the three most urgent security issues in the backend. All changes in `backend/`.

- **Bcrypt password hashing**: In `app/auth.py`, replace plaintext password comparison with `passlib.context.CryptContext(schemes=["bcrypt"])`. Change `authenticate_user()` to fetch user by email only, then `pwd_context.verify(password, user["password"])`. Add a `hash_password()` helper.
- **Update seed data**: In `app/database.py`, hash the 4 seed user passwords (`admin123`, `agent123`, `parent123`, `clinician123`) using the new `hash_password()` before inserting.
- **Update test fixtures**: In `tests/conftest.py`, hash passwords in `seed_users` fixture. The test `get_auth_token()` helper still sends plaintext passwords in the login request body (this is correct — the hashing is server-side).
- **CORS restriction**: In `app/main.py`, replace `allow_origins=["*"]` with a configurable `CORS_ORIGINS` env var (default to `["http://localhost:*"]` for dev).
- **JWT secret**: Update `backend/.env.example` to document that `JWT_SECRET` must be a strong random value in production. Add a startup warning in `app/auth.py` if the default dev secret is detected.
- **Verification**: Run `pytest` to confirm all existing tests still pass with hashed passwords.

---

### [x] Step: Backend Refactoring — Split main.py into Route Modules
<!-- chat-id: 9d9d2724-0f62-4cba-8b68-c0373df5f9be -->

Refactor the monolithic `app/main.py` (1,419 lines) into separate route modules using FastAPI `APIRouter`.

- Create `app/routes/` directory with modules: `auth.py`, `trips.py`, `documents.py`, `location.py`, `messages.py`, `devices.py`, `flight.py`
- Move route handlers from `main.py` into the appropriate module. Each module creates an `APIRouter(prefix="/api/...", tags=[...])`.
- Keep `main.py` as the app entrypoint: creates `FastAPI()`, mounts routers, configures CORS, starts the socket app.
- Extract shared helpers (`_check_trip_access`, `_get_trip_or_404`, `get_current_user` dependency) into `app/dependencies.py`.
- **Verification**: Run `pytest` — all existing tests must pass unchanged. No API contract changes.

---

### [x] Step: Backend — Connection Pooling
<!-- chat-id: bf7f0410-50ec-4782-80aa-d8a425de8c1e -->

Replace per-request synchronous DB connections with a connection pool.

- In `app/database.py`, create a `psycopg_pool.ConnectionPool` (or use `psycopg.pool.SimpleConnectionPool`) initialized at startup.
- Update `get_db_connection()` to get/return connections from the pool instead of opening/closing each time.
- Add pool configuration env vars: `DB_POOL_MIN` (default 2), `DB_POOL_MAX` (default 10).
- Add a FastAPI lifespan handler to open the pool on startup and close on shutdown.
- **Verification**: Run `pytest`. Confirm pool is created and connections are returned.

---

### [x] Step: Backend — Milestones Schema and API
<!-- chat-id: 22d6df0b-d0f6-48ce-8bbe-d938d8516696 -->

Add milestone tracking to the backend. Port the milestone concept from VibeCoded's `transport-types.ts`.

- **Database migration** (`migrations/002_add_milestones.sql`): Create `trip_milestones` table with columns: `id SERIAL PRIMARY KEY`, `trip_id INT REFERENCES trips(id) ON DELETE CASCADE`, `milestone_type VARCHAR(50)` (one of: `team_en_route`, `arrived_at_pickup`, `departing_with_client`, `within_50_miles`, `arrived_at_dropoff`, `dropoff_complete`), `completed BOOLEAN DEFAULT FALSE`, `completed_at TIMESTAMPTZ`, `completed_by INT REFERENCES users(id)`. Add to `init_db()`.
- **Pydantic models** in `app/models.py`: `MilestoneResponse`, `MilestoneUpdate`
- **API endpoints** in `app/routes/milestones.py`:
  - `GET /api/trips/{trip_id}/milestones` — list milestones for a trip (auto-seed 6 defaults if none exist)
  - `PUT /api/trips/{trip_id}/milestones/{milestone_type}` — toggle milestone completed/uncompleted
- **WebSocket event**: Broadcast `milestone_updated` to trip room when a milestone changes.
- **Tests**: Add integration tests for milestone CRUD in `tests/test_milestones.py`.

---

### [x] Step: Backend — Expenses Schema and API
<!-- chat-id: 3c4b254b-2203-45ac-b9fc-fefc5a38e3ab -->

Add expense tracking to the backend. Port the expense concept from VibeCoded's `google-sheets-export.ts`.

- **Database migration** (`migrations/003_add_expenses.sql`): Create `expenses` table: `id SERIAL PRIMARY KEY`, `trip_id INT REFERENCES trips(id) ON DELETE CASCADE`, `created_by INT REFERENCES users(id)`, `vendor VARCHAR(255)`, `amount DECIMAL(10,2)`, `date DATE`, `category VARCHAR(50)` (fuel/food/lodging/supplies/other), `image_url VARCHAR(500)`, `metadata JSONB`, `created_at TIMESTAMPTZ DEFAULT NOW()`. Add to `init_db()`.
- **Pydantic models**: `ExpenseCreate`, `ExpenseResponse`
- **API endpoints** in `app/routes/expenses.py`:
  - `POST /api/trips/{trip_id}/expenses` — create expense (agent/admin)
  - `GET /api/trips/{trip_id}/expenses` — list expenses for a trip
  - `DELETE /api/expenses/{expense_id}` — delete expense (agent/admin)
  - `GET /api/trips/{trip_id}/expenses/summary` — totals by category
- **Tests**: Add tests in `tests/test_expenses.py`.

---

### [x] Step: Backend — Parent Form Schema and API
<!-- chat-id: b18d8365-bce1-4bce-b460-5c922d800fb7 -->

Add parent authorization forms to the backend. Port from VibeCoded's `parent-form-types.ts`.

- **Database migration** (`migrations/004_add_parent_forms.sql`): Create `parent_forms` table: `id SERIAL PRIMARY KEY`, `trip_id INT REFERENCES trips(id) ON DELETE CASCADE UNIQUE`, `authorization_data JSONB`, `contract_data JSONB`, `signatures JSONB` (SVG path data + timestamps), `email_recipients JSONB`, `status VARCHAR(20) DEFAULT 'draft'` (draft/completed), `completed_at TIMESTAMPTZ`, `emails_sent_to TEXT[]`, `emails_sent_at TIMESTAMPTZ`, `created_at TIMESTAMPTZ DEFAULT NOW()`, `updated_at TIMESTAMPTZ DEFAULT NOW()`. Add to `init_db()`.
- **Pydantic models**: `ParentFormCreate`, `ParentFormUpdate`, `ParentFormResponse`
- **API endpoints** in `app/routes/parent_forms.py`:
  - `GET /api/trips/{trip_id}/parent-form` — get form for trip (create draft if none exists)
  - `PUT /api/trips/{trip_id}/parent-form` — update form data/signatures/status
  - `POST /api/trips/{trip_id}/parent-form/email` — trigger PDF email (future: server-side PDF gen)
- **Tests**: Add tests in `tests/test_parent_forms.py`.

---

### [x] Step: Mobile — ESLint, Prettier, and Design Tokens Setup
<!-- chat-id: d6044dd1-2dc0-494b-9e31-52ef929bbe14 -->

Set up code quality tooling and a design token system in the mobile app.

- **Install ESLint + Prettier**: Add `eslint`, `eslint-config-expo`, `eslint-plugin-react-hooks`, `prettier`, `eslint-config-prettier` to devDependencies. Create `eslint.config.js` (flat config format) based on VibeCoded's config. Create `.prettierrc` with `singleQuote: true, trailingComma: 'all', semi: true`.
- **Design tokens**: Create `mobile/src/lib/theme.ts` inspired by VibeCoded's token system but integrated with the existing `ThemeContext.tsx` (which already has light/dark palettes). Export `spacing`, `radii`, `typography`, `shadows`, `statusConfig` objects. Keep the existing `ThemeProvider`/`useTheme` pattern — the tokens complement it.
- **UI component barrel**: Create `mobile/src/components/ui/` directory with:
  - `Button.tsx` — primary/secondary/outline/ghost/destructive variants
  - `Card.tsx` — surface card with optional onPress
  - `StatusPill.tsx` — trip status badge using `statusConfig`
  - `ExpandableSection.tsx` — animated accordion
  - `InfoRow.tsx` — label + value row
  - `ScreenContainer.tsx` — safe area scrollable wrapper
  - `index.ts` — barrel export
- **Verification**: Run `npx eslint --max-warnings=0 src/` (expect warnings on existing code — just confirm it runs). Confirm the app builds with `npx expo start`.

---

### [x] Step: Mobile — Trip Milestones Feature
<!-- chat-id: ddb8f8ee-63f0-45bf-9675-0ca2ed68e790 -->

Add milestone tracking UI to the mobile app, backed by the new milestones API.

- **Types**: Add `Milestone`, `MilestoneType`, `MilestoneUpdate` types to `src/types/index.ts`.
- **API module**: Create `src/api/milestones.ts` with `getMilestones(tripId)`, `updateMilestone(tripId, milestoneType, completed)`.
- **Component**: Create `src/components/TripMilestones.tsx` — a visual progress timeline inspired by VibeCoded's component but adapted to use the existing `ThemeContext` colors and the new `StatusPill`/`Card` UI components. Show progress bar, 6 labeled milestones with toggle buttons, "Trip Complete" banner.
- **Integration**: Add the `TripMilestones` component to the agent trip view (`ViewerTripDetail.tsx` or the agent-specific trip screen) and the admin trip detail view.
- **WebSocket**: Listen for `milestone_updated` events in `SocketContext` and refresh milestone data.
- **Verification**: Confirm milestones render, can be toggled, and persist via API.

---

### [x] Step: Mobile — Parent Form Feature
<!-- chat-id: 84e19c09-c00a-4357-b906-79eb61df6803 -->

Add parent authorization form with digital signatures to the mobile app.

- **Types**: Add `ParentForm`, `AuthorizationFormData`, `ContractFormData`, `SignatureData` types to `src/types/index.ts` (adapted from VibeCoded's `parent-form-types.ts`).
- **API module**: Create `src/api/parentForms.ts` with `getParentForm(tripId)`, `updateParentForm(tripId, data)`, `emailParentForm(tripId)`.
- **Install dependencies**: `expo-print`, `expo-sharing`, `expo-mail-composer` (add to `app.json` plugins if needed).
- **Signature component**: Evaluate using a simple SVG path capture (or adopt `react-native-signature-canvas`) for digital signature input.
- **PDF generator**: Port `pdf-generator.ts` from VibeCoded — generates the 7-page HTML document and converts to PDF via `expo-print`. Adapt email sending to use the backend endpoint.
- **Screen**: Create `app/(app)/trips/parent-form/[id].tsx` — multi-step form with authorization data, contract data, signature capture, and email delivery. Accessible from the trip detail view.
- **Verification**: Confirm form renders, signature capture works, PDF generates, and data persists via API.

---

### [x] Step: Mobile — Expense Tracking Feature
<!-- chat-id: e120b0f3-d6d7-4570-b7f6-3fd5142e52ae -->

Add expense tracking for agents with receipt scanning.

- **Types**: Add `Expense`, `ExpenseCreate`, `ExpenseSummary` types to `src/types/index.ts`.
- **API module**: Create `src/api/expenses.ts` with `getExpenses(tripId)`, `createExpense(tripId, data)`, `deleteExpense(id)`, `getExpenseSummary(tripId)`.
- **Install dependency**: `expo-image-picker` (if not already installed).
- **Expenses screen**: Create `app/(app)/trips/expenses/[id].tsx` — list expenses for a trip, running total, add expense modal (manual entry + photo capture), category-coded display. Port from VibeCoded's `expenses.tsx` adapted to the current build's styling/API pattern.
- **Integration**: Add an "Expenses" button/tab to the agent trip detail view.
- **Verification**: Confirm expenses can be created, listed, deleted, and totals are correct.

---

### [x] Step: Mobile — Address Autocomplete and Google Sheets Export
<!-- chat-id: 23847c9c-53be-42e2-92a5-b579f829a4fb -->

Add Google Places address autocomplete and analytics export.

- **Address autocomplete**: Port VibeCoded's `AddressInput.tsx` component, adapting it to use the existing `ThemeContext` colors. Integrate into `CreateTripScreen.tsx` and `EditTripScreen.tsx` for pickup/dropoff address fields. Requires `GOOGLE_MAPS_API_KEY` in app config.
- **Google Sheets export**: Port `google-sheets-export.ts` utility, adapting the `Transport` type mapping to match the current build's `Trip` type. Add an "Export" button to the admin dashboard that generates CSV and shares via `expo-sharing`.
- **Verification**: Confirm address autocomplete shows suggestions and populates coordinates. Confirm CSV export generates correct data.

---

### [x] Step: Final Verification and Report
<!-- chat-id: 2924b0bf-024a-420b-9d4b-ed9fde75f2a2 -->

Run all tests, verify all features, and write the completion report.

- Run `pytest` in backend/ — all tests must pass
- Run `npx eslint src/` in mobile/ — confirm linting works
- Run `npx expo start` — confirm app launches without errors
- Manual walkthrough: login as each role, verify milestones, expenses, parent form, address input
- Write `{@artifacts_path}/report.md` with:
  - What was implemented
  - How the solution was tested
  - Biggest issues or challenges encountered

### [x] Step: API keys, Apple Store Needs, Google Store Needs
<!-- chat-id: 74adea2f-2bd1-4020-b00f-68ba93eb32f7 -->

If all the code is functioning and in working order what is needed from third party resources such as google maps, apple store configuration, or anything else that is needed to get a working model tested to make sure they work to speciications on these devices and then on the individual stores per platform
