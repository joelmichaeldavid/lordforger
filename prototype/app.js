const SEGMENTS = ["Morning", "Midday", "Evening", "Night"];
const ENCOUNTER_TYPES = ["Threat", "Opportunity", "Mystery"];
const REGION_NAMES = ["Whispering Woods","Old Watchtower","Stonebreak Ridge","Reedwater Fen","Foxglove Grove","Fallen Abbey","Sunmeadow Hills","Silvermere Marsh","Oakheart Wood"];
function regionName(hex) { return REGION_NAMES[hex.id - 1] || `Hex ${hex.id}`; }
function encounterType(hex, roll) {
  if (hex.danger === 0) return hex.relicFound ? "Opportunity" : "Mystery";
  if ((hex.scouted || hex.tradeCompleted) && !hex.relicFound) return "Mystery";
  return hex.relicFound ? "Threat" : ENCOUNTER_TYPES[Math.floor(roll * 3)];
}

function createInitialState() {
  return {
    day: 1,
    segment: "Morning",
    supplies: 12,
    hp: 12, gold: 0, rank: 1, xp: 0, weapon: 0, armor: 0,
    safety: 5,
    prosperity: 3,
    knownRumors: [],
    activeEncounter: null,
    hexes: Array.from({ length: 9 }).map((_, idx) => ({
      id: idx + 1,
      terrain: ["Forest", "Ruins", "Hills", "Marsh"][idx % 4],
      danger: 2 + Math.floor(Math.random() * 4),
      explored: false,
    })),
  };
}

const SAVE_KEY = "lordforger-v2";
function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVE_KEY));
    if (saved && saved.version === 2 && Array.isArray(saved.state.hexes) && saved.state.hexes.length === 9) return saved.state;
  } catch (_) {}
  return createInitialState();
}
let state = loadState();
function saveState() { try { localStorage.setItem(SAVE_KEY, JSON.stringify({version:2,state})); } catch (_) {} }
function upgrade(kind) {
  if (state.activeEncounter || !["weapon","armor"].includes(kind)) return;
  const cost = 6 + state[kind] * 6;
  if (state.gold < cost || state[kind] >= 3) return;
  state.gold -= cost; state[kind]++;
  addLog(kind === "weapon" ? "The smith reforges your blade." : "The smith reinforces your armor.", "good");
  render();
}

const worldState = document.getElementById("worldState");
const hexGrid = document.getElementById("hexGrid");
const logEl = document.getElementById("log");
const encounterBox = document.getElementById("encounterBox");

document.getElementById("restBtn").addEventListener("click", restInHearthvale);
document.getElementById("resetBtn").addEventListener("click", resetRun);

function addLog(text, tone = "") {
  const div = document.createElement("div");
  div.className = `log-item ${tone}`.trim();
  div.textContent = `[Day ${state.day} ${state.segment}] ${text}`;
  logEl.prepend(div);
}

function advanceTime(steps = 1) {
  for (let i = 0; i < steps; i++) {
    const idx = SEGMENTS.indexOf(state.segment);
    if (idx === SEGMENTS.length - 1) {
      state.segment = SEGMENTS[0];
      state.day += 1;
      state.supplies = Math.max(0, state.supplies - 1);
      passiveWorldTick();
    } else {
      state.segment = SEGMENTS[idx + 1];
    }
  }
}

function passiveWorldTick() {
  const nearThreat = state.hexes.filter((h) => h.danger >= 6).length;
  if (nearThreat >= 3) {
    state.safety = Math.max(0, state.safety - 1);
    addLog("Fear rises in Hearthvale as nearby threats grow.", "bad");
  } else {
    state.prosperity = Math.min(10, state.prosperity + 1);
    addLog("Trade caravans trickle in. Hearthvale feels stronger.", "good");
  }
}

