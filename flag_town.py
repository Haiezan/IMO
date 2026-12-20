"""In-memory town board. All balances are local to this match."""
import secrets

from park_rules import require

STAGES = ("roll", "miss", "moving", "land")
LOTS = (("车站", 0), ("花店", 120), ("书屋", 160), ("奇遇", 0),
        ("茶馆", 180), ("果园", 140), ("奇遇", 0), ("灯塔", 200),
        ("画室", 160), ("奇遇", 0), ("面包房", 140), ("邮局", 180))
BUILD = 100
MAX_LEVEL = 2
SALARY = 120


def board():
    return [dict(name=name, price=price, owner=None, level=0, rent=price//3,
                 nextRent=price//3+50 if price else 0) for name, price in LOTS]


class Town:
    def __init__(self, players):
        self.players = players
        for p in players:
            p.update(cash=500, passCard=False)
        self.tiles = board()
        self.news = []
        self.reset_move()

    def reset_move(self):
        self.die = 0
        self.origin = 0
        self.built = False
        self.message = ""
        self.event = ""

    def release(self, seat):
        for i, lot in enumerate(self.tiles):
            if lot["owner"] == seat:
                self.tiles[i] = board()[i]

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

    def roll(self, seat):
        self.origin = self.players[seat]["pos"]
        self.die = 1 + secrets.randbelow(6)
        return 1.55 + self.die * .32

    def surprise(self, player):
        kind = secrets.randbelow(6)
        if kind == 0 and not player["passCard"]:
            player["passCard"] = True
            return "旅行通票", "得到免租券，下次踩到别人的地自动使用。"
        title, amount = (("通票换购", 60), ("灯会义卖", 100), ("修好单车", 70),
                         ("暴雨修缮", -60), ("小镇奖学金", 120), ("野餐采购", -40))[kind]
        amount = max(-player["cash"], amount)
        player["cash"] += amount
        return title, f"{title}，小镇币 {amount:+d}。"

    def land(self, seat):
        player = self.players[seat]
        lap, pos = divmod(self.origin + self.die, len(self.tiles))
        player["pos"] = pos
        lot = self.tiles[pos]
        owner = lot["owner"]
        if lap:
            player["cash"] += SALARY
            self.message = f"经过车站，领取 {SALARY} 币。"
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

    def buy(self, seat):
        p = self.players[seat]
        lot = self.tiles[p["pos"]]
        require(lot["price"] and lot["owner"] is None, "只能购买脚下的空地。")
        require(p["cash"] >= lot["price"], "小镇币不足，请先攒钱。")
        p["cash"] -= lot["price"]
        lot["owner"] = seat
        self.message = f'买下{lot["name"]}，花费 {lot["price"]} 币。'
        self.record(seat, self.message)

    def build(self, seat, cell):
        require(type(cell) is int and 0 <= cell < len(self.tiles), "请选择一块土地。")
        lot = self.tiles[cell]
        require(lot["owner"] == seat and lot["level"] < MAX_LEVEL, "只能升级自己未满级的地产。")
        require(not self.built, "每次移动最多建一层。")
        p = self.players[seat]
        require(p["cash"] >= BUILD, "小镇币不足，请先攒钱。")
        self.built = True
        p["cash"] -= BUILD
        lot["level"] += 1
        lot["rent"] = lot["nextRent"]
        lot["nextRent"] = lot["rent"]+50 if lot["level"] < MAX_LEVEL else 0
        self.record(seat, f'{lot["name"]}建到 {lot["level"]} 层，过路费升至 {lot["rent"]} 币。')

    def view(self):
        return dict(tiles=[dict(lot) for lot in self.tiles], news=list(self.news),
                    die=self.die, origin=self.origin, event=self.event, message=self.message,
                    built=self.built, cost=BUILD, duration=1550 + self.die*320)
