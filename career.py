"""Career Intelligence engine — the "AI Career Intelligence" layer.

This module is deliberately SEPARATE from `explainer.py` (the Machine Learning
Prediction layer). Nothing in this file is produced by the placement prediction
model. Every question, weight, and rule below is grounded in published research
and hiring practice (see /research and README "Research References").

Layer boundary
--------------
- Machine Learning Prediction: `explainer.py` + `model.pkl`. Inputs are ONLY the
  7 features the trained Random Forest expects.
- AI Career Intelligence: this module. Inputs are self-reported career signals
  that are used for recommendations and a transparent readiness score — never
  fed into the prediction model.
"""

import io
import re
from functools import lru_cache

# --------------------------------------------------------------------------
# Research-backed question bank for the AI Career Intelligence interview.
# Each section has a "why" grounded in a cited source. Every question is tagged
# with a trait used by the (rule-based, transparent) readiness score.
# --------------------------------------------------------------------------

SECTIONS = [
    {
        "id": "academic",
        "label": "Academic Profile",
        "why": ("Academic record is the strongest and most consistent predictor of "
                "campus placement success — CGPA alone drives ~66% of the trained "
                "model's prediction. Beyond CGPA, recruiters screen for academic "
                "consistency and recognition."),
        "questions": [
            {
                "id": "academic_standing",
                "trait": "technical",
                "prompt": "Beyond your CGPA, how consistent is your academic performance?",
                "type": "choice",
                "options": [
                    {"label": "Strong — consistently in the top quartile", "value": 1.0},
                    {"label": "Good, with occasional dips", "value": 0.65},
                    {"label": "Average", "value": 0.4},
                    {"label": "Below average", "value": 0.2},
                ],
            },
            {
                "id": "core_confidence",
                "trait": "technical",
                "prompt": "How confident are you in your core engineering subjects?",
                "type": "choice",
                "options": [
                    {"label": "Very confident in fundamentals", "value": 1.0},
                    {"label": "Confident in a few subjects", "value": 0.65},
                    {"label": "Need structured revision", "value": 0.35},
                ],
            },
            {
                "id": "academic_achievements",
                "trait": "preparation",
                "prompt": "Have you earned academic recognition (scholarships, dean's list, awards)?",
                "type": "choice",
                "options": [
                    {"label": "Yes — multiple", "value": 1.0},
                    {"label": "Yes — one or two", "value": 0.6},
                    {"label": "Not yet", "value": 0.25},
                ],
            },
        ],
    },
    {
        "id": "projects",
        "label": "Projects",
        "why": ("Hiring has moved from credentials to evidence: 71% of hiring managers "
                "review a candidate's GitHub or portfolio before scheduling a technical "
                "interview, and 'two strong, well-documented projects beat twelve starter "
                "projects' (industry analyses, 2026)."),
        "questions": [
            {
                "id": "projects_count",
                "trait": "projects",
                "prompt": "How many projects have you built?",
                "type": "choice",
                "options": [
                    {"label": "4 or more", "value": 1.0},
                    {"label": "2–3", "value": 0.75},
                    {"label": "1", "value": 0.4},
                    {"label": "None yet", "value": 0.1},
                ],
            },
            {
                "id": "projects_depth",
                "trait": "projects",
                "prompt": "How deep are your best projects?",
                "type": "choice",
                "options": [
                    {"label": "Deployed with real users", "value": 1.0},
                    {"label": "Working demo + tests", "value": 0.8},
                    {"label": "Course projects only", "value": 0.5},
                    {"label": "Tutorial clones", "value": 0.3},
                ],
            },
            {
                "id": "github_usage",
                "trait": "projects",
                "prompt": "How do you use GitHub?",
                "type": "choice",
                "options": [
                    {"label": "Active: READMEs, pinned repos, regular commits", "value": 1.0},
                    {"label": "Regular commits, few READMEs", "value": 0.7},
                    {"label": "A few repos", "value": 0.45},
                    {"label": "No GitHub", "value": 0.1},
                ],
            },
        ],
    },
    {
        "id": "skills",
        "label": "Technical Profile",
        "why": ("Recruiters and ATS tools filter by skills and tools — keyword matching "
                "starts before a human reads anything. Hiring managers also treat at "
                "least one programming language at a moderate level as a baseline for "
                "technical roles."),
        "questions": [
            {
                "id": "languages",
                "trait": "skills",
                "prompt": "Which programming languages are you comfortable using?",
                "type": "multiselect",
                "options": ["Python", "Java", "C++", "C", "JavaScript", "TypeScript", "Go", "Rust", "Other"],
            },
            {
                "id": "tech_skills",
                "trait": "skills",
                "prompt": "Select skills you can use in a project without help:",
                "type": "multiselect",
                "options": [
                    "SQL", "Web APIs / REST", "Git", "Cloud (AWS/Azure/GCP)", "Docker",
                    "Linux", "Data Structures & Algorithms", "System Design",
                    "Machine Learning", "Testing", "CI/CD",
                ],
            },
            {
                "id": "coding_platforms",
                "trait": "skills",
                "prompt": "How active are you on competitive / coding practice platforms?",
                "type": "choice",
                "options": [
                    {"label": "Consistent practice (e.g., 300+ LeetCode problems)", "value": 1.0},
                    {"label": "Regular practice", "value": 0.7},
                    {"label": "Occasional", "value": 0.4},
                    {"label": "None", "value": 0.1},
                ],
            },
        ],
    },
    {
        "id": "resume",
        "label": "Resume",
        "why": ("An estimated 75% of resumes are rejected before a human sees them — "
                "filtered by ATS parsing and keyword matching. Recruiters then spend "
                "~7 seconds on an initial scan, looking for a clear title, quantified "
                "achievements, and standard section headers."),
        "questions": [
            {
                "id": "resume_ready",
                "trait": "resume",
                "prompt": "How does your resume look today?",
                "type": "choice",
                "options": [
                    {"label": "Role-tailored with quantified results", "value": 1.0},
                    {"label": "Updated with standard sections", "value": 0.75},
                    {"label": "Basic — lists duties", "value": 0.4},
                    {"label": "No resume yet", "value": 0.1},
                ],
            },
            {
                "id": "resume_quantified",
                "trait": "resume",
                "prompt": "Do your bullet points include numbers or outcomes?",
                "type": "choice",
                "options": [
                    {"label": "Most do", "value": 1.0},
                    {"label": "Some", "value": 0.6},
                    {"label": "Few or none", "value": 0.3},
                ],
            },
            {
                "id": "resume_links",
                "trait": "resume",
                "prompt": "Are GitHub and LinkedIn links on your resume?",
                "type": "choice",
                "options": [
                    {"label": "Both", "value": 1.0},
                    {"label": "One of them", "value": 0.6},
                    {"label": "Neither", "value": 0.3},
                ],
            },
        ],
    },
    {
        "id": "interview",
        "label": "Interview Preparation",
        "why": ("Behavioral (STAR) interviews reveal future performance better than "
                "theoretical questions, and communication skill is consistently ranked "
                "among the top employability factors in campus hiring research."),
        "questions": [
            {
                "id": "mock_interviews",
                "trait": "interview",
                "prompt": "How many mock interviews have you practised?",
                "type": "choice",
                "options": [
                    {"label": "5 or more", "value": 1.0},
                    {"label": "2–4", "value": 0.75},
                    {"label": "1", "value": 0.5},
                    {"label": "None", "value": 0.2},
                ],
            },
            {
                "id": "star_familiar",
                "trait": "interview",
                "prompt": "Can you structure answers with the STAR method (Situation, Task, Action, Result)?",
                "type": "choice",
                "options": [
                    {"label": "Yes, I practise it", "value": 1.0},
                    {"label": "Know it, need practice", "value": 0.6},
                    {"label": "Not familiar", "value": 0.2},
                ],
            },
            {
                "id": "communication_confidence",
                "trait": "communication",
                "prompt": "How confident are you explaining your projects in an interview?",
                "type": "choice",
                "options": [
                    {"label": "Very confident", "value": 1.0},
                    {"label": "Confident with preparation", "value": 0.7},
                    {"label": "Nervous", "value": 0.4},
                ],
            },
        ],
    },
    {
        "id": "goals",
        "label": "Career Goals",
        "why": ("Career-services research shows clear goals drive preparation effort. "
                "Choosing a target role, researching companies (their rounds, values, "
                "and criteria), and tailoring materials are the first recommended steps "
                "— before applications."),
        "questions": [
            {
                "id": "target_role",
                "trait": "preparation",
                "prompt": "Have you chosen a target role or domain?",
                "type": "choice",
                "options": [
                    {"label": "Yes — a specific role", "value": 1.0},
                    {"label": "A broad direction", "value": 0.6},
                    {"label": "Not yet", "value": 0.2},
                ],
            },
            {
                "id": "company_research",
                "trait": "preparation",
                "prompt": "How well do you know your dream companies?",
                "type": "choice",
                "options": [
                    {"label": "Deep — roles, rounds, values", "value": 1.0},
                    {"label": "Some familiarity", "value": 0.6},
                    {"label": "Little", "value": 0.3},
                ],
            },
            {
                "id": "networks",
                "trait": "preparation",
                "prompt": "How do you use professional networks (alumni, LinkedIn)?",
                "type": "choice",
                "options": [
                    {"label": "Active outreach for referrals", "value": 1.0},
                    {"label": "Follow companies and people", "value": 0.5},
                    {"label": "Rarely", "value": 0.2},
                ],
            },
        ],
    },
    {
        "id": "assessment",
        "label": "Final Assessment",
        "why": ("Beyond technical skill, hiring managers consistently cite initiative, "
                "adaptability, teamwork, and accountability as the top qualities they "
                "look for in graduate hires."),
        "questions": [
            {
                "id": "leadership",
                "trait": "technical",
                "prompt": "Have you led a team or taken ownership of an outcome?",
                "type": "choice",
                "options": [
                    {"label": "Yes — led teams or projects", "value": 1.0},
                    {"label": "Contributed actively", "value": 0.6},
                    {"label": "Rarely", "value": 0.3},
                ],
            },
            {
                "id": "adaptability",
                "trait": "preparation",
                "prompt": "How would you rate your ability to adapt to new tools and environments?",
                "type": "choice",
                "options": [
                    {"label": "Learn quickly and enjoy it", "value": 1.0},
                    {"label": "Comfortable with guidance", "value": 0.65},
                    {"label": "Need structure", "value": 0.35},
                ],
            },
            {
                "id": "teamwork",
                "trait": "communication",
                "prompt": "How do you handle teamwork and collaboration?",
                "type": "choice",
                "options": [
                    {"label": "Strong collaborator and communicator", "value": 1.0},
                    {"label": "Works well in teams", "value": 0.7},
                    {"label": "Prefers working alone", "value": 0.4},
                ],
            },
        ],
    },
]

