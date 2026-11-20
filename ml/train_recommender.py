#!/usr/bin/env python3
"""Train the learning-recommendation model (Decision Tree / Random Forest) and export it for the Express server.

    python ml/train_recommender.py --data ml/data/dataset.csv --out models/recommender.json [--model rf|tree] [--synthetic]

Evaluation is by STUDENT (GroupKFold + a held-out set of students), never by row, because rows from the same child
are highly correlated. Baselines are reported next to the model; a model that does not beat them is not useful.
Labels are outcomes (accuracy on the child's NEXT 5 answers on that topic), not functions of the input features.
"""
import argparse, csv, json, sys
import numpy as np
from sklearn.ensemble import RandomForestClassifier
from sklearn.tree import DecisionTreeClassifier
from sklearn.metrics import f1_score, confusion_matrix, accuracy_score
from sklearn.model_selection import GroupKFold, GroupShuffleSplit

LABELS = ["needs_more_practice", "progressing", "ready_for_next_topic"]

def load(path):
    with open(path, newline="") as f:
        rows = list(csv.DictReader(f))
    meta = {"student_id", "topic", "label"}
    feats = [c for c in rows[0].keys() if c not in meta]
    X = np.array([[float(r[c]) for c in feats] for r in rows], dtype=np.float32)
    y = np.array([LABELS.index(r["label"]) for r in rows])
    g = np.array([r["student_id"] for r in rows])
    return feats, X, y, g

def rule_baseline(feats, X):
    """What a teacher might do without ML: look at the last 3 answers."""
    a3 = X[:, feats.index("acc_last3")]
    return np.where(a3 >= 0.8, 2, np.where(a3 < 0.5, 0, 1))

def make(kind, seed):
    if kind == "tree":
        return DecisionTreeClassifier(max_depth=6, min_samples_leaf=20, class_weight="balanced", random_state=seed)
    return RandomForestClassifier(n_estimators=60, max_depth=8, min_samples_leaf=10, class_weight="balanced", n_jobs=-1, random_state=seed)

def tree_to_dict(t):
    v = t.value[:, 0, :]
    v = v / v.sum(axis=1, keepdims=True)   # per-node class probabilities, as sklearn's predict_proba uses
    return {"left": t.children_left.tolist(), "right": t.children_right.tolist(), "feature": t.feature.tolist(),
            "threshold": t.threshold.tolist(), "proba": np.round(v, 10).tolist()}

def report(name, y, p):
    return {"model": name, "accuracy": round(float(accuracy_score(y, p)), 4), "macro_f1": round(float(f1_score(y, p, average="macro")), 4),
            "per_class_f1": dict(zip(LABELS, np.round(f1_score(y, p, average=None, labels=[0, 1, 2]), 4).tolist())),
            "confusion_matrix_rows_true": confusion_matrix(y, p, labels=[0, 1, 2]).tolist()}

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", required=True); ap.add_argument("--out", required=True)
    ap.add_argument("--model", choices=["rf", "tree"], default="rf"); ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--synthetic", action="store_true", help="mark the artifact as trained on simulated data")
    ap.add_argument("--report", default=None)
    a = ap.parse_args()
    feats, X, y, g = load(a.data)
    if len(set(g)) < 30:
        sys.exit(f"Only {len(set(g))} students: far too few to train or evaluate anything meaningful.")

    tr, te = next(GroupShuffleSplit(n_splits=1, test_size=0.25, random_state=a.seed).split(X, y, g))
    cv = []
    for k, (i, j) in enumerate(GroupKFold(n_splits=5).split(X[tr], y[tr], g[tr])):
        m = make(a.model, a.seed).fit(X[tr][i], y[tr][i])
        cv.append(f1_score(y[tr][j], m.predict(X[tr][j]), average="macro"))
    model = make(a.model, a.seed).fit(X[tr], y[tr])
    maj = np.full_like(y[te], np.bincount(y[tr]).argmax())
    results = {
        "n_rows": int(len(y)), "n_students": int(len(set(g))), "n_test_students": int(len(set(g[te]))),
        "label_distribution": dict(zip(LABELS, np.bincount(y, minlength=3).tolist())),
        "cv_macro_f1_by_student": {"mean": round(float(np.mean(cv)), 4), "std": round(float(np.std(cv)), 4)},
        "test": [report("model", y[te], model.predict(X[te])), report("baseline_rule_last3", y[te], rule_baseline(feats, X[te])), report("baseline_majority", y[te], maj)],
        "feature_importance": dict(sorted(zip(feats, np.round(model.feature_importances_, 4).tolist()), key=lambda kv: -kv[1])[:10]),
    }
    # Refit on all data for the shipped artifact (evaluation above is on the held-out students).
    final = make(a.model, a.seed).fit(X, y)
    trees = [e.tree_ for e in final.estimators_] if a.model == "rf" else [final.tree_]
    artifact = {
        "format": 1, "kind": a.model, "classes": LABELS, "features": feats, "trees": [tree_to_dict(t) for t in trees],
        "synthetic_training_data": bool(a.synthetic),
        "warning": "Trained on SIMULATED students; predictions are a demonstration of the pipeline, not evidence about real children." if a.synthetic else None,
        "evaluation": results,
    }
    with open(a.out, "w") as f: json.dump(artifact, f)
    # parity fixture: sklearn's own predictions on test rows, for the JS inference test
    fixture = {"features": feats, "rows": X[te][:200].tolist(), "proba": final.predict_proba(X[te][:200]).tolist(), "pred": final.predict(X[te][:200]).tolist()}
    with open(a.out.replace(".json", ".parity.json"), "w") as f: json.dump(fixture, f)
    if a.report:
        with open(a.report, "w") as f: json.dump(results, f, indent=2)
    print(json.dumps(results, indent=2))

if __name__ == "__main__":
    main()
