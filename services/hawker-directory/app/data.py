import json
from dataclasses import dataclass
from datetime import date
from pathlib import Path

DATA_DIR = Path(__file__).resolve().parent.parent / "data"


@dataclass(frozen=True)
class Directory:
    """The public snapshot held in memory: NEA centres, their closures and the simulated stalls."""

    centres: dict[str, dict]
    closures: list[dict]  # NEA cleaning and works periods: a centre is closed from `start` to `end`, both included
    stalls: dict[str, list[dict]]  # centre id -> stalls
    dishes: dict[str, tuple[dict, dict, dict]]  # dish id -> (dish, stall, centre)


def load_directory(data_dir: Path = DATA_DIR) -> Directory:
    centres = {c["id"]: c for c in json.loads((data_dir / "hawker_centres.json").read_text())}
    closures = json.loads((data_dir / "hawker_closures.json").read_text())
    stalls = json.loads((data_dir / "stalls.json").read_text())
    dishes = {
        d["id"]: (d, s, centres[centre_id])
        for centre_id, centre_stalls in stalls.items()
        for s in centre_stalls
        for d in s["dishes"]
    }
    return Directory(centres, closures, stalls, dishes)


def closed_on(directory: Directory, day: date) -> set[str]:
    """The ids of the centres with any closure (cleaning or works) covering `day`."""
    iso = day.isoformat()  # ISO dates compare as strings
    return {c["centre_id"] for c in directory.closures if c["start"] <= iso <= c["end"]}
