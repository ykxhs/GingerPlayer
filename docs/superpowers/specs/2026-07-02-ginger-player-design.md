# GingerPlayer Design

## Goal

Build a polished Chrome music-player extension for Bilibili videos. The user should be able to search Bilibili, add videos as tracks, manage a queue and favorites, and control playback through a clean popup UI.

## Constraints

- The local workspace started empty and is not a Git repository.
- The referenced `ykxhs/GingerPlayer` repository could not be read through GitHub from this environment, so the implementation treats it as product inspiration rather than source code.
- Bilibili media stream extraction is intentionally out of scope for the first version. Playback is delegated to Bilibili pages through a content script.

## Recommended Product Shape

Use a hybrid extension model:

- Popup: primary music-player UI.
- Background service worker: state coordination, Bilibili search, tab creation, and message routing.
- Content script: controls the Bilibili page's native `<video>` element.
- Local storage: persists queue, favorites, recent tracks, selected track, and playback state.

## Core Features

- Search Bilibili videos by keyword.
- Convert search results into track cards with title, author, cover, duration, and Bilibili URL.
- Add tracks to the play queue.
- Play, pause, previous, and next.
- Favorite and unfavorite tracks.
- Persist player state with `chrome.storage.local`.
- Open or reuse a Bilibili playback tab for the selected track.
- Keep the popup usable even when no Bilibili tab exists yet.

## Visual Direction

The popup should feel like a compact music app instead of a settings panel. It uses a dark interface, Bilibili pink and cyan accents, a large cover area, clear transport controls, compact queue cards, and responsive spacing that works within a Chrome extension popup.

## Error Handling

- If Bilibili search fails, show a concise error and offer opening Bilibili search in a tab.
- If playback control fails because no content script is ready yet, open the Bilibili track URL and keep the selected track state.
- If storage is unavailable, fall back to in-memory defaults for the current popup session.

## Testing

Automated tests cover pure player-state behavior: track normalization, queue insertion, favorite toggling, selected-track movement, and recent-track ordering. Extension APIs are kept behind thin modules so the core behavior can be tested with Node's built-in test runner.
