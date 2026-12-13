"""Forecast service exposure from simulated trajectories, never from a UI toggle alone."""

from collections import deque
from .unified import assess


def cascade(s, i, model):
    d = s["devices"][i]
    f = d["frame"]
    kind = f["kind"]
    eta = None
    cause = None
    if not f["power"]:
        cause = "No supply"
    elif not f["valid"]:
        cause = "Sensor unavailable"
    elif f["fault"]:
        cause = "Feedback fault"
    elif d["result"]["alert"]:
        cause = d["result"]["mode"]
    if cause:
        eta = 0
    if kind == 1 and f["valid"]:
        for step, (x, v) in enumerate(model["path"], 1):
            if x >= f["critical"] and f["x"] < f["critical"]:
                eta = step
                cause = "Projected critical water level"
                break
    if kind == 2 and not d["inputs"]["Grid"] and f["power"]:
        left = (d["battery"] + 1) // 2
        if left <= len(model["path"]):
            eta = left
            cause = "Projected battery depletion"
    if kind in (3, 7, 8, 9) and not cause:
        for step, (x, v) in enumerate(model["path"], 1):
            if v:
                eta = step
                cause = "Projected " + d["manifest"]["output"]
                break
    queue = deque([(i, [i])])
    seen = {i}
    paths = []
    while queue and len(seen) < 64:
        node, path = queue.popleft()
        for e in s["graph"]:
            dest = e["target"]
            if e["source"] != node or dest in seen:
                continue
            seen.add(dest)
            paths.append(
                dict(
                    path=path + [dest], condition=e["condition"], relation=e["relation"]
                )
            )
            queue.append((dest, path + [dest]))
    prediction=assess(d,i,model["path"])
    prediction["decision"] = cause or prediction["state"]
    return dict(
        prediction=prediction,
        paths=paths,
        eta=eta,
        cause=cause,
        window=len(model["path"]),
        faults=list(d["faults"]),
        mode=d["result"]["mode"],
        reason=d["result"]["reason"],
    )
