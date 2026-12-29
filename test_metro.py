"""Deterministic operations, route and account contract checks."""
import json
import random
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import games
import growth_awards
import lan
import metro
import metro_city as city
import metro_network as net
import metro_life as life
import metro_ops as ops
import metro_research as research
import metro_sim as sim
from park_rules import Rule


def plan(s):
    """One affordable network for each scenario on the reference seed."""
    lv = s["level"]
    groups = [[0,2,1,3]] if lv == 1 else [[0,2,1,3,4]] if lv == 2 else [[0,2,1,5],[2,6,4,3]]
    if lv >= 4:
        groups[0].insert(2, 7)
    if lv >= 5:
        groups[1].insert(1, 8)
    if lv >= 6:
        groups[0].append(9)
    if lv >= 7:
        groups.append([0,1,10])
    if lv >= 8:
        groups.append([0,12,11,3]+list(range(13, min(16,len(s["places"])))))
    if lv >= 10:
        groups.append([3]+list(range(16,len(s["places"]))))
    for i, group in enumerate(groups):
        net.edit(s, dict(action="line", stops=group, loop=lv==7 and i==0, speed=1+int(lv>=8 and i!=2),
                         peak=lv>=8, express=i==2, count=1+int(lv>=5 and (lv!=8 or i==0)), bridge=i==0, cars=1+int(lv>=6)))
    if lv >= 8:
        for i,p in enumerate(s["places"]):
            if lv==10 and i==8:
                for _ in range(4):
                    net.edit(s,dict(action="expand",stop=i))
            if p["kind"] == 0:
                net.edit(s, dict(action="expand",stop=i))


class Research(unittest.TestCase):
    def setUp(self):
        self.s=city.new_city(dict(mode="sandbox",terrain="plain",size=10),11)

    def learn(self,*keys,level=3):
        for k in keys:
            for n in range(research.rank(self.s,k)+1,level+1):
                ops.modify(self.s,dict(action="research",key=k,level=n),net)

    def test_all_ranks_and_replay(self):
        s=self.s
        ids=[k for _,roots in research.BRANCHES for root in roots for k in (root,root+1)]
        self.assertEqual(sorted(ids),list(range(28)))
        for n in (1,2,3):
            self.learn(*ids,level=n)
            self.assertEqual(s["research"],ids)
            self.assertTrue(all(research.rank(s,k)==n for k in ids))
        self.assertEqual(s["cash"],0)
        self.assertEqual(s["places"][0]["cap"],52)
        with self.assertRaises(Rule):
            ops.modify(s,dict(action="research",key=0,level=4),net)

    def test_hub_levels_stack_once_and_detach(self):
        s=self.s
        net.edit(s,dict(action="line",stops=[0,1]))
        net.edit(s,dict(action="line",stops=[1,2]))
        self.learn(2,3,12)
        self.assertEqual([p["cap"] for p in s["places"][:3]],[52,80,52])
        net.sync_hubs(s)
        net.edit(s,dict(action="remove",id=2))
        self.assertEqual(s["places"][1]["cap"],52)
        net.edit(s,dict(action="line",stops=[1,2]))
        self.assertEqual(s["places"][1]["cap"],80)
        self.learn(10,22,23)
        before=s["spent"]
        net.edit(s,dict(action="build",stop=3))
        net.edit(s,dict(action="expand",stop=3))
        self.assertEqual((s["spent"]-before,s["places"][3]["cap"]),(60,80))

    def test_construction_fares_seats_and_split(self):
        s=self.s
        self.learn(0,8,9,16,20,21,22,26,27)
        for i,x in enumerate([100,140,240]):
            s["places"][i].update(x=x,y=100)
        before=s["spent"]
        net.edit(s,dict(action="line",stops=[0,1,2],heights=[0,1,0],cars=2,express=True))
        # Three stations, 1.4 km, two elevations, launch, extra car and express.
        self.assertEqual(s["spent"]-before,90+70+20+50+16+100)
        self.assertEqual(net.capacity(s["lines"][0]),32)
        before=s["spent"]
        net.edit(s,dict(action="split",id=1,stop=1))
        self.assertEqual(s["spent"]-before,166)
        self.assertEqual([net.capacity(l) for l in s["lines"]],[32,32])
        s["places"][1]["x"]=139
        with self.assertRaisesRegex(Rule,"坡度"):
            net.edit(s,dict(action="line",stops=[0,1],heights=[0,1]))

    def test_tunnel_rates_and_combination(self):
        s=self.s
        self.learn(6,7,16,17,18,level=1)
        self.assertEqual(research.tunnel_cost(s),45)
        self.learn(7,level=2)
        self.assertEqual(research.tunnel_cost(s),40)
        self.learn(6,7,16,17,18)
        rates=sim.view(s)["rates"]
        self.assertEqual([rates[k] for k in ("tunnel","mountain","underground","elevated")],[15,30,10,10])
        before=s["spent"]
        with patch.object(net,"edge",return_value=(100,True)),patch.object(net,"mountain",return_value=True):
            net.edit(s,dict(action="line",stops=[0,1],heights=[-1,-1]))
        self.assertEqual(s["spent"]-before,120+65+15+30+20+115)

    def test_dispatch_speed_fault_repair_and_reserve(self):
        s=self.s
        net.edit(s,dict(action="line",stops=[0,1],gap=16))
        line=s["lines"][0]
        self.learn(0,1,4,8,12,13,14,15,18,19,24,25)
        normal=64+54+33+16
        self.assertEqual(net.running(s,line),normal+20)
        self.assertEqual(net.interval(s,line),4)
        s["t"]=30
        self.assertEqual(net.running(s,line),normal)
        s["event"]=dict(name="暴雨限速",line=1)
        self.assertAlmostEqual(net.running(s,line),normal*.85)
        s["event"]=dict(name="列车故障",line=1,stop=0,until=60)
        self.assertEqual(sim.incident_status(s)["repairCost"],30)
        before=s["spent"]
        net.respond(s,dict(action="repair",line=1,until=60))
        self.assertEqual((s["spent"]-before,s["event"]["until"]),(30,40))
        s.update(event=None,wait=[[0,1,2,30,30,0,0,0,99]],t=35)
        with patch.object(sim,"develop"):
            sim.tick(s)
        self.assertEqual(net.interval(s,line),2)
        line["crowd"]=.9
        net.move(s,net.Routes(s))
        self.assertEqual(net.capacity(line),21)
        line["crowd"]=0
        net.move(s,net.Routes(s))
        self.assertEqual(net.capacity(line),15)

    def test_passenger_and_expense_ranks(self):
        s=self.s
        self.learn(2,4,5,10,11)
        city.demand(s,random.Random(41))
        self.assertGreaterEqual(s["wait"][-1][9]["patience"],165)
        net.edit(s,dict(action="line",stops=[0,1],count=5,cars=3))
        s.update(t=129,wait=[[0,1,1,0,0,0,0,previous,200] for previous in (0,1)])
        with patch.object(sim,"develop"):
            sim.tick(s)
        self.assertEqual(s["expenses"],12)
        self.assertEqual([g[7] for g in s["wait"]],[1])


