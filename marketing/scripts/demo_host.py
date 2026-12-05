"""Create a disposable, loopback-only family demo. Never accepts a database path."""
from contextlib import closing
from pathlib import Path
import argparse
import tempfile
import secrets
import sys
from threading import Thread

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
import lan
import english_catalog
import family_growth
import family_shop
from homework import today
from lan_tls import FamilyServer

STUDENT = "练习小站"

class Quiet(lan.Handler):
    def log_message(self, *_):
        pass

def create(directory, port=0, password=None):
    path = Path(directory) / "demo.sqlite3"
    if path.exists():
        raise ValueError("演示库必须为新文件")
    password = password or secrets.token_urlsafe(15)
    lan.provision_admin(path, password)
    with closing(lan.connect(path)) as db, db:
        admin = db.execute("SELECT owner FROM administrators").fetchone()[0]
        owner = lan.insert_student(db, STUDENT, password, 1)
        for title, condition, cat in [
            ("整理书桌", "把书和画笔各自归位，写下放在哪里。", "chore"),
            ("读一页故事", "说说故事里最喜欢的一句。", "reading")]:
            family_growth.add_task(db, owner, admin, dict(title=title, condition=condition,
                category=cat, repeat="daily", minutes=5, difficulty=2, review=True, startDay=today()), today())
        family_shop.save_reward(db, owner, admin, dict(action="createReward", title="挑选周末共读的书", cost=3), today())
        rev = db.execute("SELECT revision FROM english_books WHERE id='gz-1a'").fetchone()[0]
        english_catalog.publish(db, "gz-1a", rev, admin)
        # Standard family entertainment setting, scoped to this disposable fixture.
        db.execute("INSERT OR REPLACE INTO park_settings(id,entertainment) VALUES(1,1)")
    server = FamilyServer(("127.0.0.4", port), Quiet)
    server.database = path
    host = "127.0.0.4:" + str(server.server_port)
    server.hosts = {host}
    Thread(target=server.serve_forever, daemon=True).start()
    return server, "http://" + host, password, owner

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8916)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="imo-preview-") as d:
        server, url, password, _ = create(d, args.port)
        print(url, STUDENT, password, flush=True)
        from threading import Event
        Event().wait()
