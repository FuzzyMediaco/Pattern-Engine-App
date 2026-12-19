"""Measure downloaded Pattern Engine sheets from their painted PDF paths and page images.

Drafted outlines come from the project. SVG supplies only placement and cut-pen
identification. PDF paths are read independently by MuPDF, clipped to each page's
actual clipping stack and registered back together through the printed tile frame.
Requires: python -m pip install -r scripts/requirements-pdf-qa.txt
"""
import argparse
import hashlib
import json
import math
import re
from pathlib import Path
import xml.etree.ElementTree as ET

import pymupdf as fitz
import numpy as np
from PIL import Image, ImageDraw
from scipy.spatial import cKDTree
from svgpathtools import parse_path

MM = 25.4 / 72
TILE_OVERLAP = 5.0
SAMPLE_MM = 0.25
FLOAT = r"[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?"
TILE = re.compile(r"(US Letter|A4|A0)\s+([A-Z]+)([1-9]\d*)\s*\|")
METHOD = ("Rendered cover at 8 pixels/mm for calibration. Reassembled clipped, painted PDF "
          "vector stroke centerlines in physical millimetres using measured registration frames. "
          "Rasterized each occupied cutting-pen region at 8 pixels/mm and combined actual painted pixel bounds in registered sheet coordinates. Compared each cutting contour to its independently evaluated project SVG path. "
          "Dashed strokes are measured along their underlying centerline.")


def rect_mm(rect):
    return np.array([rect.x0, rect.y0, rect.x1, rect.y1], dtype=float) * MM


def rgb(value):
    if not value:
        return None
    if value.startswith('#') and len(value) in (4, 7):
        value = value[1:]
        if len(value) == 3:
            value = ''.join(c*2 for c in value)
        return tuple(int(value[i:i+2], 16)/255 for i in (0, 2, 4))
    if value in ('black', 'white'):
        return (0,)*3 if value == 'black' else (1,)*3
    return None


def trace_pdf_item(item):
    """Connected short line segments in PDF page coordinates, without creating fictitious links."""
    mode = item[0]
    if mode in ('re', 'qu'):
        q = item[1]
        coords = [q.tl, q.tr, q.br, q.bl, q.tl] if mode == 're' else [q.ul, q.ur, q.lr, q.ll, q.ul]
        points = np.asarray([tuple(p) for p in coords], dtype=float) * MM
        return points[:-1], points[1:]
    if mode == 'l':
        points = np.asarray([tuple(p) for p in item[1:]], dtype=float) * MM
        return points[:1], points[1:]
    if mode == 'c':
        points = np.asarray([tuple(p) for p in item[1:]], dtype=float) * MM
        # Subdivide actual cubic Beziers. Control-polygon length bounds chord length.
        length = np.linalg.norm(np.diff(points, axis=0), axis=1).sum()
        t = np.linspace(0, 1, max(2, math.ceil(length / 0.45) + 1))[:, None]
        a, b, c, d = points
        values = (1-t)**3*a + 3*t*(1-t)**2*b + 3*t*t*(1-t)*c + t**3*d
        return values[:-1], values[1:]
    return np.empty((0, 2)), np.empty((0, 2))


def clip_segments(a, b, rect):
    delta = b - a
    low, high = np.zeros(len(a)), np.ones(len(a))
    valid = np.ones(len(a), dtype=bool)
    for axis in (0, 1):
        stationary = np.abs(delta[:, axis]) < 1e-10
        valid &= ~(stationary & ((a[:, axis] < rect[axis]) | (a[:, axis] > rect[axis+2])))
        denom = np.where(stationary, 1.0, delta[:, axis])
        first, second = (rect[axis]-a[:, axis])/denom, (rect[axis+2]-a[:, axis])/denom
        low = np.maximum(low, np.where(stationary, 0, np.minimum(first, second)))
        high = np.minimum(high, np.where(stationary, 1, np.maximum(first, second)))
    valid &= low <= high
    return a[valid]+delta[valid]*low[valid,None], a[valid]+delta[valid]*high[valid,None]


