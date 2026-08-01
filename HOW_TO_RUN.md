# How to Run & Deploy Placed

## 🚀 Quick Start (Local Development)

### 1. First time setup

```sh
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
```

### 2. Start the application

```sh
.venv/bin/python app.py
```

Then open your browser and navigate to:
**http://127.0.0.1:5000**

> **Note for macOS users**: If port 5000 is occupied by macOS AirPlay Receiver, run on another port:
> ```sh
> PORT=5001 .venv/bin/python app.py
> ```

---

## 🌐 Deploy to Render (Production)

### Method A: Render Blueprint (Recommended - One Click)

1. Push your repository to GitHub.
2. Go to **[dashboard.render.com](https://dashboard.render.com)**.
3. Click **New +** → **Blueprint**.
4. Select your GitHub repository (`Campus-Placement-Predictor-Webapp-Using-ML`).
5. Render automatically reads `render.yaml` and configures your web service with environment variables, Gunicorn start commands, and health checks.
6. Click **Apply**.

### Method B: Manual Web Service Setup

If setting up manually on Render, Railway, or Heroku:
- **Runtime**: Python 3.12+
- **Build Command**: `pip install -r requirements.txt`
- **Start Command**: `gunicorn app:app --bind 0.0.0.0:$PORT`
- **Health Check Path**: `/health`

Verify deployment health via terminal:
```sh
curl https://your-app-name.onrender.com/health
# Response: {"ok":true}
```

---

## ⚙️ Environment Variables

Copy `.env.example` to `.env` for custom local configuration:

| Variable | Default | Description |
| :--- | :--- | :--- |
| `SECRET_KEY` | random hex | Flask session & CSRF key |
| `DEBUG` | `1` (local) / `0` (prod) | Flask debug & template auto-reload |
| `PORT` | `5000` | Local server port |
| `RATE_LIMIT_PER_MINUTE` | `30` | Max API requests per minute per IP |
| `ASSET_VERSION` | `9` | Static asset cache-busting version |

---

## 🛑 Stop the Application

Press `Ctrl + C` in the terminal where `app.py` is running.
