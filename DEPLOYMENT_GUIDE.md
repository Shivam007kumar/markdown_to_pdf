# Markdown-to-PDF v2: Deployment Guide

This guide covers the full lifecycle of deploying the v2 application to an Oracle Always Free VPS using a single-box architecture.

---

## Tech Stack Overview

| Component | Technology |
|-----------|-----------|
| Server | Oracle Always Free `VM.Standard.E2.1.Micro` (x86_64, 1 GB RAM) |
| OS | Ubuntu 24.04 LTS |
| Backend | Rust / Axum (`/health`, `POST /share`, `GET /share/{id}`) |
| Share storage | Redis 7 (in-memory, 7-day TTL, zstd-compressed) |
| Frontend | Static HTML/JS (pre-built on CI runner, served by Caddy) |
| Web server | Caddy |
| Ingress / SSL | Cloudflare Tunnel |
| CI/CD | GitHub Actions (two-job: verify-and-build on runner → deploy to VPS) |

The frontend and backend binary are both built on the GitHub Actions runner (ubuntu-24.04, x86_64) and pushed to the VPS as pre-built artifacts. No compilation happens on the VPS.

---

## Phase 1 — Provisioning the Oracle Instance

1. Log in to the **Oracle Cloud Console** and navigate to **Compute > Instances > Create Instance**.
2. **Name:** `markdown-to-pdf-prod`
3. **Image:** Canonical Ubuntu 24.04 LTS (x86_64)
4. **Shape:** `VM.Standard.E2.1.Micro` (Always Free, 1 GB RAM, 1 vCPU)
5. **SSH keys:** Upload or paste your public key.
6. **Networking:** Use the default VCN, or create one. Add an **Ingress Rule** in the Security List for TCP port 80 and TCP port 443 (Oracle Security Lists handle the firewall at the cloud level — `ufw` is not required on the instance).
7. Click **Create**.

---

## Phase 2 — Server Setup

SSH into the instance:
```bash
ssh ubuntu@YOUR_VPS_IP
```

### 2a. Update packages
```bash
sudo apt update && sudo apt upgrade -y
```

### 2b. Create a 2 GB swap file

The 1 GB VPS needs swap headroom for systemd, Redis, and the Rust binary under load.

```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

### 2c. Install system packages
```bash
sudo apt install -y ca-certificates curl
```

No Python, no Node, no Rust toolchain — the backend is a pre-built binary and the frontend is served as static files.

### 2d. Install Caddy
```bash
sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt update
sudo apt install caddy -y
```

### 2e. Install and configure Redis
```bash
sudo apt install -y redis-server
```

Edit `/etc/redis/redis.conf` to add or update these lines:
```
bind 127.0.0.1
maxmemory 256mb
maxmemory-policy volatile-ttl
appendonly yes
```

Enable and start:
```bash
sudo systemctl enable --now redis-server
```

---

## Phase 3 — Directory Structure

```bash
mkdir -p /home/ubuntu/markdown_to_pdf/backend/target/release
mkdir -p /home/ubuntu/markdown_to_pdf/frontend/dist
```

The CI/CD pipeline will populate these directories on first deploy.

### 3a. Create `backend/.env`

```bash
mkdir -p /home/ubuntu/markdown_to_pdf/backend
nano /home/ubuntu/markdown_to_pdf/backend/.env
```

```dotenv
# Server bind address and port
HOST=127.0.0.1
PORT=8000

# Redis connection URL
REDIS_URL=redis://127.0.0.1:6379

# TTL for shared documents (seconds). 604800 = 7 days.
SHARE_TTL_SECONDS=604800

# Maximum request body size in bytes (1 MB default)
MAX_BODY_BYTES=1048576

# Rate limit: requests per minute per IP
RATE_LIMIT_PER_MIN=30

# Health-check alert email (Gmail with App Password)
ALERT_EMAIL=your_gmail@gmail.com
ALERT_EMAIL_PASSWORD=your_app_password

# Address that receives alert emails
ALERT_RECEIVER_EMAIL=receiver@example.com
```

---

## Phase 4 — Systemd Service (`md2pdf-api`)

```bash
sudo nano /etc/systemd/system/md2pdf-api.service
```

```ini
[Unit]
Description=Markdown-to-PDF Share API (Rust/Axum)
After=network.target redis.service
Requires=redis.service

[Service]
User=ubuntu
WorkingDirectory=/home/ubuntu/markdown_to_pdf/backend
EnvironmentFile=/home/ubuntu/markdown_to_pdf/backend/.env
ExecStart=/home/ubuntu/markdown_to_pdf/backend/target/release/server
Restart=always
RestartSec=5
MemoryMax=384M

