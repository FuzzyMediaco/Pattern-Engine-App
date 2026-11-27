"""Score the same two published comparisons against both sets of actual exports."""
import argparse
import json
from pathlib import Path

QA = Path(__file__).resolve().parents[1] / "docs/qa"
FIELDS = ("inventory", "proportions", "allowances", "markings", "instructions", "printing")
# Different designers name an equivalent cut piece differently.
ALIASES = {
    "body": ("body", "wrap", "wall", "shell", "face", "snake", "outer"),
    "face": ("face", "panel", "top", "bottom", "mat", "coaster", "cushion"),
    "wall": ("wall", "barrel", "body", "wrap"),
    "cap": ("cap", "end", "disc", "disk"),
    "band": ("band", "strip", "tie"),
    "belt": ("belt", "sash", "tie"),
    "crown": ("crown", "disk", "disc", "top"),
    "triangle": ("triangle", "face", "tetra"),
}


def load(path):
    return json.loads(path.read_text()) if path.exists() else {}


def verdict(score, note):
    return {"score": score, "note": note}


def normalize(box):
    if len(box) < 2 or min(box[:2]) <= 0:
        return None
    return round(box[0] / box[1], 3)


def app_geometry(piece):
    points = piece["verticesMm"]
    return [round(max(p[a] for p in points) - min(p[a] for p in points), 2) for a in ("x", "y")]


def compare_size(project, gate, fact, alternate):
    """Use a finished-size ruler where the source exposes one, retaining differences in fit or style."""
    dims = project["draftSpec"]["scaleMm"]
    body = project["draftSpec"].get("measurements", {})
    actual = [x for x in gate.get("checks", []) if x["category"] == "dimensions"
              and isinstance(x.get("actual"), (int, float)) and x.get("unit") == "mm"]
    finished = {x["name"]: round(x["actual"], 2) for x in actual}
    comparisons = []
    chart_key = "alternatePublisherChart" if alternate else "publisherChart"
    for name in ("corpus", "online"):
        source = fact[name]
        chart = source.get(chart_key) or {}
        observed = chart.get("dimensionsMm", {})
        public_axis = chart.get("matchedOn")
        for key, value in finished.items():
            label = key.lower()
            axis = ("bust" if "chest" in label and "hip" not in label else
                    "length" if "length" in label and any(k in label for k in ("robe", "skirt", "band", "waist-to-hem")) else
                    "head_size" if "head circumference" in label else
                    "hand_circumference" if "hand width" in label else None)
            if axis in observed:
                ref = observed[axis]
                comparisons.append({"source": name, "studioMeasure": key, "studioMm": value,
                                    "referenceChartAxis": axis, "referenceMm": ref,
                                    "differenceMm": round(value-ref, 2),
                                    "size": chart["chartSize"]})
        if public_axis and chart.get("bodyInputMm") is not None:
            comparisons.append({"source": name, "axis": public_axis, "bodyMm": chart["bodyInputMm"],
                                "referenceChartMm": observed[public_axis],
                                "differenceMm": chart["absoluteDifferenceMm"],
                                "basis": "nearest published nominal dimension; style ease may differ"})
        measurements = source.get("measurements", {})
        # Normalize aspect ratios at the same width. Cut and finished dimensions remain distinct.
        pairs = ("finishedMm", "smallFinishedMm", "finishedFaceMm", "baseCutMm", "outerCutMm",
                 "backingCutMm", "sampleInsertMm", "publishedProjectionMm", "correspondingCutMm")
        axes = next(((key, measurements[key]) for key in pairs if key in measurements), None)
        if not axes:
            for x, y in (("finishedLengthMm", "finishedDiameterMm"), ("insertLengthMm", "insertDiameterMm"),
                         ("finishedWidthMm", "finishedHeightMm"), ("pressCircumferenceMm", "pressHeightMm")):
                if x in measurements and y in measurements:
                    axes = (x + "/" + y, [measurements[x], measurements[y]])
                    break
        if axes and not body and dims.get("height") and dims.get("width"):
            key, values = axes
            comparisons.append({"source": name, "sourceAxes": key, "sourceRatio": normalize(values),
                                "studioBriefRatio": normalize([dims["width"], dims["height"]]),
                                "heightAtStudioWidthMm": round(dims["width"] * values[1] / values[0], 2),
                                "briefHeightMm": dims["height"],
                                "basis": "same-width proportion comparison, not a graded or interchangeable pattern"})
    return finished, comparisons


