"""Placed - Flask application.

Serves the product pages and a JSON prediction API. The Random Forest model
(model.pkl) remains untouched; ``explainer`` provides model-grounded
explanations and ``report`` generates the downloadable PDF.

Production hardening:
  - All configuration comes from environment variables (see ``.env.example``).
  - ``/api/predict`` and ``/api/report`` are rate limited per client IP.
  - Responses are gzip-compressed and sent with security + cache headers.
  - Static assets are served with long-lived immutable cache and versioned
    query strings (bump ``ASSET_VERSION`` to invalidate).
  - No cookie/session state is used, so there is no CSRF surface: the app is
    a stateless JSON API where state lives client-side (browser storage).
"""
import gzip
import logging
import os
import pickle
import secrets

import numpy as np
from flask import Flask, Response, jsonify, redirect, render_template, request, url_for

import career
import explainer
from ratelimit import RateLimiter
from report import build_report

# ---------------------------------------------------------------------------
# Configuration (environment first, safe local defaults only in debug).
# ---------------------------------------------------------------------------
DEBUG = os.environ.get("DEBUG", "1") == "1"
SECRET_KEY = os.environ.get("SECRET_KEY")
ASSET_VERSION = os.environ.get("ASSET_VERSION", "9")
RATE_LIMIT = int(os.environ.get("RATE_LIMIT_PER_MINUTE", "30"))
STATIC_MAX_AGE = 31536000  # 1 year, safe because assets are versioned.
MAX_CONTENT_LIMIT = int(os.environ.get("MAX_CONTENT_LIMIT", str(2 * 1024 * 1024)))
MAX_RESUME_BYTES = int(os.environ.get("MAX_RESUME_BYTES", str(1024 * 1024)))

if not SECRET_KEY:
    if DEBUG:
        SECRET_KEY = "dev-only-change-me"
    else:
        SECRET_KEY = secrets.token_hex(32)

logging.basicConfig(
    level=logging.DEBUG if DEBUG else logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
)
logger = logging.getLogger("placementiq")

app = Flask(__name__, template_folder="templates")
app.config.update(
    SECRET_KEY=SECRET_KEY,
    # Prediction payloads are a few KB; 2 MB is a hard cap for resume PDFs.
    MAX_CONTENT_LENGTH=MAX_CONTENT_LIMIT,
    SEND_FILE_MAX_AGE_DEFAULT=STATIC_MAX_AGE if not DEBUG else 0,
    TEMPLATES_AUTO_RELOAD=DEBUG,
)

limiter = RateLimiter(limit=RATE_LIMIT)

with open("model.pkl", "rb") as f:
    model = pickle.load(f)

# (name, low, high) integer bounds for validated fields.
_INT_RANGES = {
    "age": (18, 30),
    "gender": (0, 1),
    "stream": (1, 6),
    "internships": (0, 3),
    "hostel": (0, 1),
    "backlogs": (0, 2),
}
_CGPA_RANGE = (0.0, 10.0)

STREAM_LABELS = {
    1: "Electronics & Telecom",
    2: "Computer Science",
    3: "Information Technology",
    4: "Mechanical",
    5: "Electrical",
    6: "Civil",
}

# Content types worth compressing on the wire.
_COMPRESSIBLE = {
    "text/html",
    "text/css",
    "text/javascript",
    "text/plain",
    "application/javascript",
    "application/json",
    "image/svg+xml",
}


def _as_int(value):
    try:
        return int(float(value))
    except (TypeError, ValueError):
        return None


def _as_float(value):
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def build_features(data):
    """Validate a request payload and return (feature_vector, error_message)."""
    values = {name: _as_int(data.get(name)) for name in _INT_RANGES}
    cgpa = _as_float(data.get("cgpa"))

    for name, (low, high) in _INT_RANGES.items():
        value = values[name]
        if value is None or not (low <= value <= high):
            return None, f"'{name}' must be an integer between {low} and {high}."

    if cgpa is None or not (_CGPA_RANGE[0] <= cgpa <= _CGPA_RANGE[1]):
        return None, f"'cgpa' must be a number between {_CGPA_RANGE[0]} and {_CGPA_RANGE[1]}."

    # The model was trained with a binary backlog flag; 1 and 2+ both map to 1.
    backlogs_encoded = 1 if values["backlogs"] > 0 else 0

    features = np.array(
        [
            values["age"],
            values["gender"],
            values["stream"],
            values["internships"],
            cgpa,
            values["hostel"],
            backlogs_encoded,
        ],
        dtype=float,
    )
    return features, None