class Simulation(unittest.TestCase):
    def test_research_capacity_applies_to_future_platforms_and_rebuilds(self):
        s=city.new_city(dict(mode="business",city="广州"),11)
        s.update(tech=2,cash=3000)
        for k in (2,3):
            ops.modify(s,dict(action="research",key=k),net)
        self.assertTrue(city.district(s,random.Random(70),{0,1,2,3},0,3500))
        self.assertTrue(city.add_place(s,random.Random(42),0))
        s["water"]=[]
        net.edit(s,dict(action="station",x=30,y=30))
        a=len(s["places"])-1
        self.assertTrue(all(p["cap"]==36 for p in s["places"]))
        for action in ("expand","demolish","build"):
            net.edit(s,dict(action=action,stop=a))
        self.assertEqual(s["places"][a]["cap"],36)

    def test_multilevel_transfer_priority_respects_ready_time_and_capacity(self):
        s=city.new_city(dict(mode="sandbox",terrain="plain"),11)
        for stops in ([0,1],[1,3]):
            net.edit(s,dict(action="line",stops=stops))
        def boarded():
            s["wait"]=[[1,3,8,0,0,0,0,0,0],[1,3,5,0,0,0,0,1,1],[1,3,3,0,0,0,0,1,0]]
            tr=dict(at=1,to=3,riders=[])
            net.board(s,s["lines"][1],tr,net.Routes(s),{})
            self.assertEqual(sum(g[2] for g in s["wait"]),8)
            return [(g[7],g[2]) for g in tr["riders"]]
        self.assertEqual(boarded(),[(0,8)])
        ops.modify(s,dict(action="research",key=12),net)
        self.assertEqual(boarded(),[(1,3),(0,5)])
        ops.modify(s,dict(action="undo"),net)
        self.assertEqual(boarded(),[(0,8)])

    def test_service_breakdown_caps_shared_check_and_preserves_actual_loss(self):
        s=city.new_city(dict(mode="business",city="广州"),11)
        s.update(t=79,happy=46,lost=45,generated=105,wait=[[0,1,30,10,10,0,0,0,0],[1,0,25,10,10,0,0,0,0]])
        s["places"][0]["jam"],s["places"][1]["jam"]=27,12
        with patch.object(sim,"develop"):
            sim.tick(s)
            loss=s["serviceLoss"]
            self.assertEqual(loss,dict(t=80,points=8,jams=[[0,3],[1,1]],noLines=True,loss=[45,105],
                                       checks=dict(wait=70,cover=0,delivery=[0,50])))
            self.assertEqual(s["happy"],38)
            sim.tick(s)
            self.assertEqual(s["serviceLoss"]["checks"],{})
            self.assertEqual(s["happy"],32)
            self.assertEqual(sim.view(s)["serviceRisks"]["checks"]["wait"],71)

    def test_service_alert_rearms_and_excludes_other_modes(self):
        s=dict(mode="business",happy=40,end="",critical=0)
        self.assertTrue(metro.service_warning(s))
        for value in (39,42,49,40,50):
            s["happy"]=value
            self.assertFalse(metro.service_warning(s))
        s["happy"]=38
        self.assertTrue(metro.service_warning(s))
        for mode in ("daily","endless","sandbox","city","tutorial","challenge","extreme"):
            self.assertFalse(metro.service_warning(dict(mode=mode,happy=18,critical=1,end="")))
        self.assertFalse(metro.service_warning(dict(mode="business",happy=18,critical=1,end="停运")))

    def test_business_clearing_resets_streak_before_critical_check(self):
        s = city.new_city(dict(mode="business", city="广州"), 11)
        p = s["places"][0]
        p["jam"] = 38
        s.update(happy=19, critical=9, wait=[[0,1,p["cap"]-1,0,0,0,0,0,0]])
        with patch.object(sim, "develop"):
            sim.tick(s)
            self.assertEqual((p["jam"],s["happy"],s["critical"],s["end"]), (0,20,0,""))
            s["wait"][0][2] = p["cap"]
            for _ in range(12):
                sim.tick(s)
            self.assertEqual((p["jam"],s["happy"]), (12,24))
            sim.tick(s)
            self.assertEqual((p["jam"],s["happy"]), (13,23))

    def test_only_unresolved_stations_penalize_and_other_failures_still_apply(self):
        s = city.new_city(dict(mode="business", city="广州"), 11)
        a,b = s["places"][:2]
        a["jam"], b["jam"] = 30,27
        s.update(happy=35, wait=[[1,0,b["cap"],0,0,0,0,0,0]])
        sim.tick(s)
        self.assertEqual((a["jam"],b["jam"],s["happy"]), (0,28,32))
        s.update(t=78, wait=[], happy=10, critical=9)
        sim.tick(s)
        self.assertEqual((b["jam"],s["happy"],s["end"]), (0,9,"停运"))

    def test_accelerated_recovery_only_for_low_business_service(self):
        for mode, expected in (("business",[55,55,56]), ("endless",[54,54,55])):
            s = city.new_city(dict(mode=mode), 11)
            s["happy"] = 54
            s["places"][0]["jam"] = 16
            for value in expected:
                sim.tick(s)
                self.assertEqual((s["places"][0]["jam"],s["happy"]), (0,value))
            s.update(t=5, happy=100)
            sim.tick(s)
            self.assertEqual(s["happy"],100)

    def test_loop_directions_route_and_board_both_ways(self):
        s = city.new_city(dict(mode="tutorial"), 42)
        s["wait"] = [[0,1,3,0,0,0,0,0,0],[0,2,4,0,0,0,0,0,0]]
        spec = dict(action="line", stops=[0,1,2], loop=True, count=2, gap=2)
        net.edit(s, dict(spec, directions=[1,-1]))
        routes = net.Routes(s)
        self.assertEqual(routes.plan(0,2)[:3],(0,1,2))
        self.assertEqual(routes.plan(0,1)[:3],(0,1,1))
        for t in range(1,4):
            s["t"]=t
            net.move(s,routes)
        self.assertEqual([(tr["to"],tr["load"]) for tr in sim.view(s)["trains"]],[(1,3),(2,4)])
        for t in range(4,30):
            s["t"]=t
            net.move(s,routes)
        self.assertEqual(s["delivered"],7)
        net.edit(s,dict(spec,id=1,directions=[-1,-1]))
        self.assertEqual(net.Routes(s).plan(0,1)[:3],(0,1,2))
        self.assertEqual(s["lines"][0]["stops"],[0,1,2])
        del s["lines"][0]["directions"]
        self.assertEqual(net.Routes(s).plan(0,2)[:3],(0,1,1))

    def test_turn_at_station_keeps_train_and_passengers(self):
        for loop in (True,False):
            s = city.new_city(dict(mode="tutorial"), 55)
            s["wait"] = [[0,2,6,0,0,0,0,0,0]]
            net.edit(s,dict(action="line",stops=[0,1,2],loop=loop))
            net.move(s,net.Routes(s))
            tr=s["lines"][0]["trains"][0]
            self.assertEqual(tr["riders"][0][2],6)
            before=[s[k] for k in ("cash","fleet","cars")]
            net.edit(s,dict(action="turn",id=1,number=1))
            self.assertEqual([s[k] for k in ("cash","fleet","cars")],before)
            self.assertEqual((tr["direction"],tr["to"]),(1,1))
            s=json.loads(json.dumps(s))
            routes=net.Routes(s)
            tr=s["lines"][0]["trains"][0]
            for _ in range(tr["left"]+1):
                s["t"]+=1
                net.move(s,routes)
            self.assertEqual((tr["direction"],tr["at"],tr["to"]),(-1,1,0))
            self.assertEqual(tr["riders"][0][2],6)
            for _ in range(50):
                s["t"]+=1
                net.move(s,routes)
            self.assertEqual(s["delivered"],6)

    def test_dispatch_validation_recall_and_opposite_terminal(self):
        s=city.new_city(dict(mode="tutorial"),49)
        spec=dict(action="line",stops=[0,1],count=2,gap=2)
        for bad in ([-1],[False,1],[1,0],None,["1",1]):
            with self.assertRaises(Rule):
                net.build_line(s,dict(spec,directions=bad))
        net.edit(s,dict(spec,directions=[1,-1]))
        for _ in range(4):
            sim.tick(s)
        self.assertEqual([tr["at"] for tr in s["lines"][0]["trains"]],[0,1])
        for n in (0,1,3):
            with self.assertRaises(Rule):
                net.turn_train(s,dict(id=1,number=n))
        net.edit(s,dict(spec,id=1,count=1,recall=0,directions=[1,-1]))
        self.assertEqual(s["lines"][0]["directions"],[-1])

    def test_twelve_solvable_challenges_and_population_conservation(self):
        for lv in range(1,13):
            with self.subTest(level=lv):
                s = city.new_city(dict(mode="challenge",level=lv),154)
                plan(s)
                routes = None
                for _ in range(350):
                    routes = sim.tick(s,routes)
                    aboard = sum(f[5] for f in sim.frame(s))
                    self.assertEqual(s["generated"], aboard+sum(g[2] for g in s["wait"])+s["delivered"]+s["lost"])
                    self.assertTrue(all(f[5] <= f[6] for f in sim.frame(s)))
                    if s["end"]:
                        break
                self.assertEqual(s["end"], "通关")
                self.assertGreater(sim.view(s)["stars"], 0)

    def test_free_hub_and_replanning(self):
        s = city.new_city(dict(mode="tutorial"),42)
        s["wait"] = [[0,3,6,0,0,0,0,0,0]]
        cap = s["places"][1]["cap"]
        for group in [[0,1],[1,3]]:
            net.edit(s,dict(action="line", stops=group))
        self.assertEqual(s["places"][1]["cap"],cap+16)
        cash = s["cash"]
        net.edit(s,dict(action="hub",stop=1))  # Old client command is harmless.
        self.assertEqual((s["cash"],s["places"][1]["cap"]),(cash,cap+16))
        self.assertEqual(net.Routes(s).plan(0,3), (0,1,1,1,False))
        for _ in range(55):
            sim.tick(s)
        self.assertGreaterEqual(s["transfers"],6)
        net.edit(s,dict(action="remove",id=1))
        self.assertIsNone(net.Routes(s).plan(0,3))
        self.assertFalse(s["places"][1]["hub"])
        self.assertEqual(s["places"][1]["cap"],cap)

    def test_crossing_tracks_and_multiple_shared_platforms(self):
        s = city.new_city(dict(mode="sandbox",size=10,terrain="plain"),11)
        for p,(x,y) in zip(s["places"],[(200,200),(500,500),(200,500),(500,200)]):
            p.update(x=x,y=y)
        for stops in ([0,1],[2,3]):
            net.edit(s,dict(action="line",stops=stops))
        self.assertFalse(any(p["hub"] for p in s["places"]))
        self.assertIsNone(net.Routes(s).plan(0,3))
        cap = s["places"][1]["cap"]
        net.edit(s,dict(action="line",stops=[0,1,2]))
        net.edit(s,dict(action="line",stops=[1,3]))
        self.assertTrue(all(p["hub"] for p in s["places"][:4]))
        self.assertEqual(s["places"][1]["cap"], cap+16)
        net.edit(s,dict(action="remove",id=3))
        self.assertEqual([p["hub"] for p in s["places"][:4]],[False,True,False,True])
        self.assertEqual(s["places"][1]["cap"], cap+16)

    def test_legacy_interchange_load_and_undo(self):
        s = city.new_city(dict(mode="business",city="广州"),11)
        net.edit(s,dict(action="line",stops=[0,2,1]))
        cap = s["places"][1]["cap"]
        net.edit(s,dict(action="line",stops=[1,3],hubAt=1))
        s["places"][1].update(hub=False,cap=cap)
        s["places"][1].pop("autoHub")
        old = json.dumps(s)
        loaded = metro.load_city(old)
        self.assertEqual(loaded["places"][1]["cap"],cap+16)
        self.assertEqual(loaded,metro.load_city(json.dumps(loaded)))
        for k in ("cash","wait","t","lines","delivered","happy","growth"):
            self.assertEqual(loaded[k],json.loads(old)[k])
        loaded["undo"]=json.loads(old)
        ops.modify(loaded,dict(action="undo"),net)
        self.assertTrue(loaded["places"][1]["hub"])
        ops.modify(loaded,dict(action="redo"),net)
        self.assertEqual(loaded["places"][1]["cap"],cap+16)
        # Old paid conversion and expansion both survive a route removal.
        loaded["places"][1].pop("autoHub")
        net.edit(loaded,dict(action="expand",stop=1))
        net.edit(loaded,dict(action="remove",id=2))
        self.assertFalse(loaded["places"][1]["hub"])
        self.assertEqual(loaded["places"][1]["cap"],cap+32)
        loaded=metro.load_city(json.dumps(loaded))
        net.edit(loaded,dict(action="line",stops=[1,3]))
        self.assertTrue(loaded["places"][1]["hub"])
        self.assertEqual(loaded["places"][1]["cap"],cap+32)

    def test_express_honours_onboard_tickets_after_hub_loss(self):
        s = city.new_city(dict(mode="tutorial"),42)
        s["wait"]=[[0,1,3,0,0,0,0,0,0]]
        net.edit(s,dict(action="line",stops=[0,1,2],express=True))
        line=s["lines"][0]
        self.assertNotIn(1,net.service(s,line))
        net.edit(s,dict(action="line",stops=[1,3]))
        self.assertIn(1,net.service(s,line))
        net.move(s,net.Routes(s))
        self.assertEqual(line["trains"][0]["riders"][0][2],3)
        net.edit(s,dict(action="remove",id=2))
        self.assertNotIn(1,net.service(s,line))
        for _ in range(30):
            s["t"]+=1
            net.move(s,net.Routes(s))
        self.assertEqual(s["delivered"],3)

    def test_train_capacity_and_rerouting(self):
        s = city.new_city(dict(mode="tutorial"),47)
        s["wait"][0][2] = 20
        net.edit(s,dict(action="line",stops=[0,1]))
        sim.tick(s)
        self.assertEqual(sim.frame(s)[0][5],8)
        net.edit(s,dict(action="line",id=1,stops=[0,1,2],express=True))
        self.assertGreaterEqual(sum(g[2] for g in s["wait"]),26)
        self.assertIsNone(net.Routes(s).plan(0,1))
        self.assertIsNotNone(net.Routes(s).plan(0,2))

    def test_fleet_drag_preserves_passengers_and_active_dispatch(self):
        s = city.new_city(dict(mode="tutorial"), 47)
        s["wait"] = [[0,1,15,0,0,0,0,0,0]]
        s.update(fleet=4, cars=8)
        net.edit(s, dict(action="line", stops=[0,1], cars=2))
        net.move(s, net.Routes(s))
        first = s["lines"][0]["trains"][0]
        self.assertEqual(sum(g[2] for g in first["riders"]), 15)
        prior = json.loads(json.dumps(first))
        net.edit(s, dict(action="line", id=1, stops=[0,1], count=2, cars=2))
        self.assertEqual(s["lines"][0]["trains"], [prior])
        self.assertEqual((s["fleet"], s["cars"]), (2,6))
        net.edit(s, dict(action="line", id=1, stops=[0,1], count=2, cars=1))
        self.assertEqual((s["fleet"], s["cars"]), (2,8))
        self.assertEqual(sum(g[2] for g in first["riders"]), 8)
        self.assertEqual(sum(g[2] for g in s["wait"]), 7)
        snapshot = sim.view(s)
        self.assertEqual(snapshot["info"]["flows"], [[0,1,7]])
        self.assertEqual(snapshot["trains"][0]["destinations"], [[1,8]])
        self.assertEqual(first["left"], prior["left"])
        self.assertIsNot(first["riders"][0][9], s["wait"][0][9])
        net.edit(s, dict(action="line", id=1, stops=[0,1], count=1, recall=0))
        self.assertFalse(s["lines"][0]["trains"])
        self.assertEqual((s["fleet"], s["cars"]), (3,8))
        self.assertEqual(sum(g[2] for g in s["wait"]), 15)
        sim.tick(s)
        self.assertEqual(len(s["lines"][0]["trains"]), 1)

    def test_recall_keeps_other_train_and_rejects_stale_indices(self):
        s = city.new_city(dict(mode="tutorial"), 49)
        net.edit(s, dict(action="line", stops=[0,1], count=2, gap=2))
        for _ in range(4):
            sim.tick(s)
        second = s["lines"][0]["trains"][1]
        before = json.dumps(s)
        for invalid in (False, -1, 2, "0"):
            with self.assertRaises(Rule):
                net.build_line(s, dict(id=1, stops=[0,1], gap=2, count=1, recall=invalid))
            self.assertEqual(json.dumps(s), before)
        net.edit(s, dict(action="line", id=1, stops=[0,1], gap=2, count=1, recall=0))
        self.assertEqual(s["lines"][0]["trains"], [second])

    def test_destination_totals_include_small_flows_and_match_platforms(self):
        s = city.new_city(dict(mode="tutorial"), 22)
        s["wait"] = [[a,b,1,0,0,0,0,0,0] for a in range(6) for b in range(6) if a != b]
        s["wait"].append([0,1,3,0,0,0,0,0,0])
        info = sim.view(s)["info"]
        self.assertEqual(len(info["flows"]), 30)
        self.assertEqual(info["flows"][0], [0,1,4])
        self.assertEqual(len(sim.stats(s)["flows"]), 18)
        for i,n in enumerate(info["waiting"]):
            self.assertEqual(sum(k for a,b,k in info["flows"] if a==i),n)
        self.assertEqual(sum(info["waiting"]), 33)

    def test_feedback_requires_a_real_quick_change(self):
        s=city.new_city(dict(mode="tutorial"),42)
        for stops in ([0,1],[1,3]):
            net.edit(s,dict(action="line",stops=stops))
        for previous,wait,count,expected in [(0,4,1,False),(2,4,1,False),(1,7,1,False),
                                             (1,6,1,True),(1,3,0,False)]:
            s["t"]=20
            s["wait"]=[[1,3,count,0,20-wait,0,0,previous,20]]
            tr=dict(at=1,to=3,riders=[])
            self.assertEqual(net.board(s,s["lines"][1],tr,net.Routes(s),{}),expected)

    def test_feedback_only_on_time_for_normal_direct_service(self):
        for delay,wait,event,expected in [(0,2,None,"onTime"),(1,2,None,"arrival"),
                (0,12,None,"arrival"),(0,1,dict(name="暴雨限速",line=1),"arrival")]:
            s=city.new_city(dict(mode="tutorial"),42)
            net.edit(s,dict(action="line",stops=[0,1]))
            s.update(wait=[[0,1,1,0,0,0,0,0,0]],t=wait,event=event)
            routes=net.Routes(s)
            facts=set()
            net.move(s,routes,facts)
            self.assertFalse(facts)
            s["t"]+=delay
            for _ in range(s["lines"][0]["trains"][0]["total"]):
                s["t"]+=1
                net.move(s,routes,facts)
            self.assertEqual(facts,{(expected,1,1,1)})
            self.assertEqual(s["delivered"],1)

    def test_destination_groups_follow_passengers_through_transfer(self):
        s = city.new_city(dict(mode="tutorial"), 42)
        s["wait"] = [[0,3,4,0,0,0,0,0,0], [0,1,2,0,0,0,0,0,0]]
        s["places"][3]["kind"] = s["places"][1]["kind"]
        for stops in ([0,1],[1,3]):
            net.edit(s,dict(action="line",stops=stops))
        routes = net.Routes(s)
        net.move(s,routes)
        first = sim.view(s)["trains"][0]
        self.assertEqual(first["destinations"],[[3,4],[1,2]])
        self.assertEqual(first["load"],6)
        seen_transfer = seen_connection = False
        for _ in range(65):
            s["t"] += 1
            net.move(s,routes)
            result=sim.view(s)
            seen_transfer |= [1,3,4] in result["info"]["flows"]
            for tr in result["trains"]:
                self.assertEqual(tr["load"],sum(n for _,n in tr["destinations"]))
                if tr["line"]==2 and tr["destinations"]==[[3,4]]:
                    seen_connection=True
            self.assertEqual(sum(tr["load"] for tr in result["trains"])+result["info"]["queue"]+s["delivered"],6)
        self.assertTrue(seen_transfer and seen_connection)
        self.assertEqual(s["delivered"],6)

    def test_crossing_and_budget(self):
        s = city.new_city(dict(mode="challenge",level=4),31)
        t = json.loads(json.dumps(s))
        net.edit(s,dict(action="line",stops=[0,1],bridge=True))
        net.edit(t,dict(action="line",stops=[0,1]))
        self.assertEqual(t["spent"]-s["spent"],175)
        self.assertEqual(s["bridges"],t["bridges"]-1)
        with self.assertRaises(Rule):
            net.edit(s,dict(action="line",stops=[0,0]))
        s["cash"] = 1
        with self.assertRaises(Rule):
            net.edit(s,dict(action="line",stops=[1,2]))

    def test_no_service_fails_and_events_are_announced(self):
        s = city.new_city(dict(mode="endless"),51)
        for _ in range(45):
            sim.tick(s)
        self.assertTrue(s["notice"])
        self.assertFalse(s["event"])
        for _ in range(150):
            sim.tick(s)
            if s["end"]:
                break
        self.assertEqual(s["end"],"停运")
        self.assertEqual(s["delivered"],0)

    def test_business_map_selection_and_first_outlying_district(self):
        maps=city.business_maps()
        self.assertEqual(len(maps),18)
        for option in maps:
            s=city.new_city(dict(mode="business",city=option["name"]),11)
            self.assertEqual((s["water"],s["population"]),(option["water"],12000))
            original=[(p["x"],p["y"]) for p in s["places"]]
            net.edit(s,dict(action="line",stops=[0,2,1,3],loop=True,count=3,gap=3))
            paths=None
            for _ in range(60):
                paths=sim.tick(s,paths)
            self.assertEqual(len(s["places"]),5)
            self.assertEqual(original,[(p["x"],p["y"]) for p in s["places"][:4]])
            p=s["places"][-1]
            self.assertFalse(0<=p["x"]<=1000 and 0<=p["y"]<=660)
            self.assertFalse(city.wet(s,p["x"],p["y"]))
            self.assertGreater(s["extent"],1)
            self.assertEqual((s["fleet"],s["cars"],s["tech"],s["bridges"]),(1,7,2,2))
            self.assertEqual(s["cash"],3200+s["income"]+s["subsidy"]-s["expenses"]-s["spent"])
        with self.assertRaises(Rule):
            city.new_city(dict(mode="business",city="不存在"),1)
        with self.assertRaises(Rule):
            net.edit(s,dict(action="station",x=-600,y=330))
        # Dubai's NW coast is open water. Verify both sides of its new boundary.
        self.assertTrue(city.wet(s,-75,160))
        with self.assertRaises(Rule):
            net.edit(s,dict(action="station",x=-75,y=160))
        net.edit(s,dict(action="station",x=1085,y=345))

    def test_business_expansion_conditions_and_legacy_operations(self):
        s=city.new_city(dict(mode="business"),23)
        s.pop("growth")
        s.pop("extent")
        for _ in range(60):
            sim.tick(s)
        self.assertEqual(len(s["places"]),4)
        self.assertEqual(s["title"],"金穗港")
        self.assertTrue(sim.view(s)["development"]["needs"])
        net.edit(s,dict(action="line",stops=[0,2,1,3],count=2))
        s.update(delivered=100,happy=54)
        self.assertEqual(city.growth_status(s,sim.network(s))["needs"],["服务达到 55"])
        s.update(happy=80,cash=-12)
        self.assertEqual(city.growth_status(s,sim.network(s))["needs"],["还清负债"])

    def test_business_promotions_and_continued_operation(self):
        s=city.new_city(dict(mode="business",city="广州"),11)
        net.edit(s,dict(action="line",stops=[0,2,1,3],loop=True,count=3,gap=3))
        paths=None
        for t in range(1380):
            if t and t%60==0:
                for a,p in enumerate(s["places"]):
                    if p["built"]:
                        continue
                    b=min((i for i,q in enumerate(s["places"]) if q["built"]),
                          key=lambda i:city.dist(s["places"][i],p)-160*s["places"][i]["hub"])
                    net.edit(s,dict(action="line",stops=[b,a],bridge=bool(s["bridges"])))
            paths=sim.tick(s,paths)
            self.assertFalse(s["end"])
        self.assertEqual(s["growth"]["stage"],4)
        self.assertEqual(len(s["growth"]["promotions"]),4)
        self.assertGreater(s["timeline"][-1][0],s["growth"]["promotions"][-1][0])
        self.assertEqual(s["population"],sum(p["residents"] for p in s["places"]))
        self.assertEqual(s["generated"],s["delivered"]+s["lost"]+sum(g[2] for g in s["wait"])+
                         sum(f[5] for f in sim.frame(s)))

    def test_sandbox_and_geography(self):
        for title in city.CITIES:
            s = city.new_city(dict(mode="city",city=title),123)
            self.assertTrue(s["water"])
            self.assertFalse(any(city.wet(s,p["x"],p["y"]) for p in s["places"]))
        s = city.new_city(dict(mode="sandbox",size=60,rate=300,events=False),3)
        for _ in range(200):
            sim.tick(s)
        self.assertFalse(s["end"] or s["event"] or s["notice"])
        self.assertEqual(len(s["places"]),60)


