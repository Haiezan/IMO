"""North-up schematic geography. All coordinates are in the same frame as metro_places."""
from functools import cache
from math import asinh, cos, hypot, radians
from metro_places import GEODATA
from metro_places import ATLAS, CATEGORIES, CITIES, EXTRA, OUTER


def smooth(points, closed=False):
    out=[] if closed else [points[0]]
    for (x,y),(u,v) in zip(points,points[1:]+points[:int(closed)]):
        out.extend([(.75*x+.25*u,.75*y+.25*v),(.25*x+.75*u,.25*y+.75*v)])
    if not closed:
        out.append(points[-1])
    return out


def river(width,*points):
    """Offset each bank along the local normal of a smoothed centreline."""
    points=list(points)
    # A distant continuation must not smooth away the first urban bend.
    for i,j in ((0,1),(-1,-2)):
        x,y=points[i]
        u,v=points[j]
        if max(abs(x),abs(y))>=FAR:
            k=260/hypot(x-u,y-v)
            points.insert(1 if i==0 else len(points)-1,(u+k*(x-u),v+k*(y-v)))
    path=smooth(points)
    left,right=[],[]
    for i,(x,y) in enumerate(path):
        a,b=path[max(0,i-1)]
        u,v=path[min(i+1,len(path)-1)]
        k=width*.5/hypot(u-a,v-b)
        dx,dy=(v-b)*k,(a-u)*k
        left.append((x+dx,y+dy))
        right.append((x-dx,y-dy))
    return left+right[::-1]


def lake(x,y,w,h):
    return smooth([(x-w,y),(x-w*.4,y-h),(x+w*.6,y-h*.9),(x+w,y),
                   (x+w*.2,y+h),(x-w*.8,y+h*.7)],True)