def verdict_for(probability):
    """Map a placement probability (0-100) to a three-tier verdict."""
    if probability >= 70:
        return "High"
    if probability >= 40:
        return "Moderate"
    return "Low"


def clean_career_answers(answers):
    """Whitelist career-intelligence answers against the question bank.

    The AI Career Intelligence layer is optional and independent of the
    prediction model; answers are only used for recommendations and scoring.
    """
    if not isinstance(answers, dict):
        return {}
    cleaned = {}
    for section in career.SECTIONS:
        for q in section["questions"]:
            raw = answers.get(q["id"])
            if raw is None:
                continue
            if q["type"] == "multiselect":
                values = raw if isinstance(raw, list) else [raw]
                kept = []
                for v in values:
                    f = _as_float(v)
                    if f is not None:
                        kept.append(max(0.0, min(1.0, f)))
                    elif isinstance(v, str) and v.strip():
                        kept.append(v.strip()[:60])
                if kept:
                    cleaned[q["id"]] = kept[:12]
            else:
                value = _as_float(raw)
                if value is not None:
                    cleaned[q["id"]] = max(0.0, min(1.0, value))
    return cleaned


def _clean_string(value, limit=60):
    if value is None:
        return None
    if not isinstance(value, str):
        return None
    value = value.strip()
    if not value or len(value) > limit:
        return None
    return value


def client_ip():
    """Best-effort client IP, honoring a single-hop X-Forwarded-For."""
    forwarded = request.headers.get("X-Forwarded-For", "")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.remote_addr or "unknown"


def check_rate_limit():
    """Reject the request if the client has exceeded the limit. Returns None or a JSON tuple."""
    key = client_ip()
    if not limiter.allow(key):
        logger.warning("rate limit exceeded for %s", key)
        return jsonify({"ok": False, "error": "Too many requests. Please try again in a minute."}), 429
    return None


@app.context_processor
def inject_assets():
    """Versioned static URLs so long-lived cache can be safely invalidated."""

    def asset(filename):
        return url_for("static", filename=filename, v=ASSET_VERSION)

    return {"asset": asset}


@app.after_request
def add_security_headers(resp):
    """Defense-in-depth headers for a production-facing Flask app."""
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["X-Frame-Options"] = "SAMEORIGIN"
    resp.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    resp.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    resp.headers["Cross-Origin-Opener-Policy"] = "same-origin"
    resp.headers["Cross-Origin-Resource-Policy"] = "same-origin"
    resp.headers["Content-Security-Policy"] = (
        "default-src 'self'; "
        "script-src 'self'; "
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
        "font-src 'self' https://fonts.gstatic.com data:; "
        "img-src 'self' data:; "
        "connect-src 'self' https://generativelanguage.googleapis.com "
        "https://openrouter.ai https://api.openai.com https://api.anthropic.com "
        "https://api.github.com"
    )
    if not DEBUG:
        resp.headers["Strict-Transport-Security"] = "max-age=63072000; includeSubDomains"

    if request.path.startswith("/static/"):
        resp.headers["Cache-Control"] = (
            "public, max-age=%d, immutable" % STATIC_MAX_AGE if not DEBUG else "no-cache"
        )
    else:
        # Dynamic pages and API responses must never be served from cache.
        resp.headers["Cache-Control"] = "no-store"
    return resp