def score_case(folder, fact, alternate=False):
    run = load(folder / "metrics.json")
    project = load(folder / "project.json")
    if not run:
        raise FileNotFoundError(f"No completed draft attempt for {folder}")
    if not project.get("pieces"):
        return {k: verdict(0, "No generated project to compare. " + str(run.get("errors", {}))) for k in FIELDS}
    pieces = project["pieces"]
    names = ", ".join(p["name"] for p in pieces)
    missing = [role for role in fact["expectedRoles"]
               if not any(x.casefold() in names.casefold() for x in ALIASES.get(role, (role,)))]
    metrics = run["metrics"]
    gate = metrics.get("gate") or {}
    blockers = gate.get("blockers", [])
    graph = next(iter(project.get("constructionGraph", {}).get("sizes", [])), {})
    verified = bool(gate.get("passed"))
    types = {m["kind"] for p in pieces for m in p.get("constructionMarks", [])}
    printed = load(folder / "pdf-measurements.json")
    corpus, online = fact["corpus"], fact["online"]
    result = {}
    result["inventory"] = verdict(1 if missing else (3 if verified else 2),
        f"{fact['inventoryComparison']} Generated {len(pieces)} templates: {names}. "
        + ("Unmatched required roles: " + ", ".join(missing) + "." if missing else "All listed roles are represented."))
    dims = project["draftSpec"]["scaleMm"]
    check_targets = [{"measure": m["label"], "mm": round(m["targetMm"], 1)} for m in graph.get("measures", [])]
    finished, matched = compare_size(project, gate, fact, alternate)
    has_comparison = any(s.get("measurements") or s.get("publisherChart") for s in (corpus, online))
    result["proportions"] = verdict(3 if verified and check_targets and matched else 2 if check_targets or has_comparison else 1,
        fact["proportionComparison"] + f" The first generated stitch-line bounding box is {app_geometry(pieces[0])} mm. "
        + ("The assembly graph remeasures the targets listed below." if check_targets else "Complete sewn-dimension targets are unavailable on this revision."))
    result["proportions"]["studioTargets"] = check_targets
    result["proportions"]["remeasuredFinishedMm"] = finished
    result["proportions"]["matchedComparisons"] = matched
    if not project["draftSpec"].get("measurements") and dims.get("height"):
        result["proportions"]["briefWidthToHeight"] = normalize([dims["width"], dims["height"]])
    result["proportions"]["sourceMeasurements"] = {
        name: {k: s[k] for k in ("measurements", "alternatePublisherChart" if alternate else "publisherChart") if k in s}
        for name, s in (("corpus", corpus), ("public", online))}
    treatments = graph.get("finishes", [])
    zones = sorted({p["fabricZone"] for p in pieces})
    allowance = project["seamAllowanceMm"]
    observed_sa = corpus.get("observedSeamAllowanceMm")
    result["allowances"] = verdict(3 if verified and treatments and observed_sa is not None else 2 if allowance >= 0 else 0,
        f"Studio default {allowance:g} mm, {len(treatments)} declared edge finishes, materials {', '.join(zones)}. "
        + (f"The selected corpus project documents {observed_sa} mm in the compared operation." if observed_sa is not None
           else "A comparable numeric default was not established in the selected private PDF; allowances on different edges are not interchangeable."))
    grain = sum(p["grainlineStart"] != p["grainlineEnd"] for p in pieces)
    marks = sum(len(p.get("notches", [])) for p in pieces)
    folds = sum(bool(p.get("cutOnFold")) for p in pieces)
    result["markings"] = verdict(3 if verified and grain == len(pieces) else 2 if grain == len(pieces) and marks else 1,
        f"{grain}/{len(pieces)} generated grain arrows, {marks} notch records and {folds} folded templates. "
        + (f"Additional graph mark types: {', '.join(sorted(types))}. " if types else "")
        + "Corpus marking evidence: " + (", ".join(corpus["observedMarkTypes"]) or "no machine-readable symbol names; consult visual evidence") + ".")
    steps = project["techPack"]["assemblySteps"]
    unused = metrics.get("unusedPieceKeys", [])
    dangling = metrics.get("instructionDanglingKeys", [])
    words = [z["words"] for z in metrics["guideRewrites"]["instructionWords"]]
    complete = graph.get("joins") and verified and not unused and not dangling and words[0] > words[-1]
    result["instructions"] = verdict(3 if complete else 2 if steps and not unused and not dangling else 1,
        f"{fact['assemblyComparison']} Generated {len(steps)} assembly steps; {len(unused)} unused templates and {len(dangling)} unknown references. "
        f"Guide word counts at levels 1/4/7/10: {words}.")
    result["printing"] = verdict(3 if printed.get("passed") else 1 if printed and printed.get("pieces") else 0,
        f"Private PDF {corpus['pages']} pages; " + (f"public comparison {online['pages']} pages" if online["pages"] else "public instructions on the web")
        + (f"; studio {printed['pageCount']} printed pages. " if printed.get("pageCount") else "; studio print export unavailable. ")
        + (f"Both scale checks and all {len(printed.get('pieces', []))} independently reassembled template checks passed." if printed.get("passed")
           else "All required physical-size checks have not passed."))
    groups = {
        "allowances": {"lining", "interfacing", "seamAllowance", "hemming"},
        "markings": {"grain", "fold", "notch", "dart", "nap", "stretch", "placement", "turning"},
        "instructions": {"numberedInstructions", "sewingAction"},
        "printing": {"actualSize", "registration", "calibration"}
    }
    for field, keys in groups.items():
        result[field]["referenceIndicators"] = {
            label: sorted(set(source["detectedConventions"]) & keys)
            for label, source in (("corpus", corpus), ("public", online))}
    if blockers:
        result["proportions"]["unresolved"] = blockers[:8]
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output_tree", type=Path, help="Campaign directory containing before and after")
    parser.add_argument("--output", type=Path, default=QA / "reference-scores.json")
    args = parser.parse_args()
    facts = load(QA / "reference-observations.json")
    records = []
    for fact in facts:
        id = fact["caseId"]
        row = {"id": id, "corpusId": fact["corpus"]["id"], "publicPattern": fact["online"]["url"]}
        for phase in ("before", "after"):
            ratings = score_case(args.output_tree / phase / id, fact)
            values = [ratings[k]["score"] for k in FIELDS]
            row[phase] = {"dimensions": ratings, "mean": round(sum(values) / len(values), 3),
                          "meetsReferenceGate": min(values) > 0 and sum(values) >= 15}
            alternate = args.output_tree / phase / id / "alternate-size"
            if int(id[1:]) <= 18:
                ratings = score_case(alternate, fact, True)
                alt_values = [ratings[k]["score"] for k in FIELDS]
                row[phase]["alternateSize"] = {"dimensions": ratings, "mean": round(sum(alt_values)/6, 3)}
                row[phase]["meetsReferenceGate"] = (row[phase]["meetsReferenceGate"] and
                                                    min(alt_values) > 0 and sum(alt_values) >= 15)
        records.append(row)
    document = {"scale": "0 missing or blocked, 1 incomplete or failed, 2 comparable with stated limitations, 3 comparable and digitally verified",
                "dimensions": FIELDS, "records": records}
    args.output.write_text(json.dumps(document, indent=2, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