function startEncounter(hex) {
  const type = encounterType(hex, Math.random());

  const foes = { Forest: "a wounded boar guards its young", Ruins: "a restless stone sentinel bars the archway", Hills: "a ridge wolf circles the trail", Marsh: "a mire serpent rises from the reeds" };
  const flavor = {
    Threat: `${regionName(hex)}: ${foes[hex.terrain] || "a territorial beast blocks the road"}.`,
    Opportunity: `${regionName(hex)}: a traveling merchant offers supplies in exchange for safe passage.`,
    Mystery: `${regionName(hex)}: strange signs circle an old marker.`,
  };

  state.activeEncounter = { hexId: hex.id, type, text: flavor[type], enemyHp: type === "Threat" ? 6 + hex.danger : null };
  renderEncounter();
}

function enemyDamage(hex, armor) {
  const terrainBonus = hex.terrain === "Ruins" ? 1 : hex.terrain === "Marsh" ? -1 : 0;
  return Math.max(1, 4 + Math.floor(hex.danger / 3) + terrainBonus - armor);
}

function resolveEncounter(choice) {
  const encounter = state.activeEncounter;
  if (!encounter || !["Engage","Observe","Avoid","Guard"].includes(choice) || (choice === "Guard" && encounter.type !== "Threat")) return;

  const hex = state.hexes.find((h) => h.id === encounter.hexId);
  if (encounter.type === "Threat" && choice === "Guard") {
    if (encounter.prepared) return;
    const guardCost = Math.max(0, enemyDamage(hex, state.armor) - 2);
    if (state.hp <= guardCost) return;
    state.hp -= guardCost;
    encounter.prepared = true;
    addLog("You brace and find an opening. Your next strike deals +3 damage.", "good"); render(); return;
  }
  if (encounter.type === "Threat" && choice === "Engage") {
    if (encounter.enemyHp == null) encounter.enemyHp = 6 + hex.danger;
    encounter.enemyHp -= 3 + state.rank + state.weapon + (encounter.prepared ? 3 : 0);
    encounter.prepared = false;
    if (encounter.enemyHp > 0) {
      state.hp = Math.max(0, state.hp - enemyDamage(hex, state.armor));
      if (state.hp > 0) { addLog("Your strike lands. The foe retaliates.", "warn"); render(); return; }
      state.hp = 6; state.supplies = Math.max(0,state.supplies-2); state.activeEncounter=null; advanceTime(1); addLog("Hearthvale scouts rescue you. Recover before returning.", "bad"); render(); return;
    }
  }

  if (encounter.type === "Threat") {
    if (choice === "Engage") {

        state.gold += 3; state.xp += 3; state.rank = 1 + Math.floor(state.xp / 9);
        hex.danger = Math.max(0, hex.danger - 2);
        state.safety = Math.min(10, state.safety + 1);
        addLog("Victory: +3 gold, +3 XP. You secure safer roads.", "good");

    } else if (choice === "Observe") {
      maybeAddRumor(hex, false);
      if (!hex.scouted) { hex.scouted = true; state.xp += 1; state.rank = 1 + Math.floor(state.xp / 9); addLog("Your first survey of this region earns +1 XP.", "good"); }
      addLog("You study tracks and return with useful warnings.", "");
    } else {
      hex.danger = Math.min(10, hex.danger + 1);
      addLog("You avoid contact, but danger grows in the dark.", "bad");
    }
  }

  if (encounter.type === "Opportunity") {
    if (choice === "Engage") {
      const firstTrade = !hex.tradeCompleted;
      hex.tradeCompleted = true;
      if (firstTrade) { state.gold += 2; state.xp += 1; state.rank = 1 + Math.floor(state.xp / 9); }
      state.prosperity = Math.min(10, state.prosperity + 2);
      state.supplies = Math.min(20, state.supplies + 1);
      maybeAddRumor(hex, true);
      addLog(firstTrade ? "The deal pays off: +2 gold, +1 XP. Hearthvale hears good news." : "The merchant replenishes your supplies. The trade route is already established.", "good");
    } else if (choice === "Observe") {
      state.prosperity = Math.min(10, state.prosperity + 1);
      addLog("You gather intel and take a smaller gain.", "");
    } else {
      addLog("You pass on the offer and keep moving.", "");
    }
  }

  if (encounter.type === "Mystery") {
    if (choice === "Engage") {
      if (!hex.relicFound && state.supplies > 0) {
        state.supplies--; hex.relicFound = true; state.gold += 2; state.xp += 2; state.rank = 1 + Math.floor(state.xp / 9);
        state.prosperity = Math.min(10, state.prosperity + 1);
        addLog("You recover a relic for Hearthvale: +2 gold, +2 XP.", "good");
      } else { addLog(hex.relicFound ? "The marker has already yielded its relic." : "You need a supply to investigate safely.", "warn"); }
      maybeAddRumor(hex, false);
    } else if (choice === "Observe") {
      maybeAddRumor(hex, false);
      hex.scouted = true;
      addLog("You record what you saw and map safer routes. The relic site is now marked.", "good");
    } else {
      addLog("You mark the site and choose caution over risk.", "");
    }
  }

  advanceTime(1);
  state.activeEncounter = null;
  render();
}