@app.after_request
def maybe_gzip(resp):
    """Compress text-like responses when the client accepts gzip."""
    if request.path.startswith("/static/") or "Content-Encoding" in resp.headers:
        return resp
    if resp.mimetype not in _COMPRESSIBLE:
        return resp
    if "gzip" not in request.headers.get("Accept-Encoding", ""):
        return resp
    data = resp.get_data()
    if data is None or len(data) < 200:
        return resp
    resp.set_data(gzip.compress(data, 6))
    resp.headers["Content-Encoding"] = "gzip"
    resp.headers["Content-Length"] = str(len(resp.get_data()))
    resp.headers["Vary"] = "Accept-Encoding"
    return resp


@app.route("/")
def home():
    return render_template("index.html")


@app.route("/interview")
def interview():
    return render_template("interview.html")


@app.route("/history")
def history():
    return render_template("history.html")


@app.route("/settings")
def settings():
    return render_template("settings.html")


@app.route("/career")
def career_page():
    return redirect(url_for("tools"))


@app.route("/tools")
def tools():
    return render_template("tools.html")


@app.route("/ai-settings")
def ai_settings():
    return render_template("ai-settings.html")


@app.route("/contact")
def contact():
    return render_template("contact.html")


@app.route("/model")
def about_model():
    return render_template("model.html")


@app.route("/health")
def health():
    return jsonify({"ok": True})


@app.route("/api/predict", methods=["POST"])
def predict():
    limited = check_rate_limit()
    if limited:
        return limited

    data = request.get_json(silent=True) or {}
    features, error = build_features(data)
    if error:
        return jsonify({"ok": False, "error": error}), 400

    probability = float(model.predict_proba([features])[0][1]) * 100
    placed = probability >= 50.0
    # Confidence is the model's margin away from the 50% decision boundary.
    confidence = round(min(abs(probability - 50.0) * 2.0, 99.9), 1)

    inputs = {
        "age": int(features[0]),
        "gender": int(features[1]),
        "stream": int(features[2]),
        "internships": int(features[3]),
        "cgpa": round(float(features[4]), 2),
        "hostel": int(features[5]),
        "backlogs": data.get("backlogs"),
    }

    readiness_score = explainer.readiness(inputs, probability, confidence)

    return jsonify(
        {
            "ok": True,
            "placed": placed,
            "verdict": verdict_for(probability),
            "probability": round(probability, 1),
            "confidence": confidence,
            "readiness": readiness_score,
            "readiness_tier": explainer.readiness_tier(readiness_score),
            "inputs": inputs,
            "stream_label": STREAM_LABELS.get(inputs["stream"], "Other"),
            "explanation": explainer.explain(inputs),
            "comparison": explainer.compare(inputs),
            "recommendations": explainer.recommend(inputs, probability),
            "feature_importance": explainer.feature_importance(),
            "shap": explainer.shap_explain(inputs),
        }
    )


@app.route("/api/model-info", methods=["GET"])
def model_info():
    return jsonify(explainer.model_info())


@app.route("/api/career/questions", methods=["GET"])
def career_questions():
    limited = check_rate_limit()
    if limited:
        return limited
    return jsonify({"ok": True, "sections": career.sections()})


@app.route("/api/career/readiness", methods=["POST"])
def career_readiness():
    limited = check_rate_limit()
    if limited:
        return limited

    data = request.get_json(silent=True) or {}
    answers = clean_career_answers(data.get("answers"))
    if not answers:
        return jsonify({"ok": False, "error": "Career interview answers are required."}), 400

    internships = max(0, min(3, _as_int(data.get("internships", 0)) or 0))
    role = _clean_string(data.get("role"), 60)
    skills = data.get("skills")
    skills = [str(s)[:40] for s in skills if isinstance(s, str)] if isinstance(skills, list) else None
    if skills is not None:
        skills = skills[:30]
    dream_company = _clean_string(data.get("dream_company"), 60)
    target_role = _clean_string(data.get("target_role"), 60)
    preferred_location = _clean_string(data.get("preferred_location"), 60)

    try:
        payload = career.readiness_payload(
            answers,
            internships=internships,
            role=role,
            skills=skills,
            dream_company=dream_company,
            target_role=target_role,
            preferred_location=preferred_location,
        )
    except Exception:
        logger.exception("career readiness computation failed")
        return jsonify({"ok": False, "error": "Could not compute career intelligence."}), 400
    return jsonify({"ok": True, **payload})


