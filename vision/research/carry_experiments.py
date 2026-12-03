"""Golfer-held-out carry-distance experiments on CaddieSet's real launch-monitor labels.

Every model is evaluated with leave-one-golfer-out cross-validation. All preprocessing lives
inside the estimator pipeline, so imputation and scaling are fit on training golfers only.
Hyperparameters are fixed in advance rather than tuned on held-out golfers.
"""

import argparse
import hashlib
import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.base import BaseEstimator, RegressorMixin
from sklearn.dummy import DummyRegressor
from sklearn.ensemble import RandomForestRegressor
from sklearn.impute import SimpleImputer
from sklearn.inspection import permutation_importance
from sklearn.linear_model import LinearRegression
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.model_selection import KFold, LeaveOneGroupOut
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from xgboost import XGBRegressor

from . import caddieset
from .common import CADDIESET_CSV, EXPERIMENTS, RESEARCH_MODELS, SEED
from .reporting import INK_SUBTLE, SERIES, figure, finish, write_json, write_table

VIEWS = ["FACEON", "DTL"]
FEATURE_SETS = [
    ("All Pose + Club", "all", True),
    ("Upper Body + Club", "upper", True),
    ("Lower Body + Club", "lower", True),
    ("MediaPipe-Reproducible Angles + Club", "reproducible", True),
    ("Club Only", None, True),
    ("All Pose (No Club)", "all", False),
    ("Upper Body (No Club)", "upper", False),
    ("Lower Body (No Club)", "lower", False),
    ("MediaPipe-Reproducible Angles (No Club)", "reproducible", False),
]


class ClubMeanRegressor(BaseEstimator, RegressorMixin):
    """Predict the training mean carry of the shot's club, a stronger baseline than one global mean."""

    def fit(self, matrix, target):
        clubs = club_labels(matrix)
        target = np.asarray(target, dtype=float)
        self.global_mean_ = float(np.mean(target))
        self.means_ = {club: float(np.mean(target[clubs == club])) for club in np.unique(clubs)}
        return self

    def predict(self, matrix):
        return np.array([self.means_.get(club, self.global_mean_) for club in club_labels(matrix)])


def club_labels(matrix):
    columns = [column for column in matrix.columns if column.startswith("club_")]
    if not columns:
        raise ValueError("The club-mean baseline requires club indicator columns.")
    return matrix[columns].idxmax(axis=1).to_numpy()


def model_factories():
    return {
        "Mean Baseline": lambda: DummyRegressor(strategy="mean"),
        "Club Mean Baseline": ClubMeanRegressor,
        "Linear Regression": lambda: make_pipeline(
            SimpleImputer(strategy="median", add_indicator=True), StandardScaler(), LinearRegression()
        ),
        "Random Forest": lambda: make_pipeline(
            SimpleImputer(strategy="median", add_indicator=True),
            RandomForestRegressor(n_estimators=500, min_samples_leaf=3, random_state=SEED, n_jobs=-1),
        ),
        # XGBoost routes missing values natively, so it receives no imputer.
        "XGBoost": lambda: XGBRegressor(
            n_estimators=400,
            max_depth=4,
            learning_rate=0.05,
            subsample=0.8,
            colsample_bytree=0.8,
            min_child_weight=3,
            random_state=SEED,
            n_jobs=4,
        ),
    }


def scores(actual, predicted):
    return {
        "MAE (Carry Units)": float(mean_absolute_error(actual, predicted)),
        "RMSE (Carry Units)": float(np.sqrt(mean_squared_error(actual, predicted))),
        "R2": float(r2_score(actual, predicted)),
    }


def cross_validate(factory, matrix, target, groups, splitter):
    predictions = np.full(len(target), np.nan)
    folds = []
    for train_index, test_index in splitter.split(matrix, target, groups):
        model = factory()
        model.fit(matrix.iloc[train_index], target[train_index])
        predictions[test_index] = model.predict(matrix.iloc[test_index])
        folds.append(float(mean_absolute_error(target[test_index], predictions[test_index])))
    return predictions, folds