function maybeAddRumor(hex, positive = false) {
  const rumor = positive
    ? `"Hunters found good game near the ${hex.terrain.toLowerCase()} (Hex ${hex.id})."`
    : `"Travelers avoid Hex ${hex.id} after dusk."`;

  if (!state.knownRumors.includes(rumor)) state.knownRumors.push(rumor);
}

function travelToHex(hex) {
  if (state.activeEncounter) return;
  hex.explored = true;
  advanceTime(1);
  addLog(`You travel to ${regionName(hex)} (${hex.terrain}).`, "");
  startEncounter(hex);
  render();
}

function buySupplies() {
  if (state.activeEncounter || state.gold < 1 || state.supplies >= 20) return;
  state.gold--; state.supplies = Math.min(20, state.supplies + 3);
  addLog("Hearthvale market: purchased provisions for 1 gold.", "good");
  render();
}

function restInHearthvale() {
  if (state.activeEncounter) {
    addLog("Resolve the current encounter before resting.", "warn");
    return;
  }
  if (state.hp >= 12) { addLog("You are already fully rested.", ""); return; }
  const fed = state.supplies > 0;
  if (fed) state.supplies--;
  advanceTime(1);
  state.hp = Math.min(12, state.hp + (fed ? 4 : 2));
  addLog(fed ? "You spend one supply on a meal and recover up to 4 vitality." : "The shrine offers shelter. Recover up to 2 vitality without supplies.", "");
  render();
}

function resetRun() {
  if (!confirm("Start a new expedition? Your saved progress will be replaced.")) return;
  state = createInitialState();
  logEl.innerHTML = "";
  addLog("A new expedition begins from Hearthvale.", "good");
  render();
}

function dangerLabel(value) {
  if (value === 0) return "Secured";
  if (value <= 2) return "Low danger";
  if (value <= 4) return "Uneasy";
  if (value <= 6) return "Dangerous";
  return "Deadly";
}

function renderEncounter() {
  const e = state.activeEncounter;
  if (!e) {
    encounterBox.innerHTML = "<p>No encounter active. Travel to a hex to begin.</p>";
    return;
  }

  encounterBox.innerHTML = `
    <p><strong>${e.type}</strong> · ${regionName(state.hexes.find(h => h.id === e.hexId))}</p>
    <p>${e.text}</p>
    ${e.enemyHp != null ? `<p>Foe vitality: ${e.enemyHp} · Retaliation: ${enemyDamage(state.hexes.find(h => h.id === e.hexId), state.armor)} · Your strike: ${3 + state.rank + state.weapon + (e.prepared ? 3 : 0)}</p>` : ""}
    <div class="encounter-actions">
      <button data-choice="Engage">${e.type === "Threat" ? "Strike" : e.type === "Mystery" ? "Investigate" : state.hexes.find(h => h.id === e.hexId).tradeCompleted ? "Resupply" : "Trade"}</button>
      ${e.type === "Threat" ? `<button data-choice="Guard" ${e.prepared || state.hp <= Math.max(0, enemyDamage(state.hexes.find(h => h.id === e.hexId), state.armor)-2) ? "disabled" : ""}>Brace · next strike +3</button>` : ""}
      <button data-choice="Observe">${e.type === "Threat" ? "Scout & retreat" : "Observe"}</button>
      <button data-choice="Avoid">Avoid</button>
    </div>
  `;

  encounterBox.querySelectorAll("button[data-choice]").forEach((btn) => {
    btn.addEventListener("click", () => resolveEncounter(btn.dataset.choice));
  });
}

