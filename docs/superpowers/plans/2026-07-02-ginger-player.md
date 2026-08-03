# GingerPlayer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Build a polished Manifest V3 Chrome extension that turns Bilibili videos into a queue-based music player.

**Architecture:** The popup owns the visible player experience and calls pure state helpers for queue/favorites behavior. The background service worker handles Bilibili search and playback tab routing. The content script controls the native Bilibili page video element, keeping media playback inside Bilibili instead of extracting streams.

**Tech Stack:** Vanilla HTML, CSS, JavaScript modules, Chrome Manifest V3, `chrome.storage.local`, Node's built-in `node:test`.

---

## File Structure

- `manifest.json`: Chrome extension manifest and permissions.
- `src/core/player-state.js`: Pure tested state transitions for queue, favorites, selected track, and recent tracks.
- `src/core/storage.js`: Thin wrapper around `chrome.storage.local` with a memory fallback.
- `src/background.js`: Search and playback-tab coordination.
- `src/content/bilibili-player-bridge.js`: Bilibili page video control bridge.
- `popup.html`: Popup document.
- `src/popup.css`: Popup visual design.
- `src/popup.js`: Popup rendering and event wiring.
- `tests/player-state.test.js`: Node tests for core player behavior.

## Tasks

### Task 1: Core Player State

**Files:**
- Create: `tests/player-state.test.js`
- Create: `src/core/player-state.js`

- [x] **Step 1: Write failing tests**

Tests assert that tracks normalize consistently, queue additions dedupe by id, favorites toggle, selected tracks move through the queue, and recent tracks stay newest-first.

- [x] **Step 2: Run test to verify it fails**

Run: `npm test`
Expected: FAIL because `src/core/player-state.js` does not exist.

- [x] **Step 3: Write minimal implementation**

Implement exported functions: `createInitialState`, `normalizeTrack`, `addToQueue`, `toggleFavorite`, `selectTrack`, `nextTrack`, `previousTrack`, `markRecentlyPlayed`, and `setSearchResults`.

- [x] **Step 4: Run test to verify it passes**

Run: `npm test`
Expected: PASS.

### Task 2: Extension Shell

**Files:**
- Create: `manifest.json`
- Create: `popup.html`
- Create: `src/popup.css`
- Create: `src/popup.js`
- Create: `src/core/storage.js`

- [x] **Step 1: Add Manifest V3 shell**

Create a popup, background service worker, content script match for `https://www.bilibili.com/video/*`, and host permissions for Bilibili search.

- [x] **Step 2: Build popup UI**

Create search, current-track display, cover art, transport controls, queue, favorites, and recent track sections.

- [x] **Step 3: Wire popup state**

Load and save state through `storage.js`; render state after each action; send search and playback messages to the background service worker.

- [x] **Step 4: Run checks**

Run: `npm run check`
Expected: PASS.

### Task 3: Bilibili Bridge

**Files:**
- Create: `src/background.js`
- Create: `src/content/bilibili-player-bridge.js`

- [x] **Step 1: Implement search**

Fetch `https://api.bilibili.com/x/web-interface/search/type?search_type=video&keyword=<query>` and map video results to track objects.

- [x] **Step 2: Implement tab routing**

Open or reuse a Bilibili tab for the selected track, then send a playback message to the content script.

- [x] **Step 3: Implement page control**

Find the page `<video>` element and support play, pause, toggle, and status messages.

- [x] **Step 4: Run full verification**

Run: `npm test` and `npm run check`.
Expected: both commands pass.
