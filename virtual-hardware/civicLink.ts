import {pathFor,receivers,evidence,probeSummary,benchmark as deliveryStats,type Hop} from "./meshView";
import { importVlxFile } from "./utils/vlxFile";
import { useSimulatorStore } from "./store/useSimulatorStore";

const original = new URLSearchParams(location.search).get("civic") === "pilot";
async function connect() {
  const file = original ? "CIVIC-LoRa.vlx" : "CIVIC-Cascade.vlx";
  const payload = await importVlxFile(
    new File([await (await fetch("/" + file)).blob()], file),
  );
  const tag = document.createElement("div");
  tag.style.cssText =
    "position:fixed;right:14px;bottom:32px;padding:10px 14px;background:#124631;color:white;border-radius:10px;z-index:20000;font:13px system-ui;pointer-events:none";
  document.body.append(tag);
  const ticks: Record<string, number> = {};
  const latest: Record<string, any> = {};
  const panel = document.createElement("div");
  panel.style.cssText =
    "position:fixed;right:14px;bottom:78px;padding:12px;background:#132e28;color:white;z-index:20000;font:13px system-ui;border-radius:12px;max-width:350px";
  const select = document.createElement("select");
  const output = document.createElement("p");
  const link = document.createElement("a");
  link.style.color = "#8bffc3";
  link.target = "_blank";
  link.rel = "noopener";
  link.textContent = "Inspect dependencies and inject faults ↗";
  select.setAttribute("aria-label", "CIVIC readback");
  for (const board of payload.boards)
    if (board.name && !board.name.startsWith("G"))
      select.add(new Option(board.name, board.name.slice(0, 2)));
  select.value = "A1";
  const device = new URLSearchParams(location.search).get("device");
  if (device && Array.from(select.options).some((o) => o.value === device))
    select.value = device;
  panel.append(select, output, link);
  panel.style.maxHeight = "70vh";
  panel.style.overflow = "auto";
  const controls = document.createElement("section");
  controls.innerHTML = `
    <style>
      #civic-controls :is(button,input),select[aria-label="CIVIC readback"] {background:#fff;color:#133c30;padding:5px 8px;border-radius:5px;border:0;margin:2px}
      #civic-controls button {cursor:pointer}
      #civic-controls button:disabled {opacity:.65}
      #civic-controls button[aria-pressed=true] {background:#ffbc81;color:#4c2100;font-weight:bold}
      [data-component-type="led"][data-component-id$="-reserve1"],[data-component-type="led"][data-component-id$="-reserve2"]{outline:4px solid #449aff!important;background:#b8e2ff66;border-radius:12px;box-shadow:0 0 12px #56aeff}
      #vxbrain {margin:9px 0;padding:10px;border:1px solid #54867c;border-radius:10px;background:#0d231f}
      #vxbrain summary {cursor:pointer;color:#9eead3}
      #vxbrain article {display:flex;align-items:center;gap:6px;margin:9px 0}
      #vxbrain article span {background:#193b36;padding:12px;border-radius:7px}
      #vxbrain article b {font-size:11px;padding:6px;border-radius:6px;background:#b9dcff;color:#104578}
      #vxbrain article b[data-state=active]{background:#67efb2;color:#074632}
      #vxbrain article b[data-state=failed]{background:#ffb790;color:#632e11}
      #vxbrain a {color:#9cd4ff;display:block;margin-top:8px}
    </style>
    <strong style="display:block;margin:9px 0"></strong>
    <form><input type="password" autocomplete="off" required aria-label="Operator password" placeholder="Operator password"><button>Sign in</button></form>
    <button type="button">Sign out</button>
    <div></div><p role="status"></p>
    <section id="vxbrain"><b></b>
      <article><span>Primary</span><b></b><b></b></article>
      <section></section>
      <details><summary>Forecast &amp; history</summary><pre style="white-space:pre-wrap;font:12px system-ui"></pre></details>
      <button type="button"></button><button type="button"></button><button type="button">Benchmark</button>
      <footer></footer><a target="_blank" rel="noopener">Local Brain ↗</a>
    </section>`;
  controls.id = "civic-controls";
  panel.insertBefore(controls, link);
  const form = controls.querySelector("form")!;
  const password = form.querySelector("input")!;
  const logout = controls.querySelector<HTMLButtonElement>(
    "button[type=button]",
  )!;
  const buttons = controls.querySelector("div")!;
  const notice = controls.querySelector("p")!;
  const brain = controls.querySelector<HTMLElement>("#vxbrain")!;
  const [mode, isolate, benchmark] = Array.from(
    brain.querySelectorAll("button"),
  );
  mode.onclick = () =>
    void send(
      "brain",
      latest[select.value].brain.mode === "Auto" ? "Observe" : "Auto",
    );
  isolate.onclick = () =>
    void send(
      "brain",
      latest[select.value].partition ? "Reconnect" : "Disconnect",
    );
  benchmark.onclick = () => void send("brain", "Benchmark");
  const pathPanel=document.createElement("section");
  pathPanel.id="civic-route";
  pathPanel.innerHTML='<button></button><strong></strong><pre style="white-space:pre-wrap;font:13px system-ui"></pre><details><summary>Frame &amp; peer times</summary><pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:12px system-ui"></pre></details><a style="color:#ffdfae" target="_blank" rel="noopener">Packet journey &amp; history</a>';
  brain.before(pathPanel);
  const meshPanel=document.createElement("details");
  meshPanel.id="civic-mesh";
  meshPanel.innerHTML='<summary>Nearby relays · What-if</summary><div></div><label>Exclude relay <select><option value="">None</option></select></label><pre style="white-space:pre-wrap;font:13px system-ui"></pre>';
  pathPanel.after(meshPanel);
  const excluded=meshPanel.querySelector("select")!;
  excluded.onchange=()=>render();
  const down=new Set<string>();
  for(const g of receivers){
    const button=document.createElement("button");
    button.textContent="Fail "+g;
    button.onclick=()=>{
      if(down.has(g))down.delete(g);else down.add(g);
      button.textContent=(down.has(g)?"Restore ":"Fail ")+g;
      render();
    };
    meshPanel.querySelector("div")!.append(button);
  }
  const probe=document.createElement("button"),receipt=document.createElement("output");
  probe.textContent="Test isolated route";
  receipt.style.cssText="white-space:pre-line;display:block;overflow-wrap:anywhere";
  meshPanel.append(probe,receipt);
  const probeKey=()=>JSON.stringify([select.value,[...down],excluded.value]);
  probe.onclick=async()=>{
    const id=select.value,z=latest[id].manifest.zone;
    receipt.dataset.key=probeKey();
    receipt.textContent="Testing…";
    probe.disabled=true;
    try{
      const response=await fetch("/civic/"+z+"/devices/"+id+"/probe",{
        method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+tokens.get(z)},
        body:JSON.stringify({down:[...down],excluded:[excluded.value]})
      });
      const data=await response.json();
      receipt.textContent=response.ok?probeSummary(data):String(data.detail);
    }catch{receipt.textContent="Probe unavailable."}
    render();
  };
  const gateButton=pathPanel.querySelector("button")!;
  gateButton.onclick=()=>void send("brain",latest[select.value].route.injected?"Restore gateway":"Fail gateway");
  const tokens = new Map<string, string>();
  const demoZones = new Set<string>();
  let busy = false;
  const bindings: Record<string, string[]> = {
    A1: ["Rainfall", "Pump jam"],
    A2: ["Grid outage", "Stale meter"],
    A3: ["Rising water", "Obstruction"],
    B1: ["Congestion", "Detector fault"],
    B2: ["Motion", "Lamp fault"],
    B3: ["Emergency request", "Radio loss"],
    C1: ["Pollution", "Sensor dropout"],
    C2: ["Vibration", "Tilt"],
    C3: ["Overflow", "Sensor dropout"],
    D1: ["Overload","Sensor dropout"],
    D2: ["Water leak","Sensor dropout"],
    D3: ["Gas leak","Sensor dropout"],
  };
  async function send(
    action: "login" | "logout" | "fault" | "brain" | "analog",
    name = "",
  ) {
    const id = select.value,
      d = latest[id];
    if (!d || busy) return;
    const zone = d.manifest.zone,
      token = tokens.get(zone);
    if ((action === "fault" || action==="analog") && !token) {
      notice.textContent = "Sign in to toggle " + name + ", then press again.";
      return;
    }
    const enabled = !d.faults.includes(name);
    const data =
      action === "login"
        ? { role: "operator", password: password.value }
        : action === "logout"
          ? {}
          : action === "brain"
            ? { action: name }
            : action==="analog"?{raw:name===""?null:Number(name)}:{ name, enabled };
    password.value = "";
    busy = true;
    notice.textContent = "Waiting for " + zone;
    render();
    try {
      const response = await fetch(
        "/civic/" +
          zone +
          "/" +
          (action === "fault"
            ? "devices/" + id + "/faults"
            : action === "brain"
              ? "devices/" + id + "/brain"
              : action==="analog"?"devices/"+id+"/analog":action),
        {
          method: "POST",
          credentials: "omit",
          redirect: "error",
          signal: AbortSignal.timeout(8000),
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: "Bearer " + token } : {}),
          },
          body: JSON.stringify(data),
        },
      );
      if (response.status === 401) tokens.delete(zone);
      if (!response.ok)
        throw Error(
          response.status === 401
            ? "Check the " + zone + " operator password or sign in again."
            : "Request failed (" + response.status + ")",
        );
      const result = await response.json();
      if (action === "login") tokens.set(zone, result.token);
      if (action === "logout") tokens.delete(zone);
      notice.textContent =
        action === "fault"
          ? id +
            " · " +
            name +
            (result.includes(name) ? " enabled" : " cleared")
          : "";
    } catch (error) {
      notice.textContent = String(error);
    } finally {
      if (action === "logout") tokens.delete(zone);
      busy = false;
      render();
    }
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    void send("login");
  };
  logout.onclick = () => void send("logout");
  const adc=document.createElement("section");
  adc.innerHTML='<label>Virtual input <input type="range" min="0" max="1023" aria-label="Virtual input"></label><button>Automatic</button><small></small>';
  buttons.after(adc);
  const knob=adc.querySelector("input")!, auto=adc.querySelector("button")!;
  knob.onchange=()=>void send("analog",knob.value);
  auto.onclick=()=>void send("analog");
  function render() {
    const d = latest[select.value];
    select.disabled = busy;
    controls.hidden = !d?.result;
    if (!d?.result) {
      output.textContent = "Waiting for live readback";
      link.hidden = true;
      return;
    }
    link.hidden = false;
    const z = d.manifest.zone;
    adc.hidden=z!=="S4";
    if(!adc.hidden){
      knob.disabled=auto.disabled=busy||!tokens.has(z);
      if(!knob.matches(":active"))knob.value=String(d.analog??Math.round(1023*d.frame.x/({D1:4000,D2:30,D3:100} as Record<string,number>)[select.value]));
      adc.querySelector("small")!.textContent=d.analog==null?" Auto":" ADC "+d.analog;
    }
    const b = d.brain;
    meshPanel.hidden=!d.route;
    pathPanel.hidden=!d.route;
    if(d.route){
      const r=d.route, p=r.packets.find((x:any)=>x.attempts.length)||r.packets[0], a=r.archive;
      const m=r.mesh;
      const ids=Object.keys(latest).filter(id=>id!==select.value).sort();
      if(excluded.dataset.ids!==ids.join()){
        const previous=excluded.value;
        excluded.replaceChildren(new Option("None",""),...ids.map(id=>new Option(id,id)));
        excluded.value=ids.includes(previous)?previous:"";
        excluded.dataset.ids=ids.join();
      }
      const plan=pathFor(z,[...down],m,[excluded.value]);
      if(receipt.dataset.key!==probeKey())receipt.textContent="";
      probe.disabled=!tokens.has(z)||!m||!plan.gateway||receipt.textContent==="Testing…";
      meshPanel.querySelector("pre")!.textContent=[
        "What-if only · no live changes",
        "Offline: "+([...down].join(", ")||"none"),
        plan.gateway?[select.value,...plan.via,plan.gateway].join(" → ")+(plan.cost?" · cost "+plan.cost:plan.gateway===r.home?" · preferred":" · direct alternate"):"No route · keep local history",
        "Restore "+r.home+" for primary retry.",
        ...m?evidence(m,d.manifest.unit,[excluded.value]):["No fresh mesh snapshot"],
        "Live · recent packet window",...deliveryStats(r.packets)
      ].join("\n");
      gateButton.textContent=(r.injected?"Restore ":"Fail ")+r.home;
      gateButton.disabled=busy||!tokens.has(z);
      pathPanel.querySelector("strong")!.textContent=r.failed?" Receiver down":" Preferred receiver";
      pathPanel.querySelector("a")!.href="http://127.0.0.1:9201/latency/"+z+"/"+select.value;
      const stamp=(t:number)=>new Date(t*1000).toISOString().slice(11,23);
      pathPanel.querySelector("details pre")!.textContent=p?[
        stamp(p.sent)+" UTC sent",
        ...(p.hops||[]).map((h:Hop)=>stamp(h.at)+" "+h.board+" → "+h.to+" TX "+h.tx+" RX "+h.rx+" · "+h.digest),
        p.frame && p.frame+" / TX "+p.tx+" RX "+p.rx,
        ...Object.entries<any>(p.peers).map(([s,v])=>s+" "+v.events.map((x:any)=>stamp(x.at)+" "+x.status).join(" / ")+(v.ms==null?"":" / "+stamp(v.at)+" "+v.status))
      ].filter(Boolean).join("\n"):"";
      pathPanel.querySelector("pre")!.textContent=p?[
        "#"+p.seq+" "+p.id+" / "+p.channel+" / "+Math.max(0,Math.round(Date.now()/1000-p.sent))+" s ago",
        p.board || p.status,
        p.selection,
        ...(p.hops||[]).map((h:Hop)=>h.source+" → "+h.to+" · "+h.ms+" ms"),
        ...p.attempts.map((h:any)=>h.gateway+" "+h.status+" +"+Math.round(((h.atRx||h.at)-p.sent)*1000)+" ms"),
        Object.entries<any>(p.peers).map(([s,v])=>s+" "+v.status+(v.ms==null?"":" "+v.ms+"ms")).join(" | "),
        a && (a.ok?"Archive: "+a.count+" via "+a.gateway+" to "+a.dest:"Archive deferred")
      ].filter(Boolean).join("\n"):"Waiting for packets";
    }
    brain.hidden = !b;
    if (b) {
      brain.querySelector("b")!.textContent =
        "Local Brain · " + b.gateway + " · " + b.phase;
      brain.querySelector("section")!.textContent =
        b.reason +
        " · " +
        (b.active || "Primary") +
        " · " +
        (b.service ? "I/O verified" : "I/O unavailable");
      brain.querySelectorAll<HTMLElement>("article b").forEach((el, j) => {
        const r = "R" + (j + 1);
        el.dataset.state =
          b.unavailable.includes(r) || b.rejected?.includes(r)
            ? "failed"
            : b.active === r
              ? "active"
              : "ready";
        el.textContent = r + " " + el.dataset.state;
      });
      brain.querySelector("pre")!.textContent = [
        b.risk || d.plan?.cascade?.cause || "No predicted crossing",
        ...(d.plan?.cascade?.paths || []).map((p: any) => p.path.join(" → ")),
        ...b.rank.map(
          (r: string) =>
            r +
            " · " +
            b.stats[r].ok +
            " verified / " +
            b.stats[r].fail +
            " failed",
        ),
        ...b.history
          .slice(0, 5)
          .map((h: any) => "T+" + h.tick + " " + h.channel + " · " + h.phase),
      ].join("\n");
      mode.textContent =
        z +
        " · " +
        (b.mode === "Auto" ? "Pause transfers" : "Enable transfers");
      isolate.textContent =
        (d.partition ? "Reconnect " : "Isolate ") + b.gateway;
      mode.disabled =
        isolate.disabled =
        benchmark.disabled =
          busy || !tokens.has(z);
      brain.querySelector("footer")!.textContent = d.benchmark
        ? d.benchmark.fault +
          " · I/O availability · " +
          Object.entries<any>(d.benchmark.results)
            .map(([k, v]) => k + " " + v.availability + "%")
            .join(" / ")
        : "";
      brain.querySelector("a")!.href =
        "http://127.0.0.1:9201/brain/" + z + "/" + select.value;
    }
    form.hidden = tokens.has(z);
    logout.hidden = demoZones.has(z) || !form.hidden;
    logout.disabled =
      password.disabled =
      form.querySelector("button")!.disabled =
        busy;
    controls.querySelector(":scope > strong")!.textContent =
      z +
      " · " +
      select.value +
      " faults · " +
      (d.faults.join(", ") || "none active");
    if (buttons.dataset.id !== select.value) {
      buttons.dataset.id = select.value;
      buttons.replaceChildren();
      for (const name of d.manifest.faults) {
        const b = document.createElement("button");
        b.textContent = name;
        b.onclick = () => void send("fault", name);
        buttons.append(b);
      }
    }
    buttons.querySelectorAll("button").forEach((b) => {
      b.disabled = busy || !tokens.has(z);
      b.setAttribute("aria-pressed", String(d.faults.includes(b.textContent)));
    });
    link.href =
      "http://127.0.0.1:" +
      (9200 + Number(z[1])) +
      "/systems/" +
      z +
      "/devices/" +
      select.value;
    output.textContent = [
      d.transmission,
      d.result.mode,
      d.manifest.metric + " " + d.frame.x + " " + d.manifest.unit,
      d.result.reason,
      d.plan?.cascade?.cause,
      d.receipt?.ok ? "RX " + d.receipt.frame : "No verified frame",
    ]
      .filter(Boolean)
      .join(" · ");
  }
  function changeDevice() {
    password.value = notice.textContent = "";
    render();
  }
  const locate=document.createElement("button");
  locate.textContent="Locate board";
  locate.style.cssText="background:#254f44;color:#caffef;border:1px solid #5f877c;margin-left:6px;padding:5px;border-radius:6px;cursor:pointer";
  select.after(locate);
  function focusBoard(){
    const id="esp-"+(mapping[select.value]||select.value.toLowerCase());
    useSimulatorStore.getState().setActiveBoardId(id);
    window.dispatchEvent(new CustomEvent("civic:focus",{detail:id}));
  }
  locate.onclick=focusBoard;
  select.onchange=()=>{changeDevice();focusBoard()};
  const draw = () => {
    tag.textContent =
      payload.boards.length +
      " boards · " +
      payload.wires.length +
      " wires · " +
      (original
        ? "Original pilot"
        : "CIVIC readback " +
          Object.entries(ticks)
            .map(([z, t]) => z + " +" + t + "s")
            .join(" / "));
  };
  draw();
  if (original) return;
  document.body.append(panel);
  const mapping: Record<string, string> = {
    A1: "drainage",
    A2: "energy",
    A3: "road",
  };
  const switches = new Map<string, [string, string]>();
  setTimeout(focusBoard,650);
  for (const [id, names] of Object.entries(bindings))
    names.forEach((name, i) =>
      switches.set((mapping[id] || id.toLowerCase()) + "-button" + i, [
        id,
        name,
      ]),
    );
  let adjusting="",settle=0,dragPot="";
  document.addEventListener("pointerdown",e=>{
    dragPot=(e.target as Element).closest("[data-component-id]")?.getAttribute("data-component-id")||"";
  },true);
  for(const event of ["pointerup","pointercancel","blur"]) window.addEventListener(event,()=>{dragPot=""},true);
  document.addEventListener("input",event=>{
    const part=event.target as HTMLElement & {value:number};
    const key=part.closest("[data-component-id]")?.getAttribute("data-component-id");
    if(!key || key!==dragPot || !/^d[123]-pot$/.test(key) || part.localName!=="wokwi-potentiometer")return;
    const id=key.slice(0,2).toUpperCase();
    if(busy || !latest[id])return;
    select.value=id;
    changeDevice();
    if(!tokens.has("S4")){
      notice.textContent="Sign in to S4 before adjusting the sensor.";
      return;
    }
    const raw=Math.round(part.value);
    adjusting=id;
    clearTimeout(settle);
    settle=window.setTimeout(()=>{
      adjusting="";
      if(select.value===id && !busy)void send("analog",String(raw));
    },200);
  },true);
  let press:
    | { x: number; y: number; pointer: number; entry: [string, string] }
    | undefined;
  document.addEventListener(
    "pointerdown",
    (e) => {
      press = undefined;
      if (e.button !== 0 || busy) return;
      const key = (e.target as Element)
        .closest("[data-component-id]")
        ?.getAttribute("data-component-id");
      const entry = key && switches.get(key);
      if (entry)
        press = { x: e.clientX, y: e.clientY, pointer: e.pointerId, entry };
    },
    true,
  );
  const moved = (e: PointerEvent) =>
    press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 4;
  document.addEventListener(
    "pointermove",
    (e) => {
      if (moved(e)) press = undefined;
    },
    true,
  );
  document.addEventListener(
    "pointercancel",
    () => {
      press = undefined;
    },
    true,
  );
  document.addEventListener(
    "pointerup",
    (e) => {
      const entry = press?.pointer === e.pointerId && !moved(e) && press.entry;
      press = undefined;
      if (!entry || busy) return;
      select.value = entry[0];
      changeDevice();
      void send("fault", entry[1]);
    },
    true,
  );
  render();
  for (const [n, z] of ["S1", "S2", "S3","S4"].entries()) {
    const state: any = {};
    const open = () => {
      const socket = new WebSocket(
        "ws://127.0.0.1:" + (9201 + n) + "/api/v1/stream",
      );
      socket.onclose = () => {
        if (demoZones.delete(z)) tokens.delete(z);
        delete ticks[z];
        for (const id in latest)
          if (latest[id].manifest.zone === z) delete latest[id];
        draw();
        render();
        setTimeout(open, 2500);
      };
      socket.onmessage = (e) => {
        const message = JSON.parse(e.data);
        if (message.demoToken) {
          demoZones.add(z);
          tokens.set(z, message.demoToken);
        }
        Object.assign(state, message.data);
        ticks[z] = state.tick;
        draw();
        const lamps: Record<string, boolean> = {};
        const gw = "gateway" + (n ? String(n + 1) : "");
        const live = state.transport.live && !state.radio.partition;
        const nodes = Object.values<any>(state.devices);
        [
          live && !state.routes?.failed,
          nodes.some((x) => x.brain?.active),
          state.routes?.failed || nodes.some((x) => !x.brain?.service),
          live && !!state.transport.queued,
          live && !state.routes?.failed && nodes.some(x=>x.route?.packets.some((p:any)=>p.gateway===state.routes?.home && Date.now()/1000-p.sent<5)),
        ].forEach((v, j) => (lamps[gw + "-" + j] = !!v));
        for (const [id, d] of Object.entries<any>(state.devices)) {
          if (!d.result) continue;
          const name = mapping[id] || id.toLowerCase();
          const rx = state.transport.chips?.[id];
          latest[id] = {
            ...d,
            receipt: live && !d.transmission ? rx : null,
            partition: state.radio.partition,
          };
          for (const j of [1, 2]) {
            const key = name + "-reserve" + j;
            const active = d.brain?.active === "R" + j;
            lamps[key] = active;
            const el = document.querySelector<HTMLElement>(
              '[data-component-id="' + key + '"]',
            );
            if (el) {
              el.style.setProperty(
                "outline-color",
                d.brain?.unavailable.includes("R" + j) ||
                  d.brain?.rejected?.includes("R" + j)
                  ? "#ff8049"
                  : active
                    ? "#00dc8b"
                    : "#449aff",
                "important",
              );
              el.title = id + " · R" + j + " " + (d.brain?.resource || "");
            }
          }
          if(z==="S4"){
            const pot=document.querySelector<HTMLElement & {value:number}>('[data-component-id="'+name+'-pot"] wokwi-potentiometer');
            if(pot && dragPot!==name+"-pot" && adjusting!==id && !busy && !pot.matches(":active")){
              pot.value=d.analog??Math.round(d.frame.x*1023/({D1:4000,D2:30,D3:100} as Record<string,number>)[id]);
            }
            latest[id].receipt=live && !d.transmission && rx && state.tick-Number(rx.trace.split("-").pop())<=6 ? rx:null;
          }
          const bits = [
            id === "A2"
              ? !!d.frame.power
              : id === "A3"
                ? d.feedback === 0
                : !!d.feedback,
            !!d.result.alert,
            !d.verified || !d.frame.valid,
            rx?.trace === d.trace,
            !d.transmission && !!latest[id].receipt?.ok,
          ];
          bits.forEach((bit, j) => (lamps[name + "-" + j] = bit));
        }
        render();
        useSimulatorStore.setState((s) => ({
          components: s.components.map((c) =>
            switches.has(c.id) && c.properties.label !== switches.get(c.id)![1]
              ? {
                  ...c,
                  properties: {
                    ...c.properties,
                    label: switches.get(c.id)![1],
                  },
                }
              : c.id in lamps
                ? { ...c, properties: { ...c.properties, value: lamps[c.id] } }
                : c,
          ),
        }));
      };
    };
    open();
  }
}
setTimeout(
  () =>
    connect().catch((e) => {
      document.body.append(String(e));
      console.error(e);
    }),
  1500,
);

