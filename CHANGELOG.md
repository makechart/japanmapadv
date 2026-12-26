# Change Logs

## v0.0.2

 - fix: a few points ( where topojson closes a tiny ring with the same point it started with ) were rescaled twice and flew off, drawing long spikes - very visible as walls in the 3d style
 - sample: per-prefecture maps use the municipality rows themselves ( 区 blank ) instead of summing their wards
 - Tokyo prefecture map frames only the mainland and the Izu islands ( to Aogashima ); Torishima and Ogasawara are drawn outside the frame ( per-prefecture `core` / `reach` in index.json )

## v0.0.1

 - init release: Japan map ( nation: prefecture / municipality; prefecture: municipality / ward ) ported from chinamapadv, map data from 国土数値情報 ( N03, MLIT, CC BY 4.0 )
 - optional areas ( region ): the Northern Territories, Takeshima. Boundaries follow actual control and take no position
