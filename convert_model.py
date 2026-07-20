import pickle
import warnings
import numpy as np

warnings.filterwarnings("ignore")

import sklearn.tree._tree as T


def convert_nodes(nodes, expected_dtype):
    if nodes.dtype == expected_dtype:
        return nodes
    new = np.zeros(nodes.shape, dtype=expected_dtype)
    for name in nodes.dtype.names:
        new[name] = nodes[name]
    return new


T._check_node_ndarray = convert_nodes

old = pickle.load(open("model.pkl", "rb"))

for dt in old.estimators_:
    tree = dt.tree_
    state = tree.__getstate__()
    values = state["values"].astype(np.float64)
    sums = values.sum(axis=(1, 2), keepdims=True)
    sums[sums == 0] = 1.0
    state["values"] = values / sums
    tree.__setstate__(state)
    if not hasattr(dt, "monotonic_cst"):
        dt.monotonic_cst = None

if not hasattr(old, "estimator"):
    old.estimator = old.base_estimator_
if not hasattr(old, "estimator_"):
    old.estimator_ = old.base_estimator_

print("n_estimators:", len(old.estimators_), "features:", old.n_features_in_)

test_data = [[21, 1, 2, 0, 9, 0, 0], [25, 1, 4, 1, 7, 1, 0], [25, 1, 2, 0, 8, 1, 0]]
for row in test_data:
    print(row, "->", old.predict([row])[0], old.predict_proba([row])[0].round(4))

with open("model_modern.pkl", "wb") as f:
    pickle.dump(old, f)
print("saved model_modern.pkl")
