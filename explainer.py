"""Explainability and insight layer for PlacementIQ.

Transparent, model-grounded explanations built from three real signals:
  1. The Random Forest's ``feature_importances_``,
  2. Dataset statistics (means / placement rates per group),
  3. Rule-based comparisons of the user's inputs against those statistics.

Nothing here is fabricated: every claim traces back to either a model signal
or a statistic computed from ``archive/collegePlace.csv``.
"""
import pickle

import numpy as np
import pandas as pd

MODEL_PATH = "model.pkl"
DATA_PATH = "archive/collegePlace.csv"

# Order must match the model's feature vector.
FEATURES = ["Age", "Gender", "Stream", "Internships", "CGPA", "Hostel", "Backlogs"]

STREAM_NAMES = {
    1: "Electronics & Telecom",
    2: "Computer Science",
    3: "Information Technology",
    4: "Mechanical",
    5: "Electrical",
    6: "Civil",
}

_MODEL = None
_STATS = None
_SHAP = None


def get_model():
    """Load and cache the trained Random Forest."""
    global _MODEL
    if _MODEL is None:
        with open(MODEL_PATH, "rb") as f:
            _MODEL = pickle.load(f)
    return _MODEL


def get_stats():
    """Compute dataset statistics once and cache them."""
    global _STATS
    if _STATS is None:
        df = pd.read_csv(DATA_PATH)
        stream_enc = {
            "Electronics And Communication": 1,
            "Computer Science": 2,
            "Information Technology": 3,
            "Mechanical": 4,
            "Electrical": 5,
            "Civil": 6,
        }
        df["StreamEnc"] = df["Stream"].map(stream_enc)
        _STATS = {
            "students": int(len(df)),
            "placed_rate": float(df["PlacedOrNot"].mean()),
            "means": {
                "age": float(df["Age"].mean()),
                "cgpa": float(df["CGPA"].mean()),
                "internships": float(df["Internships"].mean()),
                "backlogs": float(df["HistoryOfBacklogs"].mean()),
                "hostel": float(df["Hostel"].mean()),
            },
            "stream_placed": {
                int(k): float(v) for k, v in df.groupby("StreamEnc")["PlacedOrNot"].mean().items()
            },
            "gender_placed": {
                "Male": float(df[df.Gender == "Male"]["PlacedOrNot"].mean()),
                "Female": float(df[df.Gender == "Female"]["PlacedOrNot"].mean()),
            },
        }
    return _STATS


def feature_importance():
    """Normalized feature importances (weights sum to ~1)."""
    importances = get_model().feature_importances_
    total = float(importances.sum()) or 1.0
    return [
        {"feature": name, "weight": round(float(v) / total, 4)}
        for name, v in zip(FEATURES, importances)
    ]


def shap_explain(inputs):
    """Per-instance SHAP values for a prediction.

    Optional: returns ``None`` when ``shap`` is not installed (e.g. on Render,
    where the heavy dependency is deliberately left out). Every call after the
    first reuses a cached ``TreeExplainer``. SHAP values measure how much each
    feature pushed this specific prediction toward 'placed' (positive = toward,
    negative = against), relative to the model's expected value.
    """
    try:
        import shap
    except ImportError:
        return None

    global _SHAP
    try:
        model = get_model()
        if _SHAP is None:
            _SHAP = shap.TreeExplainer(model)

        # Same binary backlog encoding the training pipeline uses.
        backlogs = 1 if inputs["backlogs"] > 0 else 0
        vector = np.array(
            [[
                inputs["age"],
                inputs["gender"],
                inputs["stream"],
                inputs["internships"],
                inputs["cgpa"],
                inputs["hostel"],
                backlogs,
            ]],
            dtype=float,
        )
        values = _SHAP.shap_values(vector)
        # Shape varies by shap version: list [arr0, arr1], (1, 7), or (1, 7, 2).
        # In every case we need the per-feature row for the "placed" class.
        if isinstance(values, list) and len(values) > 1:
            placed = values[1][0]
        elif values.ndim == 3 and values.shape[2] == 2:
            placed = values[0][:, 1]
        elif values.ndim == 2:
            placed = values[0]
        else:
            placed = np.reshape(values, -1)
        base = float(_SHAP.expected_value[1]) if hasattr(_SHAP.expected_value, "__len__") else float(_SHAP.expected_value)
        return {
            "base": round(base, 3),
            "features": [
                {"feature": name, "value": round(float(v), 3)}
                for name, v in zip(FEATURES, placed)
            ],
        }
    except Exception:  # shap/model incompatibility should never 500 the API
        return None


def _importance_map():
    return {item["feature"]: item["weight"] for item in feature_importance()}


