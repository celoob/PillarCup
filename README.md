![Gaming Warlords Grand Tourney](public/logo.png)

# Gaming Warlords Grand Tourney

A pixel-art tournament board for 2 to 4 players. The admin runs it, and anyone with the address watches live without an account.

## What it does

- 1st to 4th place give 4, 3, 2 and 1 points, and everyone watching sees each result revealed live.
- 22 pixel heroes and 4 themes: Colosseum, New Year's, Haunted night and Sunset beach.
- Tie-breakers: the admin fills a list only they can see in the page. When players tie in a game, or for the title, one is drawn at random.

## Start it

1. Copy `.env.example` to `.env`, then set `ADMIN_USER` and `ADMIN_PASSWORD`.
2. Run `docker compose up -d --build`
3. Open http://localhost:8080, click **Admin** at the top and log in.

Friends on the same network open `http://<your computer's IP address>:8080`.

The container and data volume are still called `pillar-cup`, so updates keep your tournaments.

## Settings (`.env`)

| Name | What it does |
|---|---|
| `ADMIN_USER` | Admin user name. Required. |
| `ADMIN_PASSWORD` | Admin password, at least 8 characters. Required. |
| `HOST_PORT` | Port on your computer. 8080 if left out. |

After a change, run `docker compose up -d`. Changing the user name or password logs the admin out everywhere.

## Good to know

- Anyone who can open the address can watch. There is no viewer password. The tie-breaker list is hidden from viewers in the page, but it isn't secret: someone technical could still find it.
- Tournaments and pictures are kept in the `pillar-cup-data` volume. `docker compose down` keeps them, `docker compose down -v` deletes them.
- Back up: `docker compose cp pillar-cup:/data ./backup`
- Putting it on the internet? Use a reverse proxy with HTTPS (Caddy, Traefik, nginx) so the admin password isn't sent in the clear. The proxy should pass on `Host` and set `X-Forwarded-Proto`.
- Without Docker: `ADMIN_USER=admin ADMIN_PASSWORD='your password' node server.js`
