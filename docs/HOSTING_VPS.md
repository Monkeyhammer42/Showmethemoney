# Option 2: your own small server (about £4–6/month)

Everything runs on one rented Linux server: the website, the database, free HTTPS, a weekly data refresh and daily backups. The files are in `deploy/vps/`.

**Move to this when:** the site has regular visitors (so the free plan's sleeping is a problem), or the donations history no longer fits in the free database.

**The trade-off:** it's cheaper and always on, but **you** look after it. Allow 10 minutes a month: install updates and check that backups are being made. If nobody can do that, a paid Neon database plus the free Render site, or Render paid (Option 3), is less work.

---

## What to rent
- **A server ("VPS"):** 2 GB RAM, 2 vCPU, 20 GB or more of disk, **Ubuntu 24.04**, in a UK or EU location.
  Examples: Hetzner (cheapest, e.g. their smallest shared plans), DigitalOcean or Linode (a bit dearer, very beginner-friendly). Check current prices.
- **A domain name** (optional but recommended, about £10/year) from any registrar.

## One-time setup (about 30–45 minutes)

### 1. Create the server
In your provider's dashboard, create the server with Ubuntu 24.04 and add an **SSH key** (the provider shows how). Note its **IP address**.

### 2. Point your domain at it
At your domain registrar, add an **A record**: name `tracker` (or `@` for the bare domain), value = the server's IP. It can take up to an hour to work.

### 3. Log in and install Docker
From PowerShell on your computer:
```
ssh root@YOUR.SERVER.IP
```
Then, on the server:
```
apt update && apt upgrade -y
curl -fsSL https://get.docker.com | sh
apt install -y git unattended-upgrades
dpkg-reconfigure -plow unattended-upgrades   # choose "Yes": security updates install themselves
ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw --force enable
```

### 4. Get the code
```
git clone https://github.com/Monkeyhammer42/Showmethemoney.git /opt/tracker
cd /opt/tracker/deploy/vps
cp .env.example .env
nano .env
```
In `.env`, fill in:
- `SITE_DOMAIN`: your domain, e.g. `tracker.example.org` (or the IP address for now, without HTTPS)
- `POSTGRES_PASSWORD` and `ADMIN_API_KEY`: long random values (run `openssl rand -hex 32` twice and paste them)
- `COMPANIES_HOUSE_API_KEY`: your key (optional)
- `EC_FROM_DATE`: leave it out to load the full donation history (there's room here)

Save with **Ctrl+O**, Enter, then **Ctrl+X**.

If the repo is private, GitHub will ask for a login. Use a **personal access token** (GitHub → Settings → Developer settings → Fine-grained tokens, read-only access to this repo) as the password.

### 5. Start it
```
docker compose up -d --build
```
The first build takes about 5–10 minutes. Then open `https://your-domain`. Caddy fetches the HTTPS certificate by itself.

### 6. Schedule the weekly import and daily backup
```
crontab -e
```
Add these two lines at the bottom:
```
17 3 * * 1  sh /opt/tracker/deploy/vps/import.sh >> /var/log/tracker-import.log 2>&1
30 2 * * *  sh /opt/tracker/deploy/vps/backup.sh >> /var/log/tracker-backup.log 2>&1
```
That's a weekly import on Mondays at 03:17, and a backup every night at 02:30. The last 14 backups are kept in `deploy/vps/backups/`.

### 7. First data load
```
sh /opt/tracker/deploy/vps/import.sh
```
Leave it running (it can take a few hours). If you want to close your laptop, start it inside `tmux` first.

---

## Moving from Option 1 (keep your reviews)
Do this **instead of step 5**, so the copy goes into an empty database:
```
cd /opt/tracker/deploy/vps
docker compose up -d db                     # start only the database
docker compose run --rm --no-deps db pg_dump "YOUR_NEON_CONNECTION_STRING" --no-owner --no-privileges > neon.sql
docker compose exec -T db psql -U tracker -d tracker < neon.sql
docker compose up -d --build                # now start everything
```
Skip step 7 (the data is already there).
Then switch off the GitHub weekly import (GitHub → Actions → Weekly data import → **⋯ → Disable workflow**) and delete the Render service. Point your domain at the server (step 2).

## Everyday tasks
| Task | Command (on the server, in `/opt/tracker/deploy/vps`) |
|---|---|
| Update to the latest code | `git pull && docker compose up -d --build` |
| See if it's running | `docker compose ps` |
| See recent errors | `docker compose logs --tail 100 app` |
| Run an import now | `sh import.sh` |
| Take a backup now | `sh backup.sh` |
| Restore a backup | see below |

### Restoring a backup
This replaces the current data with the backup. Change `DATE` to the backup's date.
```
docker compose stop app
docker compose exec -T db dropdb -U tracker tracker
docker compose exec -T db createdb -U tracker tracker
gunzip -c backups/tracker-DATE.sql.gz | docker compose exec -T db psql -q -U tracker -d tracker
docker compose start app
```

**Copy backups off the server** now and then (e.g. download them with WinSCP, or use your provider's paid "backups" option). A backup that only lives on the same server is lost if the server is.

## Monthly check (10 minutes)
1. `docker compose ps`: all three services say "Up".
2. `ls -lh backups`: there's a backup from last night.
3. `tail /var/log/tracker-import.log`: the last import finished without errors.
4. `apt update && apt upgrade -y`, then `reboot` if it asks for one. The site comes back by itself.

## Tested
This setup (database, website, HTTPS proxy, backup and restore) was started and checked with Docker Compose before it was written up. The one thing not tested is getting a real HTTPS certificate, because that needs a real domain.
