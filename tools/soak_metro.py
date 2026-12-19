"""Track bounded histories and live Python allocations over a long sandbox run."""
import gc
import sys
import tracemalloc
from pathlib import Path

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import metro_city
import metro_network
import metro_sim


if __name__=="__main__":
    city=metro_city.new_city(dict(mode="sandbox",size=12,rate=54,events=False),20261217)
    for stops in ([0,1,2,3,4,5],[5,6,7,8,9,10,11,0]):
        metro_network.edit(city,dict(action="line",stops=list(stops),count=2))
    assert all(city["places"][i]["hub"] for i in (0,5))
    tracemalloc.start()
    routes=None
    for t in range(1,10801):
        routes=metro_sim.tick(city,routes)
        if t%1800==0:
            gc.collect()
            aboard=sum(f[5] for f in metro_sim.frame(city))
            assert city["generated"]==city["delivered"]+city["lost"]+len(city["wait"])+aboard
            assert len(city["history"])<=40 and len(city["accounts"])<=30
            print(t,city["delivered"],len(city["wait"])+aboard,*tracemalloc.get_traced_memory(),flush=True)
