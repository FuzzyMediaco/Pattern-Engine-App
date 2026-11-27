"""Score the same two published comparisons against both sets of actual exports."""
import argparse
import json
import math
from pathlib import Path

QA = Path(__file__).resolve().parents[1] / "docs/qa"
FIELDS = ("inventory", "proportions", "allowances", "markings", "instructions", "printing")
# Different designers name an equivalent cut piece differently.
ALIASES = {
    "body": ("body", "wrap", "wall", "shell", "face", "snake", "outer"),
    "face": ("face", "panel", "top", "bottom", "mat", "coaster", "cushion"),
    "wall": ("wall", "barrel", "body", "wrap", "cylindrical shell"),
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


def app_geometry(piece):
    points = piece["verticesMm"]
    return [round(max(p[a] for p in points) - min(p[a] for p in points), 2) for a in ("x", "y")]


def contour_projection(piece, printed):
    """Project the same raw outline used in the PDF onto its farthest-point chord."""
    points = [(p["x"], p["y"]) for p in piece.get("seamAllowanceVerticesMm", [])]
    if len(points) < 3 or not printed or not printed.get("passed"):
        return {}
    for axis, key in enumerate(("widthMm", "heightMm")):
        coordinates = [p[axis] for p in points]
        if abs(max(coordinates) - min(coordinates) - printed[key]) > 0.5:
            return {}
    a, b = max(((p, q) for i, p in enumerate(points) for q in points[i + 1:]),
               key=lambda pair: math.dist(*pair))
    extent = math.dist(a, b)
    if not extent:
        return {}
    normal = (a[1] - b[1]) / extent, (b[0] - a[0]) / extent
    cross = [x * normal[0] + y * normal[1] for x, y in points]
    return {"longitudinal": extent, "transverse": max(cross) - min(cross)}


def compare_size(project, gate, fact, alternate, printed):
    """Compare like operations. Nominal body charts, inserts and posed shapes stay contextual."""
    finished = {x["name"]: round(x["actual"], 2) for x in gate.get("checks", [])
                if x["category"] == "dimensions" and x.get("unit") == "mm"
                and isinstance(x.get("actual"), (int, float)) and " minus " not in x["name"]}
    seams = {x["edgeA"]: x["lengthAMm"] for x in project["validation"]["seamParityChecks"]}
    cut = {p["name"]: p for p in printed.get("pieces", []) if p["passed"]}
    pieces_by_name = {p["name"]: p for p in project["pieces"]}
    graph = next(iter(project.get("constructionGraph", {}).get("sizes", [])), {})
    projections = {}
    comparisons, ratios = [], []
    for source_name in ("corpus", "online"):
        source = fact[source_name]
        groups = {}
        for landmark in source.get("geometricLandmarks", []):
            method = landmark["studioMethod"]
            feature = landmark["studioFeature"]
            axis = landmark.get("axis")
            if method == "stitch line":
                value = seams.get(feature)
            elif method == "assembled dimension":
                value = finished.get(feature)
            elif method == "printed cut extent":
                value = cut.get(feature, {}).get(axis)
            elif method == "rim finish length":
                ref = next((t["ref"] for t in graph.get("finishes", [])
                            if t["label"] == feature and t["ref"]["kind"] == "rim"), {})
                piece = next((p for p in project["pieces"] if p["pieceKey"] == ref.get("piece")), {})
                vertices = piece.get("verticesMm", [])
                start, end = ref.get("start"), ref.get("end")
                if not vertices or not isinstance(start, int) or not isinstance(end, int):
                    continue
                value = sum(math.hypot(vertices[(i + 1) % len(vertices)]["x"] - vertices[i % len(vertices)]["x"],
                                       vertices[(i + 1) % len(vertices)]["y"] - vertices[i % len(vertices)]["y"])
                            for i in range(start, end))
            elif method == "verified contour projection":
                if feature not in projections:
                    projections[feature] = contour_projection(pieces_by_name.get(feature, {}), cut.get(feature))
                value = projections[feature].get(axis)
            else:
                raise ValueError(f"Unknown comparison method {method}")
            if value is None or value <= 0:
                continue
            value = round(value * landmark.get("studioMultiplier", 1), 2)
            formula = landmark.get("referenceFormula")
            if formula:
                target = finished.get(formula["studioFinishedMeasure"])
                if target is None:
                    continue
                reference = round(target + formula["addMm"], 2)
            else:
                reference = landmark.get("alternateReferenceMm", landmark["referenceMm"]) if alternate else landmark["referenceMm"]
            entry = {"source": source_name, "studioMeasure": feature, "studioMethod": method,
                     "referenceBasis": landmark["referenceBasis"], "studioMm": value,
                     "referenceMm": reference, "differenceMm": round(value - reference, 2)}
            if formula:
                entry["referenceFormula"] = {**formula, "targetMm": target}
            if axis:
                entry["axis"] = axis
            chart = source.get("alternatePublisherChart" if alternate else "publisherChart")
            if landmark.get("sourceUrl"):
                entry["sourceUrl"] = landmark["sourceUrl"]
                if landmark.get("sourceSize"):
                    entry["referenceSizeLabel"] = (landmark.get("alternateSourceSize", landmark["sourceSize"])
                                                   if alternate else landmark["sourceSize"])
            elif chart:
                entry["referenceSizeLabel"] = chart["chartSize"]
            comparisons.append(entry)
            # Raw panel dimensions share an anchor only within the same piece.
            # A strap and a lining are distinct operations even in the same pattern.
            piece_group = feature if method in ("printed cut extent", "verified contour projection") else None
            group = landmark.get("sourceUrl"), piece_group
            groups.setdefault(group, []).append(entry)
        for comparable in groups.values():
            anchor, *others = comparable
            for other in others:
                at_anchor = other["referenceMm"] * anchor["studioMm"] / anchor["referenceMm"]
                ratios.append({"source": source_name, **({"sourceUrl": anchor["sourceUrl"]} if "sourceUrl" in anchor else {}),
                               "anchor": anchor["studioMeasure"],
                               "anchorAxis": anchor.get("axis"), "secondFeature": other["studioMeasure"],
                               "secondAxis": other.get("axis"), "referenceAtStudioAnchorMm": round(at_anchor, 2),
                               "studioMm": other["studioMm"],
                               "relativeDifferencePercent": round(100 * (other["studioMm"] / at_anchor - 1), 2)})
    return finished, comparisons, ratios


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
    result["inventory"] = verdict(1 if missing else (3 if verified and not fact.get("inventoryScope") else 2),
        f"{fact['inventoryComparison']} Generated {len(pieces)} templates: {names}. "
        + ("Unmatched required roles: " + ", ".join(missing) + "." if missing else "All listed roles are represented."))
    if fact.get("inventoryScope"):
        result["inventory"]["scope"] = fact["inventoryScope"]
    check_targets = [{"measure": m["label"], "mm": round(m["targetMm"], 1)} for m in graph.get("measures", [])]
    finished, matched, ratios = compare_size(project, gate, fact, alternate, printed)
    # A 10% normalized discrepancy is a reporting threshold for design resemblance,
    # never a dimensional sewing tolerance. Do not award full credit for cherry-picking
    # the single best pair out of multiple measured axes.
    proportion_agreement = not fact.get("proportionScope") and bool(ratios) and all(abs(r["relativeDifferencePercent"]) <= 10 for r in ratios)
    result["proportions"] = verdict(3 if verified and proportion_agreement else 2 if check_targets or matched else 1,
        fact["proportionComparison"] + f" First studio stitch-line bounding box: {app_geometry(pieces[0])} mm. "
        + (f"{len(matched)} same-operation length comparisons; {len(ratios)} independently anchored ratios."
           if matched else "No same-operation numeric agreement established for these two designs and this output."))
    result["proportions"]["studioTargets"] = check_targets
    result["proportions"]["remeasuredFinishedMm"] = finished
    result["proportions"]["matchedComparisons"] = matched
    result["proportions"]["normalizedComparisons"] = ratios
    if fact.get("proportionScope"):
        result["proportions"]["scope"] = fact["proportionScope"]
    result["proportions"]["sourceContext"] = {
        name: {k: source[k] for k in ("measurements", "alternatePublisherChart" if alternate else "publisherChart") if k in source}
        for name, source in (("corpus", corpus), ("public", online))}
    treatments = graph.get("finishes", [])
    zones = sorted({p["fabricZone"] for p in pieces})
    allowance = project["seamAllowanceMm"]
    observed_sa = corpus.get("observedSeamAllowanceMm")
    seam_checks = [ch for ch in gate.get("checks", []) if ch["category"] == "geometry" and "allowance" in ch["name"].lower()]
    finish_types = {t["kind"] for t in treatments}
    evidence_types = set(corpus["detectedConventions"]) | set(online["detectedConventions"])
    verified_treatments = (
        ("hemming" in evidence_types and "hem" in finish_types)
        or ("seamAllowance" in evidence_types and any(t.get("allowanceMm") == 0 and t["kind"] == "fold" for t in treatments)
            and "fold" in evidence_types))
    result["allowances"] = verdict(3 if verified and verified_treatments and seam_checks and all(ch.get("passed") for ch in seam_checks)
                                    else 2 if allowance >= 0 else 0,
        f"Studio sewing allowance {allowance:g} mm; {len(treatments)} declared edge finishes; materials {', '.join(zones)}. "
        + (f"The private source documents {observed_sa} mm. " if observed_sa is not None
           else "No directly comparable private numeric allowance was established. ")
        + ("The sources and studio both distinguish a hem or uncut fold from a joining seam."
           if verified_treatments else "Default seam allowance, folding, and edge-specific treatments are separate evidence."))
    if online.get("measuredPatternAllowances"):
        result["allowances"]["publicMeasuredOperations"] = online["measuredPatternAllowances"]
    grain = sum(p["grainlineStart"] != p["grainlineEnd"] for p in pieces)
    marks = sum(len(p.get("notches", [])) for p in pieces)
    folds = sum(bool(p.get("cutOnFold")) for p in pieces)
    shared_marks = set(types) & evidence_types
    if "grain" in evidence_types and grain == len(pieces):
        shared_marks.add("grain")
    if "fold" in evidence_types and folds:
        shared_marks.add("fold")
    result["markings"] = verdict(3 if verified and grain == len(pieces) and shared_marks else 2 if grain == len(pieces) and (marks or types) else 1,
        f"{grain}/{len(pieces)} studio grain arrows, {marks} notch records and {folds} folded templates. "
        + ("Shared marking conventions: " + ", ".join(sorted(shared_marks)) + "." if shared_marks else
           "No corresponding source and generated marking type was independently identified."))
    if corpus.get("markingDetail"):
        result["markings"]["referenceDetail"] = corpus["markingDetail"]
    steps = project["techPack"]["assemblySteps"]
    unused = metrics.get("unusedPieceKeys", [])
    dangling = metrics.get("instructionDanglingKeys", [])
    words = [z["words"] for z in metrics["guideRewrites"]["instructionWords"]]
    assigned_joins = {j["id"] for j in graph.get("joins", [])}
    instructions_joins = {j for step in steps for j in step.get("joinIds", [])}
    complete = (bool(assigned_joins) and assigned_joins <= instructions_joins and verified and not unused
                and not dangling and words[0] > words[-1] and "sewingAction" in evidence_types)
    result["instructions"] = verdict(3 if complete else 2 if steps and not unused and not dangling else 1,
        f"{fact['assemblyComparison']} Studio sequence: " + " → ".join(step["title"] for step in steps)
        + f". {len(assigned_joins & instructions_joins)}/{len(assigned_joins)} assigned graph joins appear in the guide. "
        + f"{len(unused)} unused templates; {len(dangling)} unknown references. Guide word counts at levels 1/4/7/10: {words}.")
    chart = online.get("alternatePublisherChart" if alternate else "publisherChart")
    selected = next((a for a in (chart or {}).get("sizeEvidence", []) if a["type"] == "pdf"), None)
    public_paper = (f"Selected public {chart['chartSize']} PDF: {selected['pages']} pages." if selected
                    else "Selected public chart row has no inspected PDF." if chart
                    else f"Public paper comparison: {online['pages']} pages." if online["pages"]
                    else "Public construction evidence is web-based.")
    result["printing"] = verdict(3 if printed.get("passed") else 1 if printed and printed.get("pieces") else 0,
        f"Private PDF: {corpus['pages']} pages. {public_paper} "
        + (f"Studio PDF: {printed['pageCount']} digital pages. " if printed.get("pageCount") else "Studio print export unavailable. ")
        + (f"Both calibration checks and all {len(printed.get('pieces', []))} reconstructed cut-piece measurements passed."
           if printed.get("passed") else "Digital page and piece calibration incomplete."))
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
    parser.add_argument("--strict", action="store_true", help="Exit with failure if either measured size misses the reference gate")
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
    document = {"geometryMethod": "Only like-named sewn landmarks or raw printed cut extents are compared. Size-chart selection, intended body, insert dimensions and stuffed examples remain contextual. A 3 in proportions requires at least two comparable dimensions and every measured secondary dimension within 10% after anchoring to the first, plus a passing studio gate. This design-similarity threshold is distinct from the much tighter print and seam tolerances. Diagram seam lengths are publisher labels, not reassembled reference-PDF path measurements. No physical sew trials were conducted for this comparison.", "scale": "0 missing or blocked, 1 incomplete or failed, 2 comparable with stated limitations, 3 comparable and digitally verified",
                "dimensions": FIELDS, "records": records}
    args.output.write_text(json.dumps(document, indent=2, ensure_ascii=False) + "\n")
    if args.strict and not all(r["after"]["meetsReferenceGate"] for r in records):
        raise SystemExit("At least one case did not meet the reference comparison gate.")


if __name__ == "__main__":
    main()
