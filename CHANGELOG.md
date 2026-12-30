# Change Logs

## v0.0.5

 - the color bar's cell widens to fit its labels, so long ones ( a value with its unit, e.g. `9.03k人/km²` ) are no longer cut off on the right


## v0.0.4

 - new region option `senkaku` ( on by default ): the Senkaku Islands are split out of Ishigaki City like Takeshima; turning it off also shrinks the Sakishima inset
 - insets: frames fit the islands actually drawn and leave room above for the name; Okidaito is left out of the Daito inset ( which is now drawn at full scale ); the nation map's Okinawa & Amami inset is drawn 1.25x
 - test: `prefecture:OK-senkaku-off`
 - `palette` declares `inactive` rules for the editor: when regions are colored by value ( `color-by` value, or auto with a value field ) and not drawn as pies, the palette has no effect and the editor points to `heat.sequential` / `heat.diverging` instead

## v0.0.3

 - island insets ( new config `inset`, on by default ): far-off islands are moved, optionally rescaled, into empty corners with a named frame - nation ( Okinawa & Amami, Ogasawara; Iwo and Nishinoshima left out ), Tokyo ( Izu, Ogasawara ), Kagoshima ( Tokara & Amami ), Okinawa ( Sakishima, Daito ). Islands stay in place in the 3d and cartogram modes and when zoomed in
 - frames widen to fit their names, and region names near the edge are pushed inward instead of being cut off
 - tests: `nation:inset-off`, `prefecture:KG`

## v0.0.2

 - fix: a few points ( where topojson closes a tiny ring with the same point it started with ) were rescaled twice and flew off, drawing long spikes - very visible as walls in the 3d style
 - sample: per-prefecture maps use the municipality rows themselves ( 区 blank ) instead of summing their wards
 - Tokyo prefecture map frames only the mainland and the Izu islands ( to Aogashima ); Torishima and Ogasawara are drawn outside the frame ( per-prefecture `core` / `reach` in index.json )

## v0.0.1

 - init release: Japan map ( nation: prefecture / municipality; prefecture: municipality / ward ) ported from chinamapadv, map data from 国土数値情報 ( N03, MLIT, CC BY 4.0 )
 - optional areas ( region ): the Northern Territories, Takeshima. Boundaries follow actual control and take no position
