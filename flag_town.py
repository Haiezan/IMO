"""In-memory town board. All balances are local to this match."""
import secrets

from park_rules import require

STAGES = ("roll", "miss", "moving", "land")
BUILD = 100
MAX_LEVEL = 2
SALARY = 120
HAND_LIMIT = 6
CARDS = {"aim": "定点骰", "boost": "加速卡", "coupon": "地契卡", "build": "施工卡", "market": "招商卡"}
# Each theme redistributes the same eight land values.
THEMES = {
    "meadow": ("风车镇", (3, 6, 9), "花店 书屋 茶馆 果园 灯塔 画室 面包房 邮局",
               (("风车发电", 110), ("丰收市集", 80))),
    "coral": ("珊瑚湾", (2, 7, 10), "椰林 珍珠铺 帆船港 贝壳屋 水族馆 潜水店 沙堡 鱼市",
              (("沉船宝藏", 160), ("风浪抢修", -50))),
    "snow": ("极光雪乡", (4, 6, 8), "雪具店 冰场 木屋 温泉 冰宫 松林 雪糕屋 缆车站",
             (("极光摄影", 140), ("清雪支出", -30))),
    "orbit": ("星环基地", (1, 5, 11), "月港 星矿 天文台 氧气舱 发射塔 研究所 星农场 卫星站",
              (("新星发现", 180), ("陨石防护", -70))),
}