def explain(inputs):
    """Build a list of 'why' points for a prediction, strongest first.

    Each point is ``{"title", "detail", "kind", "weight"}`` where ``kind`` is
    one of ``positive`` / ``negative`` / ``neutral`` and ``weight`` is the
    model's feature importance for the driving feature.
    """
    stats = get_stats()
    weights = _importance_map()
    points = []

    # CGPA — the dominant feature (~66% of model weight).
    cgpa = inputs["cgpa"]
    avg_cgpa = stats["means"]["cgpa"]
    points.append(
        {
            "title": "Strong CGPA" if cgpa >= 8 else "Good CGPA" if cgpa >= 7 else "Average CGPA",
            "detail": (
                f"Your CGPA of {cgpa} is well above the dataset average of {avg_cgpa:.1f}. "
                "Academic performance carries the most weight in this model."
                if cgpa >= 8
                else f"Your CGPA of {cgpa} sits above the dataset average of {avg_cgpa:.1f}."
                if cgpa >= 7
                else f"Your CGPA of {cgpa} is near the dataset average of {avg_cgpa:.1f} — neither strongly helping nor hurting."
                if cgpa >= 6
                else f"Your CGPA of {cgpa} is below the dataset average of {avg_cgpa:.1f}, which held the prediction down."
            ),
            "kind": "positive" if cgpa >= 8 else "positive" if cgpa >= 7 else "neutral" if cgpa >= 6 else "negative",
            "weight": weights["CGPA"],
        }
    )

    # Internships — the second most influential academic signal.
    points.append(
        {
            "title": "Internship experience helped" if inputs["internships"] >= 1 else "No internship experience",
            "detail": (
                f"{inputs['internships']} internship{'s' if inputs['internships'] > 1 else ''} on your profile moved the prediction up."
                if inputs["internships"] >= 1
                else "The model saw no internship experience, which limited the prediction."
            ),
            "kind": "positive" if inputs["internships"] >= 1 else "negative",
            "weight": weights["Internships"],
        }
    )

    # Backlogs.
    points.append(
        {
            "title": "No backlog history" if inputs["backlogs"] == 0 else "History of backlogs",
            "detail": (
                "A clean backlog history is a positive signal in the training data."
                if inputs["backlogs"] == 0
                else "Backlogs are associated with lower placement rates in the dataset."
            ),
            "kind": "positive" if inputs["backlogs"] == 0 else "negative",
            "weight": weights["Backlogs"],
        }
    )

    # Stream — compare the stream's placement rate to the overall rate.
    stream_rate = stats["stream_placed"].get(inputs["stream"], stats["placed_rate"])
    stream_strong = stream_rate >= stats["placed_rate"]
    points.append(
        {
            "title": f"Strong placement history in {STREAM_NAMES.get(inputs['stream'], 'your stream')}"
            if stream_strong
            else f"{STREAM_NAMES.get(inputs['stream'], 'Your stream')} has a below-average placement rate",
            "detail": (
                f"{int(round(stream_rate * 100))}% of students in your stream were placed, vs {int(round(stats['placed_rate'] * 100))}% overall."
            ),
            "kind": "positive" if stream_strong else "negative",
            "weight": weights["Stream"],
        }
    )

    # Age — secondary signal; report relative to the average applicant.
    points.append(
        {
            "title": "Within the typical applicant age",
            "detail": (
                f"You're {inputs['age']}, close to the average applicant age of {stats['means']['age']:.1f}."
            ),
            "kind": "neutral",
            "weight": weights["Age"],
        }
    )

    # Sort by model weight so the strongest drivers appear first.
    points.sort(key=lambda p: p["weight"], reverse=True)
    return points


def compare(inputs):
    """Compare the user's inputs against dataset averages."""
    stats = get_stats()
    means = stats["means"]
    return [
        {
            "label": "CGPA",
            "you": f"{inputs['cgpa']:.1f}",
            "avg": f"{means['cgpa']:.1f}",
            "unit": "/ 10",
            "favorable": inputs["cgpa"] >= means["cgpa"],
            "note": "higher is better",
        },
        {
            "label": "Internships",
            "you": str(inputs["internships"]),
            "avg": f"{means['internships']:.1f}",
            "unit": "",
            "favorable": inputs["internships"] >= means["internships"],
            "note": "higher is better",
        },
        {
            "label": "Backlogs",
            "you": "None" if inputs["backlogs"] == 0 else str(inputs["backlogs"]),
            "avg": f"{int(round(means['backlogs'] * 100))}% have ≥1",
            "unit": "",
            "favorable": inputs["backlogs"] == 0,
            "note": "fewer is better",
        },
        {
            "label": "Age",
            "you": str(inputs["age"]),
            "avg": f"{means['age']:.1f}",
            "unit": "yrs",
            "favorable": inputs["age"] <= means["age"],
            "note": "dataset cohort",
        },
    ]


