# Data sources

Public data only. Snapshot taken on 2026-11-26 by `scripts/fetch_nea.py` (standard library only; retries when data.gov.sg rate-limits).
Licence: [Singapore Open Data Licence v1.0](https://data.gov.sg/open-data-licence). Source: National Environment Agency (NEA) via data.gov.sg.

| File | Origin |
| --- | --- |
| `hawker_centres.json` | Dataset "Hawker Centres" (GEOJSON), id `d_4a086da0a5553be1d89383cd90d07ecd`. Download: `GET https://api-open.data.gov.sg/v1/public/api/datasets/d_4a086da0a5553be1d89383cd90d07ecd/poll-download`, then the signed URL it returns. |
| `hawker_closures.json` | Dataset "Dates of Hawker Centres Closure" (CSV), id `d_bda4baa634dd1cc7a6c7cad5f19e2d68`, same download route. |
| `stalls.json` | Hand-made and simulated: fictional stall names, local dishes, prices 300 to 650 cents, tags from `soft`, `less_oil_salt`, `beef`, `pork`. Not NEA data. |

## Fields actually used

Centres (GEOJSON features, geometry is `[lon, lat]`): `NAME`, `ADDRESS_MYENV`, `ADDRESSPOSTALCODE`, `LANDXADDRESSPOINT` and `LANDYADDRESSPOINT` (SVY21 metres), `STATUS`.
Kept: every feature except STATUS "Under Construction", so 123 of 129 centres (Existing 103, Existing (new) 16, Existing (replacement) 3, Interim Centre 1).
`ADDRESS_MYENV` is null for 12 of the kept (newer) centres; the script then builds `"<block>, <Street>, Singapore <postal>"` from `ADDRESSBLOCKHOUSENUMBER`, `ADDRESSSTREETNAME` and the postal code.
Normalised to `{id, name, address, postal, x, y, lat, lon}`. `id` is a lowercase hyphen slug of the name (unique; `-2` on collision). `lat` and `lon` are only used to match closures.

Closures (CSV columns): `name`, `q1..q4_cleaningstartdate/enddate`, `remarks_q1..q4`, `other_works_startdate/enddate`, `remarks_other_works`, `latitude_hc`, `longitude_hc`. Dates are `d/m/yyyy`.
Normalised to `{centre_id, start, end, kind: "cleaning" | "other_works", remarks}` with ISO dates. `NA` and non-date values such as `TBC` are skipped. Remarks of `nil` become an empty string.
Matching: by normalised name (lowercase, punctuation and spaces removed); otherwise the nearest centre within 150 m by lat/lon.
Result: 123 CSV rows, 118 matched by name, 5 matched by proximity, 0 unmatched. 513 closure spans in total.
Unmatched rows: none.
Closures are applied: `/nearest` leaves out a centre that is closed on the date asked for, and the next nearest takes its place.

## Demo area (Task 10 places the demo seniors here)

Town: **Bukit Merah** (HDB estate). Centre point SVY21 **x = 26394, y = 29834**: the centroid of the 4 centres below (computed as the tightest group of 4 centres in an HDB town; all four are within 340 m of it).

| Centre id | Distance from the point |
| --- | --- |
| `redhill-lane-blk-85-redhill-food-centre` | 150 m |
| `redhill-lane-blk-79-redhill-market` | 204 m |
| `bukit-merah-view-blk-115-blk-115-bukit-merah-view-market-and-food-centre` | 333 m |
| `bukit-merah-central-blk-163-bukit-merah-central-food-centre` | 335 m |

Each has 3 to 4 simulated stalls (`<centre_id>-s1`, ...) with 4 to 5 dishes (`<centre_id>-s1-d1`, ...). All other centres return no stalls.
