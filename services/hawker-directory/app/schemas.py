from pydantic import BaseModel


class CentreOut(BaseModel):
    id: str
    name: str
    address: str
    distance_m: int


class DishOut(BaseModel):
    id: str
    name: str
    name_zh: str
    price_cents: int
    tags: list[str]


class StallOut(BaseModel):
    id: str
    name: str
    name_zh: str
    dishes: list[DishOut]


class DishWithPlace(BaseModel):
    dish: DishOut
    stall_name: str
    stall_name_zh: str
    centre_id: str
    centre_name: str
