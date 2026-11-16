"""Three finished, checked patterns at three instruction levels.
Run:  python examples/make_examples.py <output_dir>
Use these as templates for the `meta` you write for a new pattern."""
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "scripts"))
from patternkit import make
import drafts

out = sys.argv[1] if len(sys.argv) > 1 else "."
os.makedirs(out, exist_ok=True)
results = []

# ------------------------------------------------ 1. Tote bag, level 1
tote_meta = dict(
    title="Everyday Tote Bag", level=1,
    description="A sturdy flat-bottomed tote, 14 inches wide, 15 inches tall and 4 inches deep. It is made from "
                "two identical bag pieces and two straps. Every seam is a straight line, which makes it a good "
                "first project. Read all the steps once before you begin. Go slowly; nothing here is hard.",
    materials=[
        "Fabric type: medium-weight woven cotton that does not stretch - canvas, duck cloth, denim or home-decor cotton.",
        "All-purpose polyester thread in a matching colour.",
        "Sewing machine needle: universal, size 90/14 (the size is printed on the needle packet).",
        "Pins or sewing clips, fabric scissors, paper scissors, a ruler, an iron, tape, and chalk or a washable fabric marker."],
    before=[
        "Wash, dry and iron your fabric first. Fabric can shrink the first time it is washed; you want that to happen before you cut.",
        "Fabric has a 'right side' (the pretty side that will show) and a 'wrong side' (the back). On plain fabric both may look the same - then it does not matter.",
        "The 'selvage' is the tightly woven, finished edge down both long sides of the fabric. It does not fray. You will line the pattern up with it.",
        "Set your machine to a straight stitch, length 2.5. Practise on a scrap first: sew a line, and at the start and end sew backwards for 3 stitches and forwards again (this is 'backstitching' - it locks the thread so it cannot unravel).",
        "Every seam in this bag is sewn 1/2 inch from the cut edge. Find the 1/2 inch line on the metal plate under your needle (it may be marked 1/2 or 13) and keep the fabric edge sliding along it."],
    steps=[
        dict(title="Print and tape the paper pattern",
             text="Print the PRINT CHECK page and measure the test square. If it is exactly 4 inches, print the tile pages. "
                  "Cut along the grey border of each tile, then tape the tiles together following the page map so the half-diamonds meet. "
                  "Cut out the paper Bag Body along the thick solid outer line.",
             check="The paper piece should be 19 inches wide and 19 inches tall at its largest."),
        dict(title="Cut two Bag Body pieces",
             text="Lay the fabric flat in a single layer, wrong side up. Place the paper piece so the long arrow (the grainline) is parallel to the selvage: "
                  "measure from each end of the arrow to the selvage and shift the paper until both numbers match. Pin the paper down or hold it with weights "
                  "(tins of food work). Draw around it with chalk and cut on your chalk line. Do this twice so you have two fabric pieces.",
             tip="Cut with long, smooth snips and keep the fabric flat on the table rather than lifting it."),
        dict(title="Mark the strap positions",
             text="The paper has two short bars on the top edge. These are 'notches'. On each fabric piece, make a tiny snip (1/8 inch - no deeper) into the edge at each bar, or draw a chalk mark."),
        dict(title="Cut two straps",
             text="There is no paper piece for the straps. With a ruler and chalk, draw two rectangles 4 inches wide and 27 inches long, with the long side parallel to the selvage. Cut them out."),
        dict(title="Fold and press the straps",
             text="Take one strap. Fold it in half lengthwise with the wrong side inside and iron the fold flat. Open it up - you now have a crease down the middle. "
                  "Fold each long edge in to meet that crease and iron. Then fold it in half along the first crease again and iron. The strap is now 1 inch wide with all cut edges hidden inside. Repeat for the other strap.",
             check="Each strap is 1 inch wide, 27 inches long and four layers thick."),
        dict(title="Stitch the straps",
             text="Sew down the full length of each strap, about 1/8 inch from the edge with the two folds, to hold it closed. Then sew another line 1/8 inch from the other long edge so both sides match. Backstitch at the start and the end."),
        dict(title="Stop the edges fraying (recommended)",
             text="Set the machine to a zigzag stitch. On each Bag Body, zigzag along the two side edges, the bottom edge and around the corner cut-outs, with the zigzag landing right at the cut edge. Do not zigzag the top edge. Set the machine back to straight stitch afterwards.",
             tip="If your machine has no zigzag, you can skip this. The bag will still work; the inside edges will just fray a little over time."),
        dict(title="Sew the sides and the bottom",
             text="Put the two Bag Body pieces together with the right sides touching each other and all edges lined up. Pin along both side edges and along the bottom edge. "
                  "Leave the square corner cut-outs unpinned and unsewn. Sew the left side, the bottom and the right side as three separate seams, each 1/2 inch from the edge, backstitching at both ends of each one.",
             check="The corner cut-outs are still open, like two square holes at the bottom corners."),
        dict(title="Press the seams open",
             text="At each seam, spread the two flaps of fabric (the 'seam allowance') apart like opening a book and iron them flat."),
        dict(title="Make the flat bottom (boxed corners)",
             text="Pick up one bottom corner. Pull the front and back apart at the cut-out and flatten it the other way, so the side seam lies directly on top of the bottom seam. "
                  "The cut-out edges now make one straight line about 3 inches long. Pin it. Sew across it 1/2 inch from the edge, backstitching at both ends, then sew a second time right on top for strength. Repeat on the other corner.",
             check="Look inside the corner: the side seam and bottom seam should meet in a neat cross. The stitched line across the corner should be 4 inches long between the folds.",
             tip="Push a pin straight through the side seam and see if it comes out through the bottom seam. If it does, they are lined up."),
        dict(title="Fold the top edge",
             text="Keep the bag inside out. Fold the top edge down 1/2 inch all the way around, towards the outside of the inside-out bag (onto the wrong side of the fabric), and iron. "
                  "Then fold down again 1 inch - this second fold is on the dotted line printed on the pattern - and iron. Pin all the way round.",
             check="The top of the bag has a neat 1 inch band folded to the wrong side, with no cut edge showing."),
        dict(title="Tuck in the straps",
             text="Take one strap. Slide each end 1 1/2 inches up under the folded band on one side of the bag, centring each end on a notch, so the strap hangs DOWN towards the bottom of the bag in a U shape. Make sure it is not twisted. Pin. Do the same with the second strap on the other side of the bag."),
        dict(title="Sew the top band",
             text="Sew all the way around the top of the bag, close to the lower folded edge of the band (about 7/8 inch down from the top). You will sew over the strap ends as you go. Overlap your starting stitches by an inch and backstitch.",
             tip="If the bag will not fit around your machine, slide the removable tray off the front of the machine to reveal the narrow 'free arm' and slip the bag over it."),
        dict(title="Flip the straps up and secure them",
             text="Fold each strap upward so it points out of the bag. Sew around the top of the bag once more, 1/8 inch from the very top edge, catching the straps in their new upward position. For strong handles, sew a small square where each strap crosses the band."),
        dict(title="Finish",
             text="Turn the bag right side out, poke the corners out with a finger and give it a final iron. You made a bag.")],
    glossary=[
        ("Right side / wrong side", "the side of the fabric meant to show / the back of the fabric."),
        ("Selvage", "the factory-finished long edge of fabric that does not fray."),
        ("Grainline", "the direction of the lengthwise threads, parallel to the selvage. Pieces cut 'on grain' hang straight and do not twist."),
        ("Seam", "a line of stitching joining two pieces."),
        ("Seam allowance", "the strip of fabric between the stitching and the cut edge. Here it is 1/2 inch."),
        ("Backstitch", "a few stitches sewn in reverse at the start and end of a seam to lock it."),
        ("Press", "to iron by lifting and lowering the iron, not sliding it, so fabric is not stretched."),
        ("Notch", "a small mark or snip on the edge that shows where something lines up."),
        ("Raw edge", "a cut edge of fabric that can fray."),
        ("Boxed corner", "a short seam across a corner that gives a bag a flat bottom.")])