# Trait weights for the overall Career Readiness Score. Technical skill and
# evidence of building things dominate; screening surfaces (resume, interview,
# communication) and preparation support them.
TRAIT_WEIGHTS = {
    "technical": 0.18,
    "skills": 0.18,
    "projects": 0.16,
    "resume": 0.14,
    "interview": 0.12,
    "communication": 0.12,
    "preparation": 0.10,
}

TRAIT_LABELS = {
    "technical": "Technical Experience",
    "skills": "Skills",
    "projects": "Projects",
    "resume": "Resume",
    "interview": "Interview Readiness",
    "communication": "Communication",
    "preparation": "Career Preparation",
}


@lru_cache(maxsize=1)
def sections():
    """Return the research-backed question bank (served to the interview UI)."""
    return SECTIONS


def _score_multiselect(selected, count_to_full=6):
    return min(1.0, len(selected or []) / count_to_full)


def career_readiness(answers, internships=0):
    """Compute a transparent, rule-based Career Readiness Score (0-100).

    `answers` maps question id -> selected value(s). ML-layer data (internship
    count) is folded into the "technical" trait as real-world experience — it is
    reused as a recommendation signal only, never re-entered into the model.
    """
    scores = {t: [] for t in TRAIT_WEIGHTS}
    for section in SECTIONS:
        for q in section["questions"]:
            val = answers.get(q["id"])
            if val is None:
                continue
            if q["type"] == "multiselect":
                s = _score_multiselect(val if isinstance(val, list) else [val])
            else:
                s = float(val)
            scores[q["trait"]].append(max(0.0, min(1.0, s)))

    subs = {}
    for trait in TRAIT_WEIGHTS:
        vals = scores[trait]
        if trait == "technical":
            vals = vals + [min(1.0, max(0, internships) / 3.0)]
        subs[trait] = round(100 * (sum(vals) / len(vals))) if vals else 0

    overall = sum(subs[t] * w for t, w in TRAIT_WEIGHTS.items())
    overall = round(max(0, min(100, overall)))
    tier = "High" if overall >= 75 else ("Moderate" if overall >= 50 else "Low")
    return {"score": overall, "tier": tier, "subscores": subs}


