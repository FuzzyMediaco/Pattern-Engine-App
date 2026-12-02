"""Package genuine Studio provider trials, their full-size exports and matched revision evidence."""

import argparse
import gzip
import hashlib
import json
import re
import shutil
import zipfile
from pathlib import Path

import fitz
from PIL import Image, ImageDraw, ImageFont, ImageOps, ImageChops, ImageStat

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--sample", type=Path, action="append", required=True)
parser.add_argument(
    "--revision",
    type=Path,
    action="append",
    nargs=2,
    metavar=("BEFORE", "AFTER"),
    default=[],
)
parser.add_argument(
    "--previous",
    type=Path,
    action="append",
    default=[],
    help="Preserve a superseded Studio run outside the primary gallery.",
)
parser.add_argument(
    "--alias",
    nargs=2,
    action="append",
    default=[],
    metavar=("SOURCE", "NAME"),
    help="Keep stable public links when the trial runner uses a new folder name.",
)
parser.add_argument(
    "--costs",
    type=Path,
    help="Sanitized provider cost totals for individual trial runs.",
)
parser.add_argument("--out", type=Path, required=True)
parser.add_argument("--delivery", type=Path, required=True)
args = parser.parse_args()
args.out.mkdir(parents=True, exist_ok=True)
args.delivery.mkdir(parents=True, exist_ok=True)


def read(path):
    return json.loads(path.read_text())


def write(path, data):
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n")


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def face(size):
    return ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", size)


