# Fabric and sewn assembly review · December 2, 2026

These comparisons use the Studio's actual geometry and the app's own camera or assembly-review renderer. The pairs isolate specific changes to the sewing construction or its presentation. The live inference gallery records its own requests, responses and costs.

## Seeing the fabric on the existing octopus

Both Studio captures reopen the same 26-piece fleece project. The old preview missed its fleece finish because the saved component panels had no legacy 3D material settings. The current preview reads stock and finish per piece, maps the texture to coordinates on the printed cut, and lights the stuffed surface. The underside remains a separate fabric group. New surface proposals can specify its swatch, which appears in the material list, saved project, 3D view and review image. [Studio comparison](octopus-textile.webp)

## Inspecting the soft shark's mouth and belly

The images are the two complementary views produced by the browser for design review. The second looks up from the front to show the belly, pectoral fins and mouth. The pose now closes the belly dart, carries the lower lip below the upper lip and places the teeth along their actual cut rims. The left and right mouth half-seams in the construction graph were corrected. All 14 physical cuts retained the same identifiers, quantities, cut boundaries and stitch paths. Their combined SHA-256 before and after is `317a31428c5a0b74f2a1942d773f28b0b3c379d325a0aa113d4bc7ebe74ebad3`. [Two review angles](shark-mouth-and-belly.webp) · [Seam registration regression](../../../tests/shark-and-tamiko.test.ts)

## Inspecting the bomber's elastic

Both screenshots reopen the same 29-piece sample. Toggling **Gather elastic** relaxed the body hem and sleeve ends against their registered casings. The flat pattern, zipper and measured wearer's sleeve length are shared between poses. [Studio comparison](bomber-elastic.webp) · [Garment measurements and physical checks](../garment-fit/README.md)

## Physical verification

These are approximate assemblies. The limb regression measures digital seam registration and cross-sectional skin length. Cloth stretch, seam bulk, shrinkage, stuffing firmness and handling during turning can affect the finished shape. Sew the octopus test limb first, measure its rise with a specified stuffing mass, then test the complete eight-arm sample. Check the shark's dart closure, teeth and mouth opening in felt. Fit the bomber in cloth of similar weight with the intended elastic. [Assembly regression](../../../tests/textile-assembly.test.ts)