class RegionalMaps(unittest.TestCase):
    def test_shores_islands_and_crossings(self):
        import metro_geography as geo
        waters=set()
        for title in city.CITIES:
            s=city.new_city(dict(mode="city",city=title),11)
            waters.add(json.dumps(s["water"]))
            points=s["places"]
            self.assertTrue(all(not city.wet(s,p["x"],p["y"]) for p in points),title)
            self.assertTrue(any(net.edge(s,i,j)[1] for j in range(len(points)) for i in range(j)),title)
        self.assertEqual(len(waters),18)
        harbour=geo.landscape("香港",2)
        self.assertTrue(city.contains(harbour["water"],-322,365))
        self.assertFalse(city.wet(harbour,-322,365))
        self.assertTrue(city.wet(harbour,550,393))

    def test_region_forecast_and_expansion(self):
        import random
        import metro_geography as geo
        for title in city.CITIES:
            s=city.new_city(dict(mode="business",city=title),11)
            net.edit(s,dict(action="line",stops=[0,2,1,3]))
            if title=="广州":
                self.assertEqual(sim.view(s)["development"]["upcoming"]["name"],"天河公园")
            inner={p[0] for p in geo.sites(title)}-{p["name"] for p in s["places"]}
            for i in range(len(inner)+len(geo.OUTER[title])):
                expected=geo.next_region(s)[0]
                previous=s["extent"]
                self.assertEqual(expected,city.district(s,random.Random(i),set(range(4)),i,3500),title)
                self.assertGreaterEqual(s["extent"],previous)
                if inner:
                    inner.remove(expected)
                self.assertTrue(all(not city.wet(s,p["x"],p["y"]) for p in s["places"]),title)
            self.assertIsNone(geo.next_region(s))
            self.assertTrue(city.district(s,random.Random(77),set(range(4)),40,3500))
            del s["geography"]
            self.assertIsNone(geo.next_region(s))

    def test_unique_colours_and_reuse_before_limit(self):
        s=city.new_city(dict(mode="sandbox",size=5,terrain="plain"),11)
        for _ in range(40):
            net.edit(s,dict(action="line",stops=[0,1],color=1))
        self.assertEqual([l["color"] for l in s["lines"]],list(range(1,41)))
        net.edit(s,dict(action="remove",id=6))
        net.edit(s,dict(action="line",stops=[1,2]))
        self.assertEqual(s["lines"][-1]["color"],6)

    def test_split_and_duplicate_colours_in_legacy_saves(self):
        s=city.new_city(dict(mode="sandbox",size=5,terrain="plain"),11)
        net.edit(s,dict(action="line",stops=[0,1,2],count=2))
        net.edit(s,dict(action="line",stops=[3,4]))
        net.edit(s,dict(action="split",id=1,stop=1))
        self.assertEqual([l["color"] for l in s["lines"]],[1,2,3])
        for line,color in zip(s["lines"],[1,1,2]):
            line["color"]=color
        original=json.loads(json.dumps(s))
        self.assertEqual([l["color"] for l in sim.view(s)["lines"]],[1,3,2])
        self.assertEqual(s,original)
        net.edit(s,dict(action="line",stops=[3,4],id=2))
        self.assertEqual({l["id"]:l["color"] for l in s["lines"]},{1:1,2:3,3:2})