# Channels continue beyond the initial city. Coast polygons close offshore.
# Each entry contains water polygons, engineering hills and named features.
FAR=16000
TERRAIN={
    "广州": ([
        river(42,(-FAR,150),(20,188),(105,360),(307,322),(540,316),(740,329),(987,287),(1180,339),(1410,604),(FAR,FAR)),
        river(36,(104,358),(206,533),(425,575),(615,551),(773,546),(988,394),(1162,334)),
        river(26,(706,560),(860,588),(1080,483),(1245,431)),
        river(55,(270,550),(82,749),(184,889),(646,998),(887,1240),(FAR,FAR)),
        river(32,(26,199),(-69,21),(-15,-255),(170,-FAR))],
        [(607,-102,110),(724,-184,74),(1150,-169,108),(72,800,60)],
        [("珠江前航道",517,320),("珠江后航道",504,564),("白云山",601,-105)]),
    "上海": ([
        river(63,(30,FAR),(304,873),(472,647),(507,497),(647,412),(576,305),(598,190),(805,259),(978,177),(967,-86),(841,-261)),
        river(22,(-FAR,55),(-30,64),(104,211),(291,112),(419,204),(474,168),(606,202)),
        [(-FAR,-FAR),(FAR,-FAR),(FAR,FAR),(2180,1700),(1610,1270),(1420,1126),(1477,854),
         (1510,421),(1310,97),(1252,-177),(954,-173),(745,-263),(620,-569),(308,-711),(-FAR,-3900)],
        river(22,(220,FAR),(741,782),(1053,836),(1252,1202))],[],
        [("黄浦江",609,362),("苏州河",411,190),("长江口",1050,-345),("东海",1670,385)]),
    "香港": ([
        # Victoria Harbour and the Lei Yue Mun channel. Lantau and Hong Kong
        # Island are land between the harbour, outer channels and open sea.
        [(-FAR,310),(-488,275),(-229,281),(-56,138),(55,142),(107,263),(259,333),
         (428,320),(534,357),(670,322),(774,291),(832,253),(801,356),(1097,396),
         (1154,503),(890,394),(690,424),(545,442),(431,415),(290,450),(121,427),
         (-6,309),(-178,405),(-520,409),(-FAR,468)],
        [(32,318),(131,404),(159,551),(94,662),(34,964),(-145,865),(-55,678),(-19,531)],
        [(-FAR,1174),(-402,832),(-252,648),(-90,787),(8,994),(209,1055),(461,934),
         (547,782),(644,915),(809,780),(901,562),(826,474),(785,412),(1048,399),
         (1237,206),(1409,245),(1426,-78),(FAR,-FAR),(FAR,FAR),(-FAR,FAR)],
        river(60,(774,-FAR),(720,-210),(802,-35),(587,134))],
        [(491,155,54),(567,646,73),(401,692,56),(-324,620,91),(1071,42,103),(89,-126,99)],
        [("维多利亚港",550,393),("大屿山",-277,638),("太平山",385,689),("南海",997,877)]),
    "伦敦": ([
        river(58,(-FAR,620),(18,544),(147,657),(247,524),(318,577),(401,392),(493,341),
              (687,414),(814,392),(939,307),(980,569),(1149,582),(1168,402),(1281,375),(FAR,1164)),
        river(20,(751,-FAR),(990,-35),(953,131),(1024,205),(948,385)),
        lake(87,350,75,16)],[(290,-236,86),(727,-372,105),(1174,812,92)],
        [("泰晤士河",624,386),("利河",980,84),("汉普斯特德荒野",302,-231)]),
    "深圳": ([
        [(-FAR,-FAR),(-501,-394),(-326,30),(-143,172),(-61,311),(111,486),(128,655),
         (267,647),(348,555),(438,538),(555,449),(481,625),(597,705),(819,794),
         (1412,698),(1534,499),(1718,706),(1900,567),(1606,357),(FAR,1230),(FAR,FAR),(-FAR,FAR)],
        river(25,(528,555),(720,586),(816,485),(984,502),(1100,302),(918,61)),
        lake(375,34,78,47),lake(1065,152,53,94)],
        [(237,51,100),(342,-77,74),(729,31,87),(1117,273,106),(1361,183,99)],
        [("深圳湾",343,614),("珠江口",-210,436),("深圳河",885,499),("梧桐山",1117,273)]),
    "北京": ([
        lake(406,213,41,71),lake(447,308,23,66),lake(367,127,68,26),lake(78,53,82,62),
        river(33,(-486,-FAR),(-395,-310),(-204,99),(-106,508),(56,773),(526,1076),(798,FAR)),
        river(24,(578,339),(733,429),(937,433),(1212,501),(1450,465),(FAR,2108)),
        river(29,(1247,-FAR),(1228,-381),(1470,172),(1378,424),(1600,836),(FAR,FAR))],
        [(-206,-24,139),(-65,-203,157),(213,-510,127),(551,-651,136),(998,-517,149),(-450,251,112)],
        [("北海",406,215),("永定河",-102,507),("西山",-190,-34),("通惠河",858,433)]),
    "重庆": ([
        river(72,(-FAR,FAR),(98,711),(408,583),(395,436),(516,465),(718,499),(958,288),
              (966,149),(1193,158),(1311,306),(FAR,-2108)),
        river(49,(-997,-FAR),(-78,-231),(126,9),(323,75),(273,285),(474,189),(685,278),(879,205),(964,278)),
        river(21,(955,246),(1058,650),(1324,850),(FAR,FAR))],
        [(147,297,61),(91,436,73),(34,591,97),(371,288,55),(920,511,93),(992,690,100),(1099,801,63),(638,-199,117)],
        [("嘉陵江",596,238),("长江",664,478),("南山",950,581),("缙云山",-284,64)]),
    "武汉": ([
        river(94,(-FAR,FAR),(28,745),(304,614),(450,372),(647,252),(833,247),(1128,-108),(FAR,-FAR)),
        river(45,(-FAR,289),(-181,451),(44,311),(173,366),(333,295),(482,373)),
        smooth([(729,283),(877,320),(972,281),(1042,305),(982,387),(1165,346),(1070,534),(953,426),(810,482),(927,374)],True),
        lake(655,358,90,38),lake(581,737,161,71),lake(22,553,123,83),lake(71,48,68,102)],
        [(544,432,36),(730,485,39),(1110,609,90)],
        [("长江",640,274),("汉江",222,338),("东湖",978,369),("南湖",569,740)]),
    "成都": ([
        river(29,(-51,-FAR),(183,-128),(303,96),(567,72),(747,162),(815,371),(651,515),(727,671),(599,976),(FAR,FAR)),
        river(23,(-FAR,128),(-81,280),(158,395),(353,467),(658,505)),
        river(20,(-117,-FAR),(-21,99),(49,265),(-98,569),(-301,855),(-775,FAR)),
        lake(808,1141,86,44)],
        [(-555,-172,186),(-412,-463,245),(-786,146,188),(1371,450,112),(1443,654,130)],
        [("府河",475,82),("南河",444,479),("锦江",694,637),("龙泉山",1394,517)]),
    "南京": ([
        river(105,(-FAR,FAR),(27,809),(151,519),(316,302),(317,144),(533,16),(796,-76),(1182,-222),(FAR,553)),
        lake(688,145,120,113),river(25,(-411,FAR),(360,626),(487,551),(633,548),(415,476),(327,348),(193,460)),
        lake(458,1015,149,67)],
        [(901,248,116),(-186,49,111),(-331,-121,119),(513,642,59),(1098,396,85)],
        [("长江",323,201),("玄武湖",681,153),("紫金山",891,240),("秦淮河",466,532)]),
    "杭州": ([
        river(81,(-FAR,FAR),(-133,903),(174,690),(404,522),(574,430),(696,408),(927,273),(1038,163),(1196,327),(FAR,1110)),
        smooth([(227,208),(371,228),(421,301),(381,406),(312,460),(221,377),(244,332),(195,302)],True),
        river(23,(110,-FAR),(289,-213),(467,32),(707,83),(776,272),(665,400)),
        lake(-93,192,114,48),lake(692,895,106,44)],
        [(98,367,83),(170,482,71),(-48,459,102),(327,526,56),(43,631,109),(1022,909,111)],
        [("西湖",312,334),("钱塘江",609,426),("京杭大运河",570,60),("西溪湿地",-70,191)]),
    "东京": ([
        river(37,(422,-FAR),(612,-155),(741,-35),(816,118),(735,276),(826,368),(774,520)),
        river(65,(199,-FAR),(470,-326),(924,-139),(1068,66),(1013,299),(1093,505)),
        [(524,418),(671,439),(728,512),(880,534),(829,612),(967,606),(993,480),(1110,456),
         (1191,545),(1330,488),(1500,711),(1718,1245),(2061,1500),(FAR,FAR),(530,FAR),
         (380,1257),(611,985),(781,898),(757,771),(538,698),(579,600)],
        river(35,(-FAR,-706),(-390,420),(12,675),(382,861),(685,983)),
        lake(490,285,48,58)], [(-244,479,79),(-92,612,64),(-554,216,175),(211,-198,54)],
        [("东京湾",885,706),("隅田川",788,181),("荒川",1034,240),("多摩川",149,739)]),
    "巴黎": ([
        river(43,(-FAR,-995),(-151,20),(236,-137),(312,54),(78,249),(141,461),(341,349),
              (522,345),(735,451),(916,561),(1078,832),(FAR,FAR)),
        river(18,(544,362),(583,417),(705,451),(826,488)),
        river(15,(853,-FAR),(864,-122),(844,69),(766,167),(779,289),(860,399),(872,539))],
        [(502,2,69),(1040,98,67),(1111,245,81),(445,711,45)],
        [("塞纳河",360,356),("西岱岛",622,405),("蒙马特高地",497,0)]),
    "纽约": ([
        river(110,(790,-FAR),(669,-281),(356,71),(295,213),(269,439),(180,589),(351,793)),
        river(61,(FAR,-672),(1267,-164),(858,-18),(890,154),(729,240),(747,372),(616,527),(376,609),(286,575)),
        river(31,(614,-201),(827,-119),(784,11),(872,115)),
        [(242,485),(368,584),(531,600),(597,738),(709,840),(526,947),(255,936),
         (96,1056),(184,752),(101,712),(183,626)],
        [(-FAR,FAR),(-346,1551),(320,1114),(430,958),(584,1036),(1187,1116),(1430,1171),(FAR,841),(FAR,FAR)],
        lake(1252,939,127,87)],[(594,-97,45),(79,842,77),(471,197,31)],
        [("哈德逊河",294,264),("东河",743,322),("纽约湾",382,722),("牙买加湾",1253,935)]),
    "新加坡": ([
        [(-FAR,336),(-620,362),(-428,558),(-278,461),(-171,619),(48,541),(287,621),
         (384,628),(452,556),(666,640),(872,544),(1112,385),(1377,286),(1523,54),
         (FAR,-156),(FAR,FAR),(-FAR,FAR)],
        river(110,(-FAR,-298),(-661,335),(-476,-170),(-181,-176),(197,-396),(576,-482),(931,-258),(1341,-183),(FAR,-391)),
        river(24,(361,331),(535,373),(621,473),(803,509),(772,621)),
        lake(485,73,97,68),lake(385,134,70,24),lake(1064,234,77,36)],
        [(280,87,68),(103,253,63),(614,30,47)],
        [("新加坡海峡",814,779),("柔佛海峡",568,-430),("武吉知马",273,84)]),
    "首尔": ([
        river(83,(-FAR,-2133),(-297,63),(-8,321),(217,429),(373,498),(657,554),(856,389),(1047,323),(1359,548),(FAR,271)),
        river(40,(79,369),(207,579),(397,506)),
        river(24,(848,-FAR),(956,-61),(889,169),(903,351)),
        river(13,(467,177),(661,180),(801,246),(898,270))],
        [(367,-155,116),(587,-238,113),(666,348,64),(540,921,101),(1177,165,118)],
        [("汉江",512,520),("汝矣岛",255,507),("南山",666,348),("北汉山",493,-178)]),
    "悉尼": ([
        river(54,(-FAR,-122),(-410,116),(-154,174),(69,235),(171,146),(324,270),(465,168),(607,279),(823,144),(1105,98)),
        river(34,(54,214),(13,-41),(-156,-132)),river(42,(471,193),(318,18),(489,-121)),
        river(46,(385,247),(299,331),(289,409)),river(35,(557,244),(508,376),(551,431)),
        river(39,(759,183),(825,386),(919,415)),river(59,(884,145),(768,-13),(825,-184)),
        [(647,-FAR),(904,-361),(988,-198),(1110,-126),(1081,67),(981,148),(1123,156),(971,400),
         (1044,490),(907,619),(948,853),(664,937),(693,1118),(866,1440),(1014,FAR),(FAR,FAR),(FAR,-FAR)],
        lake(451,973,260,124)],[(260,-134,94),(560,-291,103),(-1047,25,184),(176,1265,157)],
        [("悉尼港",664,249),("帕拉马塔河",62,208),("植物学湾",451,961),("塔斯曼海",1254,398)]),
    "迪拜": ([
        [(-FAR,-FAR),(FAR,-FAR),(1275,-411),(884,-127),(631,-6),(413,115),(190,314),
         (39,499),(-149,543),(-306,755),(-686,958),(-FAR,FAR)],
        river(49,(723,-67),(733,127),(857,277),(1046,312),(975,461),(767,501),(664,435),
              (496,550),(328,434),(285,244)),
        lake(995,432,88,81)],[],
        [("波斯湾",148,-58),("迪拜河",866,279),("拉斯海尔湿地",1000,440)])
}