def board(theme="meadow"):
    _, events, names, _ = THEMES[theme]
    lots = iter(zip(names.split(), (120, 160, 180, 140, 200, 160, 140, 180)))
    tiles = []
    for i in range(12):
        name, price = ("车站", 0) if not i else ("奇遇", 0) if i in events else next(lots)
        tiles.append(dict(name=name, price=price, owner=None, level=0, rent=price//3,
                          nextRent=price//3+50 if price else 0))
    return tiles


def catalog():
    return {key: dict(name=name, tiles=board(key), events=[e[0] for e in events])
            for key, (name, _, _, events) in THEMES.items()}


class Town:
    def __init__(self, players, theme="meadow"):
        self.theme = theme
        self.hands = [list(CARDS) for _ in players]
        self.players = players
        for p in players:
            p.update(cash=500, passCard=False)
        self.tiles = board(theme)
        self.news = []
        self.reset_move()

    def reset_move(self):
        self.used = None
        self.die = 0
        self.origin = 0
        self.built = False
        self.message = ""
        self.event = ""

    def release(self, seat):
        for i, lot in enumerate(self.tiles):
            if lot["owner"] == seat:
                self.tiles[i] = board(self.theme)[i]

    def worth(self, seat):
        return self.players[seat]["cash"] + sum(
            lot["price"] + (BUILD + 20)*lot["level"] for lot in self.tiles if lot["owner"] == seat)

    def record(self, seat, text):
        self.news.insert(0, self.players[seat]["name"] + " · " + text)
        del self.news[6:]

    def reward(self, seat, buzz):
        amount = 80 if buzz else 50
        self.players[seat]["cash"] += amount
        return amount

    def play(self, seat, card):
        require(not self.used and card in self.hands[seat], "每次移动只能使用一张持有的道具卡。")
        self.hands[seat].remove(card)
        self.used = card
        self.record(seat, "使用" + CARDS[card])

    def draw(self, seat, card):
        if len(self.hands[seat]) >= HAND_LIMIT:
            self.players[seat]["cash"] += 50
            return "手牌已满，换得 50 币。"
        self.hands[seat].append(card)
        return "获得一张道具卡。"

    @property
    def steps(self):
        return self.die + (3 if self.used == "boost" else 0)

    def roll(self, seat, card=None, cell=None):
        require(card in (None, "aim", "boost"), "掷骰前只能用定点骰或加速卡。")
        if card == "aim":
            require(type(cell) is int and 1 <= cell <= 6, "请选择 1 到 6 点。")
        if card:
            self.play(seat, card)
        self.origin = self.players[seat]["pos"]
        self.die = cell if card == "aim" else 1 + secrets.randbelow(6)
        return 1.55 + self.steps * .32

    def market(self, seat):
        count = sum(lot["owner"] == seat for lot in self.tiles)
        require(count, "有地产才能招商。")
        self.play(seat, "market")
        self.players[seat]["cash"] += 40 * count
        self.record(seat, f"为 {count} 处地产招商，收入 {40 * count} 币。")

    def surprise(self, player):
        kind = secrets.randbelow(16)
        seat = self.players.index(player)
        if kind == 0 and not player["passCard"]:
            player["passCard"] = True
            return "旅行通票", "得到免租券，下次踩到别人的地自动使用。"
        if 6 <= kind <= 10:
            return "道具补给", self.draw(seat, tuple(CARDS)[kind-6])
        if kind == 11:
            for p in self.players:
                if not p["out"]:
                    p["cash"] += 50
            return "全城庆典", "在场玩家每人获得 50 币。"
        if kind == 12:
            title = "地产分红"
            amount = 30 + 40 * sum(lot["owner"] == seat for lot in self.tiles)
        elif kind == 13:
            title = "房屋保养"
            amount = -20 * sum(lot["level"] for lot in self.tiles if lot["owner"] == seat)
        elif kind >= 14:
            title, amount = THEMES[self.theme][3][kind-14]
        else:
            title, amount = (("通票换购", 60), ("灯会义卖", 100), ("修好单车", 70),
                             ("暴雨修缮", -60), ("小镇奖学金", 120), ("野餐采购", -40))[kind]
        amount = max(-player["cash"], amount)
        player["cash"] += amount
        return title, f"{title}，小镇币 {amount:+d}。"

    def land(self, seat):
        player = self.players[seat]
        lap, pos = divmod(self.origin + self.steps, len(self.tiles))
        player["pos"] = pos
        lot = self.tiles[pos]
        owner = lot["owner"]
        if lap:
            player["cash"] += SALARY
            self.message = f"经过车站，领取 {SALARY} 币。" + self.draw(seat, secrets.choice(tuple(CARDS)))
        if pos == 0:
            text = "回到车站，准备下一趟旅程。"
        elif not lot["price"]:
            self.event, text = self.surprise(player)
        elif owner is None:
            text = f'{lot["name"]}尚未出售，买下后可收租。'
        elif owner == seat:
            text = f'回到自己的{lot["name"]}。'
        elif player["passCard"]:
            player["passCard"] = False
            text = "使用免租券，本次不用交过路费。"
        else:
            rent = min(player["cash"], lot["rent"])
            player["cash"] -= rent
            other = self.players[owner]
            other["cash"] += rent
            text = f'向{other["name"]}支付过路费 {rent} 币。'
        self.message += text
        self.record(seat, self.message)

    def buy(self, seat, card=None):
        require(card in (None, 'coupon'), '购地只能用地契卡。')
        p = self.players[seat]
        lot = self.tiles[p["pos"]]
        require(lot["price"] and lot["owner"] is None, "只能购买脚下的空地。")
        price = lot["price"] - (60 if card else 0)
        require(p["cash"] >= price, "小镇币不足，请先攒钱。")
        if card:
            self.play(seat, card)
        p["cash"] -= price
        lot["owner"] = seat
        self.message = f'买下{lot["name"]}，花费 {price} 币。'
        self.record(seat, self.message)

    def build(self, seat, cell, card=None):
        require(card in (None, "build"), "建房只能用施工卡。")
        require(type(cell) is int and 0 <= cell < len(self.tiles), "请选择一块土地。")
        lot = self.tiles[cell]
        require(lot["owner"] == seat and lot["level"] < MAX_LEVEL, "只能升级自己未满级的地产。")
        require(not self.built, "每次移动最多建一层。")
        p = self.players[seat]
        price = 0 if card else BUILD
        require(p["cash"] >= price, "小镇币不足，请先攒钱。")
        if card:
            self.play(seat, card)
        self.built = True
        p["cash"] -= price
        lot["level"] += 1
        lot["rent"] = lot["nextRent"]
        lot["nextRent"] = lot["rent"]+50 if lot["level"] < MAX_LEVEL else 0
        self.record(seat, f'{lot["name"]}建到 {lot["level"]} 层，过路费升至 {lot["rent"]} 币。')

    def view(self):
        return dict(tiles=[dict(lot) for lot in self.tiles], news=list(self.news),
                    die=self.die, origin=self.origin, event=self.event, message=self.message,
                    built=self.built, cost=BUILD, duration=1550 + self.steps*320,
                    steps=self.steps, used=self.used)