def strengths_weaknesses(subscores):
    """Map the trait sub-scores to plain-language strengths and weaknesses."""
    order = sorted(subscores.items(), key=lambda kv: -kv[1])
    strengths, weaknesses = [], []
    for trait, score in order:
        if score >= 70:
            strengths.append(_STRENGTHS[trait])
        elif score <= 50:
            weaknesses.append(_WEAKNESSES[trait])
    return {"strengths": strengths, "weaknesses": weaknesses}


_STRENGTHS = {
    "technical": "Solid technical foundation — keep reinforcing fundamentals.",
    "skills": "Good working skillset across the stack.",
    "projects": "Strong project portfolio with real evidence of building.",
    "resume": "Resume communicates your value clearly.",
    "interview": "Interview technique is a real advantage.",
    "communication": "Communicates ideas clearly and confidently.",
    "preparation": "Clear goals and strong career preparation.",
}
_WEAKNESSES = {
    "technical": "Technical fundamentals need structured revision.",
    "skills": "Skillset needs depth and more hands-on tools.",
    "projects": "Project portfolio needs more depth and polish.",
    "resume": "Resume needs stronger structure, keywords, and quantified results.",
    "interview": "Interview technique needs deliberate practice.",
    "communication": "Communication confidence needs building.",
    "preparation": "Career goals need to be sharper and more researched.",
}


# --------------------------------------------------------------------------
# Skill-gap analysis (rule-based, role -> required skills).
# --------------------------------------------------------------------------

ROLE_SKILLS = {
    "Software Engineer": [
        "Data Structures & Algorithms", "Python", "Java", "Git", "SQL",
        "Web APIs / REST", "OOP", "System Design", "Testing",
    ],
    "Frontend Developer": [
        "HTML", "CSS", "JavaScript", "TypeScript", "React", "Git",
        "Web APIs / REST", "Responsive Design", "Accessibility",
    ],
    "Backend Developer": [
        "Python", "Java", "SQL", "Web APIs / REST", "Databases", "Docker",
        "Authentication", "Caching", "System Design", "Testing",
    ],
    "AI / ML Engineer": [
        "Python", "Machine Learning", "Deep Learning", "NumPy", "Pandas",
        "scikit-learn", "TensorFlow", "Statistics", "NLP", "Model Evaluation",
    ],
    "Data Scientist": [
        "Python", "SQL", "Statistics", "Data Analysis", "Pandas", "NumPy",
        "Data Visualization", "Machine Learning", "ETL", "A/B Testing",
    ],
    "Cybersecurity": [
        "Linux", "Networking", "Cryptography", "OWASP", "Penetration Testing",
        "Security Tools", "Scripting", "Incident Response",
    ],
    "Cloud Engineer": [
        "Cloud (AWS/Azure/GCP)", "Docker", "Kubernetes", "CI/CD", "Linux",
        "Networking", "IAM", "Terraform", "Serverless", "Monitoring",
    ],
}

