"""Run real client exports in a local Chromium fixture, with no model or external requests.

Usage: python scripts/atelier-paper.py DIR [straight curved hinge window short graded walk]
Pass --measure after DIR to reread the existing fixture downloads.
"""
import importlib.util
import hashlib
import json
import shutil
import subprocess
import sys
from pathlib import Path
import zipfile
import math
import re
import xml.etree.ElementTree as ET

import numpy as np
import pymupdf as fitz
from playwright.sync_api import sync_playwright
from svgpathtools import parse_path

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("pdfqa", ROOT / "scripts/measure-pattern-pdf.py")
pdfqa = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(pdfqa)


def download(page, folder, expression, filename):
    with page.expect_download(timeout=100000) as event:
        page.evaluate(expression)
    event.value.save_as(folder / filename)


def generate(folder, labels):
    bundle = subprocess.check_output([
        'node_modules/.bin/esbuild','scripts/atelier-paper.ts','--bundle','--format=iife','--platform=browser',
        '--target=es2022','--define:process.env.NODE_ENV="production"','--log-level=error',
    ], cwd=ROOT)
    folder.mkdir(parents=True,exist_ok=True)
    source={'base':subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip(),
            'fixtureBundleSha256':hashlib.sha256(bundle).hexdigest()}
    with sync_playwright() as api:
        browser = api.chromium.launch(executable_path=shutil.which("chromium"))
        source['browser']='Chromium '+browser.version
        (folder/'source.json').write_text(json.dumps(source,indent=2))
        page = browser.new_page(accept_downloads=True)
        page.route("**/*", lambda route: route.fulfill(status=200,content_type="text/html",body="<html></html>")
                   if route.request.url=="http://localhost/" else route.abort())
        page.goto("http://localhost/")
        page.add_script_tag(content=bundle.decode())
        for label in labels:
            print("Generating",label,flush=True)
            out = folder / label
            out.mkdir(exist_ok=True,parents=True)
            download(page,out,"() => window.make("+json.dumps(label)+")","project.json")
            download(page,out,"() => window.kit('letter')","kit.zip")
            with zipfile.ZipFile(out / "kit.zip") as z:
                info=json.loads(z.read("manifest.json"))
                assert all(b'PRIVATE-FIXTURE' not in z.read(k) for k in z.namelist())
                index=z.read("00-START-HERE.html")
                assert hashlib.sha256(index).hexdigest()==info["indexSha256"]
                assert len(z.namelist())==6 and b"project.json" not in index
                assert not re.search(rb'<script|https?://',index,re.I)
                assert info['stepPages']==page.evaluate("() => window.pages()")
                for file,name in zip(info["files"],("guide.pdf","practice.pdf","letter.pdf","sheet.svg"),strict=True):
                    data=z.read(file["path"])
                    assert file['sha256']==hashlib.sha256(data).hexdigest() and len(data)==file['bytes']
                    assert file['path'].encode() in index
                    if name.endswith(".pdf"):
                        with fitz.open(stream=data,filetype="pdf") as doc:
                            assert file['pages']==len(doc)
                            assert all(info["issue"] in p.get_text() for p in doc)
                            assert all("PRIVATE-FIXTURE" not in p.get_text() for p in doc)
                    (out / name).write_bytes(data)
                (out/"manifest.json").write_bytes(z.read("manifest.json"))
            for paper in ('letter','a0','a4'):
                board=json.loads(page.evaluate("f => JSON.stringify(window.board(f))",paper))
                (out/(paper+'-board.json')).write_text(json.dumps(board))
                if paper=='letter':
                    assert board==info['board']
                else:
                    download(page,out,"() => window.paper('"+paper+"')",paper+'.pdf')
        browser.close()


def close(actual, expected, tolerance=.1):
    assert math.isfinite(actual) and abs(actual-expected)<=tolerance, (actual,expected,tolerance)
    return round(float(actual),4)


def extracts(group):
    for sub in group.findall('.//{*}g'):
        title,path=sub.find('{*}title'),sub.find('{*}path')
        if title is not None and path is not None and path.get('display')!='none':
            yield title.text,parse_path(path.get('d'))


def pens(records, width):
    return [r for r in records if abs(r[2]-width)<.004]


def trace_length(records, origin, end_x):
    # Intersect actual PDF paths with the top span. Work left to right, counting
    # each interval only once in the 5 mm overlap between consecutive tiles.
    spans=[]
    for _,_,_,a,b,*_ in pens(records,.45):
        start,end=pdfqa.clip_segments(a-origin,b-origin,[35,-.2,end_x,32.2])
        spans.extend(zip(start,end))
    cursor=35
    length=0
    for a,b in sorted(spans,key=lambda pair:pair[0][0]):
        if b[0]<=cursor or b[0]<=a[0]:
            continue
        assert a[0]<cursor+.02, (cursor,a)
        length+=np.linalg.norm(b-a)*(b[0]-max(a[0],cursor))/(b[0]-a[0])
        cursor=b[0]
    close(cursor,end_x)
    return length


