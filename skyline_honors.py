"""Permanent population milestones for the street's achievement album."""
import time


MILESTONES = ((0, "河畔工地"), (20, "初灯街巷"), (60, "邻里社区"),
              (120, "活力街区"), (240, "繁华城区"), (480, "河湾都会"))
STAR_STEP = 240
_POINTS = (5, 5, 10, 10, 25)
HONORS = tuple((f"P{i:02}", threshold, title, points)
               for i, ((threshold, title), points) in enumerate(zip(MILESTONES[1:], _POINTS), 1))
CATALOG = {code: [title, f"街区常住人口达到 {threshold} 人。"] for code, threshold, title, _ in HONORS}


def record(city, population, completed_run=None):
    """Keep first evidence on migration or settlement. A rebuilt old town may later shrink."""
    changed = False
    for code, threshold, _, points in HONORS:
        if population < threshold:
            break
        if code not in city["badges"]:
            city["badges"][code] = dict(at=int(time.time()), value=points, population=population)
            city["points"] += points
            if completed_run is not None:
                completed_run["earned"].append(code)
            changed = True
    # One permanent exhibit, even after thousands of star milestones.
    code, top_threshold, _, _ = HONORS[-1]
    if population >= top_threshold:
        badge = city["badges"][code]
        stars = (population - top_threshold) // STAR_STEP
        if stars > badge.get("stars", 0):
            badge["stars"] = stars
            changed = True
    return changed