def place(page, im, box):
    x, y, w, h = box
    pic = ImageOps.contain(im.convert("RGB"), (w, h))
    page.paste(pic, (x + (w - pic.width) // 2, y + (h - pic.height) // 2))


def place_drawing(page, image, box):
    # Preserve ink coverage when shrinking printed hairlines by 6–10x for a thumbnail.
    # The original PDF, full sheet and detail assets retain their original strokes.
    ratio = max(image.width / box[2], image.height / box[3])
    size = min(7, max(1, 2 * int(ratio / 2) + 1))
    widened = image
    for x, y in ((1, 0), (0, 1)):
        source = widened
        for offset in range(1, size // 2 + 1):
            widened = ImageChops.darker(
                widened, ImageChops.offset(source, x * offset, y * offset)
            )
            widened = ImageChops.darker(
                widened, ImageChops.offset(source, -x * offset, -y * offset)
            )
    place(page, widened, box)


def png(bitmap):
    return Image.frombytes("RGB", (bitmap.width, bitmap.height), bitmap.samples)


def auth_safe(value):
    if isinstance(value, dict):
        for key, child in value.items():
            if key.lower() in (
                "authorization",
                "apikey",
                "api_key",
                "reviewticket",
                "trialpass",
                "trialtoken",
                "sessionid",
            ):
                raise ValueError("Private authentication field in project")
            if (
                key == "finishedPreviewImageUrl"
                and isinstance(child, str)
                and child.startswith("data:image/png;base64,")
            ):
                continue
            auth_safe(child)
    elif isinstance(value, list):
        for item in value:
            auth_safe(item)
    elif isinstance(value, str) and re.search(
        r"data:image/|sk-(?:ant-|proj-)|Bearer [A-Za-z0-9._~-]{16,}", value, re.I
    ):
        raise ValueError(
            "Unexpected embedded reference image or credential in gallery input"
        )


def crop_studio(src, out):
    # The 1440 x 960 paid runner captures the same desktop layout for every
    # design. Preserve the full screenshot and crop its workspace in pixels.
    # No screenshot retouching or replacement with generated imagery.
    with Image.open(src) as studio:
        if studio.size != (1440, 960):
            raise ValueError(
                "Inspect and add the viewport bounds for this screen size before publishing."
            )
        view = studio.convert("RGB").crop((494, 336, 1107, 931))
        view.save(out)
        return view


def true_sheet(src, folder, project):
    with fitz.open(src) as doc:
        page_anchors = []
        for page in doc:
            textpage = page.get_textpage()
            anchors = []
            for piece in project["pieces"]:
                for hit in page.search_for(piece["name"], textpage=textpage):
                    if hit.y0 <= 65 or hit.y1 >= page.rect.height - 60:
                        continue
                    adjacent = fitz.Rect(
                        hit.x0 - 14, hit.y0 - 8, hit.x0 + 410, hit.y1 + 52
                    )
                    if re.search(
                        r"\bcut\s+\d",
                        page.get_textbox(adjacent, textpage=textpage),
                        re.I,
                    ):
                        anchors.append(hit)
            page_anchors.append(anchors)
        index = max(range(len(doc)), key=lambda i: len(page_anchors[i]))
        page = doc[index]
        sheet = png(page.get_pixmap(matrix=fitz.Matrix(0.55, 0.55), alpha=False))
        sheet.save(folder / "cutting.png")
        overview = sheet.convert("L")
        w, h = 505, 345
        candidates = page_anchors[index] or [
            fitz.Rect(x, y, x, y)
            for x in range(150, int(page.rect.width) - 150, 240)
            for y in range(185, int(page.rect.height) - 120, 190)
        ]

        def region(mark):
            x = min(max(25, mark.x0 - 0.33 * w), page.rect.width - w - 25)
            y = min(max(65, mark.y0 - 0.40 * h), page.rect.height - h - 60)
            return fitz.Rect(x, y, x + w, y + h)

        def ink(mark):
            clip = region(mark)
            thumb = overview.crop(tuple(round(n * 0.55) for n in clip))
            return 255 - ImageStat.Stat(thumb).mean[0]

        mark = max(candidates, key=ink)
        if ink(mark) < 0.25:
            raise ValueError("No actual printed cutting detail in " + str(src))
        clip = region(mark)
        detail = png(
            page.get_pixmap(
                matrix=fitz.Matrix(1.4, 1.4),
                clip=clip,
                alpha=False,
            )
        )
        detail.save(folder / "cutting-detail.png")
        return sheet, detail, index + 1, len(doc)


def sample(src, folder):
    receipt = read(src / "receipt.json")
    project = read(src / "pattern.json")
    meter = read(src / "pdf-measurements.json")
    auth_safe(project)
    draft = project["draftSpec"]["cloudDesign"]
    if not (
        receipt.get("provider") in ("openai", "anthropic")
        and receipt["provider"] == draft["provider"]
        and receipt.get("model") == draft["model"]
        and receipt["print"]["passed"]
        and meter["passed"]
    ):
        raise ValueError("Unverified source or print data in " + str(src))
    if receipt.get("briefDiscrepancies"):
        raise ValueError("Requested and generated measurements differ in " + str(src))
    folder.mkdir(parents=True, exist_ok=True)
    for original, new in [
        ("pattern-assembly.png", "studio.png"),
        ("pattern.pdf", "pattern-a0.pdf"),
        ("pattern.svg", "pattern.svg"),
        ("pdf-measurements.json", "pdf-measurements.json"),
    ]:
        shutil.copyfile(src / original, folder / new)
    # Keep the exact, reopenable input without bloating the Git checkout.
    (folder / "project.json.gz").write_bytes(
        gzip.compress((src / "pattern.json").read_bytes(), mtime=0)
    )
    view = crop_studio(src / "pattern-assembly.png", folder / "assembly.png")
    clean = {
        key: receipt[key]
        for key in (
            "brief",
            "request",
            "stage",
            "provider",
            "model",
            "outcome",
            "review",
            "print",
            "pieces",
            "physicallySewn",
            "briefDiscrepancies",
            "geometryChanged",
            "baselineHeightMm",
            "heightMm",
            "armCount",
            "armProfilesChanged",
            "measuredArmLengthChanges",
            "nominalArmChangesMm",
            "unchangedCurls",
            "unchangedBodyAndFace",
            "registeredArmQuarters",
            "bodyStationsChanged",
            "bodyDimensionsChanged",
            "pocketBefore",
            "pocketAfter",
        )
        if key in receipt
    }
    auth_safe(clean)
    write(folder / "receipt.json", clean)
    run = src.parents[1] if src.parent.name in ("openai", "anthropic") else src.parent
    for receipt_name, out_name in (
        ("case-budget.json", "budget.json"),
        ("cloudflare-usage.json", "provider-usage.json"),
    ):
        if (run / receipt_name).is_file():
            data = read(run / receipt_name)
            auth_safe(data)
            write(folder / out_name, data)
    sheet, detail, number, pages = true_sheet(src / "pattern.pdf", folder, project)
    if pages != meter["pageCount"]:
        raise ValueError("Mismatched page count")
    record = {
        "id": folder.name,
        "title": project["title"],
        "provider": draft["provider"],
        "model": draft["model"],
        "uniqueCuttingShapes": len(project["pieces"]),
        "fabricCuts": sum(p["cutQty"] for p in project["pieces"]),
        "pages": pages,
        "shownPage": number,
        "visualReview": clean["review"]["status"],
        "physicalSewTest": False,
        "outcome": receipt["outcome"],
        "projectSha256": sha(src / "pattern.json"),
        "pdfSha256": sha(src / "pattern.pdf"),
        "svgSha256": sha(src / "pattern.svg"),
        "studioSha256": sha(src / "pattern-assembly.png"),
        "sourceRun": src.parents[1].name
        if src.parent.name in ("anthropic", "openai")
        else src.parent.name,
    }
    page = Image.new("RGB", (1500, 1020), "#fcfaf8")
    draw = ImageDraw.Draw(page)
    draw.text((38, 26), project["title"], font=face(34), fill="#342932")
    draw.text(
        (39, 82),
        f"{draft['model']}   ·   {record['uniqueCuttingShapes']} cutting shapes   ·   Model visual review {record['visualReview'].replace('-', ' ')}",
        font=face(20),
        fill="#70485f",
    )
    place(page, view, (27, 140, 700, 770))
    place_drawing(page, sheet, (743, 128, 355, 800))
    place_drawing(page, detail, (1114, 300, 350, 310))
    draw.text((45, 938), "Studio assembly", font=face(21), fill="#624b5b")
    draw.text(
        (744, 938),
        f"A0 cutting PDF · page {number} of {pages}",
        font=face(19),
        fill="#624b5b",
    )
    draw.text((1118, 640), "Printed detail", font=face(18), fill="#624b5b")
    page.save(folder / "comparison.webp", quality=88)
    return record, page, view


def compare(folder, image_before, image_after):
    canvas = Image.new("RGB", (1300, 730), "#fcfaf8")
    d = ImageDraw.Draw(canvas)
    d.text((28, 20), "Original", font=face(30), fill="#342932")
    d.text((685, 20), "Revised", font=face(30), fill="#342932")
    place(canvas, image_before, (20, 84, 620, 600))
    place(canvas, image_after, (660, 84, 620, 600))
    canvas.save(folder / "before-after.webp", quality=89)


aliases = {Path(src).resolve(): name for src, name in args.alias}
if any(
    not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", name) for name in aliases.values()
):
    raise ValueError("Gallery aliases must be safe directory names.")
records, pages, views, attachments = [], [], [], []
for src in args.sample:
    name = aliases.get(src.resolve(), src.name)
    if any(r["id"] == name for r in records):
        raise ValueError("Duplicate project gallery slug.")
    folder = args.out / name
    record, page, view = sample(src, folder)
    records.append(record)
    pages.append(page)
    views.append(view)
    attachments.append((src, folder, name))
revisions = []
for before, after in args.revision:
    slug = "revision-" + (before.name if after.name == "revision" else after.name)
    if any(r["id"] == slug for r in revisions):
        raise ValueError("Duplicate revision slug.")
    folder = args.out / slug
    first, _, image_before = sample(before, folder / "before")
    last, _, image_after = sample(after, folder / "after")
    evidence = read(after / "receipt.json")
    if not evidence.get("geometryChanged") or first["svgSha256"] == last["svgSha256"]:
        raise ValueError("Revision lacks measured changed cutting geometry.")
    revisions.append(
        {"id": slug, "before": first, "after": last, "request": evidence["request"]}
    )
    compare(folder, image_before, image_after)
    shutil.copyfile(
        folder / "before-after.webp",
        args.delivery / f"Pattern-Engine-{slug}-before-after.webp",
    )
    for asset in ("arm-stitch-comparison.svg", "arm-stitch-comparison.png"):
        if (after / asset).is_file():
            shutil.copyfile(after / asset, folder / asset)
    attachments.extend(
        [
            (before, folder / "before", slug + "/before"),
            (after, folder / "after", slug + "/after"),
        ]
    )
previous = []
for src in args.previous:
    name = "previous-" + aliases.get(src.resolve(), src.name)
    if any(r["id"] == name for r in previous):
        raise ValueError("Duplicate previous gallery project.")
    folder = args.out / name
    record, _, old_view = sample(src, folder)
    featured = name.removeprefix("previous-")
    for current, new_view in zip(records, views):
        if current["id"] == featured:
            compare(folder, old_view, new_view)
            shutil.copyfile(
                folder / "before-after.webp",
                args.delivery / f"Pattern-Engine-{featured}-before-after.webp",
            )
    previous.append(record)
    attachments.append((src, folder, name))
costs = None
if args.costs:
    raw = read(args.costs)
    costs = {
        "currency": raw["currency"],
        "method": raw["method"],
        "trials": {
            key: {
                field: trial[field]
                for field in (
                    "provider",
                    "model",
                    "callCount",
                    "inputTokens",
                    "outputTokens",
                    "inferenceUSD",
                )
            }
            for key, trial in raw["trials"].items()
        },
    }
    auth_safe(costs)
    write(args.out / "costs.json", costs)
result = {
    "method": "Actual named-provider Studio screenshots, cropped assembly view, measured original PDF and vector files. No physical sewing tests.",
    "samples": records,
    "revisions": revisions,
    "previous": previous,
}
write(args.out / "results.json", result)
pages[0].save(
    args.delivery / "Pattern-Engine-live-Claude-gallery.pdf",
    save_all=True,
    append_images=pages[1:],
    resolution=116,
)
with zipfile.ZipFile(
    args.delivery / "Pattern-Engine-Claude-patterns.zip",
    "w",
    compression=zipfile.ZIP_DEFLATED,
    compresslevel=6,
) as bundle:
    for src, folder, name in attachments:
        for file in [
            "pattern.json",
            "pattern.pdf",
            "pattern.svg",
            "pdf-measurements.json",
            "pattern-assembly.png",
            "pattern-export.png",
        ]:
            bundle.write(src / file, name + "/" + file)
        bundle.write(folder / "receipt.json", name + "/receipt.json")
        for filename in ("budget.json", "provider-usage.json"):
            if (folder / filename).is_file():
                bundle.write(folder / filename, name + "/" + filename)
    rows = [
        "# Pattern Engine actual assembly and cutting files",
        "",
        "Unzip this folder. To reopen a design, open the Pattern Engine Library, choose Import project, and select its pattern.json. Open Assembly in Studio to rotate the pieces. The project, SVG and PDF can all be used offline.",
        "",
        "Each PDF contains its registration and calibration marks. Print at 100% scale on the stated A0 paper and measure the test square. Studio can re-export the same project on A4 or Letter. These are digital trials. Make a toile or stuffed sample before using final fabric.",
        "",
        "| Featured design | Assembly screenshot | Actual cutting PDF | Model visual review |",
        "| --- | --- | --- | --- |",
    ]
    for row in records:
        name = row["id"]
        rows.append(
            f"| {row['title']} | [Studio]({name}/pattern-assembly.png) | [A0 PDF]({name}/pattern.pdf) | {row['visualReview']} |"
        )
    rows.extend(
        [
            "",
            "Each case includes the original SVG and portable JSON, its complete print measurement report, a screenshot of export controls and the redacted model review. Revision folders contain the before and after projects. Superseded trials have the previous- prefix.",
            "",
            "See results.json for SHA-256 fingerprints of the unmodified files.",
        ]
    )
    if costs:
        rows.append(
            "See costs.json for real provider tokens and the corresponding standard-rate charges in US dollars."
        )
    bundle.writestr("README.md", "\n".join(rows) + "\n")
    for revision in revisions:
        slug = revision["id"]
        for asset in (
            "before-after.webp",
            "arm-stitch-comparison.svg",
            "arm-stitch-comparison.png",
        ):
            if (args.out / slug / asset).is_file():
                bundle.write(args.out / slug / asset, slug + "/" + asset)
    for row in previous:
        artifact = args.out / row["id"] / "before-after.webp"
        if artifact.is_file():
            bundle.write(artifact, row["id"] + "/before-after.webp")
    bundle.write(args.out / "results.json", "results.json")
    if (args.out / "hosted-cloudflare.json").is_file():
        bundle.write(args.out / "hosted-cloudflare.json", "hosted-cloudflare.json")
    if costs:
        bundle.write(args.out / "costs.json", "costs.json")
# The owner requested five objects; additional evaluated constructions have
# their own gallery PDF pages, measured cutting files and README links.
primary = list(zip(records, views))[:5]
board = Image.new("RGB", (1060, 91 + len(primary) * 239), "#fcfaf8")
paint = ImageDraw.Draw(board)
paint.text(
    (25, 16), "Pattern Engine · live Claude studio", font=face(30), fill="#342932"
)
paint.text(
    (26, 63),
    "Actual assembly screenshots and A0 cutting sheets",
    font=face(16),
    fill="#664c59",
)
for i, (row, view) in enumerate(primary):
    y = 96 + i * 239
    folder = args.out / row["id"]
    paint.text((25, y), row["title"], font=face(20), fill="#342932")
    place(board, view, (24, y + 32, 464, 195))
    with Image.open(folder / "cutting.png") as image:
        place_drawing(board, image, (494, y + 32, 227, 195))
    with Image.open(folder / "cutting-detail.png") as image:
        place_drawing(board, image, (730, y + 32, 306, 195))
board.save(args.out / "five-patterns.webp", quality=92)
shutil.copyfile(
    args.out / "five-patterns.webp",
    args.delivery / "Pattern-Engine-live-five-patterns.webp",
)
print(
    f"{len(records)} measured provider samples, {len(revisions)} measured revision pairs and {sum(r['pages'] for r in records)} PDF pages."
)