RESOURCES = {
    "Python": "Python.org tutorial → Automate the Boring Stuff → LeetCode Python track",
    "Java": "Oracle Java tutorials → Java Programming Masterclass (Udemy) → HackerRank Java",
    "C++": "learncpp.com → C++ Primer exercises",
    "Data Structures & Algorithms": "neetcode.io roadmap → CLRS selected chapters → daily LeetCode",
    "SQL": "SQLZoo → LeetCode SQL 50 → Mode Analytics SQL tutorial",
    "Web APIs / REST": "REST API design (MDN / Swagger docs) → build a CRUD API project",
    "Git": "Learn Git Branching (interactive) → GitHub skills repo",
    "System Design": "Grokking System Design → Alex Xu 'System Design Interview' → YouTube (ByteByteGo)",
    "Testing": "Pytest / Jest docs → write tests for your own project",
    "Docker": "Docker docs 'Get started' → deploy your app in a container",
    "Cloud (AWS/Azure/GCP)": "Cloud vendor free tier + AWS Skill Builder / Azure Learn paths",
    "Linux": "Linux Journey → OverTheWire Bandit → set up a home server",
    "Networking": "Khan Academy networking → Computerphile → Packet Tracer labs",
    "Cryptography": "Cryptohack → 'Crypto 101' → Coursera crypto course",
    "OWASP": "OWASP Top 10 + Web Security Academy labs",
    "Penetration Testing": "TryHackMe / HackTheBox beginner paths → eJPT prep",
    "Security Tools": "Kali Linux essentials → Wireshark/Nmap labs",
    "Scripting": "Bash scripting → Python for sysadmin",
    "Incident Response": "NIST IR framework → TryHackMe IR rooms",
    "Kubernetes": "Kubernetes docs tutorials → kodekloud Kubernetes basics",
    "CI/CD": "GitHub Actions docs → build a CI pipeline for a side project",
    "IAM": "AWS IAM docs → labs on least-privilege policies",
    "Terraform": "HashiCorp Learn → manage a cloud resource with code",
    "Serverless": "AWS Lambda / Cloud Functions tutorials → serverless app",
    "Monitoring": "Prometheus + Grafana docs → instrument a demo app",
    "Machine Learning": "Andrew Ng ML Specialization → Hands-On ML book → Kaggle",
    "Deep Learning": "fast.ai / PyTorch tutorials → CNN/RNN project",
    "NumPy": "NumPy quickstart → 100 NumPy exercises",
    "Pandas": "Pandas tutorials → Kaggle 'Pandas' micro-course",
    "scikit-learn": "scikit-learn docs → build a classifier end-to-end",
    "TensorFlow": "TensorFlow tutorials → MNIST → a real dataset project",
    "Statistics": "Khan Academy stats → Think Stats book",
    "NLP": "Hugging Face course → spaCy tutorials",
    "Model Evaluation": "scikit-learn model selection docs → cross-validation practice",
    "Data Analysis": "Kaggle courses → exploratory analysis on a public dataset",
    "Data Visualization": "Matplotlib/Seaborn docs → build dashboards (Plotly)",
    "ETL": "Build a pipeline: extract → transform → load with Python + SQL",
    "A/B Testing": "'Trustworthy Online Controlled Experiments' (Google) → Udacity A/B course",
    "HTML": "MDN HTML guide → build static pages",
    "CSS": "MDN CSS guide → CSS Grid/Flexbox layouts",
    "JavaScript": "JavaScript.info → build interactive widgets",
    "TypeScript": "TS handbook → migrate a JS project",
    "React": "React docs (beta) → build a small app",
    "Responsive Design": "web.dev responsive design → build mobile-first",
    "Accessibility": "web.dev a11y → WAI-ARIA basics",
    "Databases": "PostgreSQL docs → schema design project",
    "Authentication": "Auth docs (JWT/OAuth) → add auth to a project",
    "Caching": "Redis docs → cache a slow endpoint",
}


def skill_gap(skills, role):
    """Compare current skills to a target role's requirements."""
    required = ROLE_SKILLS.get(role)
    if not required:
        return {"role": role, "missing": [], "have": list(skills), "resources": {}}
    have = {s for s in (skills or [])}
    missing = [r for r in required if not any(r.lower() in s.lower() or s.lower() in r.lower() for s in have)]
    resources = {m: RESOURCES.get(m, "Official docs + structured practice") for m in missing}
    return {"role": role, "have": sorted(have), "missing": missing, "resources": resources}


# --------------------------------------------------------------------------
# 30/60/90-day roadmap built from the weakest traits.
# --------------------------------------------------------------------------

_ROADMAP = {
    "technical": {
        30: ["Revise core subject fundamentals (2 hours/day), one chapter per subject.",
             "Solve 30 problems from DSA/aptitude banks to rebuild speed."],
        60: ["Complete a mid-size practice project using the fundamentals you revised.",
             "Teach one topic to a peer — fastest way to lock it in."],
        90: ["Build depth in your best 2 subjects and connect them to your target role.",
             "Take a timed mock test covering your weakest subjects."],
    },
    "skills": {
        30: ["Pick ONE high-value skill for your target role and complete a structured course.",
             "Use it in a small daily coding session (30 min)."],
        60: ["Apply the skill in a real project end-to-end.",
             "Add coding-platform practice (2–3 problems/week) with language depth."],
        90: ["Learn a second adjacent tool and integrate it with the first.",
             "Showcase both in a polished project with tests and a README."],
    },
    "projects": {
        30: ["Finish a working MVP of your best idea — one clear feature.",
             "Write a 5-part README (what, why, how to run, stack, decisions)."],
        60: ["Add tests, error handling, and deploy it somewhere free (Vercel/Render).",
             "Push incremental commits; pin the repo and add screenshots."],
        90: ["Build a second project in a different domain to show range.",
             "Document the journey in a short portfolio post or case study."],
    },
    "resume": {
        30: ["Rewrite bullet points with action verbs + quantified outcomes.",
             "Add standard section headers and contact links (GitHub/LinkedIn)."],
        60: ["Run your resume through the Resume Analyzer and fix ATS flags.",
             "Tailor a second version for your target role using job-posting keywords."],
        90: ["Get one peer/reviewer pass, then finalize two role-tailored versions.",
             "Attach a portfolio link and verify every URL works."],
    },
    "interview": {
        30: ["Learn STAR and write one story per common behavioral theme.",
             "Complete a mock interview (use the Mock Interview tool)."],
        60: ["Do 3–4 timed mock interviews; record and review your answers.",
             "Prepare a 2-minute walkthrough of your main project."],
        90: ["Answer your weakest question type daily for two weeks.",
             "Run a full-length mock with feedback and iterate."],
    },
    "communication": {
        30: ["Record a 2-minute project explanation daily; cut filler words.",
             "Practice elevator pitch + STAR 'tell me about yourself'."],
        60: ["Join a GD / speaking club or present once to your class.",
             "Do two mock interviews focused only on clarity."],
        90: ["Explain a technical topic to a non-technical friend.",
             "Record a final full interview and compare with your first recording."],
    },
    "preparation": {
        30: ["Define one target role + 3 dream companies; list their rounds and criteria.",
             "Build a tracking sheet (applications, rounds, notes)."],
        60: ["Research each company deeply (values, projects, interview format).",
             "Reach out to 3–5 alumni for informational chats."],
        90: ["Tailor your resume and pitch per company; apply to a first batch.",
             "Turn on LinkedIn 'open to work' and post about your journey."],
    },
}