def samples(a, b):
    if not len(a):
        return np.empty((0,2))
    delta = b-a
    divisions = np.maximum(1,np.ceil(np.linalg.norm(delta,axis=1)/SAMPLE_MM)).astype(np.int64)
    sizes = divisions+1
    # Independent segments include both endpoints. Vectorized construction avoids
    # one Python interpolation per two-millimetre native curve subdivision.
    offsets = np.cumsum(sizes)-sizes
    t = (np.arange(sizes.sum())-np.repeat(offsets,sizes))/np.repeat(divisions,sizes)
    return np.repeat(a,sizes,axis=0)+np.repeat(delta,sizes,axis=0)*t[:,None]


def projected_bounds(points):
    return np.concatenate([points.min(axis=0), points.max(axis=0)])


def measure_calibration(page):
    squares = []
    for draw in page.get_drawings():
        items = draw['items']
        if len(items) == 1 and items[0][0] == 're' and draw.get('color') is not None:
            bounds = rect_mm(items[0][1])
            w, h = bounds[2:]-bounds[:2]
            if min(w,h) >= 23 and abs(w-h) < 3:
                squares.append(bounds)
    # A true cover contains two intentionally overlapping squares. Map cells are disjoint.
    pair = None
    for i, a in enumerate(squares):
        for b in squares[i+1:]:
            extent = np.minimum(a[2:], b[2:]) - np.maximum(a[:2], b[:2])
            if min(extent) > 22:
                pair = sorted([a,b], key=lambda r: r[2]-r[0])
                break
        if pair:
            break
    targets = [100.0, 101.6]
    if not pair:
        return [dict(targetMm=t, widthMm=None, heightMm=None, passed=False) for t in targets]
    # Full A0 at this resolution is >60 MP. Crop to the square group.
    bounds = projected_bounds(np.concatenate([np.reshape(b,(2,2)) for b in pair]))
    area = fitz.Rect(*(bounds + [-2,-2,2,2])) / MM
    pixels_per_mm = 8
    pix = page.get_pixmap(matrix=fitz.Matrix(pixels_per_mm*MM,pixels_per_mm*MM), clip=area, colorspace=fitz.csGRAY)
    gray = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height,pix.width)

    def edge(position, cross_positions, axis):
        center = position * pixels_per_mm - (pix.x if axis==0 else pix.y)
        index = int(round(center))
        values = []
        for cross in cross_positions:
            row = int(cross * pixels_per_mm - (pix.y if axis==0 else pix.x))
            line = gray[row,:] if axis == 0 else gray[:,row]
            x = np.arange(max(0,index-4),min(len(line),index+5))
            ink = np.maximum(0.0, 235 - line[x].astype(float))
            if ink.max() > 35:
                values.append(float(np.dot(x+0.5,ink)/ink.sum()))
        return float(np.median(values)) if len(values) >= 4 else float('nan')

    results = []
    for target, (x0,y0,x1,y1) in zip(targets,pair):
        v = np.linspace(0.23, 0.79, 9)
        ys, xs = y0+v*(y1-y0), x0+v*(x1-x0)
        width = (edge(x1,ys,0)-edge(x0,ys,0))/pixels_per_mm
        height = (edge(y1,xs,1)-edge(y0,xs,1))/pixels_per_mm
        results.append(dict(targetMm=target, widthMm=round(width,3) if math.isfinite(width) else None,
                            heightMm=round(height,3) if math.isfinite(height) else None,
                            passed=bool(math.isfinite(width) and math.isfinite(height) and max(abs(width-target),abs(height-target)) <= 0.25)))
    return results


