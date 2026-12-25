# Private Chat (Render + Backblaze B2)

A private two-person real-time chat web app with 3-digit PIN rooms and a Backblaze B2–backed media library. Ready for GitHub + Render deployment with **zero credentials or personal media stored in the repository**.

## Key Features

- **PIN-based 2-person rooms**: Host generates a random 3-digit PIN; partner enters it to connect (strictly 2 people max). Rooms live only in server memory and stay alive for **60 minutes** after both users go offline so you can cleanly rejoin.
- **30-minute safety inactivity rejoin**: If a user is inactive or offline for **30 minutes**, the chat pauses and shows a **Rejoin Room** option.
- **Cloud storage (Backblaze B2, private bucket)**: All media files, thumbnails, `media.json`, and `tags.json` are stored in your private Backblaze B2 bucket via the S3-compatible API. Zero crucial data is stored on Render's ephemeral disk or in GitHub.
- **High-quality media & fast gallery**:
  - **Gallery grid** serves crisp, lightweight `480px` WebP thumbnails cached in B2 (`data/thumbs/`), browser (`immutable`), and ephemeral server cache.
  - **Preview, Chat, Lightbox & Download** always stream/deliver the **100% original uncompressed high-quality file** straight from Backblaze B2 via cached short-lived presigned URLs (with native HTTP byte-range support for smooth HD video playback).
- **Server-side Developer Upload PIN**: Verified on `POST /api/auth/verify-upload-pin` using `UPLOAD_PIN` env var (never hardcoded in frontend JS or committed to GitHub).

## Bucket Folder Structure (Backblaze B2)

```text
<your-b2-bucket>/
├── data/
│   ├── media.json         # Media library metadata database
│   ├── tags.json          # Custom tags list
│   └── thumbs/            # Cached 480px WebP thumbnails for fast gallery grid
└── uploads/
    ├── images/            # images/ or images/<tag>/
    ├── gifs/              # gifs/ or gifs/<tag>/
    ├── videos/            # videos/ or videos/<tag>/
    └── stickers/          # stickers/ or stickers/<tag>/
```

## Local Development

1. Copy `.env.example` to `.env` and fill in your Backblaze B2 credentials and `UPLOAD_PIN`.
2. Install & start:
   ```bash
   npm install
   npm start
   ```
3. Open `http://localhost:3000`.

> `.env`, `data/`, and `uploads/` are listed in `.gitignore` so secrets and personal media are never pushed to GitHub.

## Deploy on Render (via GitHub)

1. Push this repo to a **private or public** GitHub repository (credentials and media are excluded via `.gitignore`).
2. In Render, create a new **Web Service** connected to your GitHub repo (or use the included `render.yaml` Blueprint):
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
   - **Health Check Path**: `/api/health`
3. Add these **Environment Variables** in Render Dashboard → *Environment*:

| Variable | Description |
| --- | --- |
| `NODE_ENV` | `production` |
| `ROOM_RETENTION_MS` | `3600000` (60 minutes) |
| `UPLOAD_PIN` | Your 4-digit PIN for unlocking **Upload Media** |
| `B2_BUCKET_NAME` | Your Backblaze B2 bucket name |
| `B2_KEY_ID` | Backblaze B2 Application Key ID |
| `B2_APPLICATION_KEY` | Backblaze B2 Application Key |
| `B2_ENDPOINT` | S3 endpoint (e.g. `https://s3.eu-central-003.backblazeb2.com`) |
| `B2_REGION` | Bucket region (e.g. `eu-central-003`) |
| `B2_SIGNED_URL_TTL_SEC` | Signed URL lifetime in seconds (default `7200`) |

> **Note on Render Free Tier**: Free Render web services spin down after ~15 minutes of zero HTTP traffic and take ~30–60 seconds to wake on the next request. Your B2 data, thumbnails, tags, and media library are completely safe across restarts/sleeps. Active in-memory chat rooms persist while the instance stays awake (up to 60 min after both users go offline).