class PlaceNames(unittest.TestCase):
    def test_maps_have_local_landmarks_and_no_collisions(self):
        from metro_places import ATLAS, CATEGORIES
        for title,atlas in ATLAS.items():
            catalog=sum(CATEGORIES[title],[])
            self.assertEqual(len(catalog),len(set(catalog)),title)
            for seed in (0,11,123,54321):
                s=city.new_city(dict(mode="city",city=title),seed)
                labels=[p["name"] for p in s["places"]]
                self.assertEqual(len(set(labels)),18 if title in ("上海","广州","东京") else 13,title)
                self.assertLessEqual(set(labels),set(catalog))
                self.assertEqual(sim.view(s)["waterName"],atlas.water)
                self.assertFalse(city.local_names(s))
                if title=="广州":
                    coords={p["name"]:(p["x"],p["y"]) for p in s["places"]}
                    self.assertLess(coords["荔湾"][0],coords["珠江新城"][0])
                    self.assertLess(coords["白云机场"][1],coords["广州南站"][1])

    def test_new_neighbourhoods_events_and_manual_stations(self):
        from metro_places import CATEGORIES, GEODATA
        import random
        for title in city.CITIES:
            s=city.new_city(dict(mode="business",city=title),11)
            x,y=next((x,y) for x in range(75,950,100) for y in range(80,600,100)
                     if not city.wet(s,x,y) and all(city.dist(dict(x=x,y=y),p)>=36 for p in s["places"]))
            net.edit(s,dict(action="station",x=x,y=y))
            for i in range(25):
                self.assertTrue(city.district(s,random.Random(i),{0,1,2,3},i,3500))
            self.assertTrue(city.add_place(s,random.Random(99),0))
            labels=[p["name"] for p in s["places"]]
            self.assertEqual(len(labels),len(set(labels)),title)
            self.assertLessEqual(set(labels),set(sum(CATEGORIES[title],[])) | set(GEODATA[title]["nearby"]))
        s=city.new_city(dict(mode="sandbox",size=4),11)
        net.edit(s,dict(action="station",x=75,y=80))
        self.assertEqual(s["places"][-1]["name"],"星河小巷")

    def test_real_names_before_easter_eggs_even_for_repeated_airports(self):
        from metro_places import CATEGORIES, GEODATA, choose
        for title, data in GEODATA.items():
            catalog=set(sum(CATEGORIES[title],[])) | set(data["nearby"]) | set(data["reserve"])
            self.assertGreaterEqual(len(catalog),200,title)
            used=set()
            for i in range(400):
                name=choose(title,10,500,330,used)
                self.assertNotIn(name,used,title)
                self.assertNotRegex(name,r"[0-9·]")
                self.assertEqual(name in catalog,i<len(catalog),title)
                used.add(name)
            # Actual expansion flow also consumes all local names before fallback.
            s=city.new_city(dict(mode="city",city=title),11)
            known={p["name"] for p in s["places"]}
            for i in range(len(catalog)-len(known)+2):
                p=dict(x=i*7,y=310,kind=10)
                name=city.place_name(s,p,10)
                self.assertEqual(name in catalog,len(known)<len(catalog),title)
                self.assertNotIn(name,known)
                known.add(name)
                s["places"].append(dict(p,name=name))

    def test_nearest_names_and_real_directions(self):
        import metro_geography as geo
        for title in city.CITIES:
            s=city.new_city(dict(mode="city",city=title),11)
            self.assertEqual(s["geography"],2)
            frame=geo.atlas(title,False)
            self.assertEqual({n for n,*_ in frame["main"]},{p["name"] for p in s["places"]})
            nearby=sim.view(s)["nearby"]
            self.assertGreater(len(nearby),20)
            self.assertFalse({p["name"] for p in s["places"]}&{n for n,*_ in nearby})
            name,x,y=nearby[0]
            self.assertEqual(city.place_name(s,dict(x=x,y=y),-1),name)
            self.assertNotIn("nearby",s)
        for title,west,east,north,south in [
            ("广州","西关","大学城","珠江新城","广州塔"),
            ("上海","上海虹桥站","浦东机场","五角场","上海体育场"),
            ("香港","香港国际机场","启德体育园","尖沙咀","中环"),
            ("东京","涩谷","浅草寺","大井町","羽田机场")]:
            points={p["name"]:p for p in city.new_city(dict(mode="city",city=title),87)["places"]}
            self.assertLess(points[west]["x"],points[east]["x"])
            self.assertLess(points[north]["y"],points[south]["y"])

    def test_legacy_numbers_translate_without_changing_saved_routes(self):
        import metro_geography as geo
        for mode in ("business","sandbox"):
            s=city.new_city(dict(mode=mode,city="广州",size=6),11)
            if mode=="business":
                s.update(geography=1,**geo.landscape("广州"))
                self.assertEqual(geo.terrain(s,2),geo.landscape("广州",2))
            for p,name in zip(s["places"],["机场2","机场3","白云机场·2" if mode=="business" else "新站3","自定站7"]):
                p["name"]=name
            original=json.loads(json.dumps(s))
            labels=[p["name"] for p in sim.view(s)["places"]]
            self.assertEqual(len(labels),len(set(labels)))
            self.assertFalse(any(n[-1].isdigit() for n in labels[:3]))
            self.assertEqual(labels[3],"自定站7")
            self.assertEqual(s,original)

    def test_first_edition_opening_names_and_all_maps(self):
        for title,old in city.EARLY_NAMES.items():
            s=city.new_city(dict(mode="city",city=title),11)
            del s["geography"]
            for i,n in old.items():
                s["places"][i]["name"]=n
            v=sim.view(s)
            for i in old:
                self.assertEqual(v["places"][i]["name"],city.CITIES[title][1][i],title)
            labels=[p["name"] for p in v["places"]]
            self.assertEqual(len(labels),len(set(labels)),title)

    def test_previous_terrain_uses_local_names_and_keeps_future_districts(self):
        import metro_geography as geo
        for title in city.CITIES:
            s=city.new_city(dict(mode="business",city=title),11)
            s.update(geography=1,**geo.landscape(title))
            for p,(n,k,x,y) in zip(s["places"],geo.sites(title)):
                p.update(name=n,x=x,y=y)
            n,x,y=next(p for p in geo.neighbourhoods(s) if 0<p[1]<1000 and 0<p[2]<660)
            p=dict(s["places"][0],kind=-1,name="新站5",x=x,y=y,born=40)
            s["places"].append(p)
            s["timeline"]=[[40,"新站5"]]
            s["growth"]["receipt"]=dict(t=40,name="新站5")
            original=json.loads(json.dumps(s))
            v=sim.view(s)
            self.assertEqual(v["places"][4]["name"],n,title)
            self.assertEqual(v["timeline"],[[40,n]])
            self.assertEqual(v["growth"]["receipt"]["name"],n)
            self.assertNotIn(n,[a for a,*_ in v["nearby"]])
            self.assertNotIn(n,city.reserved_names(s))
            self.assertEqual(s,original)
            other=city.place_name(s,p,-1)
            self.assertNotEqual(other,n)
            s["places"].append(dict(p,name=other,born=50))
            self.assertEqual(sim.view(s)["places"][:5],v["places"],title)

    def test_legacy_auto_labels_are_projected_without_rewriting_history(self):
        s=city.new_city(dict(mode="business",city="广州"),11)
        p=s["places"][0]
        p.update(name="青松家园12",born=10)
        s["places"][1]["name"]="旧城自定站"
        s["timeline"]=[[10,p["name"]]]
        s["growth"]["receipt"]=dict(t=10,name=p["name"])
        original=json.loads(json.dumps(s))
        current=sim.view(s)
        self.assertEqual(s,original)
        self.assertEqual(current["places"][0]["name"],"西关")
        self.assertEqual(current["places"][1]["name"],"旧城自定站")
        self.assertEqual(current["timeline"],[[10,"西关"]])
        self.assertEqual(current["growth"]["receipt"]["name"],"西关")
        self.assertEqual(current["places"],sim.view(original)["places"])


class Corridors(unittest.TestCase):
    def city(self):
        s=city.new_city(dict(mode="business",city="广州"),11)
        s.update(cash=60000,fleet=30,cars=80,tech=10,bridges=20)
        return s

    def resources(self,s):
        return (s["fleet"]+sum(l["count"] for l in s["lines"]),
                s["cars"]+sum(l["count"]*(l["cars"]-1) for l in s["lines"]),
                s["tech"]+sum(l["speed"]-1 for l in s["lines"]),
                s["bridges"]+sum(len(l["bridges"]) for l in s["lines"]))

    def test_merge_both_ends_and_reverse(self):
        for a,b in [([0,1],[1,2,3]),([0,1],[3,2,1]),([2,3],[0,1,2]),([2,3],[2,1,0])]:
            s=self.city()
            net.edit(s,dict(action="line",stops=a,count=7,cars=3,bridge=True,speed=2))
            net.edit(s,dict(action="line",stops=b,count=6,cars=2,bridge=True,speed=3))
            before=self.resources(s),s["cash"]
            s["notice"]=dict(name="线路维修",line=2)
            net.edit(s,dict(action="merge",id=1,other=2,stops=[3,1],count=99))
            self.assertEqual((self.resources(s),s["cash"]),before)
            self.assertEqual(s["notice"]["line"],1)
            l,=s["lines"]
            self.assertEqual((l["stops"],l["count"],l["cars"],l["speed"]),([0,1,2,3],10,3,3))
            self.assertEqual(l["water"],len(l["bridges"]))

    def test_split_and_rejoin_loop(self):
        s=self.city()
        net.edit(s,dict(action="line",stops=[0,1,2,3],loop=True,count=5,bridge=True,heights=[0,1,1,0]))
        before=self.resources(s),s["cash"]
        net.edit(s,dict(action="split",id=1,stop=2,second=0))
        self.assertEqual([l["stops"] for l in s["lines"]],[[0,1,2],[2,3,0]])
        self.assertTrue(all(s["places"][a]["hub"] for a in (0,2)))
        self.assertEqual((self.resources(s),s["cash"]),before)
        self.assertIsNotNone(net.Routes(s).plan(1,3))
        net.edit(s,dict(action="merge",id=1,other=2))
        l,=s["lines"]
        self.assertTrue(l["loop"])
        self.assertEqual(l["heights"],[0,1,1,0])
        self.assertEqual(self.resources(s),before[0])

    def test_occupied_split_single_train_then_merge(self):
        s=self.city()
        net.edit(s,dict(action="line",stops=[0,1,2,3],cars=2))
        for _ in range(20):
            sim.tick(s)
            if any(f[5] for f in sim.frame(s)):
                break
        self.assertGreater(sum(f[5] for f in sim.frame(s)),0)
        before=self.resources(s),s["cash"]
        board=s["lines"][0]["board"]
        net.edit(s,dict(action="split",id=1,stop=1))
        self.assertEqual((self.resources(s),s["cash"]+115+35),before)
        self.assertEqual(sum(g[2] for g in s["wait"])+s["delivered"]+s["lost"],s["generated"])
        for _ in range(30):
            sim.tick(s)
        net.edit(s,dict(action="merge",id=1,other=2))
        self.assertGreaterEqual(s["lines"][0]["board"],board)
        self.assertEqual(s["lines"][0]["revenue"],s["delivered"]*6)
        self.assertEqual(self.resources(s),before[0])
        self.assertEqual(sum(g[2] for g in s["wait"])+s["delivered"]+s["lost"],s["generated"])

    def test_invalid_joins_and_cuts(self):
        for left,right in [([0,1],[2,3]),([0,1,2],[1,3]),([0,1],[1,0])]:
            s=self.city()
            for ids in (left,right):
                net.edit(s,dict(action="line",stops=ids))
            with self.assertRaises(Rule):
                net.edit(s,dict(action="merge",id=1,other=2))
            with self.assertRaises(Rule):
                net.edit(s,dict(action="split",id=1,stop=left[0]))
        s=self.city()
        net.edit(s,dict(action="line",stops=[0,1]))
        net.edit(s,dict(action="line",stops=[1,2],heights=[1,0]))
        with self.assertRaises(Rule):
            net.edit(s,dict(action="merge",id=1,other=2))

    def test_growth_balance_and_clearance(self):
        import random
        for title in city.CITIES:
            s=city.new_city(dict(mode="business",city=title),11)
            net.edit(s,dict(action="line",stops=[0,2,1,3]))
            for j in range(40):
                self.assertTrue(city.district(s,random.Random(j),set(range(4)),j,10000))
                p=s["places"][-1]
                self.assertFalse(city.wet(s,p["x"],p["y"]))
                self.assertGreaterEqual(min(city.dist(p,q) for q in s["places"][:-1]),115)
            counts=[sum((p["x"]>=500)==x and (p["y"]>=330)==y for p in s["places"][4:]) for x in (True,False) for y in (True,False)]
            self.assertGreaterEqual(min(counts),4,(title,counts))

    def test_offer_extension_and_infill(self):
        s=self.city()
        for i,p in enumerate(s["places"]):
            p.update(x=i*150,y=100)
        net.edit(s,dict(action="line",stops=[0,2]))
        self.assertEqual(net.access_plan(s,1),dict(id=1,stop=1,insert=1))
        self.assertEqual(net.access_plan(s,3),dict(id=1,stop=3,insert=2))
        self.assertIsNone(net.access_plan(s,2))