# Land cutouts shared by the map, the construction rules and the 3D viewer.
ISLANDS={
    "香港":[[(-477,317),(-342,286),(-179,357),(-239,400),(-406,394)],lake(-22,774,64,115)],
    "纽约":[lake(193,671,40,40),lake(421,707,38,66)],
    "新加坡":[lake(488,719,167,65),lake(279,817,69,39),lake(-180,592,100,61)],
    "迪拜":[[(143,391),(12,283),(-113,300),(7,256),(-127,240),(-4,226),(-119,171),
            (12,192),(-53,103),(46,187),(69,65),(88,196),(169,108),(117,228),
            (229,191),(131,260),(264,276),(128,292),(198,363)],lake(244,52,49,41),lake(323,-15,36,27),
             lake(198,-43,40,34),lake(254,-55,17,20),lake(180,24,15,18)],
}


def clip(poly, width, height):
    """Intersect with a padded map window; reveal more of the same banks at each growth step."""
    for axis,limit,sign in ((0,500-width,-1),(0,500+width,1),(1,330-height,-1),(1,330+height,1)):
        if not poly:
            break
        out=[]
        prev=poly[-1]
        for p in poly:
            a,b=(prev[axis]-limit)*sign,(p[axis]-limit)*sign
            if (a>0)!=(b>0):
                out.append(tuple(u+(v-u)*a/(a-b) for u,v in zip(prev,p)))
            if b<=0:
                out.append(p)
            prev=p
        poly=out
    return [[round(x,1),round(y,1)] for x,y in poly]


