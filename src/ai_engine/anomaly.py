"""視窗特徵的傳統與神經網路異常偵測器。 / Classical and neural detectors for window features."""

from __future__ import annotations

from typing import Literal

import numpy as np
from numpy.typing import ArrayLike
from sklearn.ensemble import IsolationForest
from sklearn.metrics import average_precision_score, roc_auc_score
from sklearn.neighbors import LocalOutlierFactor
from sklearn.preprocessing import StandardScaler
from sklearn.svm import OneClassSVM

ClassicalModel = Literal["isolation_forest", "one_class_svm", "lof"]
CLASSICAL_MODELS: tuple[ClassicalModel, ...] = ("isolation_forest", "one_class_svm", "lof")


def binary_classification_metrics(labels: ArrayLike, predictions: ArrayLike) -> dict[str, int | float]:
    """計算逐窗二元指標，空分母以 0 表示並保留 confusion counts。

    Calculate per-window binary metrics; zero-denominator ratios are 0 and counts remain explicit.
    """
    truth = np.asarray(labels)
    predicted = np.asarray(predictions)
    if truth.ndim != 1 or predicted.ndim != 1 or truth.shape != predicted.shape or truth.size == 0:
        raise ValueError("labels and predictions must be non-empty 1-D arrays of equal length")
    if not np.isin(truth, (False, True, 0, 1)).all() or not np.isin(predicted, (False, True, 0, 1)).all():
        raise ValueError("labels and predictions must contain only binary values")
    truth = truth.astype(bool)
    predicted = predicted.astype(bool)
    true_positive = int(np.count_nonzero(truth & predicted))
    false_positive = int(np.count_nonzero(~truth & predicted))
    false_negative = int(np.count_nonzero(truth & ~predicted))
    true_negative = int(np.count_nonzero(~truth & ~predicted))
    precision = true_positive / (true_positive + false_positive) if true_positive + false_positive else 0.0
    recall = true_positive / (true_positive + false_negative) if true_positive + false_negative else 0.0
    f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
    specificity = true_negative / (true_negative + false_positive) if true_negative + false_positive else 0.0
    return {
        "true_positive": true_positive,
        "false_positive": false_positive,
        "false_negative": false_negative,
        "true_negative": true_negative,
        "precision": precision,
        "recall": recall,
        "f1": f1,
        "specificity": specificity,
    }


def ranking_metrics(labels: ArrayLike, scores: ArrayLike) -> dict[str, float | None]:
    """計算與門檻無關的 PR-AUC 與 ROC-AUC；單一類別時回傳 None。

    Compute threshold-free PR-AUC and ROC-AUC; return None for single-class labels.
    """
    truth = np.asarray(labels)
    values = np.asarray(scores, dtype=np.float64)
    if truth.ndim != 1 or values.ndim != 1 or truth.shape != values.shape or truth.size == 0:
        raise ValueError("labels and scores must be non-empty 1-D arrays of equal length")
    if not np.isin(truth, (False, True, 0, 1)).all():
        raise ValueError("labels must contain only binary values")
    if not np.isfinite(values).all():
        raise ValueError("scores must contain only finite values")
    binary = truth.astype(int)
    if np.unique(binary).size < 2:
        return {"pr_auc": None, "roc_auc": None}
    return {
        "pr_auc": float(average_precision_score(binary, values)),
        "roc_auc": float(roc_auc_score(binary, values)),
    }


def classical_anomaly_scores(train: ArrayLike, values: ArrayLike, model: ClassicalModel = "isolation_forest", contamination: float = 0.05) -> np.ndarray:
    """以假設正常的基線訓練，回傳分數愈高代表愈異常。

    Fit a presumed-normal baseline; larger scores indicate more anomalous rows.
    """
    baseline = np.asarray(train, dtype=np.float64)
    query = np.asarray(values, dtype=np.float64)
    if baseline.ndim != 2 or query.ndim != 2 or baseline.shape[1] != query.shape[1]:
        raise ValueError("train and values must be 2-D with matching feature counts")
    if baseline.shape[0] < 5 or query.shape[0] == 0:
        raise ValueError("need at least 5 baseline rows and 1 query row")
    scaler = StandardScaler().fit(baseline)
    baseline_z, query_z = scaler.transform(baseline), scaler.transform(query)
    if model == "isolation_forest":
        detector = IsolationForest(contamination=contamination, random_state=42, n_jobs=1)
        detector.fit(baseline_z)
        return -detector.score_samples(query_z)
    if model == "one_class_svm":
        detector = OneClassSVM(nu=contamination, kernel="rbf", gamma="scale").fit(baseline_z)
        return -detector.score_samples(query_z)
    if model == "lof":
        detector = LocalOutlierFactor(n_neighbors=min(20, baseline.shape[0] - 1), novelty=True, contamination=contamination, n_jobs=1).fit(baseline_z)
        return -detector.score_samples(query_z)
    raise ValueError(f"unknown classical model: {model}")


def train_autoencoder_scores(train: ArrayLike, values: ArrayLike, epochs: int = 30, seed: int = 7) -> np.ndarray:
    """以正常特徵訓練小型 PyTorch 全連接自編碼器並回傳重建誤差。

    Train a small PyTorch dense autoencoder on normal features and return errors.
    """
    try:
        import torch
        from torch import nn
    except ImportError as exc:  # pragma: no cover - depends on optional package
        raise RuntimeError("install the 'deep-learning' extra to use the autoencoder") from exc
    baseline = np.asarray(train, dtype=np.float32)
    query = np.asarray(values, dtype=np.float32)
    if baseline.ndim != 2 or query.ndim != 2 or baseline.shape[1] != query.shape[1] or baseline.shape[0] < 5:
        raise ValueError("train and values must be 2-D, share feature count, and train must have >=5 rows")
    scaler = StandardScaler().fit(baseline)
    baseline_z, query_z = scaler.transform(baseline), scaler.transform(query)
    torch.manual_seed(seed)
    device = torch.device("cpu")
    x = torch.as_tensor(baseline_z, dtype=torch.float32, device=device)
    width = baseline.shape[1]
    model = nn.Sequential(nn.Linear(width, max(4, width * 2)), nn.ReLU(), nn.Linear(max(4, width * 2), max(2, width)), nn.ReLU(), nn.Linear(max(2, width), max(4, width * 2)), nn.ReLU(), nn.Linear(max(4, width * 2), width)).to(device)
    optimizer = torch.optim.Adam(model.parameters(), lr=1e-3)
    for _ in range(epochs):
        optimizer.zero_grad()
        loss = nn.functional.mse_loss(model(x), x)
        loss.backward()
        optimizer.step()
    with torch.no_grad():
        q = torch.as_tensor(query_z, dtype=torch.float32, device=device)
        return torch.mean((model(q) - q) ** 2, dim=1).cpu().numpy()


def model_catalog() -> dict[str, tuple[str, ...]]:
    """列出已實作基線與後續常見架構。 / List implemented baselines and future architectures."""
    return {
        "classical_implemented": ("isolation_forest", "one_class_svm", "lof"),
        "deep_implemented": ("dense_autoencoder",),
        "deep_architectures_next": ("variational_autoencoder", "convolutional_autoencoder", "lstm_autoencoder", "deep_svdd", "usad"),
    }