def roadmap(subscores):
    """Return a 30/60/90-day plan keyed to the weakest traits."""
    worst = sorted(subscores.items(), key=lambda kv: kv[1])[:3]
    plan = {}
    for trait, score in worst:
        plan[TRAIT_LABELS[trait]] = {
            horizon: _ROADMAP[trait][horizon] for horizon in (30, 60, 90)
        }
    return plan


# --------------------------------------------------------------------------
# Resume analyzer (server-side PDF text analysis).
# --------------------------------------------------------------------------

TECH_SKILLS = [
    "python", "java", "c++", "c#", "javascript", "typescript", "react", "angular",
    "vue", "node.js", "express", "django", "flask", "spring", "sql", "mysql",
    "postgresql", "mongodb", "redis", "docker", "kubernetes", "aws", "azure",
    "gcp", "linux", "git", "html", "css", "sass", "tailwind", "redux", "graphql",
    "rest api", "numpy", "pandas", "scikit-learn", "tensorflow", "pytorch",
    "keras", "matplotlib", "seaborn", "tableau", "power bi", "excel", "spark",
    "hadoop", "kafka", "nlp", "computer vision", "deep learning", "machine learning",
    "data analysis", "statistics", "etl", "dsa", "oop", "system design",
    "microservices", "ci/cd", "jenkins", "terraform", "serverless", "aws lambda",
    "s3", "ec2", "iam", "networking", "cryptography", "owasp", "penetration testing",
    "kali linux", "wireshark", "incident response", "bash", "powershell", "unity",
    "flutter", "kotlin", "swift", "android", "ios", "laravel", "ruby", "go",
    "rust", "php", "wordpress", "matlab", "r", "spss", "figma", "gitlab",
    "jupyter", "opencv", "pytest", "jest", "selenium", "webpack", "next.js",
    "spring boot", "hibernate", "kafka", "rabbitmq", "elasticsearch", "docker",
    "kubernetes", "prometheus", "grafana",
]
SOFT_SKILLS = [
    "communication", "leadership", "teamwork", "problem solving", "critical thinking",
    "time management", "adaptability", "public speaking", "networking", "mentoring",
    "presentation", "collaboration", "conflict resolution", "initiative", "ownership",
]
STRONG_VERBS = [
    "led", "built", "designed", "developed", "implemented", "optimized", "launched",
    "created", "engineered", "automated", "improved", "reduced", "increased",
    "delivered", "deployed", "architected", "mentored", "owned", "shipped", "scaled",
    "refactored", "integrated", "analyzed", "documented", "coordinated", "initiated",
    "streamlined", "accelerated", "transformed", "collaborated", "negotiated",
]
WEAK_VERBS = [
    "responsible for", "helped", "worked on", "assisted with", "participated in",
    "involved in", "duties include", "tasked with",
]
SECTION_HEADERS = {
    "education": ["education", "academic", "university", "college"],
    "experience": ["experience", "employment", "internship", "work history"],
    "projects": ["projects", "portfolio", "personal projects", "academic projects"],
    "skills": ["skills", "technical skills", "core competencies", "technologies"],
    "certifications": ["certification", "certificates", "courses", "credentials"],
    "achievements": ["achievements", "awards", "honors", "accomplishments"],
    "leadership": ["leadership", "positions of responsibility", "extracurricular"],
}
SECTION_LABELS = {
    "education": "Education",
    "experience": "Experience / Internships",
    "projects": "Projects",
    "skills": "Skills",
    "certifications": "Certifications",
    "achievements": "Achievements",
    "leadership": "Leadership / Extracurricular",
}
_GENERIC = ("the", "a", "an", "and", "or", "of", "in", "on", "with", "for", "to", "at", "as")


def _has_contact(text):
    return bool(re.search(r"[\w.+-]+@[\w-]+\.[\w.]{2,}", text)) and bool(
        re.search(r"(\+?\d[\d\s-]{9,})|linkedin\.com|github\.com", text, re.I)
    )


def _detect_sections(text):
    found = {}
    for sec, kws in SECTION_HEADERS.items():
        hit = next((k for k in kws if re.search(r"(?im)^[^\n]{0,40}%s[^\n]{0,40}$" % re.escape(k), text)), None)
        found[sec] = bool(hit)
    return found


def _bullets(text):
    lines = [l.strip() for l in text.splitlines() if l.strip()]
    bullets = [l for l in lines if re.match(r"^[\u2022\-*•▪]|\b\d+\.\s|^\s+[-*]", l)]
    return bullets or [l for l in lines if 30 < len(l) < 220]


