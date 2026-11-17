"""Measurement profiles: field definitions, unit conversion, sanity checks,
and which measurements each tested draft needs. All stored values are inches."""
# key: (label, how to take it, low, high)  - ranges are generous adult sanity bounds, inches
FIELDS = {
 "bust": ("Bust / chest", "Around the fullest part of the bust, tape level across the back, arms down.", 26, 70),
 "high_bust": ("High bust", "Around the body above the bust, right under the armpits.", 26, 66),
 "underbust": ("Underbust", "Around the ribcage directly under the bust.", 22, 60),
 "waist": ("Waist", "Around the natural waist - the narrowest part, where you crease when bending sideways. Tie a string there and leave it on as a reference.", 20, 65),
 "high_hip": ("High hip", "Around the hip bones, about 3-4 in below the waist.", 26, 70),
 "hip": ("Hip", "Around the fullest part of the hips and bottom, feet together, tape level.", 28, 75),
 "hip_depth": ("Waist-to-hip depth", "Down the side from the waist string to the level of the fullest hip.", 6, 12),
 "neck": ("Neck", "Around the base of the neck, where a collar would sit.", 11, 22),
 "shoulder_width": ("Shoulder width", "Across the back from one shoulder bone tip to the other.", 12, 24),
 "shoulder_length": ("Shoulder length", "From the side of the neck base to the shoulder bone tip.", 3.5, 7.5),
 "across_back": ("Across back", "Across the shoulder blades from armhole crease to armhole crease, arms relaxed.", 11, 22),
 "across_chest": ("Across chest", "Across the front from armhole crease to armhole crease, above the bust.", 10, 22),
 "back_waist_length": ("Back waist length", "From the knobbly bone at the base of the neck straight down the spine to the waist string.", 13, 21),
 "front_waist_length": ("Front waist length", "From where shoulder meets neck, over the fullest part of the bust, down to the waist string.", 14, 24),
 "bust_depth": ("Shoulder to bust point", "From where shoulder meets neck down to the bust point (apex).", 8, 15),
 "bust_span": ("Bust span", "Between the two bust points.", 5.5, 11),
 "bicep": ("Upper arm", "Around the fullest part of the upper arm, arm relaxed.", 8, 24),
 "wrist": ("Wrist", "Around the wrist bone.", 5, 9.5),
 "arm_length": ("Arm length", "From the shoulder bone tip, over a slightly bent elbow, to the wrist bone.", 19, 28),
 "rise": ("Rise (crotch depth)", "Sit upright on a hard flat chair; measure down the side from the waist string to the chair seat.", 8, 15),
 "crotch_length": ("Crotch length", "From the front waist, between the legs, up to the back waist. Snug, not tight.", 20, 42),
 "thigh": ("Thigh", "Around the fullest part of one thigh.", 16, 40),
 "inseam": ("Inseam", "From the crotch down the inside of the leg to where the hem should end.", 2, 38),
 "outseam": ("Side length (outseam)", "Down the side from the waist string to where the hem should end.", 10, 50),
 "length": ("Finished length", "From the waist string (skirts) or shoulder/neck point (tops, dresses) down to where the garment should end.", 8, 65),
 "top_length": ("Top length", "From where your shoulder meets your neck, straight down the front to where the hem should end.", 14, 40),
 "head": ("Head", "Around the widest part of the head.", 20, 26),
 "height": ("Height", "Standing, without shoes.", 54, 80),
}
REQUIRED = {
 "elastic_pants": ["waist", "hip", "rise", "outseam"],
 "circle_skirt": ["waist", "hip", "length"],
 "aline_skirt": ["waist", "hip", "hip_depth", "length"],
 "boxy_top": ["bust", "hip", "top_length"],
 "gathered_skirt": ["waist", "hip", "length"],
 "tote": [], "envelope_pillow": [],
}
OPTIONAL = {"elastic_pants": ["crotch_length"], "boxy_top": ["head", "bicep"]}

def normalize(meas, units="in"):
    """Return inches. units 'cm' converts everything."""
    k = 1/2.54 if units == "cm" else 1.0
    return {a: float(b)*k for a, b in meas.items() if b not in (None, "")}

def validate(meas):
    """Return (errors, warnings). Errors block drafting; warnings are questions to ask her."""
    err, warn = [], []
    for k, v in meas.items():
        if k not in FIELDS: continue
        lab, _, lo, hi = FIELDS[k]
        if v <= 0: err.append(f"{lab} must be positive.")
        elif v > hi*1.15:
            err.append(f"{lab} = {v:g}\" is far too large for inches - it looks like centimetres. Set units to cm or re-enter.")
        elif not lo <= v <= hi:
            guess = " - was this typed in centimetres?" if v > hi*1.6 else ""
            warn.append(f"{lab} = {v:g}\" is outside the usual {lo}-{hi}\" range{guess} Please re-measure or confirm.")
    g = meas.get
    if g("waist") and g("hip") and g("waist") > g("hip")+2:
        warn.append("Waist is larger than hip. That is fine, but fitted-waist styles will be redrafted as pull-on/elastic styles.")
    if g("high_bust") and g("bust") and g("high_bust") > g("bust")+0.5:
        warn.append("High bust is larger than full bust - check both tapes were level.")
    if g("rise") and g("crotch_length") and not (2*g("rise")+1 <= g("crotch_length") <= 2*g("rise")+12):
        warn.append("Crotch length and rise do not agree with each other - re-measure both.")
    if g("inseam") and g("outseam") and g("rise") and abs(g("outseam")-g("inseam")-g("rise")) > 3:
        warn.append("Outseam should be roughly inseam + rise. Check these three.")
    if g("hip_depth") and g("rise") and g("hip_depth") > g("rise"):
        warn.append("Waist-to-hip depth is longer than the rise - re-measure.")
    return err, warn

def missing(draft, meas):
    return [f"{FIELDS[k][0]}: {FIELDS[k][1]}" for k in REQUIRED.get(draft, []) if k not in meas]
