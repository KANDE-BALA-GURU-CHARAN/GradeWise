"""GradeWise local FastAPI prediction microservice.

Uses Pandas, NumPy, and scikit-learn to compute honest provisional grade ranges
from aggregated, comparable cohort distributions without assuming normality or
fabricating accuracy claims for synthetic demo datasets.
"""

from __future__ import annotations

from typing import List
import numpy as np
import pandas as pd
from fastapi import FastAPI
from sklearn.linear_model import Ridge

from models import GradeBandInput, PredictRequest, PredictResponse, SubjectPredictionOutput

app = FastAPI(
    title="GradeWise Local Predictor",
    description="Provisional statistical range estimator for GradeWise (synthetic demo safe).",
    version="0.1.0",
)


def _match_band(pct: float, bands: List[GradeBandInput]) -> GradeBandInput:
    passing = sorted([b for b in bands if b.isPass], key=lambda b: b.minPercent, reverse=True)
    for b in passing:
        if pct >= b.minPercent:
            return b
    failing = [b for b in bands if not b.isPass]
    return failing[0] if failing else bands[-1]


def _match_relative_band(z_score: float, bands: List[GradeBandInput]) -> GradeBandInput:
    passing = sorted([b for b in bands if b.isPass], key=lambda b: b.minZScore, reverse=True)
    for b in passing:
        if z_score >= b.minZScore:
            return b
    failing = [b for b in bands if not b.isPass]
    return failing[0] if failing else bands[-1]


@app.get("/health")
def health():
    return {
        "ok": True,
        "service": "gradewise-predictor",
        "libraries": ["fastapi", "pandas", "numpy", "scikit-learn"],
    }


@app.post("/predict", response_model=PredictResponse)
def predict(payload: PredictRequest) -> PredictResponse:
    outputs: List[SubjectPredictionOutput] = []

    for subj in payload.subjects:
        if not subj.isGraded or subj.currentTotalPercent is None:
            outputs.append(
                SubjectPredictionOutput(
                    subjectId=subj.subjectId,
                    code=subj.code,
                    name=subj.name,
                    credits=subj.credits,
                    lowGrade=None,
                    expectedGrade=None,
                    highGrade=None,
                    lowPoint=None,
                    expectedPoint=None,
                    highPoint=None,
                    lowPercent=None,
                    expectedPercent=subj.currentTotalPercent,
                    highPercent=None,
                    uncertaintyLabel="Insufficient data",
                    dataSource="insufficient_data",
                    cohortMessage=(
                        "Enter assessment marks to compute a provisional range."
                        if subj.isGraded
                        else "Non-graded course excluded from SGPA."
                    ),
                    isSynthetic=subj.isSynthetic,
                    assumptions=["Illustrative estimate — grading rules not confirmed."],
                )
            )
            continue

        pct = float(subj.currentTotalPercent)
        has_cohort = len(subj.cohortScores) >= payload.minCohortSize

        if has_cohort:
            series = pd.Series(subj.cohortScores, dtype=float)
            mean = float(series.mean())
            std = float(series.std(ddof=0)) or 1.0
            iqr = float(series.quantile(0.75) - series.quantile(0.25))

            # Fit a regularized 1D calibration check against empirical percentile rank
            sorted_vals = np.sort(series.to_numpy())
            ranks = np.linspace(0.0, 1.0, len(sorted_vals))
            reg = Ridge(alpha=1.0).fit(sorted_vals.reshape(-1, 1), ranks)
            est_pct_rank = float(np.clip(reg.predict([[pct]])[0] * 100.0, 0.0, 100.0))

            # Spread narrows when assessments are confirmed actuals
            spread = float(np.clip((iqr * 0.28) if subj.hasAnyEstimate else (iqr * 0.14), 3.0, 11.0))
            low_pct = round(max(0.0, pct - spread), 1)
            high_pct = round(min(100.0, pct + spread), 1)

            if payload.ruleMode == "relative":
                low_b = _match_relative_band((low_pct - mean) / std, payload.gradeBands)
                exp_b = _match_relative_band((pct - mean) / std, payload.gradeBands)
                high_b = _match_relative_band((high_pct - mean) / std, payload.gradeBands)
                cohort_msg = (
                    f"Cohort n={len(series)} (mean {mean:.1f}%, std {std:.1f}%, "
                    f"z={((pct - mean) / std):.2f}, est. percentile {est_pct_rank:.0f}%)."
                )
            else:
                low_b = _match_band(low_pct, payload.gradeBands)
                exp_b = _match_band(pct, payload.gradeBands)
                high_b = _match_band(high_pct, payload.gradeBands)
                cohort_msg = (
                    f"Spread informed by cohort n={len(series)} (mean {mean:.1f}%, "
                    f"IQR {iqr:.1f}%, est. percentile {est_pct_rank:.0f}%)."
                )

            assumptions = [
                "Illustrative estimate — grading rules not confirmed.",
                "Cohort distribution is synthetic demonstration data." if subj.isSynthetic else "Uses configured comparable cohort.",
                "Does not assume a normal distribution or force grade percentages.",
            ]
            data_source = "python_predictor"
            uncertainty = "Moderate" if subj.hasAnyEstimate else "Low"
        else:
            spread = 7.0 if subj.hasAnyEstimate else 3.5
            low_pct = round(max(0.0, pct - spread), 1)
            high_pct = round(min(100.0, pct + spread), 1)
            low_b = _match_band(low_pct, payload.gradeBands)
            exp_b = _match_band(pct, payload.gradeBands)
            high_b = _match_band(high_pct, payload.gradeBands)
            cohort_msg = (
                "Not enough comparable cohort data for a relative-grade estimate. "
                f"(Found {subj.cohortSampleSize}; minimum {payload.minCohortSize} required.)"
            )
            assumptions = [
                "Illustrative estimate — grading rules not confirmed.",
                "Uses fixed assumed cutoffs because comparable cohort data is insufficient.",
            ]
            data_source = "fixed_assumed_cutoffs"
            uncertainty = "High" if subj.hasAnyEstimate else "Moderate"

        outputs.append(
            SubjectPredictionOutput(
                subjectId=subj.subjectId,
                code=subj.code,
                name=subj.name,
                credits=subj.credits,
                lowGrade=low_b.label,
                expectedGrade=exp_b.label,
                highGrade=high_b.label,
                lowPoint=low_b.gradePoint,
                expectedPoint=exp_b.gradePoint,
                highPoint=high_b.gradePoint,
                lowPercent=low_pct,
                expectedPercent=round(pct, 1),
                highPercent=high_pct,
                uncertaintyLabel=uncertainty,
                dataSource=data_source,
                cohortMessage=cohort_msg,
                isSynthetic=subj.isSynthetic,
                assumptions=assumptions,
            )
        )

    return PredictResponse(
        engine="python_predictor",
        predictions=outputs,
        isSynthetic=any(s.isSynthetic for s in payload.subjects),
    )
