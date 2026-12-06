"""Color-vision simulation by DaltonLens, for npm run crosscheck:color.

Reads {"colors": [[r, g, b], ...]} (0-255 sRGB) on stdin and writes, for each
model and deficiency, the simulated colors in the same order:
{"brettel": {"protan": [...], "deutan": [...], "tritan": [...]}, "machado": {...}}.
Runs from the local environment in .crosscheck/venv (see docs/development.md).
"""
import json
import sys

import numpy as np
from daltonlens import convert, simulate

colors = json.load(sys.stdin)["colors"]
im = np.array(colors, dtype=np.uint8).reshape((len(colors), 1, 3)) if colors else np.zeros((0, 1, 3), dtype=np.uint8)
models = {
    "brettel": simulate.Simulator_Brettel1997(convert.LMSModel_sRGB_SmithPokorny75()),
    "machado": simulate.Simulator_Machado2009(),
}
kinds = {"protan": simulate.Deficiency.PROTAN, "deutan": simulate.Deficiency.DEUTAN, "tritan": simulate.Deficiency.TRITAN}
out = {}
for name, sim in models.items():
    out[name] = {}
    for kind, d in kinds.items():
        res = sim.simulate_cvd(im, d, severity=1.0) if len(colors) else im
        out[name][kind] = res.reshape((len(colors), 3)).astype(int).tolist()
json.dump(out, sys.stdout)