def evaluate(name, factory, matrix, target, groups, splitter=None):
    if splitter is None:
        splitter = LeaveOneGroupOut()
    predictions, folds = cross_validate(factory, matrix, target, groups, splitter)
    row = {"Model": name, **scores(target, predictions)}
    row["Fold MAE Mean (Carry Units)"] = float(np.mean(folds))
    row["Fold MAE SD (Carry Units)"] = float(np.std(folds))
    return row, predictions


def permutation_importances(factory, matrix, target, groups):
    """Average held-out-golfer permutation importance, weighted by fold size, in carry units of MAE."""
    total = pd.Series(0.0, index=matrix.columns)
    for train_index, test_index in LeaveOneGroupOut().split(matrix, target, groups):
        model = factory()
        model.fit(matrix.iloc[train_index], target[train_index])
        result = permutation_importance(
            model,
            matrix.iloc[test_index],
            target[test_index],
            scoring="neg_mean_absolute_error",
            n_repeats=5,
            random_state=SEED,
            n_jobs=1,
        )
        total += pd.Series(result.importances_mean, index=matrix.columns) * len(test_index)
    return (total / len(target)).sort_values(ascending=False)


def run_view(frame, view, output):
    data = caddieset.view_frame(frame, view)
    target = data["Carry"].to_numpy(dtype=float)
    groups = caddieset.golfer_groups(data)
    columns = caddieset.feature_columns(frame, view)
    factories = model_factories()
    comparison, ablation = [], []
    oof = {}

    full = caddieset.design_matrix(data, columns, include_club=True)
    for name, factory in factories.items():
        row, predictions = evaluate(name, factory, full, target, groups)
        comparison.append({"View": view, "Features": "All Pose + Club", **row})
        oof[name] = predictions

    for label, group, include_club in FEATURE_SETS:
        selected = []
        if group:
            selected = caddieset.select(columns, group)
        matrix = caddieset.design_matrix(data, selected, include_club)
        for name in ["Linear Regression", "Random Forest", "XGBoost"]:
            row, _ = evaluate(name, factories[name], matrix, target, groups)
            ablation.append({"View": view, "Feature Set": label, "Features Used": matrix.shape[1], **row})

    # Shot-level random folds put the same golfer in train and test; this quantifies that optimism.
    leaky, _ = evaluate(
        "XGBoost", factories["XGBoost"], full, target, groups, KFold(5, shuffle=True, random_state=SEED)
    )
    leakage = {"View": view, "Split": "Random Shot-Level 5-Fold (Leaky)", **leaky}

    learned = ["Linear Regression", "Random Forest", "XGBoost"]
    best = min(
        learned, key=lambda name: next(r["MAE (Carry Units)"] for r in comparison if r["Model"] == name)
    )
    per_golfer = []
    for golfer in np.unique(groups):
        mask = groups == golfer
        per_golfer.append(
            {
                "View": view,
                "Golfer": int(golfer),
                "Shots": int(mask.sum()),
                "Clubs": ", ".join(sorted(data.loc[mask, "ClubType"].unique())),
                "Measured Mean (Carry Units)": float(target[mask].mean()),
                "Best Model": best,
                "Best Model MAE (Carry Units)": float(np.mean(np.abs(target[mask] - oof[best][mask]))),
                "Club Mean Baseline MAE (Carry Units)": float(
                    np.mean(np.abs(target[mask] - oof["Club Mean Baseline"][mask]))
                ),
            }
        )
    return {
        "data": data,
        "columns": columns,
        "comparison": comparison,
        "ablation": ablation,
        "leakage": leakage,
        "oof": oof,
        "best": best,
        "perGolfer": per_golfer,
        "full": full,
        "target": target,
        "groups": groups,
    }


