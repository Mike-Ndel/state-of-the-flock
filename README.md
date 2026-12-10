# State of the Flock (STF)

Church management platform. Phase 1 provides authentication, role-based access, organization management, people records, attendance, follow-up, audit logs, and Super Admin migration tools.

## Prerequisites

- Node.js 20 or later
- npm (the repository uses npm workspaces and `package-lock.json`)
- Docker Desktop for the local PostgreSQL database

## Local development setup

1. Copy `.env.example` to the repository root as `.env` for Docker Compose, then supply your own local-only `POSTGRES_USER`, `POSTGRES_PASSWORD`, and `POSTGRES_DB`. Compose refuses to start if these are missing.
2. Copy `.env.example` to `apps/api/.env` and set `DATABASE_URL` to connect to the local database created by Compose. Set local-only `JWT_ACCESS_SECRET`, and unique local values for `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD`. The example file contains empty database fields and placeholders, not credentials.
3. Copy `apps/web/.env.example` to `apps/web/.env.local` if the local API URL needs to be overridden.
4. From the repository root, run:

```bash
npm ci
npm run db:up
npm run prisma:migrate
npm run prisma:seed
```

Start the API and frontend in separate terminals:

```bash
npm run dev:api
npm run dev:web
```

Local endpoints:

- API liveness: http://localhost:4000/api/v1/health/live
- API readiness (checks PostgreSQL): http://localhost:4000/api/v1/health/ready
- Web sign-in: http://localhost:3000/login

`npm run prisma:migrate` uses Prisma's development migration workflow and is for local development only. Never point it at staging or production. Production releases use the controlled `npm run prisma:migrate:deploy` command described in [the deployment procedure](docs/production-deployment.md).

## Administrator bootstrap

There are no public registrations. A Super Admin provisions application accounts.

The local seed may use development-only fallback credentials when no bootstrap variables are supplied. Do not use or advertise those defaults as staging credentials. For a staging environment, generate a unique initial administrator email and password, supply them only through a secure one-time staging environment for the deliberate seed operation, and require the administrator to change the password at first login. The production seed requires explicit bootstrap values and a password of at least 16 characters; it rejects the known development defaults. Do not configure bootstrap credentials as routine API runtime variables, do not commit them, and remove them from the one-time environment after seeding. Never run the seed command as a routine deployment step.

## Release preparation

The current release inventory, migration list, verification record, and outstanding staging prerequisites are documented in [the Phase 1 release candidate record](docs/phase1-release-candidate.md). Staging and production procedures are in [the deployment procedure](docs/production-deployment.md).