def measure_study(label, positions, records, text):
    span=170 if label=='straight' else 184.0076
    origin,face=positions['face']
    curve=parse_path(next(p.get('d') for p in face.findall('{*}path') if p.get('stroke-width')=='0.45'))
    # Exclude the two straight 35 mm end sections and the sides.
    top=sum(s.length(error=1e-10) for s in curve if s.start.real>=35 and s.end.real<=205
            and s.start.real<s.end.real and max(s.start.imag,s.end.imag)<33)
    ticks=[d[0].start for name,d in extracts(face) if name=='center']
    assert len(ticks)==1
    targets=np.array([ticks[0].real,ticks[0].imag])+origin
    tick=min((point for r in pens(records,.48) for point in r[3]),key=lambda q:np.linalg.norm(q-targets))
    close(np.linalg.norm(tick-targets),0,.01)
    expected=(span-24)/2 if label=='hinge' else span
    widths=window_spans(positions,records,expected,10,text)
    if label=='hinge':
        # Two openings on each band, plus two separate physical copies
        # from each of the shared facing and support paper masters.
        assert len(widths)==6
        for name in ('at-1-zip-facing','at-1-zip-support'):
            assert positions[name][1].get('data-cut-qty')=='2'
        slots=sorted(set(d.bbox()[0] for name,d in extracts(positions['band'][1]) if ' box ' in name))
        assert len(slots)==2
        close(slots[1]-slots[0]-expected,24)
    else:
        assert len(widths)==4
    return dict(svgSpan=close(top,span),pdfSpan=close(trace_length(records,origin,205),span),
                pdfNotch=close(trace_length(records,origin,tick[0]-origin[0]),span/2),windows=widths)


def window_spans(positions,records,target,height,text):
    widths={}
    for name,(origin,group) in positions.items():
        for title,path in extracts(group):
            if title!='Sew box' and not re.fullmatch(r'Zip \d+\.\d+ box .*',title):
                continue
            x,x2,y,y2=path.bbox()
            close(x2-x,target)
            close(y2-y,height)
            expected=np.array([x,y,x2,y2])+np.tile(origin,2)
            matches=[r for r in pens(records,.48) if np.max(np.abs(r[0]-expected))<.05]
            assert matches,(name,title,expected)
            bounds=pdfqa.projected_bounds(np.concatenate([v for r in matches for v in r[3:5]]))
            close(np.max(abs(bounds-expected)),0,.02)
            widths[(name,round(x,2))]=close(bounds[2]-bounds[0],target)
    assert any(abs(float(v)-target)<.01 for v in re.findall(r'([\d.]+) × [\d.]+ mm',text)),text[:500]
    return list(widths.values())


def practice_footer(page,drawings):
    """Check the printed ruler, square, footer and their actual text clearances."""
    shapes=[pdfqa.rect_mm(d['rect']) for d in drawings if d['type']=='s' and not d.get('level')]
    square,=[r for r in shapes if np.max(abs(r[2:]-r[:2]-25.4))<.01]
    ruler,=[r for r in shapes if np.max(abs(r[2:]-r[:2]-[100,0]))<.01]
    ticks=[r for r in shapes if abs(r[0]-r[2])<.001 and abs(r[3]-ruler[3])<.001]
    assert len(ticks)==21
    for i,tick in enumerate(sorted(ticks,key=lambda r:r[0])):
        close(tick[0]-ruler[0],5*i,.01)
        close(tick[3]-tick[1],1.5 if i%2 else 3,.01)
    spans=[(span['text'],np.array(span['bbox'])*pdfqa.MM)
           for block in page.get_text('dict')['blocks'] for line in block.get('lines',[])
           for span in line['spans']]
    footer,=[bounds for text,bounds in spans if text.startswith('Print at 100% on ')]
    check,=[bounds for text,bounds in spans if text=='CHECK BEFORE MOVING ON']
    numbers=[bounds for text,bounds in spans if text in ('0','20','40','60','80','100 mm') and
             bounds[1]>check[3]]
    assert len(numbers)==6
    for caption in ('1 inch','25.4 mm'):
        bounds,=[bounds for text,bounds in spans if text==caption]
        assert np.all(bounds[:2]>square[:2]) and np.all(bounds[2:]<square[2:])
    notes=[bounds for text,bounds in spans if bounds[1]>check[3] and bounds[1]<ruler[1]
           and bounds[0]<square[0] and text not in ('0','20','40','60','80','100 mm')]
    assert notes and max(line[2] for line in notes)<square[0]
    gap=min(number[1] for number in numbers)-max(note[3] for note in notes)
    clear=footer[1]-max(square[3],ruler[3])
    assert gap>.5 and clear>.5 and footer[3]<page.rect.height*pdfqa.MM-9,(gap,clear)
    assert max(number[3] for number in numbers)<min(tick[1] for tick in ticks)
    return {'squareMm':[round(float(v),4) for v in square[2:]-square[:2]],
            'rulerMm':round(float(ruler[2]-ruler[0]),4),'ticks':len(ticks),
            'notesToRulerMm':round(float(gap),3),'footerClearanceMm':round(float(clear),3)}


