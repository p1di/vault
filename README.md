<div align="center">

# { vault }

**Self-hosted streaming for your work-in-progress music.**

Store, share, and version your audio projects.

[![Docker](https://img.shields.io/badge/ghcr.io-blue?logo=docker&logoColor=white)](https://ghcr.io/bungleware/vault)
[![License](https://img.shields.io/github/license/bungleware/vault)](LICENSE)

<img width="1208" height="852" alt="covers" src="docs/covers.webp" />

<details>
  <summary>More screenshots</summary>
  <img width="1252" height="896" alt="tracks" src="docs/tracks.webp" />
  <img width="3850" height="2478" alt="image" src="https://github.com/user-attachments/assets/771abad3-c890-4b7c-a839-1c4a1b3e2150" />
  <img width="1624" height="1056" alt="sharing" src="docs/sharing.webp" />
  <img width="1624" height="1056" alt="versions" src="docs/versions.webp" />
  <img width="1624" height="1056" alt="search" src="docs/search.webp" />
  <img width="1624" height="1056" alt="settings" src="docs/settings.webp" />
</details>

</div>

<br/>

## About

This repository is a fork of [bungleware/vault](https://github.com/bungleware/vault) with additional features, mobile gesture/UI refinements, offline playback, and native Android packaging.

### Added Features in This Fork

- **Offline Mode & Local Downloads:** Fast binary IndexedDB offline caching with offline project/track snapshots, parallel project downloads, per-track download progress indicators, automatic offline mode detection, and native `Documents/Vault/` file exports via `@capacitor/filesystem`.
- **Native Android App (Capacitor):** Packaged Android APK with system-bar safe-area insets, haptic feedback (`@capacitor/haptics`), edge-swipe back navigation, Bearer/refresh token authentication for native WebViews, and configurable server URL onboarding.
- **Synchronized Lyrics & Fullscreen Player:** Multi-provider lyrics lookup and SubStamper timing editor, fullscreen player with playback speed controls, and Media Session API integration.
- **Multi-Artist Support, Release Dates & `[untitled]` Importer:** Multiple artists per project and per-track artist editing, dedicated artist pages, custom project release dates, swipe-to-queue track gestures, and `[untitled]` project/folder import.
- **Performance & UX Polish:** 120fps-focused playback architecture, GPU micro-animations, swipe-dismissible mobile bottom sheets, Lightweight Mode, and Data Saver Mode.

_Original upstream note:_ Inspired by [untitled] as an open-source self-hosted alternative.

## Features

- Store your audio projects
- Add other accounts in your instance via an invite link
- Share projects and tracks across users in the same instance
- Share your projects and tracks publicly with a link, with defined permissions (downloading, password protection)
- Organize your library in folders (can also nest them)
- Export and import your instance (zip backup)

## Setup

Requires Docker.

**Automated**

```bash
bash <(curl -fsSL https://raw.githubusercontent.com/bungleware/vault/refs/heads/main/scripts/setup.sh)
```

This downloads `docker-compose.yml`, generates an `.env` with random secrets, and starts the container. An optional directory name can be passed as an argument (default: `vault`).

**Manual**

Create a `docker-compose.yml`:

```yaml
services:
  vault-server:
    image: ghcr.io/bungleware/vault:main
    pull_policy: always
    container_name: vault-server
    restart: unless-stopped
    ports:
      - 8080:8080
    environment:
      - PORT=8080
      - DATA_DIR=/app/data
      - JWT_SECRET=${JWT_SECRET}
      - SIGNED_URL_SECRET=${SIGNED_URL_SECRET}
      - TOKEN_PEPPER=${TOKEN_PEPPER}
      - ACCESS_TOKEN_TTL=${ACCESS_TOKEN_TTL:-15m}
      - REFRESH_TOKEN_TTL=${REFRESH_TOKEN_TTL:-720h}
      - SIGNED_URL_TTL=${SIGNED_URL_TTL:-5m}
      - LOG_LEVEL=${LOG_LEVEL:-warn}
    volumes:
      - ./data:/app/data
    networks:
      - vault-network

networks:
  vault-network:
    driver: bridge
```

Create a `.env` and set `JWT_SECRET`, `SIGNED_URL_SECRET`, and `TOKEN_PEPPER` to random strings (e.g. `openssl rand -base64 32`), then:

```bash
docker compose up -d
```

The app will be available at `http://localhost:8080`.

## Configuration

| Variable            | Description                                      | Default |
| ------------------- | ------------------------------------------------ | ------- |
| `JWT_SECRET`        | Secret for signing JWT tokens                    | —       |
| `SIGNED_URL_SECRET` | Secret for signed URL generation                 | —       |
| `TOKEN_PEPPER`      | Pepper value for token hashing                   | —       |
| `HOST_PORT`         | Port exposed on the host                         | `8080`  |
| `ACCESS_TOKEN_TTL`  | Access token lifetime                            | `15m`   |
| `REFRESH_TOKEN_TTL` | Refresh token lifetime                           | `720h`  |
| `SIGNED_URL_TTL`    | Signed URL lifetime                              | `5m`    |
| `LOG_LEVEL`         | Log verbosity (`debug`, `info`, `warn`, `error`) | `warn`  |

## Build from source / Development

[See here](docs/DEVELOPMENT.md)

## Contributing and Transparency

Part of this project was done with coding models (Opus, 5.3).

[See CONTRIBUTING.md](CONTRIBUTING.md)
