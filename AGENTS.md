# Repository Guidelines

## Project Structure & Module Organization

- `frontend/` contains the React and Vite admin dashboard. Feature-specific pages live in `src/features/`, routing and authentication guards in `src/app/`, reusable UI and API clients in `src/shared/`, and design tokens in `src/theme/`.
- `frontend/src/mocks/` contains Mock Service Worker (MSW) handlers. Keep images in `frontend/src/assets/` and public static files in `frontend/public/`.
- `backend/` contains the Express API, Mongoose models, and WebSocket server. Organize domain-specific routes and models in `src/modules/`, shared authentication and authorization in `src/core/`, and seed scripts in `scripts/`.
- Both packages have `tests/` directories. API contracts and integration documentation live in `docs/`.

## Build, Test, and Development Commands

Run `npm ci` separately in `frontend/` and `backend/` to install dependencies from their lockfiles.

- `npm run dev` in either package starts its development server (Vite on port 5173 or Nodemon on port 4000 with the example configuration).
- `npm run build` in `frontend/` produces the production bundle. `npm run preview` serves it locally.
- `npm run lint` in `frontend/` checks JavaScript and JSX with ESLint.
- `npm start` in `backend/` runs the API without Nodemon.

## Coding Style & Naming Conventions

Use JavaScript ES modules, two-space indentation, and camelCase for functions and variables. Match surrounding quote and semicolon conventions. Use PascalCase for React components (`UsersPage.jsx`), `use` prefixes for hooks, and backend filenames such as `users.routes.js` and `users.model.js`. Reuse shared components and theme tokens. Update `docs/api-contract.yaml` and relevant MSW handlers when API behavior changes.

## Testing Guidelines

Run `npm test` in `backend/` for Vitest and Supertest coverage. Name backend tests `*.test.js` and mock database calls with `vi`. Run `node --test tests/*.test.mjs` from `frontend/` for its Node.js tests. Add regression coverage for changed behavior, including authorization and data masking where applicable. Use synthetic fixtures. No numeric coverage threshold is configured.

## Commit & Pull Request Guidelines

Use concise, action-oriented commit subjects. Recent history includes plain subjects such as `Add system-health page` and scoped subjects such as `docs(api): update contract`. Target `develop` for feature pull requests, summarize changes and verification results, link related issues when available, and attach screenshots for visible UI changes.

## Configuration & Security

Copy each package's `.env.example` to `.env` locally. Keep database credentials and authentication secrets out of Git. Restrict mock mode and authentication bypass flags to local development.