def emitted_paths(pdf, issues):
    paths = []
    tile_positions = set()
    for page in pdf:
        text = page.get_text()
        tile = TILE.search(text)
        if not tile:
            if page.number != 0 and not text.startswith('Pattern tile map'):
                issues.append(f'Cannot locate tile identifier on page {page.number+1}.')
            continue
        paper, row, col = tile.groups()
        coord = (row, col)
        if coord in tile_positions:
            issues.append(f'Duplicate tile {row}{col}.')
        tile_positions.add(coord)
        paper_size = {'US Letter': (215.9,279.4), 'A4': (210,297), 'A0': (841,1189)}[paper]
        width, height = paper_size
        if max(abs(page.rect.width*MM-width), abs(page.rect.height*MM-height)) > 0.25:
            issues.append(f'Incorrect media size on tile {row}{col}.')
        draws = page.get_drawings(extended=True)
        frame = None
        for d in draws:
            if d['type'] != 's' or d.get('level',0)!=0 or len(d['items'])!=1 or d['items'][0][0]!='re':
                continue
            b = rect_mm(d['items'][0][1])
            if b[2]-b[0] > width*0.8 and b[3]-b[1] > height*0.8:
                frame = b
                break
        if frame is None:
            issues.append(f'No registration border found on tile {row}{col}.')
            continue
        if max(abs(frame-np.array([12,12,width-12,height-12]))) > 0.25:
            issues.append(f'Registration border is displaced on tile {row}{col}.')
        ri = 0
        for char in row:
            ri = ri*26 + ord(char) - 64
        shift = np.array([(int(col)-1)*(width-24-TILE_OVERLAP), (ri-1)*(height-24-TILE_OVERLAP)]) - frame[:2]
        clips = []
        for d in draws:
            level = d.get('level', 0)
            clips = clips[:level]
            if d['type'] == 'clip':
                parent = clips[-1] if clips else frame
                region = rect_mm(d['scissor'])
                clips.append(np.r_[np.maximum(region[:2],parent[:2]),np.minimum(region[2:],parent[2:])])
                continue
            if not level or d['type'] not in ('s', 'fs') or d.get('color') is None:
                continue
            region = clips[-1] if clips else frame
            if np.any(region[2:] < region[:2]):
                continue
            if not d['items']:
                continue
            segments = [trace_pdf_item(x) for x in d['items']]
            a = np.concatenate([s[0] for s in segments]); b = np.concatenate([s[1] for s in segments])
            if not len(a):
                continue
            full = projected_bounds(np.concatenate([a,b])+shift)
            a,b = clip_segments(a,b,region)
            if len(a):
                paths.append((full, np.asarray(d['color']), float(d['width'])*MM, a+shift, b+shift, f'{row}{col}',page.number,shift,frame))
    stated = re.search(r'tile grid\s*[·.]?\s*(\d+)\s+sheets?\b',pdf[0].get_text(),re.I)
    if stated and len(tile_positions) != int(stated.group(1)):
        issues.append('The printed tile count differs from the sheet map.')
    if not paths:
        issues.append('No clipped pattern strokes found on labelled sheets.')
    return paths


def part_positions(svg):
    root = ET.parse(svg).getroot()
    if not root.get('width','').endswith('mm') or not root.get('height','').endswith('mm'):
        raise ValueError('Standalone SVG has no physical millimetre dimensions.')
    box = [float(v) for v in root.get('viewBox','').split()]
    if not np.allclose(box,[0,0,float(root.get('width')[:-2]),float(root.get('height')[:-2])], atol=0.01):
        raise ValueError('SVG viewBox scale is not 1 mm per unit.')
    result = {}
    for group in root.findall('{*}g'):
        key = group.get('data-piece-key')
        if not key:
            continue
        transform = re.fullmatch(r'translate\(\s*('+FLOAT+r')[,\s]+('+FLOAT+r')\s*\)',group.get('transform',''))
        if not transform or key in result:
            raise ValueError(f'Missing placement or duplicate piece {key}.')
        result[key] = (np.array(list(map(float,transform.groups()))),group)
    return result


def expected_points(path, position):
    parsed = parse_path(path)
    chunks = []
    for seg in parsed:
        # Parameter sampling is denser on Beziers to bound distance between samples.
        n = max(2, math.ceil(seg.length() / (SAMPLE_MM/2)))
        z = np.array([seg.point(t) for t in np.linspace(0,1,n+1)])
        chunks.append(np.column_stack((z.real,z.imag))+position)
    xmin,xmax,ymin,ymax = parsed.bbox()
    return np.concatenate(chunks), np.array([xmin,ymin,xmax,ymax])+np.tile(position,2)


def paint_for(group, target):
    cut_colors = []
    for path in group.findall('.//{*}path'):
        if path.get('d') == target or 'sa' in (path.get('class') or '').split():
            ink = rgb(path.get('stroke',''))
            if ink is not None:
                cut_colors.append(ink)
    return cut_colors


