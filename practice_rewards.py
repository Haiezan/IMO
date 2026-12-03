"""Replay ordered submissions using the same review intervals as practice-rewards.js."""
from datetime import date, timedelta


def awarded_attempts(records, on_mastered=None):
    reviews, last_reward = {}, {}
    pending = set()
    intervals = (1, 3, 7)
    for a in records:
        if a.get("inkPending"):
            continue
        question, day = a["id"], a["day"]
        session, attempt = a.get("key") or "", a.get("tryNo")
        review = reviews.get(question)
        due = review is not None and day >= review[0]
        slot = (session, question)
        if due and attempt in (1, None) and session.startswith(("daily-", "review-")):
            pending.add(slot)
        if a.get("ok"):
            first = question not in last_reward
            if first or (slot in pending and last_reward[question] != day):
                last_reward[question] = day
                yield a, first
            pending.discard(slot)
            if not due or attempt != 1:
                continue
            passed = review[1] + 1
            if passed == len(intervals):
                del reviews[question]
                if on_mastered:
                    on_mastered(a)
                continue
        else:
            passed = 0
        try:
            next_day = date.fromisoformat(day) + timedelta(days=intervals[passed])
        except (ValueError, OverflowError):
            continue
        reviews[question] = (next_day.isoformat(), passed)
