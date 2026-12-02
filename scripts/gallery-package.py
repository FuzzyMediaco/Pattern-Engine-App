"""Package real assembly renders, cut sheets and measurements produced by campaign.mjs."""

import argparse
import base64
import hashlib
import io
import json
import re
import shutil
import zipfile
from pathlib import Path

import fitz
from PIL import Image, ImageDraw, ImageFont, ImageOps

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument(
    "--campaign", type=Path, action="append", required=True, help="A campaign directory containing after/."
)
parser.add_argument("--out", type=Path, required=True)
parser.add_argument("--delivery", type=Path, required=True)
args = parser.parse_args()
args.out.mkdir(parents=True, exist_ok=True)
args.delivery.mkdir(parents=True, exist_ok=True)

INK, ACCENT, PAPER = "#332b30", "#754b63", "#fffdfb"


def font(n, bold=False):
    return ImageFont.truetype(
        "/usr/share/fonts/truetype/dejavu/DejaVuSans" + ("-Bold" if bold else "") + ".ttf", n
    )


def raster(page, width, clip=None):
    rect = clip or page.rect
    scale = width / rect.width
    pix = page.get_pixmap(matrix=fitz.Matrix(scale, scale), clip=rect, alpha=False)
    return Image.frombytes("RGB", (pix.width, pix.height), pix.samples)


def title(draw, xy, text, size=24):
    draw.text(xy, text, font=font(size, True), fill=INK)


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def project_view(case):
    project = json.loads((case / "project.json").read_text())
    image = project["finishedPreviewImageUrl"]
    if not image.startswith("data:image/png;base64,"):
        raise ValueError("Missing actual projected assembly for " + case.name)
    assembly = Image.open(io.BytesIO(base64.b64decode(image.split(",", 1)[1], validate=True))).convert(
        "RGB"
    )
    return project, assembly


records = []
gallery_pages = []


def package(case):
    project, assembly = project_view(case)
    source = case / "tiled-a0.pdf"
    measurements = json.loads((case / "pdf-measurements.json").read_text())
    if not measurements["passed"]:
        raise ValueError(case.name + " failed PDF metrology")
    slug = case.name.lower()
    studio_name = slug + "-studio.png"
    studio_path = args.out / studio_name
    receipt = json.loads((case / "studio-capture.json").read_text())
    if receipt["projectSha256"] != sha(case / "project.json") or receipt["studioSha256"] != sha(
        studio_path
    ):
        raise ValueError(case.name + " studio screenshot needs to be recaptured for this project")
    assembly.save(args.out / (slug + "-assembly.png"))
    pdf_name = slug + "-a0.pdf"
    shutil.copyfile(source, args.out / pdf_name)
    with fitz.open(source) as document:
        page = document[0]
        page_image = raster(page, 720)
        blocks = page.get_text("blocks")
        # Use a real piece label. A stitched edge and the scale legend are often on different sheets.
        candidates = [
            (pg, block)
            for pg in document
            for block in pg.get_text("blocks")
            if re.search(r"\bCut\s+[1-9]", block[4], re.IGNORECASE)
        ]
        detail_page, selected = next(iter(candidates), (page, blocks[0]))
        x, y = selected[0], selected[1]
        crop = fitz.Rect(
            max(0, x - 90),
            max(0, y - 95),
            min(detail_page.rect.width, x + 350),
            min(detail_page.rect.height, y + 290),
        )
        detail = raster(detail_page, 620, crop)
        sheet = Image.new("RGB", (1440, 1120), PAPER)
        draw = ImageDraw.Draw(sheet)
        title(draw, (35, 24), project["title"], 30)
        draw.text(
            (35, 72),
            f"A0 sheet 1 of {len(document)}  ·  Print the PDF at 100%",
            font=font(20),
            fill=ACCENT,
        )
        thumb = ImageOps.contain(page_image, (695, 978))
        sheet.paste(thumb, (35, 110))
        title(draw, (764, 110), "Cutting detail", 24)
        draw.text(
            (764, 148), f"Enlargement from sheet {detail_page.number + 1}", font=font(17), fill=ACCENT
        )
        sheet.paste(detail, (764, 195))
        calibration = measurements["calibration"][0]
        draw.text(
            (764, 985),
            f"Measured test square  {calibration['widthMm']:g} × {calibration['heightMm']:g} mm",
            font=font(19),
            fill=INK,
        )
        draw.text(
            (764, 1025),
            f"{len(measurements['pieces'])} digital cut contours checked",
            font=font(17),
            fill=ACCENT,
        )
        sheet.save(args.out / (slug + "-cutting.png"))
        summary = Image.new("RGB", (1440, 1050), PAPER)
        d = ImageDraw.Draw(summary)
        title(d, (32, 28), project["title"], 34)
        d.text(
            (32, 87),
            "Local construction sample  ·  Actual project assembly and A0 export",
            font=font(20),
            fill=ACCENT,
        )
        with Image.open(studio_path) as studio:
            assembly_thumb = ImageOps.contain(studio.convert("RGB"), (700, 495))
        summary.paste(assembly_thumb, (32, 174))
        drawing_thumb = ImageOps.contain(page_image, (610, 812))
        summary.paste(drawing_thumb, (785, 146))
        title(d, (32, 693), "Construction check", 24)
        graph = project["constructionGraph"]["sizes"][0]
        values = [
            f"{len(project['pieces'])} cutting shapes · {sum(p['cutQty'] for p in project['pieces'])} physical pieces",
            f"{len(graph['joins'])} seam connections · {len(document)} A0 sheets",
            f"100 mm calibration square measured {calibration['widthMm']:g} × {calibration['heightMm']:g} mm",
        ]
        for i, line in enumerate(values):
            d.text((32, 743 + i * 38), line, font=font(19), fill=INK)
        note = (
            "Schematic panel placement"
            if case.name in {"FOUR-COLOUR-SHARK", "TAILORED-BLAZER"}
            else "Approximate digital assembly"
        )
        d.text((32, 926), note + " · Physical sample pending", font=font(17), fill=ACCENT)
        summary.save(args.out / (slug + "-comparison.webp"), quality=88)
        gallery_pages.append(summary)
        record = {
            "id": case.name,
            "title": project["title"],
            "provenance": "Locally authored acceptance sample; no external inference",
            "assembly": slug + "-assembly.png",
            "renderMethod": "Pattern Engine projection of the same assembly meshes used in the three-dimensional viewer",
            "renderLimit": note,
            "print": pdf_name,
            "cutting": slug + "-cutting.png",
            "pageCount": len(document),
            "shapeCount": len(project["pieces"]),
            "physicalCuts": sum(p["cutQty"] for p in project["pieces"]),
            "seamConnections": len(graph["joins"]),
            "testSquareMm": [calibration["widthMm"], calibration["heightMm"]],
            "maximumMeasuredCutErrorMm": max(p["maxErrorMm"] for p in measurements["pieces"]),
            "pdfScaleAndContoursPassed": measurements["passed"],
            "physicallySewn": False,
            "projectSha256": sha(case / "project.json"),
            "pdfSha256": sha(source),
            "svgSha256": sha(case / "pattern.svg"),
            "techPackSha256": sha(case / "tech-pack.pdf"),
        }
        if project["draftSpec"].get("cloudDesign", {}).get("provider"):
            raise ValueError(
                "Save and verify the external inference receipt for this project before labelling its provenance"
            )
        record.update(studio=studio_name, studioSha256=receipt["studioSha256"])
        records.append(record)