def practice(folder):
    label=folder.name
    results=[]
    footers=[]
    with fitz.open(folder/'practice.pdf') as pdf:
        for page in pdf:
            drawings=page.get_drawings(extended=True)
            footers.append(practice_footer(page,drawings))
            if label in ('window','short'):
                box=[d['rect'] for d in drawings if d['type']=='s' and d['items'][0][0]=='qu']
                assert len(box)==1
                close(box[0].height*pdfqa.MM,9.525,.01)
                width=close(box[0].width*pdfqa.MM,146.05 if label=='window' else 133.35,.01)
                assert str(width)+' × 9.525 mm' in page.get_text()
                results.append(width)
            if label in ('curved','hinge'):
                lengths=[]
                for drawing in drawings:
                    if drawing.get('level') and drawing['type']=='s' and abs(drawing['width']*pdfqa.MM-.35)<.001:
                        total=0
                        for line in drawing['items']:
                            a,b=pdfqa.trace_pdf_item(line)
                            total+=np.linalg.norm(b-a,axis=1).sum()
                        lengths.append(close(total,184.0076))
                assert len(lengths)==2 and 'Overlap by 10 mm' in page.get_text()
                results.append(lengths)
        return {'pages':len(pdf),'calibrationMm':25.4,'widthsOrPathLengths':results,'footers':footers}


def marks(positions,records):
    # Compare each physical mark including both ends and the transfer line,
    # after translating SVG coordinates and rejoining PDF tiles.
    cloud=pdfqa.cKDTree(np.concatenate([pdfqa.samples(r[3],r[4]) for r in pens(records,.48)]))
    counts=0
    furthest=0
    for origin,group in positions.values():
        for title,path in extracts(group):
            for segment in path:
                samples=[segment.point(t) for t in np.linspace(0,1,math.ceil(segment.length()/2)+2)]
                distance=cloud.query(np.array([[p.real,p.imag] for p in samples])+origin)[0].max()
                assert distance<.2,(title,distance)
                furthest=max(furthest,distance)
            counts+=1
    assert counts>0
    return {'transfers':counts,'maxErrorMm':round(float(furthest),4)}


