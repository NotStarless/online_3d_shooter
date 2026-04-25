"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

function randomRoomCode() {
  return Math.random().toString(36).slice(2, 8).toUpperCase();
}

function randomPlayerName() {
  const first = ["Nova", "Ghost", "Echo", "Drift", "Bolt", "Flint"];
  const second = ["Fox", "Ranger", "Comet", "Viper", "Scout", "Mako"];
  return `${first[Math.floor(Math.random() * first.length)]}${second[Math.floor(Math.random() * second.length)]}`;
}

export function HomePage() {
  const router = useRouter();
  const suggestedName = useMemo(() => randomPlayerName(), []);
  const [playerName, setPlayerName] = useState(suggestedName);
  const [joinCode, setJoinCode] = useState("");

  function persistName(name: string) {
    if (typeof window !== "undefined") {
      window.localStorage.setItem("upgun-clone-name", name);
    }
  }

  function createRoom() {
    const roomId = randomRoomCode();
    const name = playerName.trim() || suggestedName;
    persistName(name);
    router.push(`/room/${roomId}?name=${encodeURIComponent(name)}`);
  }

  function joinRoom() {
    const roomId = joinCode.trim().toUpperCase();
    if (!roomId) {
      return;
    }

    const name = playerName.trim() || suggestedName;
    persistName(name);
    router.push(`/room/${roomId}?name=${encodeURIComponent(name)}`);
  }

  return (
    <main className="home-shell">
      <div className="hero-panel">
        <span className="eyebrow">Realtime browser arena shooter</span>
        <h1>UpGun-style rounds, room codes, projectile bullets, and draftable power-ups.</h1>
        <p>
          Build a room, bring your friends, and fight through short multi-round matches where every
          kill matters and every ability pick changes the next round.
        </p>

        <div className="action-grid">
          <section className="card">
            <label className="field">
              <span>Player name</span>
              <input
                value={playerName}
                onChange={(event) => setPlayerName(event.target.value)}
                placeholder="Enter your name"
                maxLength={18}
              />
            </label>

            <div className="button-row">
              <button className="primary-button" onClick={createRoom} type="button">
                Create room
              </button>
            </div>
          </section>

          <section className="card">
            <label className="field">
              <span>Room code</span>
              <input
                value={joinCode}
                onChange={(event) => setJoinCode(event.target.value.toUpperCase())}
                placeholder="ABC123"
                maxLength={8}
              />
            </label>

            <div className="button-row">
              <button className="secondary-button" onClick={joinRoom} type="button">
                Join room
              </button>
            </div>
          </section>
        </div>

        <div className="feature-strip">
          <span>Room setup</span>
          <span>Authoritative projectile combat</span>
          <span>Per-round abilities</span>
          <span>Deployable to Vercel + PartyKit</span>
        </div>
      </div>
    </main>
  );
}