results.append(make(drafts.tote(level=1), tote_meta, os.path.join(out, "tote-bag_level-1.pdf")))

# ------------------------------------------------ 2. Pull-on pants, level 4
M = dict(waist=30, hip=40, rise=10.5, outseam=40)
pants_meta = dict(
    title="Pull-On Lounge Pants (sample size)", level=4,
    description="Relaxed, straight-leg woven pants with a fold-over elastic waist. No zip, no pockets, four pieces. "
                "This copy is drafted for the SAMPLE measurements listed below - give Claude your own measurements "
                "and it will redraft every line to fit you. Seam allowance is 1/2 inch everywhere and is included.",
    materials=[
        "Fabric type: light to medium woven - cotton poplin, lawn, flannel, chambray, linen or linen blends. Not for stretch knits.",
        "1 inch wide elastic: 29 inches (your waist measurement minus 1 inch).",
        "Matching all-purpose thread, universal needle 80/12, large safety pin, pins, chalk."],
    before=["Pre-wash and press the fabric.",
            "Abbreviation used: RST = right sides together (the two pretty sides facing each other)."],
    steps=[
        dict(title="Cut",
             text="Fold the fabric in half lengthwise, RST, with the selvages (the finished side edges) together. Lay the Front and Back on top with each grainline "
                  "parallel to the selvage - measure from both ends of the arrow to the selvage to be sure. Pin and cut through both layers. "
                  "You get two Fronts and two Backs that are mirror images: a left and a right.",
             tip="If your fabric has a nap or a one-way print, point the tops of both pieces the same way."),
        dict(title="Transfer the notches",
             text="Snip 1/8 inch into the seam allowance at every notch (the short bars on the pattern edge). The crotch seam has ONE notch on the Front and TWO on the Back - "
                  "this is the standard way patterns tell front from back. Chalk a 'B' on the wrong side of each Back while you are at it."),
        dict(title="Sew the inseams",
             text="Pin one Front to one Back along the inseam (inner leg), RST, matching the notch halfway down. Stitch with a 1/2 inch seam allowance. Repeat for the other leg, "
                  "checking you have made a left and a right, not two the same.",
             check="Front and back inseams were drafted to exactly the same length, so the ends should meet without stretching."),
        dict(title="Sew the side seams",
             text="Pin the side seam (outer leg) of each leg RST, matching the hip notch, and stitch at 1/2 inch. You now have two separate tubes."),
        dict(title="Finish and press the leg seams",
             text="Finish the seam allowances so they do not fray: zigzag or serge (overlock) the two layers together, then press them towards the back.",
             tip="'Finishing' a seam just means neatening the raw edges. Pinking shears also work on tightly woven cotton."),
        dict(title="Sew the crotch seam",
             text="Turn one leg right side out and slide it inside the other leg, so the right sides are together and the curved crotch edges line up in a U shape. "
                  "Match the inseams first, then the single notches (front) and double notches (back). Pin and stitch the whole U at 1/2 inch.",
             tip="Sew a second line of stitching 1/8 inch inside the first, within the seam allowance, around the curved lower part. This seam takes the most strain when you sit."),
        dict(title="Finish the crotch seam",
             text="Zigzag or serge the crotch seam allowances together. Do not clip the curve; instead trim the curved part of the allowance down to 1/4 inch before finishing so it lies flat."),
        dict(title="Make the waist casing",
             text="A casing is a fabric tunnel that elastic runs through. Press the top raw edge 1/4 inch to the wrong side. Then fold down again along the dotted 'waist fold' "
                  "line (1 1/4 inches) and press. Pin. Edgestitch (stitch 1/8 inch from the edge) along the lower fold, leaving a 2 inch gap at the centre back.",
             check="The tunnel is about 1 1/8 inches tall inside - just enough for 1 inch elastic to slide without twisting."),
        dict(title="Insert the elastic",
             text="Fasten the safety pin to one end of the elastic and feed it through the casing, holding the other end so it does not disappear inside. "
                  "Overlap the ends by 1 inch, safety-pin them and try the pants on. Adjust if needed, then zigzag the overlap securely. Stitch the gap closed."),
        dict(title="Hem",
             text="Try the pants on and check the length. Press the bottom edge of each leg 1/4 inch to the wrong side, then fold up 1 inch along the dotted hem line and press. Edgestitch along the upper fold.",
             tip="The hem allowance on this pattern is shaped as a mirror image of the leg, so it will lie flat when folded up, with no pulling."),
        dict(title="Final press", text="Press the whole garment. Stitch a ribbon loop or label into the centre back of the casing so you can always find the back.")],
    glossary=[
        ("Inseam", "the seam down the inside of the leg."),
        ("Rise", "the distance from the waist down to the crotch."),
        ("Casing", "a folded tunnel of fabric that holds elastic or a drawstring."),
        ("Edgestitch", "a straight stitch sewn very close (about 1/8 inch) to a fold or seam."),
        ("Ease", "extra room built into a garment beyond your body measurement so you can move. These pants have 4 inches of ease at the hip."),
        ("Nap", "a surface texture or print that looks different upside down (velvet, corduroy, one-way prints)."),
        ("Muslin / toile", "a test version sewn in cheap fabric to check fit before cutting the real fabric.")])
