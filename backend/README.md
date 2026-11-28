# Backend

Python FastAPI application exposing authentication, content catalog, and administrator
monitoring APIs.

The `backend` service in `../docker-compose.yml` uses the `app` profile:
`docker compose --profile app up -d --build`. Port: `BACKEND_PORT` in `.env`. Database
hosts inside Compose: `db-users`, `db-content`, and `db-activity` (port 5432).

`GET /admin/dashboard` returns independent health checks and aggregate metrics across all
three databases. It requires a bearer token for an administrator account. A database
failure is logged and returned as an unavailable service while the other database metrics
remain available.

Authenticated profile endpoints are `GET /users/me` and `PATCH /users/me` (display name).
The patch response includes a refreshed access token so the updated name remains reflected
in the active session. Watchlist endpoints are `GET /activity/watchlist`,
`POST /activity/watchlist/items`, and `DELETE /activity/watchlist/items/{content_id}`.
Watchlists are scoped to the authenticated user; item metadata is read from the content
database.