cases = {
    case.name: case
    for campaign in args.campaign
    for case in (campaign / "after").iterdir()
    if (case / "project.json").is_file()
}
order = ["OCTOPUS", "BOMBER-JACKET", "FITTED-WEDDING-DRESS", "FOUR-COLOUR-SHARK", "TAILORED-BLAZER"]
for name in sorted(cases, key=lambda k: order.index(k) if k in order else 99):
    package(cases[name])
(args.out / "results.json").write_text(json.dumps(records, indent=2) + "\n")
gallery_pages[0].save(
    args.delivery / "Pattern-Engine-construction-gallery.pdf",
    save_all=True,
    append_images=gallery_pages[1:],
    resolution=145,
)
sheet = Image.new("RGB", (1000, 120 + 250 * len(records)), PAPER)
draw = ImageDraw.Draw(sheet)
title(draw, (30, 22), "Pattern Engine · construction samples", 32)
draw.text(
    (30, 70),
    "Studio rendering and actual A0 export · Local drafts · Physical samples pending",
    font=font(18),
    fill=ACCENT,
)
for index, row in enumerate(records):
    top = 114 + 250 * index
    title(draw, (30, top), row["title"], 22)
    with Image.open(args.out / row["studio"]) as opened:
        preview = ImageOps.contain(opened.convert("RGB"), (455, 195))
    sheet.paste(preview, (30, top + 35))
    with Image.open(args.out / row["cutting"]) as opened:
        print_detail = ImageOps.contain(opened.crop((35, 110, 730, 1088)), (210, 195))
        label_detail = ImageOps.contain(opened.crop((764, 195, 1384, 675)), (235, 195))
    sheet.paste(print_detail, (515, top + 35))
    sheet.paste(label_detail, (690, top + 35))
sheet.save(args.delivery / "Pattern-Engine-five-samples.webp", quality=92)
with zipfile.ZipFile(
    args.delivery / "Pattern-Engine-cutting-files.zip", "w", compression=zipfile.ZIP_DEFLATED
) as archive:
    for row in records:
        case = cases[row["id"]]
        for name in (
            "tiled-a0.pdf",
            "project.json",
            "pattern.svg",
            "tech-pack.pdf",
            "pdf-measurements.json",
        ):
            archive.write(case / name, arcname=case.name + "/" + name)
        for name in ("assembly", "studio", "cutting"):
            archive.write(args.out / row[name], arcname=case.name + "/" + row[name])
    archive.write(args.out / "results.json", arcname="results.json")
print("Packaged", len(records), "verified PDFs and matching assemblies.")