@app.route("/api/resume/analyze", methods=["POST"])
def resume_analyze():
    limited = check_rate_limit()
    if limited:
        return limited
    if request.content_length and request.content_length > MAX_RESUME_BYTES:
        return jsonify({"ok": False, "error": "Resume is too large. Keep it under 1 MB."}), 413

    file = request.files.get("resume")
    if file is None or file.filename == "":
        return jsonify({"ok": False, "error": "Upload a PDF resume."}), 400
    if not file.filename.lower().endswith(".pdf"):
        return jsonify({"ok": False, "error": "Only PDF resumes are supported."}), 400

    data = file.read(MAX_RESUME_BYTES + 1)
    if len(data) > MAX_RESUME_BYTES:
        return jsonify({"ok": False, "error": "Resume is too large. Keep it under 1 MB."}), 413
    try:
        result = career.analyze_resume(data)
    except Exception:
        logger.exception("resume analysis failed")
        return jsonify({
            "ok": False,
            "error": "Could not read this PDF. Export it as a text-based PDF (scanned images don't work).",
        }), 400
    return jsonify({"ok": True, **result})


@app.route("/api/mock/questions", methods=["POST"])
def mock_questions():
    limited = check_rate_limit()
    if limited:
        return limited

    data = request.get_json(silent=True) or {}
    role = _clean_string(data.get("role"), 40)
    if role not in career.MOCK_ROLES:
        return jsonify({"ok": False, "error": "Pick a valid role."}), 400
    return jsonify({"ok": True, "questions": career.mock_questions(role)})


@app.route("/api/mock/evaluate", methods=["POST"])
def mock_evaluate():
    limited = check_rate_limit()
    if limited:
        return limited

    data = request.get_json(silent=True) or {}
    role = _clean_string(data.get("role"), 40)
    if role not in career.MOCK_ROLES:
        return jsonify({"ok": False, "error": "Pick a valid role."}), 400

    answers = data.get("answers")
    if not isinstance(answers, list) or not answers:
        return jsonify({"ok": False, "error": "Answer at least one question."}), 400

    cleaned = []
    for item in answers[:8]:
        if not isinstance(item, dict):
            continue
        cleaned.append({
            "question": str(item.get("question", ""))[:300],
            "answer": str(item.get("answer", ""))[:4000],
            "type": "technical" if "technical" in str(item.get("type", "")) else "behavioral",
        })
    if not cleaned:
        return jsonify({"ok": False, "error": "Answer at least one question."}), 400

    try:
        result = career.evaluate_mock(role, cleaned)
    except Exception:
        logger.exception("mock interview evaluation failed")
        return jsonify({"ok": False, "error": "Could not evaluate your answers."}), 400
    return jsonify({"ok": True, **result})


@app.route("/api/report", methods=["POST"])
def report():
    """Generate and return a PDF report for a prediction payload."""
    limited = check_rate_limit()
    if limited:
        return limited

    data = request.get_json(silent=True) or {}
    if data.get("probability") is None or not data.get("inputs"):
        return jsonify({"ok": False, "error": "Incomplete prediction data."}), 400
    try:
        pdf = build_report(data)
    except Exception:  # reportlab failure should never 500 to the user
        logger.exception("report generation failed")
        return jsonify({"ok": False, "error": "Could not generate the report."}), 400
    return Response(
        pdf,
        mimetype="application/pdf",
        headers={"Content-Disposition": "attachment; filename=placementiq-report.pdf"},
    )


@app.errorhandler(413)
def payload_too_large(_error):
    return jsonify({"ok": False, "error": "Payload too large."}), 413


@app.errorhandler(404)
def not_found(_error):
    return render_template("errors.html", code=404, message="This page could not be found."), 404


@app.errorhandler(500)
def server_error(_error):
    return render_template("errors.html", code=500, message="Something went wrong on our end."), 500


if __name__ == "__main__":
    host = os.environ.get("HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", 5000))
    app.run(host=host, port=port, debug=DEBUG)