def raster_bounds(pdf, selected):
    """Reassemble actual painted pixel coordinates for each occupied tile region.
    The centerline mask selects the cut pen and excludes nearby writing. A missing
    stroke paints no pixels; we never synthesize its ink from the project or SVG.
    Subdivide large A0 regions to keep memory bounded.
    """
    ppm = 8
    result = np.array([np.inf,np.inf,-np.inf,-np.inf])
    line_widths = []
    for tile_records in selected.values():
        page_no,shift,frame = tile_records[0][-3:]
        bounds = projected_bounds(np.concatenate([v for a,b in [(rec[3],rec[4]) for rec in tile_records] for v in (a,b)])-shift)
        page_lo = np.maximum(bounds[:2]-2, frame[:2])
        page_hi = np.minimum(bounds[2:]+2, frame[2:])
        page = pdf[page_no]
        for x0 in np.arange(page_lo[0],page_hi[0],220):
            for y0 in np.arange(page_lo[1],page_hi[1],220):
                rect = np.array([x0,y0,min(x0+220,page_hi[0]),min(y0+220,page_hi[1])])
                pix = page.get_pixmap(matrix=fitz.Matrix(ppm*MM,ppm*MM),clip=fitz.Rect(*rect)/MM, colorspace=fitz.csRGB,alpha=False)
                if not pix.width or not pix.height:
                    continue
                colors = np.frombuffer(pix.samples,dtype=np.uint8).reshape(pix.height,pix.width,3)
                pixel_origin = np.array([pix.x,pix.y])
                for _, pen, width, a,b, *_ in tile_records:
                    active = np.all(np.maximum(a,b)-shift >= rect[:2]-1,axis=1) & np.all(np.minimum(a,b)-shift <= rect[2:]+1,axis=1)
                    if not active.any():
                        continue
                    mask = Image.new('1',(pix.width,pix.height))
                    draw = ImageDraw.Draw(mask)
                    start = np.rint((a[active]-shift)*ppm-pixel_origin-.5).astype(int)
                    end = np.rint((b[active]-shift)*ppm-pixel_origin-.5).astype(int)
                    for begin,finish in zip(start,end):
                        draw.line((int(begin[0]),int(begin[1]),int(finish[0]),int(finish[1])),fill=1,width=max(3,int(np.ceil((width+.55)*ppm))))
                    yy,xx = np.where(np.asarray(mask))
                    if not len(xx):
                        continue
                    # White-paper antialiasing puts a cut-pen pixel on the RGB line from
                    # white to the recorded PDF pen. Allow two 8-bit rounding levels in
                    # each channel. A gray leader or mauve transfer label can look equally
                    # dark while falling several RGB levels off this line.
                    px = colors[yy,xx].astype(float)/255
                    ink = 1-np.clip(pen,0,1)
                    coverage = np.sum((1-px)*ink, axis=1) / max(1e-9,np.dot(ink,ink))
                    residual = np.max(abs((1-px)-coverage[:,None]*ink),axis=1)
                    keep = (coverage>=.48)&(residual*255<=2)
                    if not keep.any():
                        continue
                    px_bounds = np.array([xx[keep].min(),yy[keep].min(),xx[keep].max()+1,yy[keep].max()+1])
                    sheet = (px_bounds+np.tile(pixel_origin,2))/ppm+np.tile(shift,2)
                    result[:2] = np.minimum(result[:2],sheet[:2])
                    result[2:] = np.maximum(result[2:],sheet[2:])
                    line_widths.append(width)
    if not line_widths:
        return None
    return result,float(np.median(line_widths))


def matching_pair(a, b):
    """Shared paper allows distinct names and seam IDs, never different cuts or transfers."""
    def mark_key(mark):
        label = mark.get('label','')
        if mark.get('kind') in ('notch','placement') and re.fullmatch(r'S\d+[ab]?( [AB])?',label):
            return dict(mark,label=re.sub(r'^S\d+[ab]?', 'S', label))
        return mark

    def equal(x, y):
        if isinstance(x, dict) and isinstance(y, dict):
            x, y = mark_key(x), mark_key(y)
            return x.keys()==y.keys() and all(equal(x[k],y[k]) for k in x)
        if isinstance(x, list) and isinstance(y, list):
            return len(x)==len(y) and all(equal(p,q) for p,q in zip(x,y))
        if isinstance(x,(float,int)) and isinstance(y,(float,int)):
            return abs(x-y)<=1e-6
        return x==y

    def printed(piece):
        return {k:v for k,v in piece.items() if k not in ('name','pieceKey','assembly3D')}

    return (a['cutQty']==1 and not a.get('mirror') and not a.get('cutOnFold') and
            not a.get('catalogDrawing') and equal(printed(a),printed(b)))