[Install]
WantedBy=multi-user.target
```

`MemoryMax=384M` protects the 1 GB VPS from OOM if the binary leaks memory.

Enable and start (after first deploy uploads the binary):
```bash
sudo systemctl daemon-reload
sudo systemctl enable md2pdf-api
```

---

## Phase 5 — Caddy Configuration

```bash
sudo nano /etc/caddy/Caddyfile
```

Replace the entire file with:

```caddyfile
:80 {
    handle_path /api/* {
        reverse_proxy 127.0.0.1:8000
    }

    handle /assets/* {
        root * /home/ubuntu/markdown_to_pdf/frontend/dist
        file_server
        header Cache-Control "public, max-age=31536000, immutable"
    }

    handle {
        root * /home/ubuntu/markdown_to_pdf/frontend/dist
        file_server
        header /index.html Cache-Control "no-cache"
        try_files {path} /index.html
    }
}
```

> **Note:** `try_files {path} /index.html` is required for the `/shared/:id` SPA route. Without it, a direct browser navigation to a share URL returns a 404 from Caddy instead of loading the app.

Restart Caddy:
```bash
sudo systemctl restart caddy
```

---

## Phase 6 — Cloudflare Tunnel

1. Go to **Cloudflare Dashboard > Zero Trust > Networks > Tunnels**.
2. Create a tunnel named `md2pdf`.
3. Add a **Public Hostname** (e.g. `app.yourdomain.com`), service type **HTTP**, URL `localhost:80`.
4. Copy and run the installation command Cloudflare provides:
```bash
sudo cloudflared service install eyJh...
```

The app is now live on the internet with HTTPS, without opening any additional inbound ports.

---

## Phase 7 — CI/CD (GitHub Actions)

The pipeline has two jobs, both running on `ubuntu-24.04` (x86_64) so the compiled binary's glibc matches the Oracle VPS (Ubuntu 24.04, glibc 2.39).

**Job 1 — `verify-and-build`** (runs on the GitHub Actions runner):
- Installs frontend deps (`npm ci`), runs the full test suite (`npm test`), and builds the static frontend (`npm run build`).
- Runs `cargo test`, `cargo clippy --all-targets -- -D warnings`, and `cargo build --release` for the backend.
- Uploads three artifacts: `frontend-dist`, `backend-binary` (the `server` binary), `health-check-script`.
- Deployment is blocked if any step fails.

**Job 2 — `deploy`** (runs after `verify-and-build` succeeds):
- Downloads all three artifacts.
- Syncs `frontend-dist/` to `/home/ubuntu/markdown_to_pdf/frontend/dist/` on the VPS via `rsync`.
- Uploads `server` to `server.new` (never overwrites the running binary directly — prevents `ETXTBSY`).
- Over SSH: `chmod +x server.new && mv -f server.new server`, then restarts `md2pdf-api` and `caddy`.

### GitHub Secrets

Add these secrets under **Settings > Secrets and variables > Actions**:

| Secret | Required | Description |
|--------|----------|-------------|
| `DEPLOY_HOST` | Yes | VPS IP address or hostname |
| `DEPLOY_USER` | No | SSH username (defaults to `ubuntu` if not set) |
| `DEPLOY_SSH_KEY` | Yes | Private SSH key contents (ED25519 or RSA, no passphrase) |

> **Do not push until these secrets are configured in GitHub.**

---

## Phase 8 — Health Check System

The health check script (`backend/health_check.py`) runs nightly and optionally weekly. It checks the `/health` endpoint, runs a round-trip share test, scans systemd logs for errors, and checks disk and memory.

### Install python3-dotenv

```bash
sudo apt install -y python3-dotenv
```

### Environment variables

The script reads these from `backend/.env` (already set in Phase 3):

| Variable | Purpose |
|----------|---------|
| `ALERT_EMAIL` | Gmail address used as the sender |
| `ALERT_EMAIL_PASSWORD` | Gmail App Password (not your account password) |
| `ALERT_RECEIVER_EMAIL` | Address that receives alerts and weekly reports |

### Nightly health check service and timer

```bash
sudo nano /etc/systemd/system/md2pdf-health.service
```

```ini
[Unit]
Description=MD2PDF Nightly Health Check

[Service]
Type=oneshot
User=ubuntu
WorkingDirectory=/home/ubuntu/markdown_to_pdf/backend
ExecStart=python3 /home/ubuntu/markdown_to_pdf/backend/health_check.py
```

```bash
sudo nano /etc/systemd/system/md2pdf-health.timer
```

```ini
[Unit]
Description=Run MD2PDF Health Check Nightly

[Timer]
OnCalendar=*-*-* 00:00:00 Asia/Kolkata
Persistent=true

[Install]
WantedBy=timers.target
```

### Weekly status report service and timer

```bash
sudo nano /etc/systemd/system/md2pdf-weekly.service
```

```ini
[Unit]
Description=MD2PDF Weekly Health Report

[Service]
Type=oneshot
User=ubuntu
WorkingDirectory=/home/ubuntu/markdown_to_pdf/backend
ExecStart=python3 /home/ubuntu/markdown_to_pdf/backend/health_check.py --weekly
```

```bash
sudo nano /etc/systemd/system/md2pdf-weekly.timer
```

```ini
[Unit]
Description=Run MD2PDF Weekly Health Report

[Timer]
OnCalendar=Sun *-*-* 00:00:00 Asia/Kolkata
Persistent=true

[Install]
WantedBy=timers.target
```

### Enable all timers

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now md2pdf-health.timer
sudo systemctl enable --now md2pdf-weekly.timer
```

To trigger a manual run at any time:
```bash
sudo systemctl start md2pdf-health.service
sudo systemctl start md2pdf-weekly.service
```