def inspect_board(folder,paper,project,positions,info):
    board=json.loads((folder/(paper+'-board.json')).read_text())
    tiles={t['code']:t for t in board['tiles']}
    templates={t['id']:t for t in board['templates']}
    assert positions.keys()==templates.keys()
    for key,(xy,group) in positions.items():
        assert np.allclose(xy,[templates[key]['x'],templates[key]['y']])
        for tile in tiles.values():
            for other in tile['neighbors']:
                assert tile['code'] in tiles[other]['neighbors']
    with fitz.open(folder/(paper+'.pdf')) as doc:
        assert all(info['issue'] in page.get_text() for page in doc)
        issues=[]
        paths=pdfqa.emitted_paths(doc,issues)
        assert not issues,issues
        # A tile entirely inside a panel can have no cut ink. It is needed
        # to keep the pattern intact. Check the label and containment again
        # using an independent polygon ray test in the PDF coordinate frame.
        assert set(r[5] for r in paths)<=tiles.keys()
        for code in set(tiles)-set(r[5] for r in paths):
            tile=tiles[code]
            key=tile.get('interiorOf')
            assert key and tile['templates']==[key],(code,'empty tile')
            assert any('Interior sheet' in p.get_text() and f' {code} ' in p.get_text() for p in doc)
            pp=next(p for p in project['pieces'] if p['pieceKey']==key)
            x0,y0=np.array([tile['left'],tile['top']])-positions[key][0]
            pts=pp['verticesMm']
            for x in np.linspace(x0,x0+board['tileWidth'],9):
                for y in np.linspace(y0,y0+board['tileHeight'],9):
                    hits=sum((a['y']>y)!=(b['y']>y) and x<a['x']+(y-a['y'])*(b['x']-a['x'])/(b['y']-a['y'])
                             for a,b in zip(pts,[*pts[1:],pts[0]]))
                    assert hits%2==1,(key,code,x,y)
        for record in paths:
            tile=tiles[record[5]]
            close(np.max(abs(record[-2]+record[-1][:2]-[tile['left'],tile['top']])),0,.01)
        calibration=pdfqa.measure_calibration(doc[0])
        text='\n'.join(page.get_text() for page in doc)
        sizes={}
        for size in project['availableSizes'] if info['multiSize'] else [project['baseSize']]:
            pieces=[]
            for piece in project['pieces']:
                key=piece['pieceKey']
                target=piece['seamAllowancePathD']
                group=positions[key][1]
                if info['multiSize']:
                    grade=next(g for g in piece['gradedContours'] if g['sizeLabel']==size)
                    target=grade['cutPathD']
                    group=next(g for g in group.findall('{*}g') if g.get('data-size')==size)
                    if grade.get('marksPathD'):
                        assert any(g.get('d')==grade['marksPathD'] for g in group.findall('{*}path'))
                assert sum(g.get('d')==target for g in group.findall('{*}path'))==1,(key,size)
                pieces.append(dict(piece,seamAllowancePathD=target))
            report=pdfqa.finish_measurement({'pieces':pieces},positions,paths,doc,calibration,len(doc),[])
            sizes[size]=report
            (folder/(paper+'-'+size+'-measurement.json')).write_text(json.dumps(report,indent=2))
            assert report['passed'],report['issues']
        features={}
        if folder.name in ('curved','straight','hinge'):
            features=measure_study(folder.name,positions,paths,text)
        elif folder.name in ('window','short'):
            widths=window_spans(positions,paths,146.05 if folder.name=='window' else 133.35,9.525,text)
            assert len(widths)==2
            features={'windows':widths}
        checks=[p for result in sizes.values() for p in result['pieces']]
        return {'pages':len(doc),'tiles':len(tiles),'cuts':len(checks),'calibration':calibration,
                'maxInkErrorMm':max(p['rasterMaxErrorMm'] for p in checks),
                'maxSpanErrorMm':max(p['maxErrorMm'] for p in checks),
                'maxContourDistanceMm':max(p['maxOutlineDistanceMm'] for p in checks),
                **marks(positions,paths),**features}


def inspect(folder):
    info=json.loads((folder/'manifest.json').read_text())
    project=json.loads((folder/'project.json').read_text())
    svg=folder/'sheet.svg'
    root=ET.parse(svg).getroot()
    assert root.get('data-issue')==info['issue']
    positions=pdfqa.part_positions(svg)
    result={'issue':info['issue'],'practice':practice(folder)}
    with fitz.open(folder/'guide.pdf') as doc:
        assert len(info['stepPages'])==len(project['techPack']['assemblySteps'])
        for i,num in enumerate(info['stepPages'],1):
            assert 'Step '+str(i)+'.' in doc[num-1].get_text(),(i,num)
        assert all(not page.get_images() for page in doc)
        assert any(link.get('uri')=='https://patternengine.app/#sew='+info['issue'] for link in doc[0].get_links())
        text=' '.join(' '.join(p.get_text() for p in doc).split())
        assert not re.search(r'(body (waist|hip)|hand circumference is) [\d.]+ mm',text,re.I)
        for row in info['stock']:
            assert f"{row['purchaseMm']/1000:.2f} m" in text
            assert row['purchaseMm']*(1-row['shrink']/100)>=row['lengthMm']+row['practiceMm']-.01
        if folder.name=='graded':
            assert len(info['alternates'])==1
            assert 'Size Larger' in text and '870 mm' in text
        result['guide']={'pages':len(doc),'steps':len(info['stepPages'])}
    result['sha256']={p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in folder.iterdir()
                      if p.suffix in ('.pdf','.svg','.zip') or p.name in ('manifest.json','project.json')}
    for paper in ('letter','a4','a0'):
        print('Measuring',folder.name,paper,flush=True)
        result[paper]=inspect_board(folder,paper,project,positions,info)
    return result


if __name__=='__main__':
    output=Path(sys.argv[1])
    cases=[arg for arg in sys.argv[2:] if arg!='--measure'] or ['straight','curved','hinge','window','short','graded']
    assert all(label in ('straight','curved','hinge','window','short','graded','walk') for label in cases)
    if '--measure' not in sys.argv:
        generate(output,cases)
    for case in cases:
        result=inspect(output/case)
        (output/case/'evidence.json').write_text(json.dumps(result,indent=2))
        print('PASS',case,result['issue'],flush=True)