def sites(title):
    anchors=ATLAS[title].anchors
    return [(name,i,x,y) for i,(name,(x,y)) in enumerate(zip(CITIES[title][1],anchors))]+list(EXTRA[title])


def overview(title):
    # Use the same bearings in both modes, with a wider view for a full city.
    return max(1.15,max(max(abs(x-500)/425,abs(y-330)/265) for _,_,x,y in sites(title)))


def landscape(title,extent=1,zoom=1):
    polygons,hills,labels=TERRAIN[title]
    def project(x,y):
        return [round(500+(x-500)/zoom,1),round(330+(y-330)/zoom,1)]
    def visible(x,y,r=0):
        return abs(x-500)<=550*extent*zoom+r and abs(y-330)<=380*extent*zoom+r
    water=[]
    for poly in polygons:
        bank=clip([project(x,y) for x,y in poly],550*extent,380*extent)
        if len(bank)>=3:
            water.append(bank)
    islands=[bank for poly in ISLANDS.get(title,[])
             if len(bank:=clip([project(x,y) for x,y in poly],550*extent,380*extent))>=3]
    return dict(water=water,islands=islands,hills=[[*project(x,y),round(r/zoom)] for x,y,r in hills if visible(x,y,r)],
                features=[[name,*project(x,y)] for name,x,y in labels if visible(x,y)])