def plot_predictions(result, view, output):
    data, target, predicted, best = (
        result["data"],
        result["target"],
        result["oof"][result["best"]],
        result["best"],
    )
    driver = data["ClubType"].isin(["W1", "W3"]).to_numpy()
    fig, axis = figure()
    for index, (mask, label) in enumerate([(driver, "Woods (W1, W3)"), (~driver, "Irons (I4 to I9)")]):
        axis.scatter(
            target[mask], predicted[mask], s=14, alpha=0.7, color=SERIES[index], label=label, linewidths=0
        )
    low, high = float(min(target.min(), predicted.min())) - 5, float(max(target.max(), predicted.max())) + 5
    axis.plot(
        [low, high], [low, high], color=INK_SUBTLE, linewidth=1, linestyle="--", label="Perfect Prediction"
    )
    axis.set_xlim(low, high)
    axis.set_ylim(low, high)
    axis.legend(frameon=False, fontsize=8)
    finish(
        fig,
        axis,
        f"Predicted Vs Measured Carry ({view}, {best}, Leave-One-Golfer-Out)",
        "Measured Carry (Dataset Units, Launch Monitor)",
        "Predicted Carry (Carry Units)",
        output / f"predicted_vs_measured_{view.lower()}.png",
    )

    residuals = target - predicted
    fig, axis = figure()
    for index, (mask, label) in enumerate([(driver, "Woods (W1, W3)"), (~driver, "Irons (I4 to I9)")]):
        axis.scatter(
            predicted[mask], residuals[mask], s=14, alpha=0.7, color=SERIES[index], label=label, linewidths=0
        )
    axis.axhline(0, color=INK_SUBTLE, linewidth=1, linestyle="--")
    axis.legend(frameon=False, fontsize=8)
    finish(
        fig,
        axis,
        f"Prediction Residuals ({view}, {best}, Leave-One-Golfer-Out)",
        "Predicted Carry (Carry Units)",
        "Measured Minus Predicted (Carry Units)",
        output / f"residuals_{view.lower()}.png",
    )


def plot_importance(importance, view, output, top=20):
    shown = importance.head(top)[::-1]
    fig, axis = figure(7.2, 6.0)
    axis.barh(shown.index, shown.to_numpy(), color=SERIES[0], height=0.7)
    axis.grid(True, axis="x")
    axis.grid(False, axis="y")
    finish(
        fig,
        axis,
        f"Held-Out-Golfer Permutation Importance ({view}, XGBoost)",
        "Increase In MAE When Shuffled (Carry Units)",
        "",
        output / f"feature_importance_{view.lower()}.png",
    )


