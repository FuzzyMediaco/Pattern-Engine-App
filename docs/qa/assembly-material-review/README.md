# Fabric and sewn assembly review · December 2, 2026

These comparisons use the Studio's actual geometry and the app's own camera or assembly-review renderer. The pairs isolate specific changes to the sewing construction or its presentation. The live inference gallery records its own requests, responses and costs.

## Seeing the fabric on the existing octopus

Both Studio captures reopen the same 26-piece fleece project. The old preview missed its fleece finish because the saved component panels had no legacy 3D material settings. The current preview reads stock and finish per piece, maps the texture to coordinates on the printed cut, and lights the stuffed surface. The underside remains a separate fabric group. New surface proposals can specify its swatch, which appears in the material list, saved project, 3D view and review image. [Studio comparison](octopus-textile.webp)

## Changing a lifted arm changes the sewing pattern

For this controlled comparison, both designs start from the same recorded surface proposal. Each arm uses a 65° bend, the foremost has a 250 mm centerline and a 90 mm shoulder skin, and the body is 304.8 mm tall. The difference is the specified plane of the curl. The sideways sweep cuts two mirrored skins per arm. The upright sweep cuts four quarters with distinct dorsal and ventral rails and registered half-width roots. After import into the Studio, the foremost tip is level with its root on the former and 96.85 mm higher on the latter. The additional root seams require 2.5 mm more total mouth width for these inputs. [Actual Studio views](limb-construction.webp) · [Printable geometry regression](../../../tests/upright-limbs.test.ts)

| Measured result | Sideways | Upright |
| --- | ---: | ---: |
| Total pieces | 26 | 42 |
| Arm skins | 16 | 32 |
| Declared joins, including registered partial roots | 72 | 112 |
| Foremost mouth width | 45.56 mm | 48.06 mm |
| Foremost modeled tip above root | 0.00 mm | 96.85 mm |

## Correcting a paid design that still looked too narrow

Claude's live 42-cut proposal described a broad round head with thick arms curling toward the body. Its widest ring sat only 30% up the mantle. The 90 mm flat shoulder skins allowed about 57 mm of rounded tube diameter and the roughly 22 mm tip skins only 14 mm. The 55–70° bends pointed outward, which explained the visual review findings. The Studio now places its camera in the gap between actual attachment headings so the foremost arm shows its side profile.

The right-hand screenshot shows the same proposal replayed locally through the explicit shape requirements. The height is 304.8 mm, widest head station is at mid-height, and the 119.68 mm shoulder skin allows an estimated 76.2 mm tube diameter. At 143° the tip direction turns back toward the body. The two Studio screenshots use the same camera rule. The corrected proportions changed all 42 cutting outlines in the actual exported vectors. The complete original sheet measured 781 × 2,793 mm and the revised sheet measured 806 × 3,127 mm. Both SVGs contain the 42 measured seam-allowance paths. This replay used the existing paid response, without another model call. [Studio comparison](octopus-proportions.webp) · [Download both full-scale cutting sheets](octopus-comparison-svg.zip)

## Inspecting the soft shark's mouth and belly

The images are the two complementary views produced by the browser for design review. The second looks up from the front to show the belly, pectoral fins and mouth. The pose now closes the belly dart, carries the lower lip below the upper lip and places the teeth along their actual cut rims. The left and right mouth half-seams in the construction graph were corrected. All 14 physical cuts retained the same identifiers, quantities, cut boundaries and stitch paths. Their combined SHA-256 before and after is `317a31428c5a0b74f2a1942d773f28b0b3c379d325a0aa113d4bc7ebe74ebad3`. [Two review angles](shark-mouth-and-belly.webp) · [Seam registration regression](../../../tests/shark-and-tamiko.test.ts)

## Inspecting the bomber's elastic

Both screenshots reopen the same 29-piece sample. Toggling **Gather elastic** relaxed the body hem and sleeve ends against their registered casings. The flat pattern, zipper and measured wearer's sleeve length are shared between poses. [Studio comparison](bomber-elastic.webp) · [Garment measurements and physical checks](../garment-fit/README.md)

## Physical verification

These are approximate assemblies. The limb regression measures digital seam registration and cross-sectional skin length. Cloth stretch, seam bulk, shrinkage, stuffing firmness and handling during turning can affect the finished shape. Sew the octopus test limb first, measure its rise with a specified stuffing mass, then test the complete eight-arm sample. Check the shark's dart closure, teeth and mouth opening in felt. Fit the bomber in cloth of similar weight with the intended elastic. [Assembly regression](../../../tests/textile-assembly.test.ts)
