# Nest buddy masters (gender × look × age)

Transparent-ready sticker cutouts used by `scripts/generate_nest_buddy_assets.py`.

## Looks

Inclusive appearance families so parents can pick a Nest buddy that resembles their child.
The Add Child UI shows faces (no race labels).

| Look id | Representation |
| --- | --- |
| `fair` | Light / European-presenting (legacy) |
| `se_asian` | Southeast Asian |
| `east_asian` | East Asian |
| `south_asian` | South Asian |
| `black` | Black / African |
| `latine` | Latine / Hispanic |
| `mena` | Middle Eastern / North African |

## Fair (legacy filenames)

| File | Slug |
| --- | --- |
| nest-buddy-boy-early.png | boy_early |
| nest-buddy-boy-primary.png | boy_primary |
| nest-buddy-boy-preteen.png | boy_preteen |
| nest-buddy-girl-early.png | girl_early |
| nest-buddy-girl-primary.png | girl_primary |
| nest-buddy-girl-preteen.png | girl_preteen |

## Diverse looks

Filename pattern: `nest-buddy-{gender}-{look}-{age}.png`  
Slug pattern: `{gender}_{look}_{age}` (e.g. `boy_black_primary`)

Hub flash embeds fair (all ages) plus every other look at **primary** age by default
(`NEST_BUDDY_HUB_LOOKS=primary`). Early/preteen diverse slugs fall back to that look’s
primary frame on the hub; the PWA ships every age.
