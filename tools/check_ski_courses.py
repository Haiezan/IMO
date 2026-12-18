"""Feed the actual 30 course definitions through the JS simulation and LAN settlement."""

import json
import math
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import extreme_skiing as ski
import games
import lan
from test_extreme_skiing import SkiFamily

PROGRAM = """
const {Course} = require('./dist/client/extreme-skiing/course.js')
const {Run} = require('./dist/client/extreme-skiing/run.js')
const levels = JSON.parse(require('node:fs').readFileSync(0,'utf8'))
console.log(JSON.stringify(levels.map(level => {
    const course = new Course(level, level.mode)
    course.questions = [{correct:1,explain:'Answer 2'}]
    const run = new Run(course,true,()=>{},3)
    for(let i=0;i<120*500&&!run.done;i++){
        run.update({tuck:!run.p.air, sprint:true, cross:run.p.air>0})
    }
    return run.report()
})))
"""


def main():
    routes = [*ski.LEVELS, *[dict(ski.LEVELS[0], mode=m) for m in ("roam", "quiz")]]
    reports = json.loads(
        subprocess.check_output(["node", "-e", PROGRAM], cwd=ROOT, input=json.dumps(routes).encode())
    )
    fixture = SkiFamily()
    fixture.setUp()
    try:
        for level, report in zip(routes, reports, strict=True):
            params = dict(level=level["id"], mode=level["mode"])
            ticket = fixture.call("start", **params)["ticket"]
            assert report["won"], (params, report)
            for _ in range(math.ceil(report["elapsed"] / 8)):
                fixture.now.return_value += 8
                games.command(
                    fixture.db,
                    ("child", "child"),
                    dict(op="parkPulse", grade=3, parkClient="browser", clockActivity=ski.APP),
                    lan.account_snapshot,
                )
            result = fixture.call("finish", ticket=ticket, stats=report, **params)
            print(
                level["id"] + 1, level["mode"], report["elapsed"], report["hits"], result["receipt"]["stars"]
            )
        assert len(result["profile"]["stars"]) == 30
        print("All 30 pistes, exploration and answer gates finished and settled")
    finally:
        fixture.doCleanups()


if __name__ == "__main__":
    main()