results.append(make(drafts.elastic_pants(level=4, **M), pants_meta, os.path.join(out, "lounge-pants_level-4_sample-size.pdf")))

# ------------------------------------------------ 3. Circle skirt, level 9
skirt_meta = dict(
    title="Full Circle Skirt, Elastic Waist (sample size)", level=9,
    description="Pull-on full circle skirt, 22 in finished length, separate 1 1/4 in casing waistband. SA 1/2 in included; hem allowance 1/2 in. Sample size: waist 30, hip 40.",
    materials=["Light-medium woven with drape (lawn, challis, crepe, poplin).", "1 in elastic, 29 in.", "Thread; 70/10-80/12 needle to suit fabric."],
    steps=[
        dict(title="Cut", text="Skirt x2 on fold (crosswise fold on 44 in goods; check print direction). Waistband x1, 43 x 3 1/2 in, on straight grain."),
        dict(title="Stay", text="Staystitch waist at 3/8 in, directionally from side seam to fold."),
        dict(title="Side seams", text="RST, 1/2 in. Finish and press open."),
        dict(title="Waistband", text="Join short ends RST at 1/2 in, leaving a 1 1/4 in gap in one half of the seam for elastic entry; press open. Fold WST lengthwise, baste raw edges."),
        dict(title="Attach", text="Quarter-mark band and skirt waist. RST, band seam at CB or a side seam, gap side facing in. Stitch 1/2 in, finish SAs together, press down."),
        dict(title="Elastic", text="Thread 29 in elastic, overlap 1 in, bar-tack. Close gap. Stitch in the ditch at side seams to stop elastic rolling."),
        dict(title="Hem", text="Hang 24 h. Re-level from the floor. Double-turn 1/4 in + 1/4 in, or serge and turn once, easing the bias.")])
results.append(make(drafts.circle_skirt(level=9, waist=30, hip=40, length=22), skirt_meta, os.path.join(out, "circle-skirt_level-9_sample-size.pdf")))

print("\nALL EXAMPLES OK" if all(results) else "\nSOME EXAMPLES FAILED")
