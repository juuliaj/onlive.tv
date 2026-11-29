# Distributed Video Streaming Platform

University group project: a video streaming platform where users can register, log in, browse and stream videos, keep watchlists and continue watching, and rate/like videos. Creators upload videos; administrators manage users and content. Data is spread over separate databases (users, content, activity).

## Technologies

- Frontend: Angular
- Backend: Python, FastAPI
- Databases: PostgreSQL 16, one container each for users, content and activity
- Docker and Docker Compose, GitHub

## Prerequisites

- Git
- Docker Desktop (macOS, Windows) or Docker Engine with the Compose plugin (Linux)

Nothing else (PostgreSQL, Python, Node.js) needs to be installed on your machine. Images are multi-arch (Apple Silicon, Intel, Linux).

## Getting started

```bash
git clone https://github.com/juuliaj/onlive.tv.git
cd onlive.tv
cp .env.example .env        # Windows PowerShell: Copy-Item .env.example .env
# edit .env and set passwords
docker-compose up -d
docker-compose ps
```

```bash
docker compose --profile app up -d --build
docker compose ps
```

The frontend is available at `http://localhost:4200` and the API at `http://localhost:8000`.

## Configuring `.env`

`.env` is git-ignored. Defaults in `.env.example`:

| Variable | Meaning |
|----------|---------|
| `FRONTEND_PORT`, `BACKEND_PORT` | host ports (4200, 8000) |
| `*_DB_NAME`, `*_DB_USER`, `*_DB_PASSWORD` | credentials per database (`USERS`, `CONTENT`, `ACTIVITY`) |
| `*_DB_PORT` | host ports 5433 / 5434 / 5435 (containers use 5432) |

Changing database credentials after the first start has no effect on existing volumes; remove the volumes (see below) to re-initialize.

## Stopping

```bash
docker-compose stop     # stop, keep containers
docker-compose down     # remove containers, keep data
```

## Removing containers and volumes

```bash
docker-compose down -v
```

> **Warning:** `-v` deletes all persistent local database data. Do not use it unless you want a clean slate.

## Project structure

```text
docker-compose.yml   services and volumes
.env.example         configuration template
frontend/            Angular app + Dockerfile
backend/             FastAPI app + Dockerfile
database/<name>/     per-database docs and init/ scripts folder
docs/architecture.md overview
```

## Database initialization

Each `database/<name>/init/` folder is mounted into its PostgreSQL container at `/docker-entrypoint-initdb.d`; scripts run automatically on the first start with an empty volume. Existing database volumes do not rerun initialization scripts. To add the genre column to an existing content database, run:

```bash
docker compose exec -T db-content sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f /docker-entrypoint-initdb.d/03-content-genre.sql'
```

## Video uploads

Creators and administrators can upload MP4, MKV, and WebM files up to 50 GB from the Upload Portal. This school-project simulation stores media under `backend/uploads/` on the local filesystem and saves its metadata in the content database; it does not use cloud object storage. The upload directory is excluded from Git and Docker build contexts.

## Declaration of AI Use

Google Gemini and Co-Pilot was used to assist in generating and troubleshooting boilerplate code for the Angular frontend (login/registration and video catalog components, routing, and auth services) and FastAPI backend endpoints (Argon2id/JWT authentication and catalog routers). All architectural decisions, integration, and final implementations were reviewed and adapted by the team.

Google Gemini was also used to review PostgreSQL schemas, partitioning, and replication setups, diagnose FastAPI integration details, and draft FastAPI endpoints for user profile (`users`), watchlist, and playback progress (`activity_db` and `content`). All database schemas, seed scripts, and endpoint behavior were reviewed and verified locally against the running services.