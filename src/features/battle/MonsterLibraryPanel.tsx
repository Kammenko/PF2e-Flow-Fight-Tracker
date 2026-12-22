import { useMemo, useState } from "react";
import {
  Search,
  Plus,
  FileJson,
  Trash2,
  ExternalLink,
  Copy,
  BookOpen,
} from "lucide-react";
import type {
  CreatureSize,
  MonsterAttackEntry,
  MonsterTemplate,
} from "../../core/types";
import {
  getBestiaryTemplates,
  parseImportedMonsterJson,
  sizeToGridDimensions,
  slugifyMonsterName,
} from "./monsterCatalog";

interface MonsterLibraryPanelProps {
  customTemplates: MonsterTemplate[];
  onSaveTemplate: (template: MonsterTemplate) => void;
  onDeleteTemplate: (id: string) => void;
  onAddToEncounter?: (template: MonsterTemplate, count: number) => void;
  catalogVersion?: number;
}

const SIZES: CreatureSize[] = [
  "tiny",
  "small",
  "medium",
  "large",
  "huge",
  "gargantuan",
];

export function MonsterLibraryPanel({
  customTemplates,
  onSaveTemplate,
  onDeleteTemplate,
  onAddToEncounter,
  catalogVersion = 0,
}: MonsterLibraryPanelProps) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "bestiary" | "custom">("all");
  const [drawer, setDrawer] = useState<"none" | "new" | "json">("none");
  const [jsonInput, setJsonInput] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [sourceTemplate, setSourceTemplate] = useState<MonsterTemplate | null>(null);
  const [name, setName] = useState("");
  const [level, setLevel] = useState("1");
  const [size, setSize] = useState<CreatureSize>("medium");
  const [traitsText, setTraitsText] = useState("Humanoid");
  const [ac, setAc] = useState("17");
  const [maxHp, setMaxHp] = useState("20");
  const [fort, setFort] = useState("6");
  const [ref, setRef] = useState("7");
  const [will, setWill] = useState("5");
  const [perception, setPerception] = useState("6");
  const [speed, setSpeed] = useState("25 ft");
  const [atkName, setAtkName] = useState("Shortsword");
  const [atkBonus, setAtkBonus] = useState("9");
  const [atkDmg, setAtkDmg] = useState("1d6+3");
  const [atkType, setAtkType] = useState("S");
  const [atkAgile, setAtkAgile] = useState(true);
  const [atkRanged, setAtkRanged] = useState(false);
  const [spellDc, setSpellDc] = useState("");
  const [spellsText, setSpellsText] = useState("");
  const [abilitiesText, setAbilitiesText] = useState("");
  const [visualNotes, setVisualNotes] = useState("");
  const [tokenImgUrl, setTokenImgUrl] = useState("");

  void catalogVersion;
  const bestiaryTemplates = useMemo(() => getBestiaryTemplates(), [catalogVersion]);

  const allTemplates = useMemo(() => {
    const map = new Map<string, MonsterTemplate>();
    for (const m of bestiaryTemplates) map.set(m.id, m);
    for (const m of customTemplates) map.set(m.id, m);
    return Array.from(map.values()).sort(
      (a, b) => a.level - b.level || a.name.localeCompare(b.name)
    );
  }, [bestiaryTemplates, customTemplates]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allTemplates.filter((m) => {
      if (filter === "bestiary" && m.source !== "supabase") return false;
      if (filter === "custom" && m.source === "supabase") return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.traits.some((t) => t.toLowerCase().includes(q)) ||
        String(m.level) === q
      );
    });
  }, [allTemplates, search, filter]);

  const openEditorForTemplate = (tpl?: MonsterTemplate) => {
    setErrorMsg(null);
    setStatusMsg(null);
    if (!tpl) {
      setEditingId(null);
      setSourceTemplate(null);
      setName("");
      setLevel("1");
      setSize("medium");
      setTraitsText("Humanoid");
      setAc("17");
      setMaxHp("20");
      setFort("6");
      setRef("7");
      setWill("5");
      setPerception("6");
      setSpeed("25 ft");
      setAtkName("Strike");
      setAtkBonus("9");
      setAtkDmg("1d6+3");
      setAtkType("S");
      setAtkAgile(false);
      setAtkRanged(false);
      setSpellDc("");
      setSpellsText("");
      setAbilitiesText("");
      setVisualNotes("");
      setTokenImgUrl("");
      setDrawer("new");
      return;
    }

    const isCustom = tpl.source !== "supabase";
    setEditingId(isCustom ? tpl.id : null);
    setSourceTemplate(tpl);
    setName(isCustom ? tpl.name : `${tpl.name} (Custom)`);
    setLevel(String(tpl.level));
    setSize(tpl.size);
    setTraitsText(tpl.traits.join(", "));
    setAc(String(tpl.ac));
    setMaxHp(String(tpl.maxHp));
    setFort(String(tpl.fortitude));
    setRef(String(tpl.reflex));
    setWill(String(tpl.will));
    setPerception(String(tpl.perception));
    setSpeed(tpl.speed);
    const firstAtk = tpl.attacks[0];
    setAtkName(firstAtk?.name ?? "Strike");
    setAtkBonus(String(firstAtk?.attackBonus ?? 8));
    setAtkDmg(firstAtk?.damageFormula ?? "1d6+2");
    setAtkType(firstAtk?.damageType ?? "S");
    setAtkAgile(Boolean(firstAtk?.isAgile));
    setAtkRanged(Boolean(firstAtk?.isRanged));
    setSpellDc(tpl.spellDc ? String(tpl.spellDc) : "");
    setSpellsText((tpl.spells ?? []).map((s) => `${s.name} (R${s.rank})`).join(", "));
    setAbilitiesText(
      (tpl.abilities ?? []).map((a) => `${a.name}: ${a.description}`).join("\n")
    );
    setVisualNotes(tpl.visualNotes ?? "");
    setTokenImgUrl(tpl.defaultToken?.imageUrl ?? "");
    setDrawer("new");
  };

  const handleSaveForm = () => {
    setErrorMsg(null);
    const cleanName = name.trim();
    if (!cleanName) {
      setErrorMsg("Enter a monster name.");
      return;
    }

    const baseFirstAtk = sourceTemplate?.attacks[0];
    const primaryAtk: MonsterAttackEntry = {
      id: baseFirstAtk?.id ?? `${slugifyMonsterName(atkName || "strike")}-0`,
      name: atkName.trim() || "Strike",
      attackBonus: Number(atkBonus) || 0,
      damageFormula: atkDmg.trim() || "1d6",
      damageType: atkType.trim() || "B",
      isRanged: atkRanged,
      isAgile: atkAgile,
      traits: Array.from(
        new Set([
          ...(baseFirstAtk?.traits ?? []).filter((t) => t.toLowerCase() !== "agile"),
          ...(atkAgile ? ["agile"] : []),
        ])
      ),
      effectNote: baseFirstAtk?.effectNote,
    };
    // Preserve secondary strikes from duplicated/edited statblocks
    const attacks: MonsterAttackEntry[] = [
      primaryAtk,
      ...(sourceTemplate?.attacks.slice(1) ?? []),
    ];

    const origSpellMap = new Map(
      (sourceTemplate?.spells ?? []).map((s) => [s.name.toLowerCase(), s])
    );
    const spells = spellsText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((raw) => {
        const m = raw.match(/^(.+?)\s*\(R(\d+)\)$/i);
        const spName = m ? m[1].trim() : raw;
        const rank = m ? Number(m[2]) : 1;
        const orig = origSpellMap.get(spName.toLowerCase());
        return {
          name: spName,
          rank,
          ...(orig?.usesPerDay !== undefined ? { usesPerDay: orig.usesPerDay } : {}),
          ...(orig?.notes ? { notes: orig.notes } : {}),
        };
      });

    const origAbMap = new Map(
      (sourceTemplate?.abilities ?? []).map((a) => [a.name.toLowerCase(), a])
    );
    const abilities = abilitiesText
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const idx = line.indexOf(":");
        const abName = idx > 0 ? line.slice(0, idx).trim() : line;
        const desc = idx > 0 ? line.slice(idx + 1).trim() : "";
        const orig = origAbMap.get(abName.toLowerCase());
        return {
          name: abName,
          actions: orig?.actions ?? "1",
          description: desc,
        };
      });

    const parsedDc = spellDc.trim() ? Number(spellDc) : undefined;
    const gridDims = sizeToGridDimensions(size);

    const tpl: MonsterTemplate = {
      id: editingId ?? `custom-${slugifyMonsterName(cleanName)}-${Date.now().toString(36)}`,
      slug: slugifyMonsterName(cleanName),
      name: cleanName,
      level: Number(level) || 0,
      size,
      traits: traitsText
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean),
      ac: Math.max(1, Number(ac) || 15),
      maxHp: Math.max(1, Number(maxHp) || 15),
      fortitude: Number(fort) || 0,
      reflex: Number(ref) || 0,
      will: Number(will) || 0,
      perception: Number(perception) || 0,
      speed: speed.trim() || "25 ft",
      immunities: sourceTemplate?.immunities,
      resistances: sourceTemplate?.resistances,
      weaknesses: sourceTemplate?.weaknesses,
      attacks,
      spellDc: parsedDc && !Number.isNaN(parsedDc) ? parsedDc : undefined,
      spellAttack: sourceTemplate?.spellAttack,
      spells: spells.length > 0 ? spells : undefined,
      abilities: abilities.length > 0 ? abilities : undefined,
      visualNotes: visualNotes.trim() || undefined,
      aonUrl: sourceTemplate?.aonUrl,
      defaultToken: tokenImgUrl.trim()
        ? { imageUrl: tokenImgUrl.trim(), gridSize: gridDims }
        : sourceTemplate?.defaultToken,
      source: "custom",
      updatedAt: Date.now(),
    };

    onSaveTemplate(tpl);
    setStatusMsg(`Saved ${tpl.name} (Lv ${tpl.level}) to Monster Library.`);
    setDrawer("none");
  };

  const handleImportJson = () => {
    setErrorMsg(null);
    try {
      const parsed = parseImportedMonsterJson(jsonInput);
      onSaveTemplate(parsed);
      setStatusMsg(
        `Imported ${parsed.name} (Lv ${parsed.level}, AC ${parsed.ac}, HP ${parsed.maxHp}).`
      );
      setJsonInput("");
      setDrawer("none");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to parse JSON.");
    }
  };

  return (
    <div className="panel-stack">
      {errorMsg && <div className="alert alert-error">{errorMsg}</div>}
      {statusMsg && <div className="alert alert-success">{statusMsg}</div>}

      <div className="stack-xs">
        <div className="search-input-wrap">
          <Search size={13} />
          <input
            className="input input-xs"
            type="text"
            placeholder="Search Bestiary & Custom Monsters (name, trait, level)..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <div className="card-header" style={{ flexWrap: "wrap", gap: 4 }}>
          <div className="btn-row">
            {(["all", "bestiary", "custom"] as const).map((f) => (
              <button
                key={f}
                type="button"
                className={`cond-chip ${filter === f ? "cond-chip-active" : ""}`}
                onClick={() => setFilter(f)}
              >
                {f === "all"
                  ? `All (${allTemplates.length})`
                  : f === "bestiary"
                  ? "Bestiary"
                  : `Custom (${customTemplates.length})`}
              </button>
            ))}
          </div>
          <div className="btn-row">
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={() =>
                drawer === "new" ? setDrawer("none") : openEditorForTemplate()
              }
            >
              <Plus size={11} /> New Statblock
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={() => setDrawer((d) => (d === "json" ? "none" : "json"))}
            >
              <FileJson size={11} /> Paste JSON
            </button>
          </div>
        </div>
      </div>

      {drawer === "json" && (
        <section className="card">
          <div className="card-header">
            <h3 className="card-title">
              <FileJson size={14} /> Import Foundry VTT / PF2e Monster Tool JSON
            </h3>
          </div>
          <textarea
            className="textarea"
            rows={5}
            placeholder="Paste Foundry PF2e NPC JSON or PF2e Monster Tool JSON here..."
            value={jsonInput}
            onChange={(e) => setJsonInput(e.target.value)}
          />
          <div className="two-col">
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={() => setDrawer("none")}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary btn-xs"
              disabled={!jsonInput.trim()}
              onClick={handleImportJson}
            >
              Import Monster
            </button>
          </div>
        </section>
      )}

      {drawer === "new" && (
        <section className="card">
          <div className="card-header">
            <h3 className="card-title">
              <BookOpen size={14} />{" "}
              {editingId ? "Edit Monster Statblock" : "Quick Monster Statblock"}
            </h3>
          </div>
          <div className="stack-xs">
            <div className="two-col">
              <input
                className="input input-xs"
                placeholder="Monster Name"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <div className="two-col">
                <input
                  className="input input-xs"
                  type="number"
                  placeholder="Lv"
                  title="Creature Level"
                  value={level}
                  onChange={(e) => setLevel(e.target.value)}
                />
                <select
                  className="select input-xs"
                  value={size}
                  onChange={(e) => setSize(e.target.value as CreatureSize)}
                >
                  {SIZES.map((s) => (
                    <option key={s} value={s}>
                      {s[0].toUpperCase() + s.slice(1)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="stat-input-grid">
              <label className="mini-field">
                <span>AC</span>
                <input className="input input-xs" type="number" value={ac} onChange={(e) => setAc(e.target.value)} />
              </label>
              <label className="mini-field">
                <span>HP</span>
                <input className="input input-xs" type="number" value={maxHp} onChange={(e) => setMaxHp(e.target.value)} />
              </label>
              <label className="mini-field">
                <span>Init/Perc</span>
                <input className="input input-xs" type="number" value={perception} onChange={(e) => setPerception(e.target.value)} />
              </label>
              <label className="mini-field">
                <span>Fort</span>
                <input className="input input-xs" type="number" value={fort} onChange={(e) => setFort(e.target.value)} />
              </label>
              <label className="mini-field">
                <span>Ref</span>
                <input className="input input-xs" type="number" value={ref} onChange={(e) => setRef(e.target.value)} />
              </label>
              <label className="mini-field">
                <span>Will</span>
                <input className="input input-xs" type="number" value={will} onChange={(e) => setWill(e.target.value)} />
              </label>
            </div>

            <div className="two-col">
              <input
                className="input input-xs"
                placeholder="Primary Strike (e.g. Jaws)"
                value={atkName}
                onChange={(e) => setAtkName(e.target.value)}
              />
              <div className="two-col">
                <input
                  className="input input-xs"
                  type="number"
                  placeholder="Atk +"
                  title="Strike attack bonus"
                  value={atkBonus}
                  onChange={(e) => setAtkBonus(e.target.value)}
                />
                <input
                  className="input input-xs"
                  placeholder="1d6+3"
                  title="Damage formula"
                  value={atkDmg}
                  onChange={(e) => setAtkDmg(e.target.value)}
                />
              </div>
            </div>

            <div className="card-header">
              <div className="btn-row">
                <input
                  className="input input-xs"
                  style={{ width: 64 }}
                  placeholder="Type"
                  value={atkType}
                  onChange={(e) => setAtkType(e.target.value)}
                />
                <label className="checkbox-inline" style={{ fontSize: 11 }}>
                  <input
                    type="checkbox"
                    checked={atkAgile}
                    onChange={(e) => setAtkAgile(e.target.checked)}
                  />
                  Agile
                </label>
                <label className="checkbox-inline" style={{ fontSize: 11 }}>
                  <input
                    type="checkbox"
                    checked={atkRanged}
                    onChange={(e) => setAtkRanged(e.target.checked)}
                  />
                  Ranged
                </label>
              </div>
              <input
                className="input input-xs"
                style={{ width: 88 }}
                placeholder="Speed 25 ft"
                value={speed}
                onChange={(e) => setSpeed(e.target.value)}
              />
            </div>

            <div className="two-col">
              <input
                className="input input-xs"
                type="number"
                placeholder="Spell DC (optional)"
                value={spellDc}
                onChange={(e) => setSpellDc(e.target.value)}
              />
              <input
                className="input input-xs"
                placeholder="Spells: Breathe Fire (R1), Fear (R1)"
                value={spellsText}
                onChange={(e) => setSpellsText(e.target.value)}
              />
            </div>

            <input
              className="input input-xs"
              placeholder="Traits (comma-separated, e.g. Undead, Mindless)"
              value={traitsText}
              onChange={(e) => setTraitsText(e.target.value)}
            />
            <textarea
              className="textarea"
              rows={2}
              placeholder="Special abilities (one per line: Name: Description)"
              value={abilitiesText}
              onChange={(e) => setAbilitiesText(e.target.value)}
            />
            <input
              className="input input-xs"
              placeholder="Token Image URL (optional HTTPS image)"
              value={tokenImgUrl}
              onChange={(e) => setTokenImgUrl(e.target.value)}
            />
            <input
              className="input input-xs"
              placeholder="Visual description (optional, feeds Flow storyboard)"
              value={visualNotes}
              onChange={(e) => setVisualNotes(e.target.value)}
            />

            <div className="two-col">
              <button
                type="button"
                className="btn btn-secondary btn-xs"
                onClick={() => setDrawer("none")}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary btn-xs"
                onClick={handleSaveForm}
              >
                Save Monster
              </button>
            </div>
          </div>
        </section>
      )}

      <div className="list-stack">
        {filtered.map((m) => {
          const primaryAtk = m.attacks[0];
          const isCustom = m.source !== "supabase";
          return (
            <div key={m.id} className="monster-card-row">
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="row-title">
                  <span>{m.name}</span>{" "}
                  <span className="pill">Lv {m.level}</span>{" "}
                  <span className="pill">{m.size}</span>
                </div>
                <div className="row-sub">
                  AC {m.ac} · HP {m.maxHp} · Init +{m.perception}
                  {primaryAtk
                    ? ` · ${primaryAtk.name} +${primaryAtk.attackBonus}${
                        primaryAtk.isAgile ? " (Agile)" : ""
                      }`
                    : ""}
                  {m.spells && m.spells.length > 0
                    ? ` · ${m.spells[0].name} DC ${m.spellDc ?? "?"}`
                    : ""}
                </div>
              </div>
              <div className="btn-row">
                {onAddToEncounter && (
                  <>
                    <button
                      type="button"
                      className="btn btn-primary btn-xs"
                      onClick={() => onAddToEncounter(m, 1)}
                      title={`Add 1 ${m.name} to selected encounter`}
                    >
                      +1
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-xs"
                      onClick={() => onAddToEncounter(m, 3)}
                      title={`Add 3 ${m.name}s to selected encounter`}
                    >
                      +3
                    </button>
                  </>
                )}
                {m.aonUrl && (
                  <a
                    className="btn-icon"
                    href={m.aonUrl}
                    target="_blank"
                    rel="noreferrer"
                    title="Open on Archives of Nethys"
                  >
                    <ExternalLink size={11} />
                  </a>
                )}
                <button
                  type="button"
                  className="btn-icon"
                  onClick={() => openEditorForTemplate(m)}
                  title={isCustom ? "Edit custom monster" : "Duplicate & customize"}
                >
                  <Copy size={11} />
                </button>
                {isCustom && (
                  <button
                    type="button"
                    className="btn-icon"
                    onClick={() => onDeleteTemplate(m.id)}
                    title="Delete custom monster"
                  >
                    <Trash2 size={11} />
                  </button>
                )}
              </div>
            </div>
          );
        })}
        {filtered.length === 0 && (
          <div className="empty-state">No monsters match your search.</div>
        )}
      </div>
    </div>
  );
}
