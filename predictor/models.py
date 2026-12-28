from __future__ import annotations

from typing import List, Literal, Optional
from pydantic import BaseModel, Field


class GradeBandInput(BaseModel):
    label: str
    gradePoint: float
    minPercent: float
    minZScore: float
    isPass: bool


class SubjectPredictInput(BaseModel):
    subjectId: str
    code: str
    name: str
    credits: float
    isGraded: bool = True
    currentTotalPercent: Optional[float] = None
    hasAnyEstimate: bool = True
    cohortScores: List[float] = Field(default_factory=list)
    cohortSampleSize: int = 0
    isSynthetic: bool = True


class PredictRequest(BaseModel):
    branchId: str
    semesterNumber: int
    academicYear: str
    batch: str
    ruleMode: Literal["absolute", "relative", "custom"] = "absolute"
    minCohortSize: int = 20
    gradeBands: List[GradeBandInput]
    subjects: List[SubjectPredictInput]


class SubjectPredictionOutput(BaseModel):
    subjectId: str
    code: str
    name: str
    credits: float
    lowGrade: Optional[str]
    expectedGrade: Optional[str]
    highGrade: Optional[str]
    lowPoint: Optional[float]
    expectedPoint: Optional[float]
    highPoint: Optional[float]
    lowPercent: Optional[float]
    expectedPercent: Optional[float]
    highPercent: Optional[float]
    uncertaintyLabel: Literal["Low", "Moderate", "High", "Insufficient data"]
    dataSource: Literal[
        "python_predictor",
        "local_statistical_fallback",
        "fixed_assumed_cutoffs",
        "insufficient_data",
    ]
    cohortMessage: str
    isSynthetic: bool
    assumptions: List[str]


class PredictResponse(BaseModel):
    engine: str = "python_predictor"
    predictions: List[SubjectPredictionOutput]
    isSynthetic: bool = True