def save_model(result, view, feature_group, output_root, dataset_sha):
    """Fit on all golfers and save with its schema. Never approved, never product-loadable."""
    data, target, groups = result["data"], result["target"], result["groups"]
    columns = caddieset.select(result["columns"], feature_group)
    matrix = caddieset.design_matrix(data, columns, include_club=True)
    factories = model_factories()
    candidates = {}
    for name in ["Linear Regression", "Random Forest", "XGBoost"]:
        row, _ = evaluate(name, factories[name], matrix, target, groups)
        candidates[name] = row
    chosen = min(candidates, key=lambda name: candidates[name]["MAE (Carry Units)"])
    model = factories[chosen]()
    model.fit(matrix, target)
    directory = output_root / f"caddieset-carry-{view.lower()}-{feature_group}"
    directory.mkdir(parents=True, exist_ok=True)
    joblib.dump(model, directory / "model.joblib")
    checksum = hashlib.sha256((directory / "model.joblib").read_bytes()).hexdigest()
    manifest = {
        "kind": "research-only",
        "approvedForInference": False,
        "productCompatible": False,
        "compatibility": (
            "CaddieSet features were computed from HRNet COCO-17 joints with unpublished equations. "
            "MediaPipe reproductions are not demonstrated to match, so this model must not be used "
            "for product carry estimates."
        ),
        "dataset": "CaddieSet (damilab/CaddieSet, MIT repository license)",
        "datasetSha256": dataset_sha,
        "view": view,
        "featureGroup": feature_group,
        "estimator": chosen,
        "features": list(matrix.columns),
        "featureRanges": {
            column: [float(np.nanmin(matrix[column])), float(np.nanmax(matrix[column]))]
            for column in matrix.columns
            if not column.startswith("club_") and matrix[column].notna().any()
        },
        "clubs": sorted(data["ClubType"].unique().tolist()),
        "target": "Carry (dataset units; undocumented, yards or meters)",
        "selection": "Lowest leave-one-golfer-out MAE among Linear Regression, Random Forest, XGBoost",
        "crossValidation": candidates,
        "seed": SEED,
        "modelSha256": checksum,
        "trainingShots": len(target),
        "trainingGolfers": int(len(np.unique(groups))),
    }
    write_json(manifest, directory / "manifest.json")
    return directory, manifest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", default=str(EXPERIMENTS / "carry"))
    parser.add_argument("--models", default=str(RESEARCH_MODELS))
    args = parser.parse_args()
    output, models = Path(args.output), Path(args.models)
    np.random.seed(SEED)
    dataset_sha = hashlib.sha256(CADDIESET_CSV.read_bytes()).hexdigest()
    frame, cleaning = caddieset.load()
    matched, dtl, faceon = caddieset.view_overlap(frame)
    units = caddieset.unit_check(frame)
    write_table(
        units,
        output,
        "unit_check",
        "CaddieSet Unit Plausibility Check",
        "Units are undocumented in the paper, repository, and issues. BallSpeed read as mph gives about 3 "
        "carry units per mph, which is physically implausible, so BallSpeed is almost certainly m/s. Carry "
        "read as yards (about 1.37 yd/mph for drivers) or meters (about 1.50 yd/mph) are both plausible for "
        "amateur golfers, so carry units remain unverified. All errors are reported in dataset carry units; "
        "multiply by 1.0936 for yards if the source used meters.",
    )
    comparison, ablation, leakage, per_golfer, summary = [], [], [], [], {}
    for view in VIEWS:
        result = run_view(frame, view, output)
        comparison += result["comparison"]
        ablation += result["ablation"]
        logo = next(r for r in result["comparison"] if r["Model"] == "XGBoost")
        leakage += [
            {
                "View": view,
                "Split": "Leave-One-Golfer-Out",
                **{k: v for k, v in logo.items() if k != "Model"},
            },
            {k: v for k, v in result["leakage"].items() if k != "Model"},
        ]
        per_golfer += result["perGolfer"]
        plot_predictions(result, view, output)
        importance = permutation_importances(
            model_factories()["XGBoost"], result["full"], result["target"], result["groups"]
        )
        importance.rename("MAE Increase (Carry Units)").to_frame().reset_index(names="Feature").to_csv(
            output / f"feature_importance_{view.lower()}.csv", index=False
        )
        plot_importance(importance, view, output)
        saved = {}
        for group in ["all", "reproducible"]:
            directory, manifest = save_model(result, view, group, models, dataset_sha)
            saved[group] = {"directory": str(directory), "estimator": manifest["estimator"]}
        summary[view] = {
            "shots": len(result["target"]),
            "golfers": int(len(np.unique(result["groups"]))),
            "featureColumns": len(result["columns"]),
            "missingFraction": caddieset.describe_missing(result["data"], result["columns"]),
            "bestLearnedModel": result["best"],
            "savedModels": saved,
        }
    note = (
        "Leave-one-golfer-out cross-validation (8 folds, one per golfer). Metrics pool all out-of-fold "
        "predictions; fold MAE columns describe golfer-to-golfer spread. Carry units are undocumented "
        "(yards or meters, see unit_check.md). Preprocessing is fit inside each training fold."
    )
    write_table(pd.DataFrame(comparison), output, "model_comparison", "Carry Model Comparison", note)
    write_table(
        pd.DataFrame(ablation),
        output,
        "ablation",
        "Carry Feature Ablation",
        note + "\n\nSwing timing features and unsmoothed-versus-smoothed comparisons are not possible on "
        "CaddieSet: it publishes one snapshot value per event, with no frame times or raw joint sequences.",
    )
    write_table(
        pd.DataFrame(leakage), output, "leakage_check", "Golfer Leakage Check (XGBoost, All Pose + Club)"
    )
    write_table(pd.DataFrame(per_golfer), output, "per_golfer", "Per-Golfer Held-Out Error")
    write_json(
        {
            "cleaning": cleaning,
            "viewOverlap": {"dtlRowsMatchingFaceonShot": matched, "dtlRows": dtl, "faceonRows": faceon},
            "views": summary,
            "datasetSha256": dataset_sha,
            "seed": SEED,
        },
        output / "dataset_report.json",
    )
    print(json.dumps(summary, indent=2, default=str))
    print(pd.DataFrame(comparison).round(2).to_string(index=False))


if __name__ == "__main__":
    main()