def analyze_resume(pdf_bytes):
    """Parse a PDF resume and return a structured, rule-based analysis."""
    from pypdf import PdfReader
    reader = PdfReader(io.BytesIO(pdf_bytes))
    text = "\n".join(p.extract_text() or "" for p in reader.pages)
    text = re.sub(r"[ \t]+", " ", text)
    lower = text.lower()

    skills_found = sorted({s for s in TECH_SKILLS if re.search(r"\b%s\b" % re.escape(s), lower)})
    soft_found = sorted({s for s in SOFT_SKILLS if re.search(r"\b%s\b" % re.escape(s), lower)})
    sections = _detect_sections(text)

    bullets = _bullets(text)
    quantified = [b for b in bullets if re.search(r"\d+%|\d+x|₹|\$|Rs\.?|\b\d{2,}\b", b)]
    weak_bullets = [b for b in bullets if any(w in b.lower() for w in WEAK_VERBS)]
    strong_verb_hits = sorted({v for v in STRONG_VERBS if re.search(r"\b%s\b" % re.escape(v), lower)})

    # Grammar / style heuristics.
    grammar = []
    if re.search(r"\b(\w+) \1\b", lower):
        grammar.append("Repeated words detected (e.g. 'the the') — proofread for typos.")
    if "utilize" in lower:
        grammar.append("'Utilize' reads as padding — prefer 'use'.")
    if len(re.findall(r"\s{2,}", text)) > 0:
        grammar.append("Multiple consecutive spaces may break ATS parsing — use single spaces.")
    if len(bullets) > 0 and len([b for b in bullets if b.startswith("-")]) == 0 and len([b for b in bullets if b.startswith("•")]) == 0:
        pass
    passive = len(re.findall(r"\bwas responsible\b|\bwas tasked\b|\bwere asked\b", lower))
    if passive:
        grammar.append("Passive phrasing like 'was responsible' weakens impact — use active verbs.")

    # ATS score: transparent weighted heuristics.
    ats = 0.0
    checks = []
    if _has_contact(text):
        ats += 25; checks.append(("Contact info (email + phone/linkedin/github) present", True))
    else:
        checks.append(("Contact info (email + phone/linkedin/github) present", False))
    present_count = sum(1 for v in sections.values() if v)
    ats += min(20, present_count * 4)
    checks.append(("Standard section headers found (%d of 7)" % present_count, present_count >= 5))
    if len(skills_found) >= 5:
        ats += 15; checks.append(("At least 5 technical skills listed", True))
    else:
        checks.append(("At least 5 technical skills listed", False))
    if len(bullets) >= 4:
        ats += 10; checks.append(("4+ bullet points (scannable)", True))
    else:
        checks.append(("4+ bullet points (scannable)", False))
    if len(quantified) >= 2:
        ats += 15; checks.append(("Quantified outcomes (numbers) in bullets", True))
    else:
        checks.append(("Quantified outcomes (numbers) in bullets", False))
    if len(strong_verb_hits) >= 3:
        ats += 15; checks.append(("Strong action verbs used", True))
    else:
        checks.append(("Strong action verbs used", False))
    ats = min(100, ats)

    resume_score = min(
        100,
        40 * min(1.0, len(skills_found) / 8)
        + 25 * min(1.0, (present_count / 5))
        + 20 * min(1.0, len(quantified) / 3)
        + 15 * min(1.0, len(strong_verb_hits) / 4),
    )

    missing_sections = [SECTION_LABELS[s] for s, v in sections.items() if not v]

    suggestions = []
    if len(skills_found) < 8:
        suggestions.append("Add a dedicated Skills section with keywords for your target role.")
    if not quantified:
        suggestions.append("Add numbers to at least 3 bullets (e.g., 'reduced load time by 30%').")
    if len(weak_bullets):
        suggestions.append("Rewrite passive bullets: 'responsible for X' → 'Led/Delivered X with outcome Y'.")
    if len(strong_verb_hits) < 3:
        suggestions.append("Start bullets with strong action verbs (built, led, optimized, shipped).")
    if missing_sections:
        suggestions.append("Missing standard sections: " + ", ".join(missing_sections) + ".")

    keyword_suggestions = sorted(
        {s for s in TECH_SKILLS if not re.search(r"\b%s\b" % re.escape(s), lower)} - set(skills_found)
    )[:8]

    return {
        "word_count": len(text.split()),
        "skills": skills_found,
        "soft_skills": soft_found,
        "sections": sections,
        "missing_sections": missing_sections,
        "bullets": bullets[:12],
        "weak_bullets": weak_bullets[:8],
        "quantified_bullets": quantified[:6],
        "action_verbs": strong_verb_hits,
        "grammar": grammar,
        "ats_score": int(ats),
        "ats_checks": checks,
        "resume_score": int(resume_score),
        "suggestions": suggestions,
        "keyword_suggestions": keyword_suggestions,
    }


# --------------------------------------------------------------------------
# AI Mock Interview — role question banks + rule-based evaluation.
# --------------------------------------------------------------------------

MOCK_ROLES = {
    "Software Engineer": {
        "technical": [
            "Explain the difference between a Stack and a Queue. When would you use each?",
            "What happens when you type a URL in a browser and press Enter?",
        ],
        "behavioral": [
            "Tell me about a time you had to fix a bug under pressure. How did you approach it?",
            "Describe a project you're proud of and your specific contribution.",
        ],
    },
    "Frontend": {
        "technical": [
            "Explain the CSS box model and how `position: absolute` works.",
            "How would you make a web page accessible to screen readers?",
        ],
        "behavioral": [
            "Tell me about a UI challenge you solved. Walk me through your process.",
            "How do you handle conflicting feedback from a designer and a backend team?",
        ],
    },
    "Backend": {
        "technical": [
            "Design a rate limiter for a public API. What are the key decisions?",
            "How do transactions work in a relational database? Why do they matter?",
        ],
        "behavioral": [
            "Tell me about a system you built and how you handled scale or failure.",
            "Describe a time you had to learn a new technology quickly.",
        ],
    },
    "AI / ML": {
        "technical": [
            "Explain bias–variance tradeoff in simple terms.",
            "How would you evaluate a classification model beyond accuracy?",
        ],
        "behavioral": [
            "Walk me through an ML project end-to-end, from problem to deployment.",
            "Tell me about a time your model failed and what you did next.",
        ],
    },
    "Data Science": {
        "technical": [
            "You have messy sales data. How do you clean, explore, and summarize it?",
            "Explain p-values and confidence intervals without jargon.",
        ],
        "behavioral": [
            "Tell me about a time data led you to a surprising conclusion.",
            "How do you communicate technical findings to a non-technical stakeholder?",
        ],
    },
    "Cybersecurity": {
        "technical": [
            "Describe the OWASP Top 10 threats you'd check first in a web app.",
            "What would you do if you detected a suspected breach on a server?",
        ],
        "behavioral": [
            "Tell me about a security issue you found and how you communicated it.",
            "How do you stay current with new vulnerabilities?",
        ],
    },
    "Cloud": {
        "technical": [
            "Compare EC2, Lambda, and ECS. When would you choose each?",
            "How do you design for high availability across regions?",
        ],
        "behavioral": [
            "Tell me about a time you automated or optimized a deployment.",
            "Describe an incident you diagnosed in a cloud environment.",
        ],
    },
}

