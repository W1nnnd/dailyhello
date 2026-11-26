import math


def distance_m(x1: float, y1: float, x2: float, y2: float) -> float:
    """Straight-line distance in metres; SVY21 coordinates are planar metres, so Euclidean is exact enough."""
    return math.hypot(x2 - x1, y2 - y1)