def registered_text(doc, painted):
    """Reassemble actual characters from inside the measured tile borders.
    A copy key may straddle sheets. Deduplicate glyphs printed in a 5 mm overlap.
    """
    rows = {}
    frames = {r[6]:(r[7],r[8]) for r in painted}
    for index,(shift,frame) in frames.items():
        page = doc[index]
        clip = fitz.Rect(*frame)/MM
        raw = page.get_text('rawdict',clip=clip,flags=fitz.TEXTFLAGS_RAWDICT & ~fitz.TEXT_PRESERVE_IMAGES)
        for block in raw['blocks']:
            for line in block.get('lines',[]):
                for span in line['spans']:
                    for glyph in span['chars']:
                        x,y = np.array(glyph['origin'])*MM+shift
                        rows.setdefault(round(float(y),2),[]).append((float(x),glyph['c']))
    return rows


def copy_key_present(rows, number, x, y, members):
    expected = [f'Shared {number} · Cut 2 · Use marks before / after slash']
    expected += [f"{i}. {p['name']} · {p['pieceKey']}" for i,p in enumerate(members,1)]

    def read(baseline):
        chars = sorted(c for level,row in rows.items() if abs(level-baseline)<.05 for c in row)
        result = ''
        prev = -math.inf
        for left,c in chars:
            if left<x-.05 or left-prev<.05:
                continue
            if not result and left>x+.05:
                return ''
            result += c
            prev = left
        return result

    # The copy key is printed below this template, left-aligned with its origin.
    bottom = y+members[0]['heightMm']
    return any(bottom < base < bottom+max(40,bottom-y) and
               all(read(base+5*i).startswith(text) for i,text in enumerate(expected))
               for base in rows)


