"""Run a deterministic 50-day Metro City operation and round-trip its final save."""
import json
from pathlib import Path
import sys
import time
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import metro_city as city
import metro_network as net
import metro_ops as ops
import metro_sim as sim
from test_metro import Account


def operate():
    state=city.new_city(dict(mode="business",city="广州"),11)
    net.edit(state,dict(action="line",stops=[0,2,1,3],loop=True,count=3,gap=3))
    routes=None
    for t in range(7200):
        if t in (0,60):
            ops.modify(state,dict(action="research",key=4+t//60),net)
        if t and t%60==0:
            for a,p in enumerate(state["places"]):
                if p["built"]:
                    continue
                b=min((i for i,q in enumerate(state["places"]) if q["built"]),
                      key=lambda i:city.dist(state["places"][i],p)-160*state["places"][i]["hub"])
                net.edit(state,dict(action="line",stops=[b,a],bridge=bool(state["bridges"])))
                if not state["places"][b]["hub"]:
                    net.edit(state,dict(action="hub",stop=b))
            for i,p in enumerate(state["places"]):
                if p["hub"] and p["cap"]<88 and state["cash"]>=400 and t>=900:
                    net.edit(state,dict(action="expand",stop=i))
        routes=sim.tick(state,routes)
        assert not state["end"],(t,state.get("reason"))
    assert state["growth"]["stage"]==4 and len(state["places"])>110 and len(state["lines"])>40
    assert state["cash"]==3200+state["income"]+state["subsidy"]-state["expenses"]-state["spent"]
    assert state["generated"]==state["delivered"]+state["lost"]+sum(g[2] for g in state["wait"])+sum(f[5] for f in sim.frame(state))
    return state


def resume(state):
    # Only the long initial fixture is injected. Load, save, device handoff,
    # time progression and settlement go through the normal family interface.
    test=Account()
    test.setUp()
    try:
        now=1800000000
        with patch("time.time",return_value=now):
            test.command("new",mode="business",city="广州")
            row=test.db.execute("SELECT state FROM metro_cities WHERE owner='kid' AND slot=1").fetchone()
            initial=json.loads(row[0])
            state.update({k:initial[k] for k in ("run","day","options")})
            with test.db:
                test.db.execute("UPDATE metro_cities SET state=? WHERE owner='kid' AND slot=1",
                                (json.dumps(state,ensure_ascii=False),))
            test.command("load")
            saved=test.command("save")["city"]
        with patch("time.time",return_value=now+86400):
            restored=test.command("load",parkClient="phone")["city"]
            for key in ("growth","extent","places","lines","trains","t","cash","info","timeline","accounts"):
                assert restored[key]==saved[key],key
            test.command("clock",speed=1,parkClient="phone")
        with patch("time.time",return_value=now+86401):
            result=test.command("clock",speed=0,parkClient="phone")
            assert result["city"]["t"]==7201 and not result["paid"]
    finally:
        test.doCleanups()


if __name__=="__main__":
    start=time.monotonic()
    s=operate()
    print("Simulation seconds",round(time.monotonic()-start,2),"game day",city.calendar(s)[0])
    print(s["growth"]["promotions"],"districts",len(s["places"]),"lines",len(s["lines"]))
    print({k:s[k] for k in ("cash","delivered","lost","happy","extent","population")})
    resume(s)
    print("OK resumed next day on a second device")
