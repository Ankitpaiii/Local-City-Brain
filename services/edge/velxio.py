"""Run the project's SX1262 C model using upstream Velxio's timer and SPI host."""

import sys, json, time
from pathlib import Path
from .store import ROOT, PROFILES


class ChipBus:
    def __init__(self):
        vx = ROOT / ".tools/velxio"
        sys.path[:0] = [
            str(ROOT / ".tools/wasm"),
            str(vx / "backend"),
            str(vx / "test/fixtures/chip-nets"),
        ]
        import chip_selftest as host

        self.host = host
        host.SX_WASM = str(ROOT / "virtual-hardware/sx1262.wasm")
        self.project = json.loads(
            (ROOT / "virtual-hardware/CIVIC-Cascade.vlx").read_text(encoding="utf8")
        )
        self.parts = {
            c["id"]: c["properties"]
            for c in self.project["components"]
            if c["metadataId"] == "custom-chip"
        }
        self.names = {
            b["name"][:2]: b["id"].replace("esp-", "radio-")
            for b in self.project["boards"]
        }
        links = {
            frozenset([w["start"]["componentId"], w["end"]["componentId"]])
            for w in self.project["wires"]
            if w["start"]["pinName"] == w["end"]["pinName"] == "ANT"
        }
        self.gateways = {i: "G" + m["zone"][1] for i, m in PROFILES.items()}
        expected = {
            frozenset([self.names[i], self.names[g]]) for i, g in self.gateways.items()
        }
        if links != expected or set(self.names.values()) != set(self.parts):
            raise ValueError("Invalid zone antenna network")
        self.radios = {}

    def send(self, p):
        i = p["origin"][:2]
        h = self.host
        gateway = self.gateways[i]
        if gateway not in self.radios:
            net = h.Net()
            members = [key for key, g in self.gateways.items() if g == gateway]
            chips = {}
            for n, key in enumerate([gateway, *members], 1):
                chip = h.Radio(
                    net, key, 10 * n, 99, self.parts[self.names[key]]["attrs"]
                )
                chip.configure(2 if key == gateway else 1)
                chips[key] = chip
            self.radios[gateway] = chips
        chips = self.radios[gateway]
        a, b = chips[i], chips[gateway]
        start = time.perf_counter()
        f = p["payload"]
        raw = bytes(
            [
                193,
                PROFILES[i]["kind"],
                p["seq"] % 256,
                f["value"],
                int(f["alert"]),
                int(f["valid"]),
                int(f["available"]),
                f.get("warning", 0),
            ]
        )
        for chip in (a, b):
            chip.cmd("CLEAR_IRQ_STATUS", [255, 255])
        b.cmd("SET_RX", [255] * 3)
        a.cmd("WRITE_BUFFER", [0, *raw])
        a.cmd("SET_TX", [255] * 3)
        h.pump([chip.rt for chip in chips.values()], max_events=3000)
        tx, rx = a.irq(), b.irq()
        _, _, size, offset = b.cmd("GET_RX_BUFFER_STATUS", [0, 0, 0])
        got = bytes(b.cmd("READ_BUFFER", [offset, 0] + [0] * size)[3:])
        return dict(
            ok=bool(tx & 1 and rx & 2 and not rx & 64 and raw == got),
            trace=p["id"],
            tx=tx,
            rx=rx,
            frame=got.hex(),
            ms=round((time.perf_counter() - start) * 1000, 2),
            board=self.names[i],
            gateway=gateway,
        )