def kit_placements(project, manifest, svg, pdf, doc, placements, painted):
    """Check a kit's board without assuming the editable SVG shares its layout.
    Only replace the positions, never the project contours or the measured PDF ink.
    """
    issue = manifest['issue']
    saved = (project.get('atelier') or {}).get('record') or {}
    if (manifest['version']!=2 or not issue or saved.get('issue',issue)!=issue or
            ET.parse(svg).getroot().get('data-issue')!=issue or
            any('Issue '+issue not in page.get_text() for page in doc)):
        raise ValueError('Project, kit, SVG or printed issue differs.')
    for source,prefix in ((pdf,'03-pattern-'),(svg,'04-vector-')):
        entries = [f for f in manifest['files'] if f['path'].startswith(prefix)]
        if len(entries)!=1 or hashlib.sha256(source.read_bytes()).hexdigest()!=entries[0]['sha256']:
            raise ValueError(f'Kit hash mismatch for {source.name}.')
    paired = manifest['pairedPrint']
    if not isinstance(paired,bool) or (' / paired' if paired else ' / separate') not in doc[0].get_text():
        raise ValueError('PDF template setting differs from the kit.')
    pieces = {q['pieceKey']:q for q in project['pieces']}
    if set(pieces)!=set(placements) or len(pieces)!=len(project['pieces']):
        raise ValueError('SVG and draft piece inventories differ.')
    board = manifest['board']
    tiles = {t['code']:t for t in board['tiles']}
    if len(tiles)!=len(board['tiles']) or set(tiles)!={m[2]+m[3] for p in doc if (m:=TILE.search(p.get_text()))}:
        raise ValueError('Printed sheets differ from the kit tile map.')
    for rec in painted:
        tile = tiles[rec[5]]
        if not np.allclose(rec[7]+rec[8][:2],[tile['left'],tile['top']],atol=.01,rtol=0):
            raise ValueError('The registered PDF tile and the kit origin differ.')
    result,masters = {},{}
    origins = set()
    pairs = 0
    rows = None
    for number,template in enumerate(board['templates'],1):
        origin = np.array([template['x'],template['y']],dtype=float)
        parts = template['parts']
        if (not np.isfinite(origin).all() or tuple(origin) in origins or
                not 1<=len(parts)<=(2 if paired else 1) or template['id']!=parts[0]['id']):
            raise ValueError('Invalid or repeated paper template.')
        origins.add(tuple(origin))
        for part in parts:
            key = part['id']
            q = pieces.get(key)
            if (not q or key in result or q['cutQty']!=part['count'] or
                    any(bool(q.get(a))!=bool(part.get(b)) for a,b in
                        [('mirror','mirror'),('cutOnFold','fold'),('flipForLayout','flipForLayout')])):
                raise ValueError(f'Incorrect template inventory or orientation for {key}.')
            xy,group = placements[key]
            if not paired and not np.allclose(xy,origin,atol=.01,rtol=0):
                raise ValueError(f'Separate print and SVG disagree on the position of {key}.')
            if (group.get('data-cut-qty')!=str(q['cutQty']) or
                    not paint_for(group,q['seamAllowancePathD'] or q['pathD'])):
                raise ValueError(f'Standalone SVG quantity or cutting path differs for {key}.')
            masters[key] = template['id']
            result[key] = (origin,group)
        if len(parts)==2:
            pair = [pieces[part['id']] for part in parts]
            if not matching_pair(*pair):
                raise ValueError(f"Different shapes or transfers share template {template['id']}.")
            if rows is None:
                rows = registered_text(doc,painted)
            if not copy_key_present(rows,number,*origin,pair):
                raise ValueError(f"Missing printed copy key for shared template {template['id']}.")
            pairs += 1
    if set(result)!=set(pieces):
        raise ValueError('The board omits a project piece.')
    return result,masters,dict(issue=issue,templates=len(origins),sharedTemplates=pairs,
                               physicalCuts=sum(q['cutQty'] for q in pieces.values()))


def measure_project(project, svg, pdf, manifest=None):
    issues = []
    project = json.loads(project.read_text())
    placements = part_positions(svg)
    with fitz.open(pdf) as doc:
        calibration = measure_calibration(doc[0])
        painted = emitted_paths(doc, issues)
        page_count = len(doc)
        if manifest is not None:
            try:
                placements,masters,board = kit_placements(project,manifest,svg,pdf,doc,placements,painted)
            except (ValueError,KeyError,TypeError,IndexError) as exc:
                return dict(passed=False,method=METHOD,pageCount=page_count,calibration=calibration,
                            pieces=[],issues=[*issues,'Kit registration failed: '+str(exc)])
    with fitz.open(pdf) as raster_document:
        result = finish_measurement(project, placements, painted, raster_document, calibration, page_count, issues)
    if manifest is not None:
        result['board'] = board
        for piece in result['pieces']:
            piece['paperTemplate'] = masters[piece['pieceKey']]
        result['method'] += ' Registered the PDF at verified kit origins. Shared masters checked against both member outlines, transfer geometry and printed copy keys.'
    return result