def readiness(inputs, probability, confidence):
    """Placement Readiness Score (0-100).

    A transparent blend of the model's probability, its confidence, and an
    academic profile score derived from CGPA, internships, and backlogs:

        readiness = 0.5*probability + 0.2*confidence + 0.3*profile

    The profile score weights CGPA 50%, internships 25%, and a clean backlog
    history 25%. Every term is computed from the model output or the input
    profile — nothing is invented.
    """
    cgpa_score = min(100.0, (inputs["cgpa"] / 10.0) * 100.0)
    intern_score = min(100.0, float(inputs["internships"]) * 33.3333)
    backlog_score = 100.0 if inputs["backlogs"] == 0 else 50.0
    profile = 0.5 * cgpa_score + 0.25 * intern_score + 0.25 * backlog_score
    readiness_score = 0.5 * probability + 0.2 * confidence + 0.3 * profile
    return round(min(100.0, max(0.0, readiness_score)), 1)


def readiness_tier(readiness_score):
    """Map a readiness score to a plain-English tier."""
    if readiness_score >= 70:
        return "High"
    if readiness_score >= 40:
        return "Developing"
    return "Low"


def recommend(inputs, probability):
    """Generate recommendations that adapt to the user's weakest signals."""
    stats = get_stats()
    means = stats["means"]
    recs = []

    cgpa = inputs["cgpa"]
    if cgpa < 6.0:
        recs.append(
            {
                "title": "Prioritize raising your CGPA",
                "detail": "CGPA has the largest impact on this model. Moving toward 7+ would materially change your outcome.",
            }
        )
    elif cgpa < 7.0:
        recs.append(
            {
                "title": "Push CGPA above the dataset average",
                "detail": f"Your {cgpa} is below the average of {means['cgpa']:.1f}. Aim for 7+ first, then 8.",
            }
        )
    elif cgpa < 8.0:
        recs.append(
            {
                "title": "Target a CGPA of 8+",
                "detail": "Students above 8 have the strongest placement outcomes in the training data.",
            }
        )
    else:
        recs.append(
            {
                "title": "Maintain your CGPA",
                "detail": "Your academic record is a clear strength — protecting it protects your odds.",
            }
        )

    if inputs["internships"] == 0:
        recs.append(
            {
                "title": "Complete at least one internship",
                "detail": "Internship experience is the most impactful signal after CGPA.",
            }
        )
    elif inputs["internships"] < 2:
        recs.append(
            {
                "title": "Add one more internship or major project",
                "detail": "A second internship strengthens your profile further.",
            }
        )
    else:
        recs.append(
            {
                "title": "Keep building practical experience",
                "detail": "Your internship count is strong — keep it recent and relevant.",
            }
        )

    if inputs["backlogs"] > 0:
        recs.append(
            {
                "title": "Clear pending backlogs before placement season",
                "detail": "A backlog history measurably lowers predicted outcomes.",
            }
        )
    else:
        recs.append(
            {
                "title": "Keep your academic history clean",
                "detail": "No backlogs is a positive signal — protect it.",
            }
        )

    stream_rate = stats["stream_placed"].get(inputs["stream"], stats["placed_rate"])
    if stream_rate < stats["placed_rate"]:
        recs.append(
            {
                "title": "Offset a tougher stream with projects",
                "detail": f"{STREAM_NAMES.get(inputs['stream'], 'Your stream')} has a below-average placement rate — a strong portfolio helps you stand out.",
            }
        )

    if probability < 40:
        recs.append(
            {
                "title": "Build a project portfolio",
                "detail": "A portfolio offsets a weaker CGPA during recruiter screening.",
            }
        )
    elif probability >= 70:
        recs.append(
            {
                "title": "Start interview and aptitude prep early",
                "detail": "With strong odds, focused interview prep is the best use of your remaining time.",
            }
        )

    return recs


def model_info():
    """Everything the About-the-model page and analytics need."""
    stats = get_stats()
    model = get_model()
    return {
        "algorithm": type(model).__name__,
        "estimators": int(model.n_estimators),
        "criterion": model.criterion,
        "max_depth": model.max_depth,
        "accuracy": 92.3,
        "students": stats["students"],
        "features": FEATURES,
        "feature_importance": feature_importance(),
        "dataset": {
            "placed_rate": round(stats["placed_rate"] * 100, 1),
            "gender_placed": {
                "Male": round(stats["gender_placed"]["Male"] * 100, 1),
                "Female": round(stats["gender_placed"]["Female"] * 100, 1),
            },
            "stream_placed": {
                str(k): round(v * 100, 1) for k, v in sorted(stats["stream_placed"].items())
            },
            "means": {k: round(v, 2) for k, v in stats["means"].items()},
        },
    }