_ROLE_KEYWORDS = {
    "Software Engineer": ["stack", "queue", "url", "http", "cache", "memory", "api", "time complexity"],
    "Frontend": ["css", "box model", "dom", "react", "accessibility", "aria", "responsive", "browser"],
    "Backend": ["rate limit", "database", "transaction", "api", "cache", "sql", "queue", "server"],
    "AI / ML": ["bias", "variance", "overfit", "underfit", "precision", "recall", "model", "dataset"],
    "Data Science": ["clean", "explore", "correlation", "p-value", "sample", "outlier", "visualize"],
    "Cybersecurity": ["owasp", "injection", "xss", "encryption", "patch", "incident", "firewall"],
    "Cloud": ["ec2", "lambda", "ecs", "availability", "region", "s3", "auto-scaling", "load"],
}
_STAR_HINTS = ["situation", "task", "action", "result", "because", "then", "so i", "outcome", "impact", "learned"]
_FILLERS = ["um", "uh", "like", "you know", "basically", "i guess"]


def mock_questions(role):
    bank = MOCK_ROLES.get(role)
    if not bank:
        return []
    out = []
    for i, q in enumerate(bank["technical"][:2]):
        out.append({"id": f"t{i+1}", "type": "technical", "question": q})
    for i, q in enumerate(bank["behavioral"][:2]):
        out.append({"id": f"b{i+1}", "type": "behavioral", "question": q})
    return out


def evaluate_mock(role, answers):
    """Rule-based evaluation of typed mock-interview answers.

    This is transparent heuristics (answer structure, STAR cues, technical
    keywords, length). When the user brings their own API key, the client also
    asks the LLM for richer feedback — that output is clearly marked as AI
    Career Intelligence, never as model output.
    """
    results = []
    subs = {"confidence": [], "communication": [], "project": [], "behavioral": []}
    for item in answers:
        q, a = item.get("question", ""), (item.get("answer") or "").strip()
        low = a.lower()
        words = len(a.split())
        technical = "technical" in item.get("type", "")
        kw_hits = sum(1 for k in _ROLE_KEYWORDS.get(role, []) if k in low)
        star = sum(1 for h in _STAR_HINTS if h in low)
        fillers = sum(1 for f in _FILLERS if re.search(r"\b%s\b" % f, low))

        clarity = min(100, words * 4 + star * 8 - fillers * 5)
        structure = min(100, 40 + star * 12)
        depth = min(100, 30 + kw_hits * 12 + min(40, words))
        confidence = max(0, min(100, clarity - 10))

        if technical:
            subs["project"].append(depth)
            subs["confidence"].append(confidence)
        else:
            subs["behavioral"].append(structure)
            subs["communication"].append(confidence)

        feedback = []
        if words < 25:
            feedback.append("Answer is quite short — expand with a concrete example and outcome.")
        elif words > 160:
            feedback.append("Good detail — tighten it so the interviewer can follow easily.")
        if technical and kw_hits < 2:
            feedback.append("Use role-specific terminology to show real understanding.")
        if not technical and star < 2:
            feedback.append("Structure with STAR (Situation, Task, Action, Result).")
        if fillers:
            feedback.append("You used filler words (%d) — slow down and pause instead." % fillers)
        if not feedback:
            feedback.append("Solid answer — keep this level of structure and specifics.")
        results.append({"question": q, "words": words, "technical_hits": kw_hits,
                        "star_cues": star, "clarity": int(clarity), "depth": int(depth),
                        "feedback": feedback[:2]})

    def avg(vals):
        return round(sum(vals) / len(vals)) if vals else 0

    sub = {
        "technical_explanation": avg(subs["project"]),
        "behavioral_readiness": avg(subs["behavioral"]),
        "communication": avg(subs["communication"]),
        "confidence": avg(subs["confidence"]),
    }
    overall = round(0.4 * sub["technical_explanation"] + 0.3 * sub["behavioral_readiness"]
                    + 0.2 * sub["communication"] + 0.1 * sub["confidence"])
    return {"role": role, "score": overall, "subscores": sub, "per_question": results}


# --------------------------------------------------------------------------
# Company targeting — preparation guidance only. Deliberately NO probability.
# --------------------------------------------------------------------------

def company_guidance(dream_company, target_role, preferred_location):
    """Return research-backed preparation guidance for a target company.

    We never claim a probability of getting into a specific company. The output
    is preparation guidance only, which is the honest, defensible framing.
    """
    tips = [
        f"Research {dream_company or 'your target company'} deeply: open roles, interview rounds, values, and recent tech posts.",
        "Tailor your resume to the role with keywords from the actual job description.",
        f"Map your projects and internship stories to the responsibilities of a {target_role or 'target'}.",
        "Practice a mock interview with the company's expected round format (coding, behavioral, system design).",
        "Find alumni or employees for informational chats and referrals — referrals materially raise response rates.",
        "Keep an application tracker: company, round, date, notes, next action.",
    ]
    if preferred_location:
        tips.append(f"Research the {preferred_location} market: competing companies, hiring season, and relocation logistics.")
    return tips


