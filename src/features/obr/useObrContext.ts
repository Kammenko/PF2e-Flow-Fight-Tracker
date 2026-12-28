import { useEffect, useState } from "react";
import OBR, { type Player } from "@owlbear-rodeo/sdk";
import type { PartyMemberRef, TokenRef } from "../../core/types";
import { DEMO_TOKENS, getCharacterTokens } from "./tokens";

export type ObrRole = "GM" | "PLAYER";

export interface ObrContextState {
  isObrAvailable: boolean;
  isReady: boolean;
  role: ObrRole;
  playerId: string;
  playerName: string;
  roomId: string | null;
  sceneTokens: TokenRef[];
  gmSceneTokens: TokenRef[];
  /** Single currently selected CHARACTER token ID on the Owlbear map, if any. */
  selectedTokenId: string | null;
  partyPlayers: PartyMemberRef[];
  /** Only active outside OBR for local browser testing */
  setSimulatedRole: (role: ObrRole) => void;
}

const DEMO_PARTY_PLAYERS: PartyMemberRef[] = [
  { id: "local-player", name: "Local Player", color: "#38bdf8", role: "PLAYER", isOnline: true },
  { id: "demo-player-2", name: "Mira", color: "#a855f7", role: "PLAYER", isOnline: true },
];

function mapObrPlayers(players: Player[]): PartyMemberRef[] {
  return players
    .filter((p) => p.role === "PLAYER")
    .map((p) => ({
      id: p.id,
      name: p.name?.trim() || `Player ${p.id.slice(0, 4)}`,
      color: p.color,
      role: p.role,
      isOnline: true,
    }));
}

export function useObrContext(): ObrContextState {
  const [isObrAvailable] = useState(() => OBR.isAvailable);
  const [isReady, setIsReady] = useState(() => !OBR.isAvailable);
  const [role, setRole] = useState<ObrRole>("PLAYER");
  const [playerId, setPlayerId] = useState<string>("local-player");
  const [playerName, setPlayerName] = useState<string>("Local Player");
  const [roomId, setRoomId] = useState<string | null>(null);
  const [sceneTokens, setSceneTokens] = useState<TokenRef[]>(() =>
    OBR.isAvailable ? [] : DEMO_TOKENS
  );
  const [gmSceneTokens, setGmSceneTokens] = useState<TokenRef[]>(() =>
    OBR.isAvailable ? [] : DEMO_TOKENS
  );
  const [partyPlayers, setPartyPlayers] = useState<PartyMemberRef[]>(() =>
    OBR.isAvailable ? [] : DEMO_PARTY_PLAYERS
  );
  const [selectedTokenId, setSelectedTokenId] = useState<string | null>(null);

  useEffect(() => {
    if (!OBR.isAvailable) {
      return;
    }

    let cancelled = false;
    let unsubItems: (() => void) | undefined;
    let unsubSceneReady: (() => void) | undefined;
    let unsubPlayer: (() => void) | undefined;
    let unsubParty: (() => void) | undefined;

    const refreshTokens = async () => {
      try {
        const allTokens = await getCharacterTokens(true);
        if (!cancelled) {
          setGmSceneTokens(allTokens);
          setSceneTokens(allTokens.filter((t) => t.visible !== false));
        }
      } catch (err) {
        console.warn("[PF2e Flow] Unable to read scene tokens:", err);
      }
    };

    OBR.onReady(async () => {
      if (cancelled) return;
      const [currentRole, id, name, currentParty, initialSelection] = await Promise.all([
        OBR.player.getRole(),
        OBR.player.getId(),
        OBR.player.getName(),
        OBR.party.getPlayers().catch(() => [] as Player[]),
        OBR.player.getSelection().catch(() => undefined),
      ]);
      if (cancelled) return;

      setRole(currentRole === "GM" ? "GM" : "PLAYER");
      setPlayerId(id);
      setPlayerName(name);
      setRoomId(OBR.room?.id ?? null);
      setPartyPlayers(mapObrPlayers(currentParty));
      setSelectedTokenId(
        initialSelection && initialSelection.length === 1
          ? initialSelection[0]
          : null
      );
      setIsReady(true);

      await refreshTokens();
      if (cancelled) return;

      unsubPlayer = OBR.player.onChange((player) => {
        setRole(player.role === "GM" ? "GM" : "PLAYER");
        setPlayerName(player.name);
        const sel = player.selection;
        setSelectedTokenId(sel && sel.length === 1 ? sel[0] : null);
      });

      unsubParty = OBR.party.onChange((players) => {
        if (!cancelled) {
          setPartyPlayers(mapObrPlayers(players));
        }
      });

      unsubItems = OBR.scene.items.onChange(() => {
        void refreshTokens();
      });

      unsubSceneReady = OBR.scene.onReadyChange((ready) => {
        if (ready) {
          void refreshTokens();
        } else {
          setSceneTokens([]);
          setGmSceneTokens([]);
        }
      });
    });

    return () => {
      cancelled = true;
      unsubItems?.();
      unsubSceneReady?.();
      unsubPlayer?.();
      unsubParty?.();
    };
  }, []);

  const setSimulatedRole = (nextRole: ObrRole) => {
    if (!isObrAvailable) {
      setRole(nextRole);
    }
  };

  return {
    isObrAvailable,
    isReady,
    role,
    playerId,
    playerName,
    roomId,
    sceneTokens,
    gmSceneTokens,
    selectedTokenId,
    partyPlayers,
    setSimulatedRole,
  };
}