function render() {
  saveState();
  worldState.innerHTML = `
    <p><strong>Time:</strong> Day ${state.day}, ${state.segment}</p>
    <p><strong>Vitality:</strong> ${state.hp}/12 · <strong>Gold:</strong> ${state.gold} · <strong>Rank:</strong> ${state.rank}</p>
    <p><strong>Experience:</strong> ${state.xp} · Next rank at ${state.rank * 9} XP</p>
    <p><strong>Smithy</strong> · Blade +${state.weapon} · Armor +${state.armor}</p>
    <div class="controls-row">${["weapon","armor"].map(kind => `<button data-upgrade="${kind}" ${state.activeEncounter || state.gold < 6 + state[kind]*6 || state[kind]>=3 ? "disabled" : ""}>${kind === "weapon" ? "Forge blade" : "Reinforce armor"} · ${state[kind]>=3 ? "Max" : (6+state[kind]*6)+"g"}</button>`).join("")}</div>
    <p><strong>Expedition goal:</strong> Secure all nine regions and recover their relics.</p>
    <p>Roads secured: ${state.hexes.filter(h=>h.danger===0).length}/9 · Relics: ${state.hexes.filter(h=>h.relicFound).length}/9</p>
    ${state.hexes.every(h=>h.danger===0 && h.relicFound) ? "<p><strong>Hearthvale restored! Your legend has begun.</strong></p>" : ""}
    <p><strong>Supplies:</strong> ${state.supplies}/20</p>
    <button id="buySuppliesBtn" ${state.activeEncounter || state.gold < 1 || state.supplies >= 20 ? "disabled" : ""}>Buy provisions · 3 supplies / 1g</button>
    <p><strong>Hearthvale Safety:</strong> ${state.safety}/10</p>
    <p><strong>Hearthvale Prosperity:</strong> ${state.prosperity}/10</p>
    <p><strong>Latest Rumors:</strong><br>${state.knownRumors.slice(-2).join("<br>") || "No rumors yet."}</p>
  `;

  document.getElementById("buySuppliesBtn").addEventListener("click", buySupplies);
  worldState.querySelectorAll("[data-upgrade]").forEach(btn => btn.addEventListener("click", () => upgrade(btn.dataset.upgrade)));
  hexGrid.innerHTML = "";
  state.hexes.forEach((hex) => {
    const btn = document.createElement("button");
    btn.className = "hex-btn terrain-" + hex.terrain.toLowerCase() + (hex.danger === 0 ? " secured" : "") + (hex.relicFound ? " relic-found" : "");
    btn.disabled = Boolean(state.activeEncounter);
    btn.innerHTML = `
      <div><strong>${regionName(hex)}</strong></div>
      <div class="hex-meta">${hex.explored ? "Visited" : "Unknown"} · ${hex.terrain} · ${hex.danger === 0 ? "Secured" : dangerLabel(hex.danger)}${hex.relicFound ? " · Relic recovered" : ""}</div>
    `;
    btn.addEventListener("click", () => travelToHex(hex));
    hexGrid.appendChild(btn);
  });

  renderEncounter();
}


addLog("Hearthvale awaits. Explore a region, recover relics, and secure the roads.");
render();
