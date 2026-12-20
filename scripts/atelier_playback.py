"""Local lesson evidence. A counter alone can be present on a paused diagram."""
from hashlib import sha256
import math
import re


def lesson_evidence(events):
    """Return opened, verified motion. Legacy event formats verify only opening."""
    opened=False
    for event in events:
        if event.get("type")!="lesson":
            continue
        opened |= bool(event.get("clock") or event.get("canvas"))
        frames=event.get("frames")
        if not isinstance(frames,list) or len(frames)!=2:
            continue
        if not all(isinstance(f,dict) and f.get("visible") is True and
                   type(f.get("seconds")) in (int,float) and math.isfinite(f["seconds"]) and
                   isinstance(f.get("sha256"),str) and re.fullmatch("[a-f0-9]{64}",f["sha256"]) for f in frames):
            continue
        start,end=frames
        if 0<=start["seconds"]<end["seconds"] and start["sha256"]!=end["sha256"]:
            return True,True
    return opened,False


async def capture_lesson(page,out,snap):
    from PIL import Image
    position=page.get_by_role("slider",name="Sewing animation position",exact=True)
    canvas=page.locator(".ls-screen canvas")
    await position.wait_for(state="visible")
    time_left=await position.evaluate("(el) => Number(el.max) - el.valueAsNumber")
    play=page.locator(".ls-controls").get_by_role("button",name="Play",exact=True)
    # A resumed lesson can already be at its last frame. Replay before
    # sampling so the reset itself can never be recorded as movement.
    if time_left<=4:
        await page.locator(".ls-controls").get_by_role("button",name="Replay",exact=True).click()
    elif await play.is_visible():
        await play.click()
    if await canvas.is_visible():
        await canvas.evaluate("(el) => el.scrollIntoView({block: 'center',behavior: 'instant'})")
    frames=[]
    for name in ("lesson","lesson-2"):
        if frames:
            await page.wait_for_timeout(2200)
        await snap(name)
        frame=dict(seconds=float(await position.input_value()),visible=await canvas.is_visible())
        if frame["visible"]:
            # Use the original screenshot. Waiting for a second capture can
            # stall SwiftShader while a moving scene keeps rendering.
            box=await canvas.bounding_box()
            if box:
                with Image.open(out/(name+".png")) as image:
                    scale=image.width/page.viewport_size["width"]
                    x,y,w,h=(box[k]*scale for k in ("x","y","width","height"))
                    rect=(max(0,math.ceil(x)),max(0,math.ceil(y)),
                          min(image.width,math.floor(x+w)),min(image.height,math.floor(y+h)))
                    if rect[2]-rect[0]>32 and rect[3]-rect[1]>32:
                        path=out/(name+"-canvas.png")
                        image.crop(rect).save(path)
                        frame.update(sha256=sha256(path.read_bytes()).hexdigest())
        frames.append(frame)
    return dict(type="lesson",canvas=await canvas.count(),
                clock=await page.locator(".ls-counter").first.inner_text(),frames=frames)