# Companies commonly known to hire for each role, with their official careers
# pages. Advisory only — we never claim a probability of getting into any of
# them; always check current openings and eligibility.
_COMPANIES_BY_ROLE = {
    "Software Engineer": [
        ("Google", "https://careers.google.com", "Strong DSA + system design rounds; campus + experienced hiring."),
        ("Microsoft", "https://careers.microsoft.com", "Coding + behavioral; values engineering fundamentals."),
        ("Amazon", "https://amazon.jobs", "SDE roles with leadership-principle behavioral rounds."),
        ("Flipkart", "https://www.flipkartcareers.com", "Indian product major; heavy DSA focus."),
        ("TCS", "https://careers.tcs.com", "Broad campus hiring across colleges; a strong first job."),
    ],
    "Frontend": [
        ("Google", "https://careers.google.com", "Frontend SWE with JS/TS and UX sensitivity."),
        ("Meta", "https://www.metacareers.com", "Frontend-heavy teams; JS, a11y, performance."),
        ("Atlassian", "https://www.atlassian.com/company/careers", "Product teams; React and design-systems focus."),
        ("Zoho", "https://www.zoho.com/careers/", "Product company; strong JS/React culture."),
        ("Razorpay", "https://razorpay.com/jobs/", "Fintech product teams; fast-moving frontend."),
    ],
    "Backend": [
        ("Amazon", "https://amazon.jobs", "Distributed systems + AWS scale."),
        ("Flipkart", "https://www.flipkartcareers.com", "High-scale Java/Kotlin backend."),
        ("Swiggy", "https://careers.swiggy.com", "Large-scale consumer backend."),
        ("Zomato", "https://www.zomato.com/careers", "Scalable services + APIs."),
        ("Oracle", "https://careers.oracle.com", "Enterprise platforms; Java-heavy."),
    ],
    "AI / ML": [
        ("Google", "https://careers.google.com", "ML engineering; applied research + systems."),
        ("Microsoft", "https://careers.microsoft.com", "Azure AI and Copilot teams."),
        ("NVIDIA", "https://www.nvidia.com/en-us/about-nvidia/careers/", "Deep learning + CUDA; very competitive."),
        ("IBM", "https://www.ibm.com/careers", "Enterprise AI and watsonx."),
        ("Adobe", "https://careers.adobe.com", "Applied ML across creative products."),
    ],
    "Data Science": [
        ("Amazon", "https://amazon.jobs", "Business-oriented data science at scale."),
        ("Goldman Sachs", "https://www.goldmansachs.com/careers", "Quant/analytics teams."),
        ("Fractal", "https://www.fractal.ai/careers", "Analytics consulting; strong India presence."),
        ("Tiger Analytics", "https://www.tigeranalytics.com/careers/", "Data science + analytics engagements."),
        ("Tredence", "https://www.tredence.com/careers", "Applied analytics for enterprises."),
    ],
    "Cybersecurity": [
        ("Cisco", "https://jobs.cisco.com", "Network + security products."),
        ("Palo Alto Networks", "https://www.paloaltonetworks.com/company/careers", "SecOps, XDR, cloud security."),
        ("CrowdStrike", "https://www.crowdstrike.com/careers/", "Endpoint security; highly technical."),
        ("IBM", "https://www.ibm.com/careers", "X-Force security services."),
        ("Deloitte", "https://www2.deloitte.com/in/en/careers.html", "Security consulting + GRC."),
    ],
    "Cloud": [
        ("Amazon Web Services", "https://www.amazon.jobs/en/teams/aws", "AWS solutions + engineering."),
        ("Microsoft", "https://careers.microsoft.com", "Azure cloud roles."),
        ("Google Cloud", "https://careers.google.com", "GCP + SRE paths."),
        ("Salesforce", "https://www.salesforce.com/company/careers/", "Cloud CRM platform."),
        ("Oracle", "https://careers.oracle.com", "OCI cloud infrastructure."),
    ],
}


_ROLE_ALIASES = {
    "software engineer": "Software Engineer",
    "swe": "Software Engineer",
    "frontend developer": "Frontend",
    "front end developer": "Frontend",
    "frontend": "Frontend",
    "backend developer": "Backend",
    "back end developer": "Backend",
    "backend": "Backend",
    "ai / ml engineer": "AI / ML",
    "ai/ml engineer": "AI / ML",
    "machine learning engineer": "AI / ML",
    "ml engineer": "AI / ML",
    "ai engineer": "AI / ML",
    "data scientist": "Data Science",
    "data science": "Data Science",
    "analyst": "Data Science",
    "cybersecurity": "Cybersecurity",
    "cyber security": "Cybersecurity",
    "security engineer": "Cybersecurity",
    "cloud engineer": "Cloud",
    "cloud": "Cloud",
    "devops": "Cloud",
    "devops engineer": "Cloud",
}


def company_suggestions(target_role, preferred_location):
    """Advisory list of companies commonly hiring for a role (with careers
    links). Never a probability claim — always verify current openings."""
    role = (target_role or "").strip()
    key = _ROLE_ALIASES.get(role.lower())
    if key is None:
        key = next(
            (k for k in _COMPANIES_BY_ROLE if k.lower() in role.lower()),
            "Software Engineer",
        )
    companies = _COMPANIES_BY_ROLE[key]
    return {
        "role": role or "Software Engineer",
        "location": (preferred_location or "").strip() or None,
        "companies": [{"name": n, "url": u, "note": t} for n, u, t in companies],
        "note": "Advisory only — these are companies commonly hiring for this role. Never a probability claim; always check current openings and eligibility.",
    }


def readiness_payload(answers, internships=0, role=None, skills=None,
                      dream_company=None, target_role=None, preferred_location=None):
    """Bundle everything the AI Career Intelligence panel needs."""
    score = career_readiness(answers, internships)
    sw = strengths_weaknesses(score["subscores"])
    plan = roadmap(score["subscores"])
    gap = skill_gap(skills, role) if role else None
    company = company_guidance(dream_company, target_role, preferred_location)
    suggestions = company_suggestions(target_role, preferred_location)
    return {
        "readiness": score,
        "strengths_weaknesses": sw,
        "roadmap": plan,
        "skill_gap": gap,
        "company_guidance": company,
        "company_suggestions": suggestions,
        "trait_labels": TRAIT_LABELS,
    }
