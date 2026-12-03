"""Explainable interval model. Inputs are UTC seconds and study intervals in minutes."""
from datetime import datetime, timezone, timedelta
from english_questions import SKILLS


INTERVALS = [5, 30, 1440, 2880, 5760, 10080, 21600, 43200, 86400]
LEVELS = ["未学习", "初次认识", "正在记忆", "基本掌握", "熟练掌握", "需要复习"]


def date_at(at):
    return datetime.fromtimestamp(at, timezone(timedelta(hours=8))).date()


def rank(state, kind):
    if not state:
        return 0
    skills = {name for name, evidence in state["skills"].items() if evidence["independent"]}
    if state["weak"]:
        return 5
    # For a passage, objective evidence comes only from comprehension questions.
    breadth = len(skills) >= 2 or (kind == "text" and "comprehension" in skills)
    if (state["stage"] >= 3 and state["streak"] >= 3 and
            state["passedDue"] >= 2 and state["accuracy"] >= .7 and breadth):
        if (state["stage"] >= 6 and state["accuracy"] >= .86 and
                {"recognition", "listening", "spelling"} <= skills):
            return 4
        return 3
    return 1 if state["attempts"] == 1 else 2


def level(state, kind, now):
    return LEVELS[5 if state and now >= state["due"] else rank(state, kind)]


def highest_stage(state,intervals):
    # Historical resets predate this marker. passedDue is a conservative ceiling for old data.
    return max(state.get("stage",0),state.get("highestStage",min(len(intervals)-1,state.get("passedDue",0))))


def update(state, *, now, kind, mode, correct, answer, ms, hint, intervals=INTERVALS, practiced=None):
    """Update one learner/concept in place. Return eligibility facts for the ledger."""
    first = not state
    # Delayed parent review cannot turn an early submission into due practice.
    practiced = now if practiced is None else min(practiced, now)
    reviewed = bool(state and practiced >= state["due"])
    high=highest_stage(state,intervals)
    next_stage=state.get("stage",0)+1
    review_node=(next_stage if reviewed and date_at(practiced)>date_at(state.get("at",now)) and
                 high<next_stage<len(intervals) else None)
    independent = correct is True and not hint
    failed = correct is False or (correct is None and answer == "again")
    if first:
        state.update(attempts=0, graded=0, correct=0, wrong=0, streak=0, stage=0, passedDue=0,
                     accuracy=.75, skills={}, weak=False, passed=False, ever=False, resolved=False)
    new_success = independent and not state["passed"] and (not state["graded"] or reviewed)
    state.update(at=now, mode=mode)
    state["attempts"] += 1
    primary = SKILLS.get(mode, "recognition")
    for skill in ([primary, "spelling"] if mode == "dictation" else [primary]):
        evidence = state["skills"].setdefault(skill, dict(count=0, correct=0, independent=0))
        evidence["count"] += 1
        evidence["correct"] += int(correct is True)
        evidence["independent"] += int(independent)
    if correct is not None:
        state["graded"] += 1
        state["correct"] += int(correct)
        state["accuracy"] = round(.7 * state["accuracy"] + .3 * (1 if independent else .5 if correct else 0), 4)
    if independent:
        state["passed"] = True
        state["streak"] += 1
        if reviewed:
            state["passedDue"] += 1
            state["stage"] = min(len(intervals)-1, state["stage"]+1)
        if state["weak"]:
            if mode not in state["recovery"]:
                state["recovery"].append(mode)
            spaced = date_at(practiced) > date_at(state["forgotten"])
            diverse = len(state["recovery"]) >= 2 or kind == "text"
            if spaced and diverse and reviewed and state["streak"] >= 3:
                state.update(weak=False, resolved=bool(state["wrong"]))
    elif failed:
        state.update(streak=0, stage=0, weak=True, weakMode=mode, forgotten=now, recovery=[])
        if correct is False:
            state["wrong"] += 1
    elif hint or (correct is None and answer == "hard"):
        state["stage"] = min(1, state["stage"])
        state["streak"] = 0
    elif reviewed and correct is None and answer=="good" and not state["graded"]:
        # Self-only readers need a way out of "again" without a quiz. Do not
        # infer objective ability, credit, or historical-error recovery.
        state["weak"] = False
        state["stage"] = min(2, state["stage"]+1)

    # Extra practice before the appointment never pushes it back.
    interval = intervals[state["stage"]] * 60
    if reviewed and independent and state["stage"] >= 2:
        cautious = ms > 30000 or state["weak"] or state["accuracy"] < .7
        swift = 800 <= ms < 8000 and state["accuracy"] >= .86
        interval = round(interval * (.75 if cautious else 1.15 if swift else 1))
    if first or reviewed:
        state["due"] = now + interval
    else:
        state["due"] = min(state["due"], now + interval)
    mastered = rank(state, kind) in (3, 4) and not state["ever"]
    state["ever"] |= mastered
    state["highestStage"]=max(high,state["stage"])
    return dict(first=first, reviewed=reviewed, independent=independent,reviewNode=review_node,
                new_success=new_success, mastered=mastered)
