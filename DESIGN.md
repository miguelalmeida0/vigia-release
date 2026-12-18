# Vigia interface rules

## No decorative dot backgrounds

This is a release rule for every screen, including loading, empty, offline and error states. Never use dotted wallpaper, dot matrices, particle fields, stippling, perforated textures or decorative grids. It applies to CSS, SVG, canvas, WebGL, imagery and third-party components. Review the rendered result as well as the source. A subtle pattern is still a pattern.

A point marker must identify something at a real position, such as a selected origin, an observed earthquake or a named care facility. Represent area data with geographic boundaries and fills. Preserve actual gaps. Do not scatter points as visual filler.

## Loading and motion

Keep the place name, controls and overall layout steady. Skeletons should resemble the content being prepared. For Care coverage, trace the two routes through an illustrated city and show the actual state of the care directory, road network and resident estimates. Keep the illustration separate from evidence. Never imply that its streets or facilities are actual results.

Use real request and calculation events to advance the interface. Show results as soon as they are usable. Never delay the response to finish a loop. A failed request gets a specific reason and a recovery action. Stop ambient movement on exit and when hidden. Preserve status labels and results with reduced motion.

## Explain comparisons at the point of use

Name the people or things being counted, the unit, limit and comparison group. Never present an unexplained “lost”, “gained” or “outside” as an outcome. Explain what changes when the user selects a different goal. An operator should be able to inspect the numbers that caused an area to change without opening a manual or relying on colour.

Separate modelled access from confirmed service or capacity. Treat a missing route as inconclusive. Keep the same meaning on the map, in the details, on mobile, in accessible names and in exported data.

## Operations

Start with the decision the user can make. Show the group size, medical service and travel limit alongside the result. Distinguish the assumed group from the estimated population. Explain zero counted places, missing capacity checks and expired evidence separately.

Name the origin of each calculation. The group starts at the white diamond. Residents start in their home areas. Every route from the group’s start point can be blocked while every resident with a known connection still has a path from home. A comparison must keep the same time and assumptions on both sides unless the user changes them.

## Before release

Run `python -m pytest -q tests/test_operations_ux.py tests/test_command.py tests/test_coverage_ux.py tests/test_coverage.py`. Check a slow request, an outage and retry, normal and reduced motion, narrow screens and keyboard navigation. The source checks protect against common dot patterns. Review screenshots for other rendering techniques.
