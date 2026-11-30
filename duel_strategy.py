"""One-turn lookahead for the challenge sparring partner, using public history only."""
from collections import Counter


MEMORY_ROUNDS = 3
BASE_WEIGHT = 2
ENERGY_VALUE = 0.55
LIMITED_USE_VALUE = 0.65
WIN_VALUE = 30


def action_weights(history, player):
    weights = dict.fromkeys(("attack", "guard", "skill"), BASE_WEIGHT)
    for weight, turn in enumerate(history[-MEMORY_ROUNDS:], 1):
        weights[turn[player]] += weight
    return weights


def evaluate(players, last_round):
    human, bot = players
    margin = bot["hp"] - human["hp"]
    if last_round or not min(human["hp"], bot["hp"]):
        return margin + WIN_VALUE * ((margin > 0) - (margin < 0))
    # Keep scarce, once-per-match moves in reserve unless they change the exchange.
    uses = sum(bot.get(k, 0) for k in ("secondUsed", "ultimateUsed", "overcastUsed", "tacticUsed", "relayed"))
    return margin + ENERGY_VALUE * (bot["energy"] - human["energy"]) - LIMITED_USE_VALUE * uses


def choose(game, responses, options, simulate, tie_break):
    """Split each action family's public likelihood across its available variants."""
    history = game["history"]
    weights = action_weights(history, 0)
    counts = Counter(move[0] for move in responses)
    last_round = len(history) + 1 >= game.get("rules", {}).get("maxRounds", 6)
    scores = []
    for option in options:
        total = 0
        for response in responses:
            # Fighter attributes are scalar. Mutations, including relay and skill charges,
            # belong to this hypothetical turn, never to the stored fighters.
            players = [p.copy() for p in game["players"]]
            simulate(game, players, [response, option])
            total += evaluate(players, last_round) * weights[response[0]] / counts[response[0]]
        scores.append(total)
    best = max(scores)
    return tie_break([opt for opt, score in zip(options, scores) if abs(best - score) < 1e-8])
