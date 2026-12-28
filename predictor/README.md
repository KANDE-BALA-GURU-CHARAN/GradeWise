# GradeWise Predictor Service (Local)

Optional FastAPI microservice using Pandas, NumPy, and scikit-learn to produce provisional grade ranges from comparable aggregated cohort distributions.

## Run locally

```bash
cd predictor
python -m venv .venv
source .venv/bin/activate  # On Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```

When this service is running on `http://127.0.0.1:8000`, the Node API automatically routes `/api/semesters/:id/predict` requests to it. When it is offline, the Node API falls back transparently to its local statistical estimator and labels the source clearly in the UI.