def finish_measurement(project, placements, painted, raster_document, calibration, page_count, issues):
    pieces = []
    for piece in project['pieces']:
        key = piece['pieceKey']
        out = dict(pieceKey=key, name=piece['name'], passed=False, widthMm=None,heightMm=None,maxErrorMm=None)
        if key not in placements:
            out['reason'] = 'No SVG placement for this project piece.'
            pieces.append(out)
            continue
        position, group = placements[key]
        path = piece['seamAllowancePathD'] or piece['pathD']
        sources, expected = expected_points(path, position)
        w,h = expected[2:]-expected[:2]
        out.update(expectedWidthMm=round(w,3),expectedHeightMm=round(h,3))
        colors = paint_for(group,path)
        tree = cKDTree(sources)
        candidate_points = []
        tiles = set()
        selected = {}
        # Classify the ACTUAL print strokes by their pen, piece position and shape.
        # This broad capture admits scale/offset errors much larger than the pass tolerance.
        capture = max(3.0,0.025*max(w,h))
        for rec in painted:
            full, color, width, a,b, tile = rec[:6]
            if np.any(full[:2] < expected[:2]-capture) or np.any(full[2:] > expected[2:]+capture):
                continue
            if colors and all(np.max(np.abs(color-np.array(c))) > 0.015 for c in colors):
                continue
            if width <= 0 or width > 3:
                continue
            cloud = samples(a,b)
            probe = cloud[::max(1,len(cloud)//80)]
            distances = tree.query(probe)[0]
            if np.percentile(distances,85) > capture:
                continue
            # Exclude nearby labels/registration marks or a second unrelated outline.
            # When pen data survives in the SVG, independently check shape proximity
            # at tighter resolution instead of folding incidental nearby ink into its bounds.
            if np.percentile(distances,85) > 0.5 and np.max(full[2:]-full[:2]) < min(w,h)*0.2:
                continue
            tiles.add(tile)
            selected.setdefault(tile,[]).append(rec)
            candidate_points.append(cloud)
        if not candidate_points:
            out['reason'] = 'Expected cutting outline was absent from printed tile ink.'
        else:
            measured = np.concatenate(candidate_points)
            actual = projected_bounds(measured)
            aw,ah = actual[2:]-actual[:2]
            error = max(abs(aw-w),abs(ah-h))
            distances = cKDTree(measured).query(sources[::3])[0]
            farthest = float(distances.max())
            out.update(widthMm=round(aw,3),heightMm=round(ah,3),maxErrorMm=round(error,3),
                       maxOutlineDistanceMm=round(farthest,3),tiles=sorted(tiles),
                       passed=bool(error <= 0.5 and farthest <= 0.5 and max(abs(actual-expected)) <= 0.5))
            out['vectorPassed'] = out['passed']
            raster = raster_bounds(raster_document, selected)
            out['rasterPassed'] = False
            if raster:
                ink, stroke = raster
                iw,ih = ink[2:]-ink[:2]
                rw,rh = iw-stroke, ih-stroke
                # Measure printed ink edge-to-edge; drafts describe the center of the
                # cutting stroke, hence the one pen-width correction for both spans.
                corrected = ink + np.array([stroke/2,stroke/2,-stroke/2,-stroke/2])
                error_r = max(abs(rw-w),abs(rh-h))
                out.update(rasterInkWidthMm=round(iw,3),rasterInkHeightMm=round(ih,3),rasterPenWidthMm=round(stroke,3),
                           rasterCenterlineWidthMm=round(rw,3),rasterCenterlineHeightMm=round(rh,3),rasterMaxErrorMm=round(error_r,3),
                           rasterPassed=bool(error_r <= 0.5 and max(abs(corrected-expected))<=0.5))
            out['passed'] = out['vectorPassed'] and out['rasterPassed']
            if not out['passed']:
                out['reason'] = ('Cut extent, placement or contour continuity exceeds 0.5 mm in PDF vectors.' if not out['vectorPassed']
                                 else 'Painted cutting line is absent or its assembled pixel bounds exceed 0.5 mm.')
        pieces.append(out)
    if set(placements) != {p['pieceKey'] for p in project['pieces']}:
        issues.append('SVG and draft piece inventories differ.')
    if not all(c['passed'] for c in calibration):
        issues.append('The physical 100 mm and 4 inch calibration squares could not both be verified within 0.25 mm.')
    for p in pieces:
        if not p['passed']:
            issues.append(p['pieceKey']+': '+p['reason'])
    return dict(passed=bool(pieces) and not issues, method=METHOD, pageCount=page_count, calibration=calibration, pieces=pieces, issues=issues)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ('pdf','svg','project','output'):
        parser.add_argument('--'+key, type=Path, required=True)
    parser.add_argument('--manifest', type=Path, help='Extracted kit manifest.json, required for shared PDF masters')
    args = parser.parse_args()
    try:
        report = measure_project(args.project,args.svg,args.pdf,json.loads(args.manifest.read_bytes()) if args.manifest else None)
    except (OSError,ValueError,KeyError,IndexError,TypeError,ArithmeticError) as exc:
        report = dict(passed=False,method=METHOD,calibration=[],pieces=[],issues=[str(exc)])
    args.output.write_text(json.dumps(report, indent=2, allow_nan=False)+'\n')