class Account(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        path = Path(folder.name)/"city.sqlite3"
        lan.initialize(path)
        self.db = lan.connect(path)
        self.addCleanup(self.db.close)
        with self.db:
            self.db.execute("INSERT INTO users(id,name,salt,password,grade) VALUES('kid','Metro',X'',X'',3)")
            self.db.execute("INSERT INTO park_settings VALUES(1,1)")
        self.rev = 0

    def command(self, action, **options):
        d = dict(op="metro",action=action,grade=3,slot=1,rev=self.rev,parkClient="tablet")
        d.update(options)
        r = games.command(self.db, ("kid","Metro",False,3), d, lan.account_snapshot)
        self.rev = r.get("rev", self.rev)
        return r

    def test_early_city_updates_names_on_load_without_altering_the_saved_network(self):
        self.command("new",mode="business",city="上海")
        self.command("line",stops=[0,2,1,3])
        s=json.loads(self.db.execute("SELECT state FROM metro_cities").fetchone()[0])
        s.pop("geography")
        s.pop("features")
        for p,name in zip(s["places"],["浦西","自定站名","杨浦","南京路"]):
            p["name"]=name
        s.update(alias="测试旧城",timeline=[[30,"南京路"]])
        s["places"][3]["born"]=30
        s["growth"]["receipt"]=dict(t=30,name="南京路")
        with self.db:
            self.db.execute("UPDATE metro_cities SET state=?",(json.dumps(s),))
        for client in ("phone","tablet"):
            view=self.command("load",parkClient=client)["city"]
            self.assertEqual([p["name"] for p in view["places"]],["静安","自定站名","五角场","南京东路"])
            self.assertEqual(view["timeline"],[[30,"南京东路"]])
            self.assertEqual(view["growth"]["receipt"]["name"],"南京东路")
            self.assertEqual(view["alias"],"测试旧城")
            self.assertEqual(view["lines"][0]["stops"],[0,2,1,3])
            self.assertTrue(view["nearby"])
            saved=json.loads(self.db.execute("SELECT state FROM metro_cities").fetchone()[0])
            self.assertEqual(s,saved)

    def test_business_warning_stops_fast_clock_before_incident_and_survives_load(self):
        now=1800000000
        with patch("time.time",return_value=now):
            self.command("new",mode="business",city="广州")
            self.command("line",stops=[0,2,1,3])
            s=json.loads(self.db.execute("SELECT state FROM metro_cities").fetchone()[0])
            s.update(t=16,happy=42,generated=35,wait=[[0,1,35,1,1,0,0,0,100]],
                     notice=dict(name="车站关闭",stop=1,line=1,kind=None,until=41),nextEvent=18)
            s["places"][0]["jam"]=14
            with self.db:
                self.db.execute("UPDATE metro_cities SET state=?",(json.dumps(s),))
            self.command("clock",speed=8)
        with patch("time.time",return_value=now+1.1):
            result=self.command("clock",speed=8)
            v=result["city"]
            self.assertEqual((v["t"],v["happy"],v["speed"],len(result["frames"])),(18,40,0,2))
            self.assertTrue(v["servicePause"] and v["event"])
            self.assertEqual(self.db.execute("SELECT speed,fraction FROM metro_cities").fetchone(),(0,0))
        with patch("time.time",return_value=now+20):
            v=self.command("load")["city"]
            self.assertEqual((v["servicePause"],v["t"],v["serviceLoss"]["jams"]),(True,18,[[0,1]]))
            v=self.command("expand",stop=0)["city"]
            self.assertEqual((v["servicePause"],v["t"],v["serviceRisks"]["jams"]),(False,18,[]))
            self.assertEqual(v["serviceLoss"]["jams"],[[0,1]])
            self.command("clock",speed=1)
        with patch("time.time",return_value=now+21):
            v=self.command("clock",speed=1)["city"]
            self.assertEqual((v["t"],v["happy"],v["speed"]),(19,41,1))

    def test_red_alert_and_final_warning_enforce_time_to_act(self):
        now=1800000000
        def clock(at,speed=8):
            with patch("time.time",return_value=now+at):
                return self.command("clock",speed=speed)["city"]
        with patch("time.time",return_value=now):
            self.command("new",mode="business",city="广州")
            s=json.loads(self.db.execute("SELECT state FROM metro_cities").fetchone()[0])
            s.update(t=10,happy=21,generated=30,wait=[[0,1,30,0,0,0,0,0,0]])
            s["places"][0]["jam"]=28
            with self.db:
                self.db.execute("UPDATE metro_cities SET state=?",(json.dumps(s),))
            self.assertTrue(self.command("load")["city"]["servicePause"])
        clock(0)
        v=clock(2)
        self.assertEqual((v["t"],v["critical"],v["speed"],v["servicePause"]),(11,1,0,True))
        self.assertEqual(clock(4)["speed"],1)
        v=clock(6)
        self.assertEqual((v["critical"],v["happy"],v["speed"],v["serviceRescue"]),(2,15,0,12))
        self.assertTrue(v["servicePause"])
        self.assertEqual(clock(7)["speed"],1)
        for at in (9,11):
            self.assertFalse(clock(at)["servicePause"])
        v=clock(12)
        self.assertEqual((v["critical"],v["speed"],v["servicePause"],v["end"]),(7,0,True,""))
        self.assertEqual(clock(14)["t"],17)
        self.assertEqual(clock(16)["critical"],9)
        v=clock(17)
        self.assertEqual((v["end"],v["servicePause"]),("停运",False))

    def test_load_and_paused_expansion_clear_only_resolved_alerts(self):
        self.command("new",mode="business",city="广州")
        self.command("line",stops=[0,2,1,3])
        s=json.loads(self.db.execute("SELECT state FROM metro_cities").fetchone()[0])
        s["places"][0]["jam"],s["places"][1]["jam"]=16,30
        s.update(wait=[[0,1,24,0,0,0,0,0,0]], generated=24, happy=35)
        with self.db:
            self.db.execute("UPDATE metro_cities SET state=?", (json.dumps(s),))
        def check(action, jams, **params):
            city = self.command(action,**params)["city"]
            self.assertEqual([p["jam"] for p in city["places"][:2]], jams)
            self.assertEqual((city["happy"],city["t"],city["info"]["queue"]), (35,0,24))
        check("load",[16,0])
        check("expand",[0,0],stop=0)
        check("undo",[16,0])
        check("redo",[0,0])
        check("load",[0,0],parkClient="phone")

    def test_restructure_atomic_save(self):
        self.command("new",mode="business",city="广州")
        self.command("line",stops=[0,1,2,3],count=2)
        result=self.command("split",id=1,stop=2)
        stale=self.rev
        with self.assertRaises(Rule):
            self.command("merge",id=1,other=1)
        self.assertEqual(self.command("load")["city"]["lines"],result["city"]["lines"])
        with self.assertRaises(Rule):
            self.command("merge",id=1,other=2,rev=stale)
        merged=self.command("merge",id=1,other=2)["city"]
        self.assertEqual(self.command("undo")["city"]["lines"],result["city"]["lines"])
        self.assertEqual(self.command("redo")["city"]["lines"],merged["lines"])
        self.assertEqual(self.command("load",parkClient="phone")["city"]["lines"],merged["lines"])

    def test_journeys_only_in_current_clock_response(self):
        with patch("time.time",return_value=1800000000):
            self.command("new",mode="tutorial")
            self.command("line",stops=[0,1])
            self.command("clock",speed=8)
        with patch("time.time",return_value=1800000002):
            result=self.command("clock",speed=0)
            self.assertIn(("onTime",1,1,1),result["journeys"])
            self.assertNotIn("journeys",result["city"])
            self.assertTrue(any(c=="onTime" and (l,n,i)==(1,1,1) for c,_,l,n,i in result["speakers"]))
            resumed=self.command("load")
            self.assertFalse(resumed["journeys"])
            self.assertFalse(resumed["speakers"])
            raw=self.db.execute("SELECT state FROM metro_cities").fetchone()[0]
            self.assertNotIn("journeys",json.loads(raw))
            self.assertNotIn("speakers",json.loads(raw))

    def test_host_clock_stale_devices_and_limits(self):
        with patch("time.time",return_value=1800000000):
            self.command("new",mode="endless")
            self.command("clock",speed=8)
            with self.assertRaises(Rule):
                self.command("save",rev=1)
        with patch("time.time",return_value=1800000001):
            result = self.command("clock",speed=4,score=9999,elapsed=9999)
            self.assertEqual(result["city"]["t"],8)
            self.assertEqual(result["city"]["info"]["score"],0)
            self.command("load",parkClient="other")
            with self.assertRaises(Rule):
                self.command("line",stops=[0,1])
            with self.assertRaises(Rule):
                self.command("new",mode="sandbox",grade=4)
        with self.db:
            self.db.execute("INSERT INTO park_limits VALUES('kid',0)")
        with self.assertRaises(Rule):
            self.command("load")

    def test_first_win_cap_and_growth_wallet(self):
        before = lan.account_snapshot(self.db,"kid")
        for i,level in enumerate([1,1,2,3]):
            self.command("new",mode="challenge",level=level)
            state = json.loads(self.db.execute("SELECT state FROM metro_cities").fetchone()[0])
            # Put the server one edit before a win, then use normal authorization and settlement.
            state.update(delivered=100,school=1,pupils=1)
            with self.db:
                self.db.execute("UPDATE metro_cities SET state=?", (json.dumps(state),))
            if level == 3:
                self.command("line",stops=[0,2,1])
                stops = [2,4,3]
            else:
                stops = [0,2,1,3]
            result = self.command("line",stops=stops)
            self.assertEqual(result["city"]["end"],"通关")
            self.assertEqual(result["paid"],int(i in (0,2)))
            with self.assertRaises(Rule):
                self.command("finish")
        after = lan.account_snapshot(self.db,"kid")
        self.assertEqual(after["points"]-before["points"],2)
        self.assertEqual(self.db.execute("SELECT sum(xp) FROM family_ledger").fetchone()[0],2)
        self.assertIn("初级规划师", [b["title"] for b in growth_awards.game_keepsakes(self.db,"kid")])
        self.assertEqual(len(self.command("status")["history"]),4)

    def test_archive_isolation_revision_conflicts_and_recovery(self):
        self.command("new",mode="tutorial")
        self.command("line",stops=[0,1])
        saved=self.command("save")
        db=self.db
        with db:
            db.execute("INSERT INTO users(id,name,salt,password,grade) VALUES('kid2','Friend',X'',X'',3)")
        self.assertFalse(metro.status(db,"kid2")["saves"])
        with self.assertRaises(Rule):
            games.command(db,("kid2","Friend",False,3),dict(grade=3,op="metro",slot=1,action="load",
                          parkClient="tablet"),lan.account_snapshot)
        self.assertEqual(self.command("load")["city"]["lines"],saved["city"]["lines"])
        old=self.rev
        self.assertEqual(self.command("rename",name="收藏")["saves"][0]["title"],"收藏")
        with self.assertRaises(Rule):
            self.command("delete",rev=old)
        self.command("load")
        self.assertFalse(self.command("delete")["saves"])
        with self.assertRaises(Rule):
            self.command("load")

    def test_incident_speed_and_interventions_survive_reload(self):
        now=1800000000
        with patch("time.time",return_value=now):
            self.command("new",mode="business",city="广州")
            self.command("line",stops=[0,2,1,3],count=2,loop=True)
            state=json.loads(self.db.execute("SELECT state FROM metro_cities").fetchone()[0])
            state.update(nextEvent=16,forced="列车故障",events=True)
            with self.db:
                self.db.execute("UPDATE metro_cities SET state=?",(json.dumps(state),))
            self.command("clock",speed=8)
        with patch("time.time",return_value=now+1):
            notice=self.command("clock",speed=8)["city"]
            self.assertEqual((notice["incident"]["remaining"],notice["speed"]),(8,8))
        with patch("time.time",return_value=now+3):
            fault=self.command("clock",speed=8)["city"]
            self.assertEqual((fault["t"],fault["speed"],fault["slowed"]),(16,1,True))
            target=dict(line=fault["event"]["line"],until=fault["event"]["until"])
            relief=self.command("relief",**target)["city"]
            self.assertEqual(relief["fleet"],fault["fleet"]-1)
            self.assertEqual(relief["trains"],fault["trains"])
            with self.assertRaises(Rule):
                self.command("relief",**target)
            fixed=self.command("repair",**target)["city"]
            self.assertEqual(fixed["cash"],fault["cash"]-90)
            self.assertEqual(fixed["incident"]["remaining"],8)
            for end in (target["until"],fixed["event"]["until"]):
                with self.assertRaises(Rule):
                    self.command("repair",line=1,until=end)
            saved=self.command("load")["city"]
            for key in ("event","incident","fleet","cash","trains"):
                self.assertEqual(saved[key],fixed[key])
            self.command("clock",speed=8)
        for i in (4,5):
            with patch("time.time",return_value=now+i):
                recovered=self.command("clock",speed=8)["city"]
                self.assertIsNone(recovered["event"])
                self.assertEqual(recovered["fleet"],fault["fleet"])

    def test_business_autosave_across_days_and_resume(self):
        now=1800000000
        with patch("time.time",return_value=now):
            self.command("new",mode="business",city="上海")
            self.command("line",stops=[0,2,1,3],loop=True,count=3,gap=3)
            self.command("clock",speed=8)
        for i in range(1,15):
            with patch("time.time",return_value=now+i):
                last=self.command("clock",speed=8)
                if last["city"]["t"]==60:
                    break
        saved=last["city"]
        self.assertEqual(saved["t"],60)
        self.assertEqual(saved["growth"]["districts"],1)
        with patch("time.time",return_value=now+86400):
            restored=self.command("load")["city"]
            for key in ("t","seed","places","lines","trains","water","extent","cash","growth","timeline","info"):
                self.assertEqual(restored[key],saved[key],key)
            self.assertEqual(self.command("status")["saves"][0]["stage"],"小镇")
            self.command("clock",speed=1)
        with patch("time.time",return_value=now+86401):
            after=self.command("clock",speed=0)
            self.assertEqual(after["city"]["t"],61)
            self.assertEqual(after["city"]["growth"],saved["growth"])
            self.assertEqual(after["paid"],0)

    def test_daily_clock_pause_and_network_authority(self):
        def operate(speed):
            with patch("time.time",return_value=1800000000):
                self.command("new",mode="daily",seed=1)
                self.command("line",stops=[0,2,1,3],peak=True,count=2)
                self.command("clock",speed=speed)
            for i in range(1,80//speed+1):
                with patch("time.time",return_value=1800000000+i):
                    last=self.command("clock",speed=speed if i<80//speed else 0)
            with patch("time.time",return_value=1800000090):
                self.assertEqual(self.command("clock",speed=0)["city"]["t"],80)
            c=last["city"]
            return [c[k] for k in ("seed","info","delivered","lines","event","cash","places")]+[last["frames"][-1]]
        reference=operate(1)
        for speed in (2,4,8):
            self.assertEqual(reference,operate(speed))
        self.assertFalse(self.command("status")["daily"])

    def test_edit_undo_redo_and_study(self):
        self.command("new",mode="business")
        s=self.command("line",stops=[0,1],count=2,cars=2)["city"]
        self.assertEqual(self.command("undo")["city"]["lines"],[])
        again=self.command("redo")["city"]
        for key in ("cash","cars","fleet","lines"):
            self.assertEqual(s[key],again[key])
        self.assertEqual(self.command("study",question=1,answer=32)["city"]["cash"],s["cash"]+65)
        with self.assertRaises(Rule):
            self.command("study",question=1,answer=32)
        with self.assertRaises(Rule):
            self.command("undo")
        self.command("research",key=0)
        self.assertEqual(self.command("load")["city"]["research"],[0])
        with self.assertRaises(Rule):
            self.command("research",key=0)

    def test_research_budget_prerequisites_undo_and_persistence(self):
        rules=self.command("status")["researchRules"]
        self.assertEqual(rules["costs"],[(150,1),(260,1),(400,2)])
        self.assertEqual(rules["requires"],{k:k-1 for k in range(1,28,2)})
        self.command("new",mode="business")
        before=self.command("line",stops=[0,1])["city"]
        for k in (True,-1,28,"1",1):
            with self.assertRaises(Rule):
                self.command("research",key=k)
        after=self.command("research",key=0,cash=0,tech=0)["city"]
        self.assertEqual(after["cash"],before["cash"]-150)
        self.assertEqual(after["tech"],0)
        self.assertEqual(after["lines"][0]["research"],[0])
        for k in (0,1,2):
            with self.assertRaises(Rule):
                self.command("research",key=k)
        undone=self.command("undo")["city"]
        for name in ("cash","tech","spent","research","lines"):
            self.assertEqual(undone[name],before[name])
        self.command("redo")
        loaded=self.command("load")["city"]
        for name in ("cash","tech","spent","research","lines"):
            self.assertEqual(loaded[name],after[name])
        with self.db:
            self.db.execute("UPDATE metro_cities SET state=json_set(state,'$.cash',149,'$.tech',1)")
        with self.assertRaises(Rule):
            self.command("research",key=1)
        loaded=self.command("load")["city"]
        self.assertEqual((loaded["cash"],loaded["tech"],loaded["research"]),(149,1,[0]))

    def test_upgrade_old_save_undo_redo_and_no_duplicate_charge(self):
        self.command("new",mode="business")
        self.command("line",stops=[0,1])
        self.command("research",key=0)
        s=json.loads(self.db.execute("SELECT state FROM metro_cities").fetchone()[0])
        s.update(cash=660,tech=3)
        s["lines"][0].pop("seatBonus")
        self.assertNotIn("researchLevels",s)
        with self.db:
            self.db.execute("UPDATE metro_cities SET state=?",(json.dumps(s),))
        old=self.command("load")["city"]
        self.assertEqual(net.capacity(old["lines"][0]),11)
        for level in (0,1,3,False,2.0,"2",None):
            with self.assertRaises(Rule):
                self.command("research",key=0,level=level)
        second=self.command("research",key=0,level=2,cash=0,tech=0)["city"]
        self.assertEqual((second["cash"],second["tech"],second["researchLevels"]),(400,2,{"0":2}))
        for args in ({},{"level":2},{"level":4}):
            with self.assertRaises(Rule):
                self.command("research",key=0,**args)
        self.assertEqual(self.command("undo")["city"]["lines"],old["lines"])
        self.assertEqual(self.command("redo")["city"]["cash"],400)
        self.command("research",key=0,level=3)
        with self.assertRaises(Rule):
            self.command("research",key=0,level=3)
        final=self.command("load",parkClient="phone")["city"]
        self.assertEqual((final["cash"],final["tech"],final["research"]),(0,0,[0]))
        self.assertEqual(net.capacity(final["lines"][0]),15)
        self.assertEqual(final["rates"]["seats"],7)

    def test_upgrade_shortfall_and_advanced_technology_prerequisite(self):
        self.command("new",mode="business")
        with self.assertRaises(Rule):
            self.command("research",key=27,level=1)
        self.command("research",key=26)
        with self.db:
            self.db.execute("UPDATE metro_cities SET state=json_set(state,'$.cash',810,'$.tech',3)")
        self.command("research",key=27)
        self.command("research",key=27,level=2)
        with self.assertRaises(Rule):
            self.command("research",key=27,level=3)
        state=self.command("load")["city"]
        self.assertEqual((state["cash"],state["tech"],state["rates"]["slope"]),(400,1,45))
        self.assertEqual(state["rates"]["rail"],60)

    def test_all_research_effects_and_authority(self):
        self.command("new",mode="sandbox",terrain="river",size=12)
        self.command("line",stops=[0,1],count=2)
        with self.assertRaises(Rule):
            self.command("research",key=1)
        for k in range(20):
            self.command("research",key=k)
        for k in range(5):
            with patch("time.time",return_value=1800000000+k):
                last=self.command("clock",speed=8)["city"]
        self.assertEqual(last["places"][0]["cap"],36)
        self.assertEqual(last["trains"][0]["capacity"],11)
        self.assertEqual(last["research"],list(range(20)))
        with self.assertRaises(Rule):
            self.command("line",stops=[1,0],count=99)

    def test_v1_migration_keeps_legacy_riders(self):
        self.command("new",mode="challenge",level=1)
        self.command("line",stops=[0,1])
        s=json.loads(self.db.execute("SELECT state FROM metro_cities").fetchone()[0])
        s.pop("schema")
        s["wait"]=[[0,1,4,0,0,0,0,0,0]]
        s["lines"][0]["trains"]=[dict(at=0,to=1,direction=1,left=1,total=9,
                                      riders=[[0,1,3,0,0,0,0,0,0,1,True]])]
        with self.db:
            self.db.execute("UPDATE metro_cities SET state=?",(json.dumps(s),))
        self.assertTrue(self.command("load")["city"]["legacy"])
        with patch("time.time",return_value=1800000000):
            self.command("clock",speed=1)
        with patch("time.time",return_value=1800000001):
            self.assertEqual(self.command("clock",speed=0)["city"]["delivered"],3)

    def test_daily_board_and_replay_only_trust_server(self):
        with patch("time.time",return_value=1800000000):
            daily=self.command("new",mode="daily")["city"]
            self.command("line",stops=[0,2,1,3,4],count=2)
            self.command("clock",speed=8)
        for i in range(1,25):
            with patch("time.time",return_value=1800000000+i):
                result=self.command("clock",speed=8,delivered=10**6,score=999999)
                if result["city"]["end"]:
                    break
        with patch("time.time",return_value=1800000030):
            final=result["city"]
            board=self.command("status")["daily"]
            self.assertGreater(final["delivered"],0)
            self.assertEqual(board[0]["score"],final["info"]["score"])
            self.assertLess(board[0]["score"],999999)
            replay=self.command("replay")["city"]
            self.assertEqual(daily["places"],replay["places"])
            self.assertEqual(replay["delivered"],0)

    def test_park_lock_and_sandbox_tools(self):
        with self.db:
            self.db.execute("UPDATE park_settings SET entertainment=0")
        with self.assertRaises(Rule):
            self.command("new",mode="sandbox")
        with self.db:
            self.db.execute("UPDATE park_settings SET entertainment=1")
        self.command("new",mode="sandbox",terrain="plain",size=4)
        result=self.command("river",points=[[40,20],[840,20]])
        self.assertEqual(len(result["city"]["water"]),1)
        self.command("station",kind=10,x=850,y=580)
        self.command("event",event="演唱会")
        self.command("line",stops=[0,4],mode="机场快线")
        with self.assertRaises(Rule):
            self.command("river",points=[[40,35],[810,35]])
        self.assertTrue(self.command("load")["city"]["lines"][0]["express"])

    def test_sandbox_and_practice_never_credit(self):
        self.command("new",mode="endless")
        self.command("finish")
        self.command("practice")
        self.command("line",stops=[0,1,2],loop=True)
        self.assertFalse(self.command("finish")["paid"])
        self.assertFalse(self.db.execute("SELECT count(*) FROM family_ledger").fetchone()[0])
        self.assertNotIn("环线设计师",self.command("status")["badges"])


class Traffic(unittest.TestCase):
    def test_transfer_chain_break_and_reconnect(self):
        s=city.new_city(dict(mode="tutorial"),77)
        s.update(rate=0,generated=1,wait=[[0,3,1,0,0,0,0,0,0]])
        for i in range(3):
            net.edit(s,dict(action="line",stops=[i,i+1]))
        paths=net.Routes(s)
        self.assertIsNotNone(paths.plan(0,3))
        net.edit(s,dict(action="remove",id=2))
        paths=sim.tick(s,paths)
        self.assertIsNone(paths.plan(0,3))
        net.edit(s,dict(action="line",stops=[1,2]))
        for _ in range(100):
            paths=sim.tick(s,paths)
        self.assertEqual((s["delivered"],s["transfers"]),(1,2))

    @staticmethod
    def headways(line,cycle,sign):
        phase=sorted(cycle.position(tr,sign) for tr in line["trains"] if tr["direction"]==sign)
        return [b-a for a,b in zip(phase,phase[1:]+[phase[0]+cycle.length])]

    def incident_city(self,name):
        s=city.new_city(dict(mode="business",city="广州"),11)
        net.edit(s,dict(action="line",stops=[0,2,1,3],loop=True,count=2,directions=[1,-1]))
        for _ in range(15):
            sim.tick(s)
        s["event"]=dict(name=name,line=1,stop=1,until=38,kind=None)
        return s

    def test_relief_restarts_existing_train_and_reserves_fleet(self):
        s=self.incident_city("列车故障")
        pos=sim.frame(s)[0]
        sim.tick(s)
        self.assertEqual(sim.frame(s)[0],pos)
        s.update(fleet=0,cash=89)
        for action in ("relief","repair"):
            with self.assertRaises(Rule):
                net.respond(s,dict(action=action,line=1,until=38))
        self.assertEqual(s["cash"],89)
        s.update(fleet=1,cash=500)
        net.respond(s,dict(action="relief",line=1,until=38))
        self.assertEqual(net.available_fleet(s),0)
        sim.tick(s)
        self.assertNotEqual(sim.frame(s)[0],pos)
        net.edit(s,dict(action="remove",id=1))
        self.assertIsNone(s["event"])
        self.assertEqual(net.available_fleet(s),3)

    def test_closed_station_passengers_and_reopening(self):
        s=self.incident_city("车站关闭")
        tr=s["lines"][0]["trains"][0]
        rider=tr["riders"][0]
        self.assertEqual((rider[1],rider[10]),(1,1))
        info=sim.incident_status(s)
        self.assertEqual(info["waiting"],sum(g[2] for g in s["wait"] if 1 in g[:2]))
        self.assertEqual(info["aboard"],sum(g[2] for t in s["lines"][0]["trains"]
                                           for g in t["riders"] if 1 in (g[1],g[10])))
        for _ in range(tr["left"]):
            sim.tick(s)
        self.assertEqual(s["event"]["passed"],s["t"])
        self.assertEqual(tr["at"],1)
        self.assertNotEqual(tr["to"],1)
        self.assertIn(rider,tr["riders"])
        while s["t"]<38:
            sim.tick(s)
        self.assertFalse(net.closed(s,1))
        self.assertIsNone(sim.incident_status(s))
        self.assertEqual(s["generated"],s["delivered"]+s["lost"]+sum(g[2] for g in s["wait"])+sum(f[5] for f in sim.frame(s)))

    def test_loop_rebalances_after_breakdown_in_each_direction(self):
        for plan in ([1]*4,[-1]*5,[1]*10,[1,-1]*3):
            s=city.new_city(dict(mode="sandbox",size=12,terrain="plain"),9)
            net.edit(s,dict(action="line",stops=[0,1,2],loop=True,count=len(plan),gap=2,directions=plan))
            line=s["lines"][0]
            paths=net.Routes(s)
            for t in range(1,241):
                s["t"]=t
                s["event"]=dict(name="列车故障",line=line["id"]) if 85<=t<105 else None
                net.move(s,paths)
                if t==85:
                    stationary=sim.frame(s)[0]
                if 85<t<105:
                    self.assertEqual(sim.frame(s)[0],stationary)
                if 70<=t<=84 or t>200:
                    self.assertEqual(len(line["trains"]),len(plan))
                    for sign in set(plan):
                        cycle=paths.cycles[line["id"]][sign]
                        gaps=self.headways(line,cycle,sign)
                        self.assertAlmostEqual(sum(gaps),cycle.length)
                        self.assertGreaterEqual(min(gaps),2-1e-6)
                        self.assertLessEqual(max(gaps)-min(gaps),1.000001,(t,plan,gaps))

    def test_loop_shuttle_spacing_and_fleet(self):
        s=city.new_city(dict(mode="tutorial"),9)
        s.update(fleet=10,cars=20,cash=2000000,rate=0)
        for _ in range(50):
            net.edit(s,dict(action="line",stops=[0,1,2],loop=True,count=4,cars=3,gap=2))
            key=s["lines"][0]["id"]
            for j in range(25):
                paths=sim.tick(s)
                occupied=[(a,b) for _,_,a,b,t,*_ in sim.frame(s) if t<1]
                # The moving block permits two trains in a long span, but
                # enforces clearance even over station and loop boundaries.
                self.assertGreaterEqual(min(self.headways(s["lines"][0],paths.cycles[key][1],1)),2-1e-6)
                self.assertTrue(all((b-a)%3==1 for a,b in occupied))
            net.edit(s,dict(action="line",id=key,stops=[0,3,1,2],count=3,cars=2))
            net.edit(s,dict(action="line",id=key,stops=[0,1]))
            net.edit(s,dict(action="remove",id=key))
            self.assertEqual((s["fleet"],s["cars"]),(10+s["t"]//60,20+s["t"]//60))
            self.assertEqual(s["generated"],sum(g[2] for g in s["wait"])+s["delivered"]+s["lost"])
        net.edit(s,dict(action="line",stops=[0,1]))
        for _ in range(15):
            sim.tick(s)
        self.assertEqual(sim.frame(s)[0][2:4],[1,0])

    def test_extreme_budget_and_disconnected_abandonment(self):
        s=city.new_city(dict(mode="extreme"),31)
        with self.assertRaises(Rule):
            net.edit(s,dict(action="line",stops=[0,1],count=7))
        s=city.new_city(dict(mode="sandbox",rate=5),75)
        for _ in range(400):
            sim.tick(s)
        self.assertGreater(s["lost"],0)
        self.assertEqual(s["generated"],s["lost"]+len(s["wait"]))
        self.assertLessEqual(len(s["history"]),40)

    def test_all_transit_types_and_heights(self):
        import metro_ops
        for mode in metro_ops.MODES:
            s=city.new_city(dict(mode="sandbox",terrain="river",size=12),27)
            a,b=min(((i,j) for i in range(12) for j in range(i)
                      if (mode!="轮渡" or net.edge(s,i,j)[1]) and (mode!="机场快线" or i==10)
                      and net.edge(s,i,j)[0]>120),key=lambda k:net.edge(s,*k)[0])
            net.edit(s,dict(action="line",stops=[a,b],mode=mode,heights=[-1,1]))
            self.assertTrue(net.Routes(s).plan(a,b))
            sim.tick(s)
            self.assertEqual(len(sim.frame(s)),1)


class CityLife(unittest.TestCase):
    def town(self):
        s=city.new_city(dict(mode="sandbox",terrain="plain",size=12),15)
        s.update(rate=0,wait=[],generated=0)
        return s

    def test_profiles_and_event_departure(self):
        s=self.town()
        roles={life.identify(s,0,i,n,0) for i in range(1,11) for n in range(100)}
        self.assertEqual(roles,set(life.ROLES))
        self.assertLess(life.patience("business",28),life.patience("student",28))
        self.assertLess(life.patience("student",28),life.patience("elder",28))
        s["event"]=dict(name="体育赛事",stop=8,until=25)
        for t in (6,20):
            s["t"]=t
            city.demand(s,random.Random(5))
            g=s["wait"][-1]
            self.assertEqual(g[1 if t==6 else 0],8)
            self.assertNotEqual(g[0],g[1])
            self.assertEqual(g[9]["role"],"fan")

    def test_different_itineraries_on_same_network(self):
        s=self.town()
        s["places"][1]["hub"]=True
        routes=net.Routes(s)
        # A direct but slower line, and a faster two-line alternative.
        routes.graph={0:[(1,1,2),(2,3,14)],1:[(2,2,2)]}
        routes.served={1:{0,1},2:{1,2},3:{0,2}}
        routes.near={0:[(0,0)],2:[(2,0)]}
        routes.headway={(0,1,1):1,(1,2,2):1,(0,3,2):1}
        for role,line in (("commuter",1),("visitor",3),("elder",3),("business",1)):
            self.assertEqual(routes.plan(0,2,0,life.preference(role))[1],line)

    def test_transfers_preserve_profile_and_counts(self):
        s=self.town()
        for i in range(2):
            net.edit(s,dict(action="line",stops=[i,i+1]))
        s.update(generated=3,wait=[[0,2,3,0,0,0,0,0,0,dict(origin=0,number=1,
                                                        ride=0,patience=160,role="elder")]])
        routes=None
        for _ in range(100):
            routes=sim.tick(s,routes)
            v=sim.view(s)
            waiting=sum(g.get("elder",0) for g in v["people"]["waiting"])
            aboard=v["people"]["aboard"].get("elder",0)
            self.assertEqual(aboard,sum(t["profiles"].get("elder",0) for t in v["trains"]))
            self.assertEqual(waiting+aboard+s["delivered"],3)
        self.assertEqual((s["transfers"],s["delivered"]),(3,3))
        u=s["places"][1]["urban"]
        self.assertEqual(u["last"]["changes"]+u["changes"],3)

    def test_read_only_legacy_and_partial_first_period(self):
        s=self.town()
        net.edit(s,dict(action="line",stops=[0,1]))
        s.pop("schema")
        for p in s["places"]:
            del p["residents"]
        s.update(t=59,wait=[[2,3,4,59,59,0,0,0,59]],generated=7)
        s["lines"][0]["trains"]=[dict(at=0,to=1,direction=1,left=1,total=9,
                                        riders=[[0,1,3,59,59,0,0,0,59,1,True]])]
        s=metro.load_city(json.dumps(s))
        before=json.dumps(s)
        v=sim.view(s)
        self.assertEqual(before,json.dumps(s))
        self.assertNotIn("urban",v)
        self.assertEqual(sum(v["people"]["waiting"][2].values()),4)
        self.assertEqual(sum(v["people"]["aboard"].values()),3)
        sim.tick(s)
        self.assertEqual(s["urban"]["since"],59)
        self.assertEqual(s["delivered"],3)
        for p in s["places"]:
            self.assertEqual(p["urban"]["base"],9000)
            self.assertEqual(p["urban"]["last"]["steps"],1)
        v=metro.load_city(json.dumps(s))
        sim.tick(v)
        self.assertEqual(v["urban"],s["urban"])

    def test_growth_migration_conservation_and_congestion(self):
        s=self.town()
        life.start(s)
        baseline=s["population"]
        for t in range(1,901):
            s["t"]=t
            life.exchange(s,0,1,t%3==0)
            s["places"][1]["jam"]=1
            life.settle(s,{0,1})
            if t%60==0:
                areas=[p["urban"] for p in s["places"]]
                self.assertEqual(sum(u["last"]["moved"] for u in areas),0)
                self.assertGreater(areas[0]["last"]["moved"],0)
                self.assertLess(areas[1]["last"]["moved"],0)
                self.assertEqual(sum(p["residents"] for p in s["places"]),s["population"])
                self.assertEqual(s["population"]-baseline,sum(u["last"]["added"] for u in areas))
                baseline=s["population"]
        self.assertEqual([u["level"] for u in areas[:3]],[3,0,0])
        self.assertEqual(len(s["urban"]["history"]),12)

    def test_closure_and_inactive_lines(self):
        for event,expected in (("车站关闭",[60,0]),("列车故障",[0,0]),("临时停运",[0,0])):
            s=self.town()
            net.edit(s,dict(action="line",stops=[0,1]))
            s["event"]=dict(name=event,line=1,stop=1,until=61,kind=None)
            for _ in range(60):
                sim.tick(s)
            self.assertEqual([p["urban"]["last"]["served"] for p in s["places"][:2]],expected)
        s=city.new_city(dict(mode="daily"),21)
        for _ in range(60):
            sim.tick(s)
        self.assertNotIn("urban",s)
        self.assertFalse(sim.view(s)["people"]["dynamic"])

    def test_voice_cues_use_one_traveller_and_current_queue_entry(self):
        s=self.town()
        def cue(role,b,t,wait):
            s["t"]=t
            s["wait"]=[[0,b,1,0,t-wait,0,0,0,t,dict(role=role,origin=0,ride=0,patience=120)]]
            return sim.view(s)["people"]["voices"]
        for role,b,key in (("commuter",1,"rush"),("student",2,"class"),("business",10,"flight")):
            self.assertEqual(cue(role,b,8,6),[(key,role,0)])
            self.assertFalse(cue(role,b,8,5))
            self.assertFalse(cue(role,3,8,6))
        self.assertFalse(cue("student",2,30,9))
        self.assertFalse(cue("commuter",1,108,10))
        self.assertFalse(cue("commuter",1,5*144+8,6))
        self.assertFalse(cue("visitor",9,109,10))  # midnight
        self.assertFalse(cue("visitor",4,23,8))
        self.assertEqual(cue("visitor",9,23,8),[("tour","visitor",0)])
        # A student going home and a different rider going to school cannot be combined.
        s.update(t=8,wait=[[3,0,1,0,0,0,0,0,0,dict(role="student")],
                           [0,2,1,0,0,0,0,0,0,dict(role="local")]])
        self.assertFalse(sim.view(s)["people"]["voices"])

    def test_voice_match_phase_and_transport(self):
        s=self.town()
        s.update(t=40,event=dict(name="体育赛事",stop=8,until=55))
        g=[0,8,1,40,40,0,0,0,40,dict(origin=0,role="fan",ride=0)]
        train=dict(mode="地铁",status="运行")
        def cue():
            return life.trip_voice(s,g,"fan","平峰",13,train)
        self.assertEqual(cue(),"game")
        s["event"]["name"]="演唱会"
        self.assertIsNone(cue())
        s["event"]["name"]="体育赛事"
        s["t"]=47
        self.assertIsNone(cue())
        g[1]=0
        g[9]["origin"]=8
        self.assertIsNone(cue())
        g[3]=46
        self.assertEqual(cue(),"matchEnd")
        train["mode"]="公交"
        self.assertIsNone(cue())

    def test_voice_arrival_requires_exact_destination(self):
        s=self.town()
        s["t"]=8
        net.edit(s,dict(action="line",stops=[0,1,2]))
        for stop,final,expected in [(1,False,False),(1,True,False),(2,True,True)]:
            g=[0,2,1,1,1,0,0,0,1,dict(role="student",origin=0,ride=6),stop,final]
            tr=dict(at=stop,riders=[g])
            facts=set()
            net.arrive(s,s["lines"][0],tr,facts,1)
            self.assertEqual(("campus","student",1,1,stop) in facts,expected)

    def test_student_stage_is_stable_for_old_tickets(self):
        s=self.town()
        s["places"][2]["name"]="清河学校"
        stages=set()
        for number in range(1,10):
            group=[0,2,1,0,0,0,0,0,0,dict(role="student",origin=0,number=number,ride=0,patience=125)]
            stage=life.profile(s,group)
            stages.add(stage)
            group[0],group[4],group[6],group[7]=1,7,1,2
            s.update(t=8,wait=[group],generated=1)
            raw=json.dumps(s)
            self.assertEqual(sim.view(s)["people"]["waiting"][1],{stage:1})
            self.assertEqual(json.dumps(s),raw)
            resumed=metro.load_city(raw)
            self.assertEqual(life.profile(resumed,resumed["wait"][0]),stage)
            self.assertEqual(life.preference(stage),"direct")
        self.assertEqual(stages,set(life.STUDENTS))
        for name,role in (("新城小学","primary"),("新城中学","secondary"),("城市大学","student")):
            s["places"][2]["name"]=name
            self.assertEqual(life.profile(s,[2,0,1,50,50,0,0,0,50]),role)

    def test_school_trip_time_direction_and_transfer(self):
        s=self.town()
        def cues(name,start,dest,t,born,entry=None):
            s["places"][2]["name"]=name
            s.update(t=t,wait=[[start,dest,1,born,born if entry is None else entry,0,0,0,t,
                                dict(role="student",origin=start,number=3,ride=0,patience=140)]])
            return [c for c,_,_ in sim.view(s)["people"]["voices"] if c!="wait"]
        self.assertEqual(cues("朝阳小学",0,2,8,0),["primaryWait"])
        self.assertEqual(cues("实验中学",0,2,6,0),["secondaryWait"])
        self.assertFalse(cues("实验中学",0,2,6,0,5))
        self.assertFalse(cues("实验中学",3,2,6,0))
        self.assertFalse(cues("实验中学",2,0,6,0))
        self.assertFalse(cues("朝阳小学",0,2,8+5*144,5*144))
        self.assertFalse(cues("朝阳小学",0,2,8+144,8))
        self.assertFalse(cues("朝阳小学",0,2,62,55))
        s["event"]=dict(name="节假日",stop=0,line=1,until=22,kind=None)
        self.assertFalse(cues("城市大学",0,2,8,0))

    def test_school_dismissal_and_evening_study(self):
        s=self.town()
        for role,born,t,expected in (("primary",52,54,"primaryBack"),("secondary",52,54,None),
                ("secondary",61,64,"secondaryBack"),("primary",86,87,None),
                ("secondary",86,87,"secondaryNight"),("student",86,87,"uniNight"),
                ("student",62,66,"uniBack"),("student",15,66,None)):
            g=[2,0,1,born,born,0,0,0,born,dict(role="student",origin=2)]
            s["t"]=t
            self.assertEqual(life.school_voice(s,g,role),expected)
            g[1]=3
            self.assertIsNone(life.school_voice(s,g,role))

    def test_school_departure_and_arrival_are_distinct(self):
        s=self.town()
        s["places"][2]["name"]="朝阳小学"
        net.edit(s,dict(action="line",stops=[2,0]))
        s.update(t=55,generated=1,wait=[[2,0,1,54,54,0,0,0,55]])
        routes=net.Routes(s)
        facts=set()
        net.move(s,routes,set(),facts)
        tr=s["lines"][0]["trains"][0]
        self.assertIn(("primaryReturn","primary",1,1),sim.view(s)["people"]["voices"])
        self.assertFalse(facts)
        for _ in range(tr["total"]):
            s["t"]+=1
            net.move(s,routes,set(),facts)
        self.assertIn(("primaryHome","primary",1,1,0),facts)
        self.assertEqual(s["delivered"],1)

    def test_mixed_school_catchments_in_each_city(self):
        for name in city.CITIES:
            s=city.new_city(dict(mode="city",city=name),53)
            initial=s["generated"]
            for t in range(144):
                s["t"]=t
                rng=random.Random(t+17)
                for _ in range(4):
                    city.demand(s,rng)
            self.assertEqual(s["generated"],initial+576)
            self.assertTrue(set(life.STUDENTS).issubset({life.profile(s,g) for g in s["wait"]}),name)
            for i,p in enumerate(s["places"]):
                if p["kind"]==2 and "大学" in p["name"] and "大学城" not in p["name"]:
                    self.assertEqual({life.student_stage(s,0,i,n,0) for n in range(1,10)},{"student"})


class PassengerDecisions(unittest.TestCase):
    def city(self,*lines,age=20):
        s=city.new_city(dict(mode="sandbox",terrain="plain",size=6),15)
        for p,(x,y) in zip(s["places"],[(340,350),(120,350),(640,350),(850,170),(340,260),(720,545)]):
            p.update(x=x,y=y)
        s.update(t=20,rate=0,generated=4,wait=[[0,3,4,20-age,20-age,0,0,0,0]])
        for stops in lines:
            net.edit(s,dict(action="line",stops=stops))
        return s

    def test_legacy_walk_reload_and_board(self):
        s=self.city([1,0,2],[4,3])
        original=json.dumps(s)
        self.assertEqual(sim.view(s)["info"]["queues"][0][0]["reason"],"walk")
        self.assertEqual(json.dumps(s),original)
        net.advance_walks(s,net.Routes(s))
        s=metro.load_city(json.dumps(s))
        s["t"]=25
        v=sim.view(s)
        self.assertEqual(v["info"]["walks"],[[0,4,20,26,3,4]])
        self.assertEqual(v["info"]["walking"],4)
        self.assertEqual(v["info"]["queue"],0)
        self.assertFalse(any(v["people"]["waiting"]))
        self.assertFalse(v["people"]["voices"])
        tr=dict(at=4,to=3,riders=[])
        routes=net.Routes(s)
        net.board(s,s["lines"][1],tr,routes,{})
        self.assertEqual(tr["riders"],[])
        s["t"]=26
        net.advance_walks(s,routes)
        self.assertEqual(sim.stats(s)["waiting"][4],4)
        net.board(s,s["lines"][1],tr,routes,{})
        g,=tr["riders"]
        self.assertEqual((g[0],g[2],g[5],g[9]["origin"]),(4,4,20,0))
        self.assertNotIn("walk",g[9])

    def test_both_directions_and_new_connection(self):
        s=self.city([1,0,2],[5,3])
        routes=net.Routes(s)
        for nxt in (1,2):
            tr=dict(at=0,to=nxt,riders=[])
            net.board(s,s["lines"][0],tr,routes,{})
            self.assertFalse(tr["riders"])
        info=sim.view(s)["info"]
        self.assertEqual(info["blocked"][0],4)
        self.assertEqual(info["queues"][0][0]["reason"],"disconnected")
        net.edit(s,dict(action="line",stops=[0,3]))
        row,=sim.view(s)["info"]["queues"][0]
        self.assertEqual((row["line"],row["toward"],row["eta"]),(3,3,1))

    def test_walk_target_closed_in_transit(self):
        s=self.city([1,0,2],[4,3])
        net.advance_walks(s,net.Routes(s))
        s.update(t=26,event=dict(name="车站关闭",stop=4,line=2,until=50))
        net.advance_walks(s,net.Routes(s))
        self.assertEqual(s["wait"][0][0],4)
        self.assertEqual(sim.view(s)["info"]["queues"][4][0]["reason"],"closed")
        s["event"]=None
        self.assertEqual(sim.view(s)["info"]["queues"][4][0]["line"],2)

    def test_smart_board_only_when_advantageous(self):
        for age,late,expected in [(16,True,0),(17,True,4),(20,False,0)]:
            s=self.city([0,3],[0,4,3],age=age)
            s["places"][4].update(x=580,y=170)
            if late:
                line=s["lines"][0]
                left=net.duration(s,line,0,3)
                line.update(launch=19,trains=[dict(at=0,to=3,direction=1,left=left,total=left,riders=[])])
            sim.tick(s)
            view=sim.view(s)
            self.assertEqual(s.get("rerouted",0),expected)
            self.assertEqual(view["trains"][1]["rerouted"],expected)
            if expected:
                s=metro.load_city(json.dumps(s))
                for _ in range(20):
                    sim.tick(s)
                self.assertEqual(s["delivered"],4)
                self.assertEqual(s["rerouted"],4)

    def test_full_departure_opens_alternatives_early(self):
        s=self.city([0,3],[0,4,3],age=3)
        s["places"][4].update(x=580,y=170)
        s["generated"]=s["wait"][0][2]=11
        sim.tick(s)
        self.assertEqual([t["load"] for t in sim.view(s)["trains"]],[8,3])
        self.assertEqual(s["rerouted"],3)
        self.assertFalse(s["wait"])
        self.assertFalse(any("missed" in g[9] for l in s["lines"] for t in l["trains"] for g in t["riders"]))

    def test_full_and_transfer_reasons(self):
        s=self.city([0,3],age=3)
        s["generated"]=s["wait"][0][2]=11
        sim.tick(s)
        row,=sim.view(s)["info"]["queues"][0]
        self.assertEqual((row["reason"],row["count"],row["smart"]),("full",3,True))
        s=self.city([1,0,2],[0,3])
        s["wait"][0][7:9]=[1,23]
        row,=sim.view(s)["info"]["queues"][0]
        self.assertEqual((row["reason"],row["ready"]),("transfer",3))
        self.assertGreaterEqual(row["eta"],3)
        self.assertFalse(row["smart"])
        sim.tick(s)
        self.assertFalse(s.get("rerouted"))
        self.assertEqual(sim.stats(s)["queue"],4)

    def test_express_direction_and_failure(self):
        s=self.city([0,2,3])
        s["lines"][0]["express"]=True
        row,=sim.view(s)["info"]["queues"][0]
        self.assertEqual(row["toward"],3)
        s["event"]=dict(name="列车故障",line=1,stop=0,until=40)
        self.assertEqual(sim.view(s)["info"]["blocked"][0],4)
        s["event"]["relief"]=True
        self.assertEqual(sim.view(s)["info"]["blocked"][0],0)
