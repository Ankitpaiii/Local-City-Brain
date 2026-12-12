from pydantic import BaseModel, ConfigDict, Field
from typing import Literal


class Summary(BaseModel):
    model_config = ConfigDict(extra="forbid")
    v: Literal[1]
    id: str
    origin: str
    boot: str
    seq: int = Field(ge=1)
    type: Literal["state"]
    ts: int
    ttl: int = Field(ge=1, le=30)
    priority: Literal[0, 1]
    payload: dict
    tag: str