@cache
def atlas(title, town):
    """Project stations and the preprocessed WorldCover banks in the same frame."""
    raw = GEODATA[title]
    lon, lat, radius = raw["center"]
    factor = 111.32 * 3.8 / radius

    def position(x, y, *_):
        return (round(100*asinh((x-lon)*cos(radians(lat))*factor)),
                round(100*asinh((lat-y)*factor)))

    points = {n: position(*coords) for n, coords in raw["sites"].items()}
    main = [(name, kind) for name, kind, _, _ in sites(title)]
    if town and title == "广州":
        # Start on the inner campus. The outer university district opens later.
        campus = main.index(("中山大学", 2))
        main[2], main[campus] = main[campus], main[2]
    if town:
        xs, ys = zip(*(points[n] for n, _ in main[:4]))
        cx, cy = (max(xs)+min(xs))/2, (max(ys)+min(ys))/2
        sx = min(4.8, 565/max(1, max(xs)-min(xs)))
        sy = min(4.0, 320/max(1, max(ys)-min(ys)))
        if title == "广州":
            cx -= 35
        # Leave an outlying main district for the first expansion.
        reach = max(max(abs(points[n][0]-cx)*sx/500, abs(points[n][1]-cy)*sy/330)
                    for n, _ in main[4:])
        if reach < 1.07:
            sx *= 1.08/reach
            sy *= 1.08/reach
    else:
        cx = cy = 0
        sx, sy = 1.52, 1.08

    def project(x, y):
        return round(500+(x-cx)*sx), round(330+(y-cy)*sy)

    def bank(key):
        return [[project(*p) for p in poly] for poly in raw[key]]

    def site(n, kind):
        x, y = project(*points[n])
        if not town:
            x, y = min(925, max(75, x)), min(590, max(70, y))
        return n, kind, x, y

    return dict(main=[site(n, k) for n, k in main],
                outer=[site(n, 0) for n in CATEGORIES[title][-1]],
                nearby=[(n, *project(*position(*p))) for n, p in raw["nearby"].items()],
                water=bank("water"), islands=bank("islands"),
                hills=[[*project(x,y),round(r*min(sx,sy))] for x,y,r in raw["hills"]],
                features=[[n,*project(x,y)] for n,x,y in raw["features"]])


