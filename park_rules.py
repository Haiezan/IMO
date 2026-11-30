class Rule(ValueError):
    """A game command that the client can correct and retry."""


def require(ok, message):
    if not ok:
        raise Rule(message)
