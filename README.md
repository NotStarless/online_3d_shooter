# Arena Draft Shooter

An UpGun-inspired browser shooter with:

- room codes for friends
- configurable lives, round timer, and total rounds
- projectile bullets with travel time
- multi-shot kills, score tracking, and round-based elimination
- per-round ability drafting with capped upgrades
- one starter 3D arena

## Stack

- `Next.js` for the website frontend
- `React Three Fiber` for the 3D scene
- `PartyKit` for authoritative multiplayer room logic
- deploy frontend to `Vercel`

## Local development

1. Install dependencies:

```bash
npm install
```

2. Start PartyKit and Next.js together:

```bash
npm run dev:all
```

3. Open [http://localhost:3000](http://localhost:3000)

PartyKit runs on `localhost:1999` in local development.

## Production deployment

### PartyKit

1. Authenticate:

```bash
npx partykit login
```

2. Deploy the realtime server:

```bash
npm run partykit:deploy
```

3. Note the deployed PartyKit host, for example:

```text
your-project.your-name.partykit.dev
```

### Vercel

Set this environment variable in Vercel before deploying:

```text
NEXT_PUBLIC_PARTYKIT_HOST=your-project.your-name.partykit.dev
```

Then deploy the Next.js app to Vercel normally.

## Current gameplay notes

- host configures `lives`, `round timer`, and `total rounds` in the lobby
- each kill awards `1 point`
- rounds end when only one player still has lives remaining or the timer expires
- each round draft offers up to `3` non-maxed abilities
- current starter abilities:
  - `High-Cal Rounds`
  - `Hot Trigger`
  - `Heavy Plates`
  - `Strafe Drive`
