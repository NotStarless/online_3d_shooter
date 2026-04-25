"use client";

import PartySocket from "partysocket";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArenaScene } from "./arena-scene";
import { ABILITY_LABELS, calculatePlayerStats } from "@/lib/game/abilities";
import { DEFAULT_SETTINGS } from "@/lib/game/defaults";
import type {
  ClientMessage,
  PublicPlayerState,
  PublicRoomState,
  RoomSettings,
  ServerMessage,
  TransformState,
} from "@/lib/game/types";

type GameClientProps = {
  roomId: string;
};

type ConnectionState = "connecting" | "open" | "closed";

function clampSettings(settings: RoomSettings): RoomSettings {
  return {
    livesPerRound: Math.max(1, Math.min(7, settings.livesPerRound)),
    roundSeconds: Math.max(20, Math.min(180, settings.roundSeconds)),
    totalRounds: Math.max(1, Math.min(12, settings.totalRounds)),
  };
}

function formatCountdown(targetAt: number | null, now: number) {
  if (!targetAt) {
    return "--";
  }

  return Math.max(0, Math.ceil((targetAt - now) / 1000)).toString();
}

export function GameClient({ roomId }: GameClientProps) {
  const searchParams = useSearchParams();
  const socketRef = useRef<PartySocket | null>(null);
  const latestTransformRef = useRef<TransformState | null>(null);
  const [playerName, setPlayerName] = useState("Guest");
  const [connectionState, setConnectionState] = useState<ConnectionState>("connecting");
  const [snapshot, setSnapshot] = useState<PublicRoomState | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [pointerLocked, setPointerLocked] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [draftChoice, setDraftChoice] = useState<string | null>(null);
  const [settingsDraft, setSettingsDraft] = useState<RoomSettings>(DEFAULT_SETTINGS);
  const [now, setNow] = useState(Date.now());

  const partyHost = useMemo(() => {
    if (process.env.NEXT_PUBLIC_PARTYKIT_HOST) {
      return process.env.NEXT_PUBLIC_PARTYKIT_HOST;
    }

    if (typeof window !== "undefined" && window.location.hostname === "localhost") {
      return "localhost:1999";
    }

    return "";
  }, []);

  useEffect(() => {
    const queryName = searchParams.get("name");
    const savedName =
      typeof window !== "undefined" ? window.localStorage.getItem("upgun-clone-name") : null;
    const resolvedName = (queryName || savedName || "Guest").trim().slice(0, 18) || "Guest";
    setPlayerName(resolvedName);
  }, [searchParams]);

  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    setDraftChoice(null);
  }, [snapshot?.phase, snapshot?.currentRound]);

  const sendMessage = useCallback((message: ClientMessage) => {
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      return;
    }
    socket.send(JSON.stringify(message));
  }, []);

  useEffect(() => {
    if (!partyHost || !playerName) {
      return;
    }

    setConnectionState("connecting");

    const socket = new PartySocket({
      host: partyHost,
      room: roomId,
      party: "main",
      protocol: partyHost.includes("localhost") ? "ws" : "wss",
    });

    socketRef.current = socket;

    socket.addEventListener("open", () => {
      setConnectionState("open");
      socket.send(
        JSON.stringify({
          type: "join",
          name: playerName,
        } satisfies ClientMessage),
      );
    });

    socket.addEventListener("close", () => {
      setConnectionState("closed");
    });

    socket.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data)) as ServerMessage;

      if (message.type === "joined") {
        setPlayerId(message.playerId);
        return;
      }

      if (message.type === "snapshot") {
        setSnapshot(message.state);
        setSettingsDraft(message.state.settings);
        return;
      }

      if (message.type === "error") {
        setSnapshot((current) =>
          current
            ? {
                ...current,
                message: message.message,
              }
            : current,
        );
      }
    });

    return () => {
      socket.close();
      socketRef.current = null;
    };
  }, [partyHost, playerName, roomId]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      const transform = latestTransformRef.current;
      const currentPlayer = snapshot?.players.find((player) => player.id === playerId);
      if (!transform || !currentPlayer || !snapshot) {
        return;
      }

      if (snapshot.phase !== "playing" || !currentPlayer.alive) {
        return;
      }

      sendMessage({
        type: "player/update-transform",
        transform,
      });
    }, 50);

    return () => window.clearInterval(interval);
  }, [playerId, sendMessage, snapshot]);

  const currentPlayer = useMemo(
    () => snapshot?.players.find((player) => player.id === playerId) ?? null,
    [playerId, snapshot],
  );

  const sortedPlayers = useMemo(
    () =>
      [...(snapshot?.players ?? [])].sort(
        (left, right) => right.score - left.score || right.kills - left.kills || left.deaths - right.deaths,
      ),
    [snapshot?.players],
  );

  const activePlayers = snapshot?.players.filter((player) => player.connected).length ?? 0;
  const isHost = Boolean(currentPlayer?.isHost);
  const playerStats = currentPlayer ? calculatePlayerStats(currentPlayer.abilityLevels) : null;

  const roundClock =
    snapshot?.phase === "playing"
      ? formatCountdown(snapshot.roundEndsAt, now)
      : snapshot?.phase === "countdown"
        ? formatCountdown(snapshot.countdownEndsAt, now)
        : snapshot?.phase === "draft"
          ? formatCountdown(snapshot.draftEndsAt, now)
          : "--";

  const inviteUrl = typeof window !== "undefined" ? `${window.location.origin}/room/${roomId}` : "";

  const handleSettingsChange = (partial: Partial<RoomSettings>) => {
    const nextSettings = clampSettings({
      ...settingsDraft,
      ...partial,
    });
    setSettingsDraft(nextSettings);
    sendMessage({
      type: "host/update-settings",
      settings: nextSettings,
    });
  };

  const handleAbilitySelect = (abilityId: string) => {
    setDraftChoice(abilityId);
    sendMessage({
      type: "player/select-ability",
      abilityId: abilityId as keyof typeof ABILITY_LABELS,
    });
  };

  const handleCopyInvite = async () => {
    if (!inviteUrl) {
      return;
    }

    await navigator.clipboard.writeText(inviteUrl);
    setCopiedInvite(true);
    window.setTimeout(() => setCopiedInvite(false), 1600);
  };

  const overlay = (() => {
    if (!partyHost) {
      return (
        <div className="overlay-shell">
          <div className="overlay-card">
            <h2>PartyKit host missing</h2>
            <p className="muted">
              Set <code>NEXT_PUBLIC_PARTYKIT_HOST</code> for production, or run PartyKit locally on
              <code> localhost:1999</code>.
            </p>
          </div>
        </div>
      );
    }

    if (!snapshot || !currentPlayer) {
      return (
        <div className="overlay-shell">
          <div className="overlay-card">
            <h2>{connectionState === "closed" ? "Connection closed" : "Joining room..."}</h2>
            <p className="muted">Room {roomId} is loading and your client is syncing with the server.</p>
          </div>
        </div>
      );
    }

    if (snapshot.phase === "lobby") {
      return (
        <div className="overlay-shell">
          <div className="overlay-card">
            <div className="flex-row">
              <div>
                <h2>Room {roomId}</h2>
                <p className="muted">
                  Share the room code, tune the match settings, then start once everyone has joined.
                </p>
              </div>
              <button className="ghost-button" onClick={handleCopyInvite} type="button">
                {copiedInvite ? "Copied link" : "Copy invite"}
              </button>
            </div>

            <div className="status-grid">
              <div className="metric-stack">
                <strong>{activePlayers}</strong>
                <span>Players connected</span>
              </div>
              <div className="metric-stack">
                <strong>{snapshot.settings.livesPerRound}</strong>
                <span>Lives per round</span>
              </div>
              <div className="metric-stack">
                <strong>{snapshot.settings.totalRounds}</strong>
                <span>Total rounds</span>
              </div>
            </div>

            <div className="button-row">
              <button
                className="primary-button"
                type="button"
                disabled={!isHost || activePlayers < 2}
                onClick={() => sendMessage({ type: "host/start-match" })}
              >
                {isHost ? "Start match" : "Waiting for host"}
              </button>
            </div>
          </div>
        </div>
      );
    }

    if (snapshot.phase === "countdown") {
      return (
        <div className="overlay-shell">
          <div className="overlay-card">
            <h2>Round {snapshot.currentRound} incoming</h2>
            <p className="muted">
              Spawning players now. Movement unlocks when the round timer begins.
            </p>
            <div className="status-grid">
              <div className="metric-stack">
                <strong>{roundClock}</strong>
                <span>Seconds to start</span>
              </div>
            </div>
          </div>
        </div>
      );
    }

    if (snapshot.phase === "draft") {
      return (
        <div className="overlay-shell">
          <div className="overlay-card">
            <h2>Ability draft</h2>
            <p className="muted">
              Choose one upgrade before the next round. Maxed abilities disappear from future choices.
            </p>

            <div className="ability-options">
              {currentPlayer.offeredAbilities.length > 0 ? (
                currentPlayer.offeredAbilities.map((offer) => (
                  <button
                    key={offer.id}
                    className={`ability-option ${draftChoice === offer.id || currentPlayer.selectedAbilityId === offer.id ? "selected" : ""}`}
                    type="button"
                    disabled={Boolean(currentPlayer.selectedAbilityId)}
                    onClick={() => handleAbilitySelect(offer.id)}
                  >
                    <strong>{offer.label}</strong>
                    <div className="tiny-label">
                      Level {offer.level}/{offer.maxLevel}
                    </div>
                    <p>{offer.description}</p>
                  </button>
                ))
              ) : (
                <p className="muted">All current abilities are maxed for this player.</p>
              )}
            </div>
          </div>
        </div>
      );
    }

    if (snapshot.phase === "gameover") {
      const winner = sortedPlayers[0];
      return (
        <div className="overlay-shell">
          <div className="overlay-card">
            <h2>{winner ? `${winner.name} takes the match` : "Match complete"}</h2>
            <p className="muted">Final scores are locked. The host can launch a fresh match with the same room.</p>

            <div className="button-row">
              <button
                className="primary-button"
                type="button"
                disabled={!isHost || activePlayers < 2}
                onClick={() => sendMessage({ type: "host/start-match" })}
              >
                {isHost ? "Start a new match" : "Waiting for host"}
              </button>
            </div>
          </div>
        </div>
      );
    }

    return null;
  })();

  return (
    <main className="room-shell">
      <ArenaScene
        snapshot={snapshot}
        currentPlayer={currentPlayer}
        playerId={playerId}
        onTransformChange={(transform) => {
          latestTransformRef.current = transform;
        }}
        onShoot={() => sendMessage({ type: "player/shoot" })}
        onPointerLockChange={setPointerLocked}
      />

      {snapshot?.phase === "playing" && currentPlayer?.alive ? <div className="crosshair" /> : null}

      <section className="hud-layer">
        <div className="hud-top">
          <div className="hud-card status-card">
            <div className="flex-row">
              <div>
                <div className="tiny-label">Room {roomId}</div>
                <h2 style={{ margin: "6px 0 0" }}>{snapshot?.message || "Live arena"}</h2>
              </div>
              <div className="pill">
                <span
                  className="player-dot"
                  style={{ background: connectionState === "open" ? "#27c1a5" : "#ff5d73" }}
                />
                {connectionState}
              </div>
            </div>

            <div className="status-grid">
              <div>
                <strong>{snapshot?.currentRound ?? 0}</strong>
                <span>Round</span>
              </div>
              <div>
                <strong>{roundClock}</strong>
                <span>
                  {snapshot?.phase === "draft"
                    ? "Draft"
                    : snapshot?.phase === "countdown"
                      ? "Start"
                      : "Timer"}
                </span>
              </div>
              <div>
                <strong>{currentPlayer?.livesLeft ?? 0}</strong>
                <span>Lives left</span>
              </div>
            </div>
          </div>

          <div className="hud-card status-card">
            <div className="status-grid">
              <div>
                <strong>{currentPlayer?.health ?? 0}</strong>
                <span>Health</span>
              </div>
              <div>
                <strong>{currentPlayer?.score ?? 0}</strong>
                <span>Score</span>
              </div>
              <div>
                <strong>{currentPlayer?.kills ?? 0}</strong>
                <span>Kills</span>
              </div>
            </div>
          </div>
        </div>

        <div className="room-layout">
          <aside className="left-stack">
            <div className="hud-card panel">
              <h3>Scoreboard</h3>
              <div className="scoreboard-list">
                {sortedPlayers.map((player) => (
                  <div
                    key={player.id}
                    className={`scoreboard-row ${player.id === playerId ? "is-self" : ""}`}
                  >
                    <div className="scoreboard-topline">
                      <div className="pill">
                        <span className="player-dot" style={{ background: player.color }} />
                        {player.name}
                      </div>
                      <strong>{player.score}</strong>
                    </div>
                    <div className="flex-row tiny-label">
                      <span>{player.connected ? "Connected" : "Disconnected"}</span>
                      <span>
                        {player.kills} K / {player.deaths} D
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="hud-card panel">
              <h3>Power build</h3>
              <div className="ability-list">
                {currentPlayer ? (
                  (Object.entries(currentPlayer.abilityLevels) as Array<[keyof typeof ABILITY_LABELS, number]>).map(
                    ([abilityId, level]) => (
                      <div className="ability-row" key={abilityId}>
                        <div className="scoreboard-topline">
                          <strong>{ABILITY_LABELS[abilityId]}</strong>
                          <span>
                            Lv {level}/3
                          </span>
                        </div>
                      </div>
                    ),
                  )
                ) : (
                  <p className="muted">Waiting for player state.</p>
                )}
              </div>
            </div>
          </aside>

          <aside className="right-stack">
            <div className="hud-card panel">
              <h3>Room setup</h3>
              <div className="settings-grid">
                <label>
                  <span className="tiny-label">Lives per round</span>
                  <input
                    disabled={!isHost || snapshot?.phase !== "lobby"}
                    min={1}
                    max={7}
                    step={1}
                    type="number"
                    value={settingsDraft.livesPerRound}
                    onChange={(event) =>
                      handleSettingsChange({ livesPerRound: Number(event.target.value) || 1 })
                    }
                  />
                </label>

                <label>
                  <span className="tiny-label">Round time (seconds)</span>
                  <input
                    disabled={!isHost || snapshot?.phase !== "lobby"}
                    min={20}
                    max={180}
                    step={5}
                    type="number"
                    value={settingsDraft.roundSeconds}
                    onChange={(event) =>
                      handleSettingsChange({ roundSeconds: Number(event.target.value) || 20 })
                    }
                  />
                </label>

                <label>
                  <span className="tiny-label">Total rounds</span>
                  <input
                    disabled={!isHost || snapshot?.phase !== "lobby"}
                    min={1}
                    max={12}
                    step={1}
                    type="number"
                    value={settingsDraft.totalRounds}
                    onChange={(event) =>
                      handleSettingsChange({ totalRounds: Number(event.target.value) || 1 })
                    }
                  />
                </label>
              </div>
            </div>

            <div className="hud-card panel">
              <h3>Controls</h3>
              <div className="tip-list">
                <div className="ability-row">
                  <strong>WASD</strong>
                  <span className="tiny-label">Move around the arena</span>
                </div>
                <div className="ability-row">
                  <strong>Mouse</strong>
                  <span className="tiny-label">Look and aim</span>
                </div>
                <div className="ability-row">
                  <strong>Hold left click</strong>
                  <span className="tiny-label">Fire projectile rounds</span>
                </div>
                <div className="ability-row">
                  <strong>ESC</strong>
                  <span className="tiny-label">Release pointer lock</span>
                </div>
              </div>
            </div>

            <div className="hud-card panel">
              <h3>Weapon stats</h3>
              <div className="status-grid">
                <div>
                  <strong>{playerStats?.damage ?? 0}</strong>
                  <span>Damage</span>
                </div>
                <div>
                  <strong>{playerStats?.fireCooldownMs ?? 0}ms</strong>
                  <span>Cooldown</span>
                </div>
                <div>
                  <strong>{playerStats?.moveSpeed.toFixed(2) ?? "0.00"}</strong>
                  <span>Move speed</span>
                </div>
              </div>
            </div>
          </aside>
        </div>

        {overlay}

        {snapshot?.phase === "playing" && !pointerLocked ? (
          <div className="toast">Click the arena to lock the mouse and fight.</div>
        ) : null}
      </section>
    </main>
  );
}
