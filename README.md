# Placed — Campus Placement Predictor

[![Live App](https://img.shields.io/badge/Live_App-placed--17dn.onrender.com-6E56CF?style=for-the-badge&logo=render)](https://placed-17dn.onrender.com)
[![Python](https://img.shields.io/badge/Python-3.12-blue?style=for-the-badge&logo=python)](https://www.python.org)
[![Flask](https://img.shields.io/badge/Flask-3.1-black?style=for-the-badge&logo=flask)](https://flask.palletsprojects.com)
[![scikit-learn](https://img.shields.io/badge/scikit--learn-1.6-orange?style=for-the-badge&logo=scikit-learn)](https://scikit-learn.org)

> 🚀 **Live Demo**: **[https://placed-17dn.onrender.com](https://placed-17dn.onrender.com)**

A Flask web app that predicts a student's campus placement odds with a
scikit-learn Random Forest model, then explains *why* — with model-grounded
reasons, profile comparisons, a readiness score, interactive SVG competency radar chart, live what-if scenario simulation, and prioritized
recommendations. A second, clearly separated **AI Career Intelligence** layer
turns the prediction into a research-backed career plan: career readiness,
30/60/90-day roadmaps, skill-gap analysis, standalone profile tools (resume review, GitHub audit, LinkedIn review, mock interview). Private by design: no accounts, no serverside storage — and any AI
keys you bring are kept only in your own browser.

![Landing page](docs/01-landing.png)

---

## Key Features

- **Frictionless Guided Interview** — 7 questions (age, gender, stream, internships, CGPA, hostel, backlogs) with automatic step advancement on selection and persistent `← Back` navigation.
- **Academic & Competency Radar** — An interactive 5-axis SVG spider chart comparing your academic CGPA, internships, backlog hygiene, stream demand, and overall readiness against placed candidate benchmarks.
- **⚡ Live "What-If" Scenario Simulator** — Interactively tweak CGPA, internships, and backlog parameters on the results dashboard to view real-time probability boosts (e.g., `+18.5% Placement Boost`).
- **Standalone Profile Tools (`/tools`)** — Dedicated suite featuring:
  - **Resume Reviewer** — Upload PDF; get ATS score, section/skill extraction, quantified-bullet checks, grammar scan, and prioritized fixes.
  - **GitHub Profile Reviewer** — Client-side analysis via GitHub API.
  - **LinkedIn Profile Reviewer** — Text-based optimization audit.
  - **AI Mock Interviewer** — 4-question role-specific mock interview with score feedback.
- **Prediction Dashboard** — Placement probability, model confidence, and a composite **readiness score** with dynamic radial gauges.
- **Why This Prediction** — Each factor categorized as *helping* or *holding back*, weighted by real feature importances, plus an optional **SHAP** feature attribution breakdown.
- **How You Compare** — Academic profile benchmarked against 2,966 student training records.
- **What Matters Most** — Visual feature-importance weights.
- **Layer 2 · AI Career Intelligence** (optional, labeled, never fed into model) — After your prediction, answer questions across 7 areas for a **career readiness score**, 30/60/90-day roadmap, and skill-gap guidance.
- **Bring-Your-Own-Key AI (`/ai-settings`)** — Optionally connect Gemini, OpenRouter, OpenAI, or Anthropic to power AI summaries. Keys live only in browser `localStorage`.
- **PDF Report Generation** — Download a shareable PDF summary (`/api/report`).
- **History & Analytics (`/history`)** — Saved locally in browser `localStorage`. Export or clear data on `/settings`.
- **Transparent Model Page (`/model`)** — Displays 92.3% accuracy, dataset distribution, feature weights, methodology, limitations, Ethics, and Privacy.

---

## Tech Stack

**Core**: Python · Flask · scikit-learn · pandas · NumPy · reportlab · Gunicorn · pypdf · SHAP  
**Frontend**: Vanilla JavaScript (ES6+) · Vanilla CSS (CSS Variables) · SVG Visualizations  
**Testing & Deployment**: Playwright (E2E) · Render Blueprint (`render.yaml`)

---

## Local Development & Setup

### Quick Start

```sh
# 1. Create virtual environment
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt

# 2. Start Flask dev server
.venv/bin/python app.py
```

Open **http://127.0.0.1:5000** in your browser.

> **macOS Note**: If AirPlay Receiver occupies port 5000, specify an alternate port:
> ```sh
> PORT=5001 .venv/bin/python app.py
> ```

---

## Deployment to Render

The repository includes a ready-to-deploy [`render.yaml`](render.yaml) Blueprint, [`Procfile`](Procfile), and [`runtime.txt`](runtime.txt).

### One-Click Render Blueprint Setup

1. Push this repository to GitHub.
2. Open **[dashboard.render.com](https://dashboard.render.com)**.
3. Click **New +** → **Blueprint**.
4. Select your GitHub repository `Campus-Placement-Predictor-Webapp-Using-ML`.
5. Render automatically provisions the Python Web Service:
   - **Build Command**: `pip install -r requirements.txt`
   - **Start Command**: `gunicorn app:app --bind 0.0.0.0:$PORT`
   - **Health Check Path**: `/health`
6. Click **Deploy**.

---

## Configuration (.env)

| Variable | Default | Description |
| :--- | :--- | :--- |
| `SECRET_KEY` | random (prod) | Flask secret key — set in production |
| `DEBUG` | `1` (dev) / `0` (prod) | `1` enables Flask reloader & auto-reload |
| `PORT` | `5000` | Bind port |
| `RATE_LIMIT_PER_MINUTE` | `30` | Per-IP limit on API endpoints |
| `ASSET_VERSION` | `9` | Cache-busting static asset version |
| `MAX_CONTENT_LIMIT` | `2097152` | Request body limit (2 MB cap for PDFs) |

---

## The ML Model

- `model.pkl` — Trained `RandomForestClassifier` (100 trees, gini criteria).
- Accuracy: **~92.3%** on held-out test data, trained on **2,966** campus placement records ([`archive/collegePlace.csv`](archive/collegePlace.csv)).
- Feature importances: CGPA **66.0%**, Age **12.6%**, Internships **9.2%**, Stream **7.5%**, Backlogs **2.1%**, Hostel **1.3%**, Gender **1.2%**.

---

## API Endpoints

| Endpoint | Method | Description |
| :--- | :--- | :--- |
| `/api/predict` | POST | JSON profile → probability, confidence, readiness, verdict, explanation, comparison, recommendations, feature importance, SHAP |
| `/api/model-info` | GET | Model algorithm details, accuracy, feature importances, dataset stats |
| `/api/report` | POST | Prediction JSON → downloadable `application/pdf` report |
| `/api/career/questions` | GET | 7-section career interview question set |
| `/api/career/readiness` | POST | Career answers → readiness score, 30/60/90 roadmap, skill-gap study plan |
| `/api/resume/analyze` | POST | Multipart PDF → ATS score, extracted skills, quantified bullet audit |
| `/api/mock/questions` | POST | Role → 4 mock interview questions |
| `/api/mock/evaluate` | POST | Typed answers → dimension scoring and feedback |
| `/health` | GET | Liveness health check (`{"ok": true}`) |

---

## Project Structure

```
app.py                     Flask application, API routes, security headers, rate limiting
career.py                  Career intelligence engine & profile analyzers
explainer.py               Model explanation, comparison, SHAP, readiness logic
report.py                  PDF report generation (ReportLab)
ratelimit.py               In-process sliding-window rate limiter
model.pkl                  Trained Random Forest classifier
archive/collegePlace.csv   Training dataset (2,966 student records)
templates/                 Jinja2 HTML templates (base, index, interview, tools, model, history, settings, ai-settings, contact, errors)
static/css/                Vanilla CSS stylesheets with design system tokens
static/js/                 Modular client JS (interview, tools, model, history, theme, ai)
render.yaml                Render blueprint configuration
HOW_TO_RUN.md              Quick start and deployment guide
```

---

## License

[MIT](LICENSE) © 2026 Shravani Dakve.
