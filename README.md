# State of the Flock (STF)

Church management platform. Phase 1: authentication, roles, and project foundation.

## Prerequisites

- Node.js 20+
- pnpm
- Docker Desktop

## Setup

```bash
cp .env.example apps/api/.env
pnpm install
pnpm db:up
pnpm prisma:migrate
pnpm prisma:seed
pnpm dev
```

- API: http://localhost:4000/api/health
- Web: http://localhost:3000/login

Default Super Admin (change after first login):

- Email: `admin@firstlove.local`
- Password: `ChangeMe_Admin1!`

There is no public registration. Only a Super Admin can provision accounts.

Postgres uses host port **5433** so it does not conflict with other local databases.