def terrain(s, extent=1):
    if s.get("geography") != 2:
        return landscape(s["title"], extent)
    frame = atlas(s["title"], s["mode"] == "business")
    w, h = 550*extent, 380*extent

    def banks(key):
        return [p for poly in frame[key] if len(p:=clip(poly,w,h)) >= 3]

    return dict(water=banks("water"), islands=banks("islands"),
                hills=[[x,y,r] for x,y,r in frame["hills"] if abs(x-500)<=w+r and abs(y-330)<=h+r],
                features=[[n,x,y] for n,x,y in frame["features"] if abs(x-500)<=w and abs(y-330)<=h])


@cache
def local_points(title, town, geography):
    """Fit the reference names to a saved map without moving tracks or shorelines."""
    frame = atlas(title, town)
    # Early procedural terrain has no common landmarks for a displacement fit.
    if geography != 1:
        return frame["nearby"]
    zoom = 1 if town else overview(title)
    old = {n: (500+(x-500)/zoom, 330+(y-330)/zoom) for n, _, x, y in sites(title)}
    if town:
        old.update(zip(CATEGORIES[title][-1], OUTER[title]))
    anchors = [(x, y, old[n][0]-x, old[n][1]-y)
               for n, _, x, y in frame["main"] + frame["outer"] if n in old]
    points = []
    for name, x, y in frame["nearby"]:
        # Interpolate displacement from the nearest landmarks on the original plan.
        neighbours = sorted(((x-u)**2+(y-v)**2, dx, dy) for u,v,dx,dy in anchors)[:4]
        weights = [1/max(1,d) for d,_,_ in neighbours]
        dx,dy = (sum(w*p[k] for w,p in zip(weights,neighbours))/sum(weights) for k in (1,2))
        points.append((name, round(x+dx), round(y+dy)))
    return points


def neighbourhoods(s):
    return local_points(s["title"], s["mode"] == "business" or "growth" in s, s.get("geography", 0))


def surroundings(s):
    span = s.get("extent", 1)
    used = {p["name"] for p in s["places"]}
    return [[name,x,y] for name,x,y in neighbourhoods(s)
            if name not in used and abs(x-500)<=500*span and abs(y-330)<=330*span]


def area(x,y):
    dx,dy=(x-500)/500,(y-330)/330
    if abs(dx)<.65 and abs(dy)<.65:
        return "中心片区"
    return ("西" if dx<-.45 else "东" if dx>.45 else "")+("北" if dy<-.45 else "南" if dy>.45 else "")+"部"


def next_region(s):
    if not s.get("geography") or s["mode"]!="business":
        return None
    title=s["title"]
    existing={p["name"] for p in s["places"]}
    # The first opening crosses the town boundary. Fill in the inner ring
    # before expanding to the named suburbs; favour served corridors.
    if s["geography"] == 2:
        frame = atlas(title, True)
        candidates, outer = frame["main"][4:], frame["outer"]
    else:
        candidates = sites(title)[4:]
        outer = [(n,0,x,y) for n,(x,y) in zip(CATEGORIES[title][-1],OUTER[title])]
    for group in (candidates,outer):
        options=[]
        for name,kind,x,y in group:
            if name in existing:
                continue
            span=max(abs(x-500)/500,abs(y-330)/330)
            if len(s["places"])==4 and span<1.06:
                continue
            if title=="广州" and len(s["places"])==4 and name=="天河公园":
                return name,kind,x,y
            reach=min((hypot(x-p["x"],y-p["y"]) for p in s["places"] if p["built"]),default=0)
            options.append((max(0,span-s["extent"])*450+reach,(name,kind,x,y)))
        if options:
            return min(options)[1]
    return None
